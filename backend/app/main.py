import ipaddress
import pathlib
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse

from app.api.v1.catalog import router as catalog_router
from app.api.v1.drama import router as drama_router
from app.api.v1.image import router as image_router
from app.api.v1.stream import (
    proxy_opaque_webvtt_subtitle,
    redirect_opaque_embed,
    resolve_drama_episode_streams,
    router as stream_router,
)
from app.core.config import get_settings

settings = get_settings()

_REQ_BUCKETS: dict[str, deque] = defaultdict(deque)
_MAX_API_RPM = 450

CHROME_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}


def _is_private_or_local(host: str) -> bool:
    if not host or host in ("localhost", "testclient"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_private
    except ValueError:
        return False


@asynccontextmanager
async def lifespan(app: FastAPI):
    limits = httpx.Limits(max_keepalive_connections=60, max_connections=180, keepalive_expiry=30.0)
    async with httpx.AsyncClient(
        http2=False,
        follow_redirects=True,
        verify=False,
        limits=limits,
        headers=CHROME_HEADERS,
    ) as client:
        app.state.http_client = client
        yield


is_dev = settings.APP_ENV.lower() == "development"

app = FastAPI(
    title=settings.APP_NAME,
    version="2.1.0",
    lifespan=lifespan,
    docs_url="/internal/docs" if is_dev else None,
    redoc_url=None,
    openapi_url="/internal/openapi.json" if is_dev else None,
)


@app.middleware("http")
async def lightweight_rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    if path in ("/health", "/test-player") or path.startswith((
        "/api/v1/image/",
        "/api/v1/stream/embed/",
        "/api/stream/embed/",
        "/api/v1/stream/sub/",
        "/api/stream/sub/",
    )):
        return await call_next(request)

    client_ip = request.client.host if request.client else "127.0.0.1"
    now = time.monotonic()
    bucket = _REQ_BUCKETS[client_ip]
    while bucket and (now - bucket[0]) > 60.0:
        bucket.popleft()
    if len(bucket) >= _MAX_API_RPM:
        return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded"})
    bucket.append(now)
    return await call_next(request)


app.include_router(catalog_router)
app.include_router(drama_router)
app.include_router(image_router)
app.include_router(stream_router)


@app.get("/api/stream/embed/{token}", include_in_schema=False)
async def alias_opaque_embed(token: str):
    return await redirect_opaque_embed(token)


@app.get("/api/stream/sub/{token}", include_in_schema=False)
async def alias_opaque_sub(token: str, request: Request):
    return await proxy_opaque_webvtt_subtitle(token, request)


@app.get("/test-player", response_class=HTMLResponse, include_in_schema=False)
async def serve_standalone_test_player():
    if not is_dev:
        raise HTTPException(status_code=404)
    html_path = pathlib.Path(__file__).parent / "static" / "test_player.html"
    return HTMLResponse(content=html_path.read_text(encoding="utf-8"))


@app.get("/test-api/resolve/{tmdb_id}", include_in_schema=False)
async def standalone_test_resolve(
    request: Request,
    tmdb_id: int,
    season: int = Query(1, ge=1),
    episode: int = Query(1, ge=1),
    sub_lang: str = Query("en"),
    refresh: bool = Query(True),
):
    if not is_dev:
        raise HTTPException(status_code=404)
    client_host = request.client.host if request.client else ""
    if not _is_private_or_local(client_host):
        raise HTTPException(status_code=403, detail="Local/private network test harness only")
    return await resolve_drama_episode_streams(
        request=request,
        tmdb_id=tmdb_id,
        season=season,
        episode=episode,
        sub_lang=sub_lang,
        refresh=refresh,
    )


@app.get("/health", tags=["Docker Healthcheck"])
async def docker_healthcheck():
    tmdb_configured = bool(
        settings.TMDB_API_KEY
        and settings.TMDB_API_KEY.strip()
        and settings.TMDB_API_KEY.strip() != "replace_with_your_tmdb_api_key"
    )
    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": "2.1.0",
        "streaming_engine": "hion-masked-multi-server-v2.1",
        "tmdb_configured": tmdb_configured,
    }