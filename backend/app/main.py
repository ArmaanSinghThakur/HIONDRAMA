import hashlib
import hmac
import importlib
import os
import pkgutil
import secrets
import ssl
from contextlib import asynccontextmanager
from typing import Any, Optional
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Cookie, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware

try:
    from psycopg.rows import dict_row
except ImportError:
    dict_row = None

import app.api.v1 as api_v1_pkg
from app.core.config import get_settings

settings = get_settings()

# Safely auto-discover internal DB & auth helpers across app.* modules if present
db_pool: Any = None
verify_signed_payload: Any = None
bind_rls_context: Any = None
set_secure_cookie: Any = None
SIGNING_SECRET: bytes = (
    os.getenv("INTERNAL_API_SECRET")
    or getattr(settings, "INTERNAL_API_SECRET", "")
    or "hiondrama-fallback-secret"
).encode("utf-8")
SESSION_COOKIE_NAME: str = "hiondrama_session"

for _finder, _mod_name, _ispkg in pkgutil.walk_packages(["app"], prefix="app."):
    if _mod_name == "app.main":
        continue
    try:
        _mod = importlib.import_module(_mod_name)
    except Exception:
        continue
    if db_pool is None and hasattr(_mod, "db_pool"):
        db_pool = getattr(_mod, "db_pool")
    if verify_signed_payload is None and hasattr(_mod, "verify_signed_payload"):
        verify_signed_payload = getattr(_mod, "verify_signed_payload")
    if bind_rls_context is None and hasattr(_mod, "bind_rls_context"):
        bind_rls_context = getattr(_mod, "bind_rls_context")
    if set_secure_cookie is None and hasattr(_mod, "set_secure_cookie"):
        set_secure_cookie = getattr(_mod, "set_secure_cookie")
    if hasattr(_mod, "SIGNING_SECRET"):
        _sec = getattr(_mod, "SIGNING_SECRET")
        SIGNING_SECRET = _sec if isinstance(_sec, bytes) else str(_sec).encode("utf-8")
    if hasattr(_mod, "SESSION_COOKIE_NAME"):
        SESSION_COOKIE_NAME = getattr(_mod, "SESSION_COOKIE_NAME")


def _default_set_secure_cookie(response: Response, key: str, value: str, max_age: int) -> None:
    response.set_cookie(
        key=key,
        value=value,
        max_age=max_age,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )


if set_secure_cookie is None:
    set_secure_cookie = _default_set_secure_cookie


def _create_ssl_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
    ctx.set_ciphers("DEFAULT:@SECLEVEL=1")
    return ctx


@asynccontextmanager
async def lifespan(app: FastAPI):
    timeout = httpx.Timeout(30.0, connect=10.0)
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=20)
    async with httpx.AsyncClient(
        timeout=timeout,
        limits=limits,
        follow_redirects=True,
        verify=_create_ssl_context(),
    ) as client:
        app.state.http_client = client
        yield


app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
async def root():
    return {"status": "ok", "service": settings.APP_NAME}


@app.get("/api/v1/health")
async def health_check():
    return {"status": "ok", "service": settings.APP_NAME, "env": settings.APP_ENV}


for _, module_name, _ in pkgutil.iter_modules(api_v1_pkg.__path__):
    if module_name.startswith("_"):
        continue
    module = importlib.import_module(f"app.api.v1.{module_name}")
    router = getattr(module, "router", None)
    if isinstance(router, APIRouter):
        app.include_router(router)


VISITOR_COOKIE_NAME = "hiondrama_vid"
ANALYTICS_ACCESS_KEY = os.getenv("ANALYTICS_ACCESS_KEY", "").strip()
_analytics_schema_ready = False

EXCLUDED_ANALYTICS_PREFIXES = ("/analytics", "/admin", "/api", "/_next", "/favicon")
BOT_UA_MARKERS = (
    "bot",
    "crawler",
    "spider",
    "headless",
    "lighthouse",
    "uptime",
    "pingdom",
    "preview",
    "facebookexternalhit",
    "whatsapp",
    "slackbot",
)


def _ensure_analytics_schema() -> bool:
    global _analytics_schema_ready
    if db_pool is None:
        return False
    if _analytics_schema_ready:
        return True
    with db_pool.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS site_visits (
                    id BIGSERIAL PRIMARY KEY,
                    visitor_hash VARCHAR(64) NOT NULL,
                    path VARCHAR(255) NOT NULL DEFAULT '/',
                    referrer VARCHAR(120) NOT NULL DEFAULT 'Direct',
                    device_type VARCHAR(16) NOT NULL DEFAULT 'desktop',
                    visited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            cur.execute(
                """
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'site_visits'
                """
            )
            cols = {row[0] for row in cur.fetchall()}
            if "referrer" not in cols:
                cur.execute(
                    "ALTER TABLE site_visits ADD COLUMN referrer VARCHAR(120) NOT NULL DEFAULT 'Direct'"
                )
            if "device_type" not in cols:
                cur.execute(
                    "ALTER TABLE site_visits ADD COLUMN device_type VARCHAR(16) NOT NULL DEFAULT 'desktop'"
                )
            cur.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_visitor ON site_visits(visitor_hash)")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_time ON site_visits(visited_at)")
            cur.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_path ON site_visits(path)")
        conn.commit()
    _analytics_schema_ready = True
    return True


def _detect_device_type(ua_lower: str) -> str:
    if any(k in ua_lower for k in ("ipad", "tablet", "playbook", "silk")) or (
        "android" in ua_lower and "mobile" not in ua_lower
    ):
        return "tablet"
    if any(k in ua_lower for k in ("mobi", "iphone", "ipod", "android", "blackberry", "opera mini")):
        return "mobile"
    return "desktop"


def _normalize_referrer(raw_ref: str) -> str:
    cleaned = (raw_ref or "").strip()
    if not cleaned:
        return "Direct"
    try:
        host = (urlparse(cleaned).hostname or "").lower().removeprefix("www.")
    except Exception:
        return "Direct"
    if not host:
        return "Direct"
    if host in ("localhost", "127.0.0.1") or host.endswith(("hiondrama.com", "hiondrama.in")):
        return "Internal"
    return host[:120]


def _verify_analytics_access(request: Request, session_cookie: Optional[str]) -> None:
    if not ANALYTICS_ACCESS_KEY:
        return
    header_key = (request.headers.get("x-analytics-key") or "").strip()
    if header_key and hmac.compare_digest(header_key, ANALYTICS_ACCESS_KEY):
        return
    if session_cookie and verify_signed_payload and db_pool is not None:
        data = verify_signed_payload(session_cookie)
        if data and data.get("typ") == "session":
            user_id = str(data.get("uid", ""))
            profile_id = str(data.get("pid", ""))
            token_sid = str(data.get("sid", ""))
            with db_pool.connection() as conn:
                with conn.cursor(row_factory=dict_row) as cur:
                    if bind_rls_context:
                        bind_rls_context(cur, user_id, profile_id)
                    cur.execute(
                        "SELECT role, active_session_nonce FROM users WHERE id = %s",
                        (user_id,),
                    )
                    row = cur.fetchone()
                    db_sid = (row or {}).get("active_session_nonce") or ""
                    if (
                        row
                        and row.get("role") == "admin"
                        and db_sid
                        and hmac.compare_digest(db_sid, token_sid)
                    ):
                        return
    raise HTTPException(
        status_code=401,
        detail="Analytics access key or admin login required",
    )


@app.post("/api/v1/analytics/visit")
async def record_site_visit(
    request: Request,
    response: Response,
    path: str = Query(default="/", max_length=255),
    ref: str = Query(default="", max_length=512),
):
    ua = (request.headers.get("user-agent") or "").lower()
    if not ua or any(bot in ua for bot in BOT_UA_MARKERS):
        return {"recorded": False, "reason": "bot"}

    parsed_path = (urlparse(path).path or "/").strip()
    if not parsed_path.startswith("/"):
        parsed_path = "/" + parsed_path
    clean_path = parsed_path[:255]
    if clean_path.startswith(EXCLUDED_ANALYTICS_PREFIXES):
        return {"recorded": False, "reason": "excluded_path"}

    if not _ensure_analytics_schema():
        return {"recorded": False, "reason": "db_unconfigured"}

    vid = request.cookies.get(VISITOR_COOKIE_NAME)
    if not vid:
        vid = secrets.token_hex(16)
        set_secure_cookie(response, VISITOR_COOKIE_NAME, vid, 60 * 60 * 24 * 365)

    visitor_hash = hmac.new(SIGNING_SECRET, vid.encode("utf-8"), hashlib.sha256).hexdigest()
    referrer = _normalize_referrer(ref or request.headers.get("referer") or "")
    device_type = _detect_device_type(ua)

    with db_pool.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT 1 FROM site_visits
                WHERE visitor_hash = %s AND path = %s
                  AND visited_at > NOW() - INTERVAL '30 minutes'
                LIMIT 1
                """,
                (visitor_hash, clean_path),
            )
            if not cur.fetchone():
                cur.execute(
                    """
                    INSERT INTO site_visits (visitor_hash, path, referrer, device_type)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (visitor_hash, clean_path, referrer, device_type),
                )
                conn.commit()

    return {"recorded": True}


@app.get("/api/v1/analytics/stats")
async def get_visit_stats(
    request: Request,
    days: int = Query(default=14, ge=1, le=90),
    session_cookie: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
):
    _verify_analytics_access(request, session_cookie)
    if not _ensure_analytics_schema():
        return {
            "days": days,
            "total_views": 0,
            "unique_visitors": 0,
            "views_24h": 0,
            "unique_24h": 0,
            "period_views": 0,
            "period_visitors": 0,
            "views_delta_pct": None,
            "visitors_delta_pct": None,
            "avg_daily_views": 0.0,
            "projected_monthly_views": 0,
            "views_per_visitor": 0.0,
            "daily": [],
            "top_pages": [],
            "referrers": [],
            "devices": [],
        }

    with db_pool.connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT
                    COUNT(*)::int AS total_views,
                    COUNT(DISTINCT visitor_hash)::int AS unique_visitors,
                    COUNT(*) FILTER (WHERE visited_at > NOW() - INTERVAL '24 hours')::int AS views_24h,
                    COUNT(DISTINCT visitor_hash) FILTER (WHERE visited_at > NOW() - INTERVAL '24 hours')::int AS unique_24h,
                    COUNT(*) FILTER (WHERE visited_at > NOW() - make_interval(days => %s))::int AS period_views,
                    COUNT(DISTINCT visitor_hash) FILTER (WHERE visited_at > NOW() - make_interval(days => %s))::int AS period_visitors,
                    COUNT(*) FILTER (
                        WHERE visited_at > NOW() - make_interval(days => %s)
                          AND visited_at <= NOW() - make_interval(days => %s)
                    )::int AS prev_period_views,
                    COUNT(DISTINCT visitor_hash) FILTER (
                        WHERE visited_at > NOW() - make_interval(days => %s)
                          AND visited_at <= NOW() - make_interval(days => %s)
                    )::int AS prev_period_visitors
                FROM site_visits
                WHERE path NOT LIKE '/analytics%%' AND path NOT LIKE '/admin%%'
                """,
                (days, days, days * 2, days, days * 2, days),
            )
            summary = cur.fetchone() or {}

            cur.execute(
                """
                WITH days_series AS (
                    SELECT generate_series(
                        (CURRENT_DATE - (%s::int - 1))::timestamp,
                        CURRENT_DATE::timestamp,
                        INTERVAL '1 day'
                    )::date AS day
                )
                SELECT
                    ds.day::text AS date,
                    COALESCE(COUNT(sv.id), 0)::int AS views,
                    COALESCE(COUNT(DISTINCT sv.visitor_hash), 0)::int AS visitors
                FROM days_series ds
                LEFT JOIN site_visits sv
                  ON sv.visited_at::date = ds.day
                 AND sv.path NOT LIKE '/analytics%%'
                 AND sv.path NOT LIKE '/admin%%'
                GROUP BY ds.day
                ORDER BY ds.day ASC
                """,
                (days,),
            )
            daily = cur.fetchall()

            cur.execute(
                """
                SELECT
                    path,
                    COUNT(*)::int AS views,
                    COUNT(DISTINCT visitor_hash)::int AS visitors
                FROM site_visits
                WHERE visited_at > NOW() - make_interval(days => %s)
                  AND path NOT LIKE '/analytics%%'
                  AND path NOT LIKE '/admin%%'
                GROUP BY path
                ORDER BY views DESC
                LIMIT 10
                """,
                (days,),
            )
            top_pages = cur.fetchall()

            cur.execute(
                """
                SELECT
                    COALESCE(NULLIF(referrer, ''), 'Direct') AS source,
                    COUNT(*)::int AS views,
                    COUNT(DISTINCT visitor_hash)::int AS visitors
                FROM site_visits
                WHERE visited_at > NOW() - make_interval(days => %s)
                  AND path NOT LIKE '/analytics%%'
                  AND path NOT LIKE '/admin%%'
                GROUP BY 1
                ORDER BY views DESC
                LIMIT 8
                """,
                (days,),
            )
            referrers = cur.fetchall()

            cur.execute(
                """
                SELECT
                    COALESCE(NULLIF(device_type, ''), 'desktop') AS device,
                    COUNT(*)::int AS views,
                    COUNT(DISTINCT visitor_hash)::int AS visitors
                FROM site_visits
                WHERE visited_at > NOW() - make_interval(days => %s)
                  AND path NOT LIKE '/analytics%%'
                  AND path NOT LIKE '/admin%%'
                GROUP BY 1
                ORDER BY views DESC
                """,
                (days,),
            )
            devices = cur.fetchall()

    total_views = int(summary.get("total_views") or 0)
    unique_visitors = int(summary.get("unique_visitors") or 0)
    period_views = int(summary.get("period_views") or 0)
    period_visitors = int(summary.get("period_visitors") or 0)
    prev_views = int(summary.get("prev_period_views") or 0)
    prev_visitors = int(summary.get("prev_period_visitors") or 0)

    def pct_delta(curr: int, prev: int) -> Optional[float]:
        if prev == 0:
            return None
        return round(((curr - prev) / prev) * 100.0, 1)

    avg_daily_views = round(period_views / max(days, 1), 1)
    return {
        "days": days,
        "total_views": total_views,
        "unique_visitors": unique_visitors,
        "views_24h": int(summary.get("views_24h") or 0),
        "unique_24h": int(summary.get("unique_24h") or 0),
        "period_views": period_views,
        "period_visitors": period_visitors,
        "views_delta_pct": pct_delta(period_views, prev_views),
        "visitors_delta_pct": pct_delta(period_visitors, prev_visitors),
        "avg_daily_views": avg_daily_views,
        "projected_monthly_views": round(avg_daily_views * 30),
        "views_per_visitor": round(total_views / unique_visitors, 2) if unique_visitors > 0 else 0.0,
        "daily": daily,
        "top_pages": top_pages,
        "referrers": referrers,
        "devices": devices,
    }