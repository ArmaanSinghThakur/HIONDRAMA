import base64
from contextlib import asynccontextmanager
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from typing import Optional
import boto3
from fastapi import (
    Cookie,
    Depends,
    FastAPI,
    File,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
import psycopg
from psycopg.rows import dict_row
from pydantic import BaseModel, Field
import redis.asyncio as redis
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware
from app.cinejoy_catalog import PROVIDERS, sync_full_cinejoy_catalog


def require_env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required runtime environment variable: {name}")
    return value


ENV = os.getenv("ENV", "production").lower()
IS_PROD = ENV == "production"

DATABASE_URL = require_env("DATABASE_URL")
SIGNING_SECRET = require_env("SIGNING_SECRET").encode("utf-8")

REDIS_URL = os.getenv("REDIS_URL", "").strip()
MINIO_ENDPOINT = os.getenv("MINIO_ENDPOINT", "").strip()
MINIO_ACCESS_KEY = os.getenv("MINIO_ACCESS_KEY", "").strip()
MINIO_SECRET_KEY = os.getenv("MINIO_SECRET_KEY", "").strip()

ALLOWED_HOSTS = [
    h.strip()
    for h in os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1,.vercel.app").split(",")
    if h.strip()
]
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if o.strip()
]

HOME_CACHE_KEY = "cinejoy:home:v7"
SESSION_COOKIE_NAME = "cinejoy_session"
SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

redis_client = redis.from_url(REDIS_URL, decode_responses=True) if REDIS_URL else None
s3_client = (
    boto3.client(
        "s3",
        endpoint_url=MINIO_ENDPOINT,
        aws_access_key_id=MINIO_ACCESS_KEY,
        aws_secret_access_key=MINIO_SECRET_KEY,
    )
    if (MINIO_ENDPOINT and MINIO_ACCESS_KEY and MINIO_SECRET_KEY)
    else None
)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 310_000)
    return f"pbkdf2_sha256$310000${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iter_str, salt_hex, hash_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            bytes.fromhex(salt_hex),
            int(iter_str),
        )
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


def create_session_token(user_id: str, profile_id: str) -> str:
    payload = {
        "uid": user_id,
        "pid": profile_id,
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
        "nonce": secrets.token_hex(8),
    }
    raw = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).decode("utf-8")
    sig = hmac.new(SIGNING_SECRET, raw.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{raw}.{sig}"


def decode_session_token(token: str) -> Optional[dict]:
    try:
        raw, sig = token.rsplit(".", 1)
        expected_sig = hmac.new(
            SIGNING_SECRET, raw.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        payload = json.loads(base64.urlsafe_b64decode(raw.encode("utf-8")))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        secure=IS_PROD,
        samesite="strict",
        path="/",
    )


def ensure_postgres_schema() -> None:
    with psycopg.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT set_config('app.bypass_rls', 'on', true);")
            cur.execute('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";')
            cur.execute(
                """
                DO $$ BEGIN
                    CREATE TYPE media_type AS ENUM ('movie', 'show');
                EXCEPTION
                    WHEN duplicate_object THEN null;
                END $$;
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                    email VARCHAR(255) UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    role VARCHAR(32) NOT NULL DEFAULT 'user',
                    tier VARCHAR(32) DEFAULT 'uhd',
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );
                ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR(32) NOT NULL DEFAULT 'user';

                CREATE TABLE IF NOT EXISTS profiles (
                    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    name VARCHAR(64) NOT NULL
                );

                CREATE TABLE IF NOT EXISTS media_items (
                    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                    slug VARCHAR(255) UNIQUE NOT NULL,
                    title VARCHAR(255) NOT NULL,
                    synopsis TEXT NOT NULL,
                    category media_type NOT NULL,
                    release_year INT NOT NULL,
                    rating NUMERIC(3,1) DEFAULT 8.0,
                    genres TEXT[] DEFAULT '{}',
                    provider VARCHAR(64) NOT NULL,
                    poster_url TEXT NOT NULL,
                    backdrop_url TEXT NOT NULL,
                    stream_url TEXT NOT NULL,
                    is_featured BOOLEAN DEFAULT FALSE,
                    top_ten_rank INT,
                    collection_tag VARCHAR(64),
                    collections TEXT[] DEFAULT '{}',
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );
                ALTER TABLE media_items ADD COLUMN IF NOT EXISTS collections TEXT[] DEFAULT '{}';

                CREATE TABLE IF NOT EXISTS seasons (
                    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                    media_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
                    season_number INT NOT NULL,
                    UNIQUE (media_id, season_number)
                );

                CREATE TABLE IF NOT EXISTS episodes (
                    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
                    season_id UUID NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
                    episode_number INT NOT NULL,
                    title VARCHAR(255) NOT NULL,
                    duration_minutes INT NOT NULL DEFAULT 45,
                    stream_url TEXT NOT NULL,
                    UNIQUE (season_id, episode_number)
                );

                CREATE TABLE IF NOT EXISTS watchlist (
                    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                    media_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
                    added_at TIMESTAMPTZ DEFAULT NOW(),
                    PRIMARY KEY (profile_id, media_id)
                );

                CREATE TABLE IF NOT EXISTS watch_progress (
                    profile_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
                    media_id UUID NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
                    episode_id UUID REFERENCES episodes(id) ON DELETE CASCADE,
                    position_seconds INT NOT NULL DEFAULT 0,
                    duration_seconds INT NOT NULL DEFAULT 0,
                    updated_at TIMESTAMPTZ DEFAULT NOW(),
                    UNIQUE NULLS NOT DISTINCT (profile_id, media_id, episode_id)
                );

                ALTER TABLE users ENABLE ROW LEVEL SECURITY;
                ALTER TABLE users FORCE ROW LEVEL SECURITY;
                ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
                ALTER TABLE profiles FORCE ROW LEVEL SECURITY;
                ALTER TABLE watchlist ENABLE ROW LEVEL SECURITY;
                ALTER TABLE watchlist FORCE ROW LEVEL SECURITY;
                ALTER TABLE watch_progress ENABLE ROW LEVEL SECURITY;
                ALTER TABLE watch_progress FORCE ROW LEVEL SECURITY;

                DROP POLICY IF EXISTS users_self_policy ON users;
                CREATE POLICY users_self_policy ON users
                    USING (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR id::text = current_setting('app.current_user_id', true)
                    )
                    WITH CHECK (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR id::text = current_setting('app.current_user_id', true)
                    );

                DROP POLICY IF EXISTS profiles_owner_policy ON profiles;
                CREATE POLICY profiles_owner_policy ON profiles
                    USING (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR user_id::text = current_setting('app.current_user_id', true)
                    )
                    WITH CHECK (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR user_id::text = current_setting('app.current_user_id', true)
                    );

                DROP POLICY IF EXISTS watchlist_owner_policy ON watchlist;
                CREATE POLICY watchlist_owner_policy ON watchlist
                    USING (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR profile_id::text = current_setting('app.current_profile_id', true)
                    )
                    WITH CHECK (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR profile_id::text = current_setting('app.current_profile_id', true)
                    );

                DROP POLICY IF EXISTS watch_progress_owner_policy ON watch_progress;
                CREATE POLICY watch_progress_owner_policy ON watch_progress
                    USING (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR profile_id::text = current_setting('app.current_profile_id', true)
                    )
                    WITH CHECK (
                        current_setting('app.bypass_rls', true) = 'on'
                        OR profile_id::text = current_setting('app.current_profile_id', true)
                    );
                """
            )
        conn.commit()


def bind_rls_context(cur: psycopg.Cursor, user_id: str, profile_id: str) -> None:
    cur.execute(
        """
        SELECT
            set_config('app.bypass_rls', 'off', true),
            set_config('app.current_user_id', %s, true),
            set_config('app.current_profile_id', %s, true);
        """,
        (user_id, profile_id),
    )


def get_current_user(
    cinejoy_session: Optional[str] = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> dict:
    if not cinejoy_session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    token_data = decode_session_token(cinejoy_session)
    if not token_data:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )

    user_id = str(token_data.get("uid", ""))
    profile_id = str(token_data.get("pid", ""))

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            bind_rls_context(cur, user_id, profile_id)
            cur.execute(
                """
                SELECT u.id AS user_id, u.email, u.role, u.tier,
                       p.id AS profile_id, p.name AS profile_name
                FROM users u
                JOIN profiles p ON p.user_id = u.id
                WHERE u.id = %s AND p.id = %s
                """,
                (user_id, profile_id),
            )
            record = cur.fetchone()

    if not record:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session user/profile not found",
        )
    return record


def require_admin(current_user: dict = Depends(get_current_user)) -> dict:
    if current_user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return current_user


@asynccontextmanager
async def lifespan(app: FastAPI):
    ensure_postgres_schema()
    try:
        with psycopg.connect(DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) FROM media_items")
                count = cur.fetchone()[0]
        if count == 0:
            await sync_full_cinejoy_catalog(DATABASE_URL)
            if redis_client:
                await redis_client.delete(HOME_CACHE_KEY)
    except Exception as exc:
        print(f"[WARN] Startup catalog check skipped: {exc}")

    if s3_client:
        try:
            existing = [b["Name"] for b in s3_client.list_buckets().get("Buckets", [])]
            for bucket in ("raw-uploads", "hls-streams"):
                if bucket not in existing:
                    s3_client.create_bucket(Bucket=bucket)
        except Exception as exc:
            print(f"[WARN] MinIO init skipped: {exc}")

    yield


app = FastAPI(
    title="Cinejoy OTT Control Plane",
    lifespan=lifespan,
    docs_url=None if IS_PROD else "/docs",
    redoc_url=None if IS_PROD else "/redoc",
)

app.add_middleware(ProxyHeadersMiddleware, trusted_hosts="*")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)


class AuthCredentials(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    profile_name: Optional[str] = Field(default="Main Profile", min_length=1, max_length=64)


class WatchlistToggle(BaseModel):
    media_id: str


class HeartbeatRequest(BaseModel):
    media_id: str
    episode_id: Optional[str] = None
    position_seconds: int = Field(..., ge=0)
    duration_seconds: int = Field(..., ge=0)


def sign_stream_url(raw_url: str, ttl: int = 7200) -> str:
    if not MINIO_ENDPOINT or not raw_url.startswith(MINIO_ENDPOINT):
        return raw_url
    expires = int(time.time()) + ttl
    sig = hmac.new(
        SIGNING_SECRET, f"{raw_url}:{expires}".encode("utf-8"), hashlib.sha256
    ).hexdigest()[:24]
    sep = "&" if "?" in raw_url else "?"
    return f"{raw_url}{sep}expires={expires}&token={sig}"


@app.post("/api/v1/auth/register", status_code=status.HTTP_201_CREATED)
async def register_user(payload: AuthCredentials, response: Response):
    email = payload.email.strip().lower()
    if not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=400, detail="Invalid email format")

    pw_hash = hash_password(payload.password)
    profile_name = (payload.profile_name or "Main Profile").strip()[:64]

    try:
        with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT set_config('app.bypass_rls', 'on', true);")
                cur.execute("SELECT 1 FROM users WHERE email = %s", (email,))
                if cur.fetchone():
                    raise HTTPException(status_code=409, detail="Email already registered")

                cur.execute(
                    """
                    INSERT INTO users (email, password_hash, role, tier)
                    VALUES (%s, %s, 'user', 'uhd')
                    RETURNING id, email, role, tier
                    """,
                    (email, pw_hash),
                )
                user = cur.fetchone()

                cur.execute(
                    """
                    INSERT INTO profiles (user_id, name)
                    VALUES (%s, %s)
                    RETURNING id, name
                    """,
                    (user["id"], profile_name),
                )
                profile = cur.fetchone()
            conn.commit()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=500, detail="Registration failed")

    token = create_session_token(str(user["id"]), str(profile["id"]))
    set_session_cookie(response, token)
    return {
        "user_id": str(user["id"]),
        "email": user["email"],
        "role": user["role"],
        "profile_id": str(profile["id"]),
        "profile_name": profile["name"],
    }


@app.post("/api/v1/auth/login")
async def login_user(payload: AuthCredentials, response: Response):
    email = payload.email.strip().lower()

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT set_config('app.bypass_rls', 'on', true);")
            cur.execute(
                """
                SELECT u.id, u.email, u.password_hash, u.role,
                       p.id AS profile_id, p.name AS profile_name
                FROM users u
                JOIN profiles p ON p.user_id = u.id
                WHERE u.email = %s
                LIMIT 1
                """,
                (email,),
            )
            row = cur.fetchone()

    if not row or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_session_token(str(row["id"]), str(row["profile_id"]))
    set_session_cookie(response, token)
    return {
        "user_id": str(row["id"]),
        "email": row["email"],
        "role": row["role"],
        "profile_id": str(row["profile_id"]),
        "profile_name": row["profile_name"],
    }


@app.post("/api/v1/auth/logout")
async def logout_user(response: Response):
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        httponly=True,
        secure=IS_PROD,
        samesite="strict",
        path="/",
    )
    return {"status": "logged_out"}


@app.get("/api/v1/auth/me")
async def get_authenticated_me(current_user: dict = Depends(get_current_user)):
    return {
        "user_id": str(current_user["user_id"]),
        "email": current_user["email"],
        "role": current_user["role"],
        "profile_id": str(current_user["profile_id"]),
        "profile_name": current_user["profile_name"],
    }


@app.get("/health")
async def health_check():
    return {"status": "ok"}


@app.get("/api/v1/catalog/home")
async def get_home_catalog():
    if redis_client:
        try:
            cached = await redis_client.get(HOME_CACHE_KEY)
            if cached:
                return json.loads(cached)
        except Exception:
            pass

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, slug, title, synopsis, category, release_year, rating,
                       genres, provider, poster_url, backdrop_url, is_featured,
                       top_ten_rank, collection_tag, collections
                FROM media_items
                ORDER BY rating DESC, release_year DESC
                LIMIT 250
                """
            )
            all_items = cur.fetchall()

    all_movies = [m for m in all_items if m["category"] == "movie"]
    ranked_movies = sorted(
        all_movies,
        key=lambda m: (
            m.get("top_ten_rank") is None,
            m.get("top_ten_rank") if m.get("top_ten_rank") is not None else 999,
            -(float(m.get("rating") or 0)),
            -(int(m.get("release_year") or 0)),
        ),
    )

    top_ten_movies = [
        {**movie, "top_ten_rank": idx}
        for idx, movie in enumerate(ranked_movies[:10], start=1)
    ]
    top_ten_ids = {str(m["id"]) for m in top_ten_movies}

    lane_map: dict[str, list] = {}
    for m in all_items:
        if str(m["id"]) in top_ten_ids:
            continue
        tags = m.get("collections") or (
            [m["collection_tag"]] if m.get("collection_tag") else []
        )
        valid_tags = [t for t in tags if t and "top 10" not in t.lower()]
        if not valid_tags:
            valid_tags = ["Trending Movies" if m["category"] == "movie" else "Popular Series"]
        for tag in valid_tags:
            lane_map.setdefault(tag, []).append(m)

    swimlanes = [
        {
            "id": re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "featured",
            "title": title,
            "items": lane_items[:40],
        }
        for title, lane_items in lane_map.items()
        if lane_items
    ]

    provider_hubs = []
    seen_providers = set()
    for app_name in PROVIDERS:
        if app_name in seen_providers:
            continue
        seen_providers.add(app_name)
        app_items = [
            m for m in all_items if (m.get("provider") or "").lower() == app_name.lower()
        ]
        if not app_items:
            continue
        app_movies = [m for m in app_items if m["category"] == "movie"]
        app_series = [m for m in app_items if m["category"] == "show"]
        provider_hubs.append(
            {
                "provider": app_name,
                "total_count": len(app_items),
                "movie_count": len(app_movies),
                "series_count": len(app_series),
                "movies": app_movies[:30],
                "series": app_series[:30],
            }
        )

    payload = {
        "featured": top_ten_movies[0] if top_ten_movies else None,
        "featured_slides": top_ten_movies,
        "providers": PROVIDERS,
        "provider_hubs": provider_hubs,
        "top_ten": top_ten_movies,
        "swimlanes": swimlanes,
    }

    if redis_client:
        try:
            await redis_client.setex(HOME_CACHE_KEY, 180, json.dumps(payload, default=str))
        except Exception:
            pass

    return payload


@app.get("/api/v1/catalog/browse")
async def browse_catalog(
    category: Optional[str] = Query(None),
    provider: Optional[str] = Query(None),
    q: Optional[str] = Query(None, max_length=100),
    limit: int = Query(48, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    conditions = []
    params: list = []

    if category in ("movie", "show"):
        conditions.append("category = %s")
        params.append(category)
    if provider:
        conditions.append("provider ILIKE %s")
        params.append(provider)
    if q:
        conditions.append("(title ILIKE %s OR synopsis ILIKE %s)")
        params.extend([f"%{q}%", f"%{q}%"])

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.extend([limit, offset])

    sql = f"""
        SELECT id, slug, title, synopsis, category, release_year, rating,
               genres, provider, poster_url, backdrop_url, is_featured, top_ten_rank
        FROM media_items
        {where_clause}
        ORDER BY rating DESC, release_year DESC
        LIMIT %s OFFSET %s
    """

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            items = cur.fetchall()
    return {"items": items}


@app.get("/api/v1/media/{slug}")
async def get_media_detail(slug: str):
    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, slug, title, synopsis, category, release_year, rating,
                       genres, provider, poster_url, backdrop_url, is_featured, top_ten_rank
                FROM media_items
                WHERE slug = %s
                """,
                (slug,),
            )
            media = cur.fetchone()
            if not media:
                raise HTTPException(status_code=404, detail="Title not found")

            cur.execute(
                """
                SELECT s.season_number, e.id AS episode_id, e.episode_number,
                       e.title, e.duration_minutes
                FROM seasons s
                JOIN episodes e ON e.season_id = s.id
                WHERE s.media_id = %s
                ORDER BY s.season_number ASC, e.episode_number ASC
                """,
                (media["id"],),
            )
            rows = cur.fetchall()

    seasons_map: dict[int, dict] = {}
    for row in rows:
        s_num = row["season_number"]
        seasons_map.setdefault(s_num, {"season_number": s_num, "episodes": []})
        seasons_map[s_num]["episodes"].append(
            {
                "id": str(row["episode_id"]),
                "episode_number": row["episode_number"],
                "title": row["title"],
                "duration_minutes": row["duration_minutes"],
            }
        )

    return {**media, "seasons": list(seasons_map.values())}


@app.get("/api/v1/watchlist")
async def get_watchlist(current_user: dict = Depends(get_current_user)):
    user_id = str(current_user["user_id"])
    profile_id = str(current_user["profile_id"])

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            bind_rls_context(cur, user_id, profile_id)
            cur.execute(
                """
                SELECT m.id, m.slug, m.title, m.synopsis, m.category, m.release_year,
                       m.rating, m.genres, m.provider, m.poster_url, m.backdrop_url
                FROM media_items m
                JOIN watchlist w ON w.media_id = m.id
                ORDER BY w.added_at DESC
                LIMIT 100
                """
            )
            items = cur.fetchall()
    return {"items": items}


@app.post("/api/v1/watchlist/toggle")
async def toggle_watchlist(
    payload: WatchlistToggle,
    current_user: dict = Depends(get_current_user),
):
    user_id = str(current_user["user_id"])
    profile_id = str(current_user["profile_id"])

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            bind_rls_context(cur, user_id, profile_id)
            cur.execute(
                "SELECT 1 FROM watchlist WHERE media_id = %s",
                (payload.media_id,),
            )
            exists = cur.fetchone()
            if exists:
                cur.execute(
                    "DELETE FROM watchlist WHERE media_id = %s",
                    (payload.media_id,),
                )
                saved = False
            else:
                cur.execute(
                    "INSERT INTO watchlist (profile_id, media_id) VALUES (%s, %s)",
                    (profile_id, payload.media_id),
                )
                saved = True
        conn.commit()
    return {"saved": saved}


@app.post("/api/v1/playback/authorize/{media_id}")
async def authorize_playback(
    media_id: str,
    episode_id: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user),
):
    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            if episode_id:
                cur.execute(
                    """
                    SELECT e.stream_url
                    FROM episodes e
                    JOIN seasons s ON s.id = e.season_id
                    WHERE e.id = %s AND s.media_id = %s
                    """,
                    (episode_id, media_id),
                )
            else:
                cur.execute(
                    "SELECT stream_url FROM media_items WHERE id = %s",
                    (media_id,),
                )
            row = cur.fetchone()

    if not row or not row.get("stream_url"):
        raise HTTPException(status_code=404, detail="Stream not found")

    return {"stream_url": sign_stream_url(row["stream_url"]), "expires_in": 7200}


@app.post("/api/v1/playback/heartbeat")
async def save_heartbeat(
    data: HeartbeatRequest,
    current_user: dict = Depends(get_current_user),
):
    user_id = str(current_user["user_id"])
    profile_id = str(current_user["profile_id"])

    with psycopg.connect(DATABASE_URL) as conn:
        with conn.cursor() as cur:
            bind_rls_context(cur, user_id, profile_id)
            cur.execute(
                """
                INSERT INTO watch_progress (
                    profile_id, media_id, episode_id, position_seconds, duration_seconds, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, NOW())
                ON CONFLICT (profile_id, media_id, episode_id)
                DO UPDATE SET position_seconds = EXCLUDED.position_seconds,
                              duration_seconds = EXCLUDED.duration_seconds,
                              updated_at = NOW()
                """,
                (
                    profile_id,
                    data.media_id,
                    data.episode_id,
                    data.position_seconds,
                    data.duration_seconds,
                ),
            )
        conn.commit()
    return {"status": "ok"}


@app.post("/api/v1/admin/sync/cinejoy")
async def sync_cinejoy_endpoint(admin_user: dict = Depends(require_admin)):
    result = await sync_full_cinejoy_catalog(DATABASE_URL)
    if redis_client:
        try:
            await redis_client.delete(HOME_CACHE_KEY)
        except Exception:
            pass
    return result


@app.post("/api/v1/admin/attach-video/{media_id}")
async def attach_video_to_media(
    media_id: str,
    file: UploadFile = File(...),
    admin_user: dict = Depends(require_admin),
):
    if not s3_client or not redis_client:
        raise HTTPException(
            status_code=501,
            detail="Direct file transcoding requires external S3/Redis workers",
        )
    if file.content_type not in ("video/mp4", "video/x-matroska"):
        raise HTTPException(status_code=400, detail="Only MP4 or MKV videos are permitted")

    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT slug FROM media_items WHERE id = %s", (media_id,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Media item not found")
            slug = re.sub(r"[^a-zA-Z0-9_-]", "", row["slug"])

    raw_key = f"{slug}/master.mp4"
    s3_client.upload_fileobj(
        file.file,
        "raw-uploads",
        raw_key,
        ExtraArgs={"ContentType": file.content_type},
    )
    await redis_client.rpush(
        "transcode_queue",
        json.dumps({"media_id": media_id, "slug": slug, "raw_key": raw_key}),
    )
    return {"status": "queued", "slug": slug, "raw_key": raw_key}