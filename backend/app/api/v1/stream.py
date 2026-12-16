from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request
from fastapi.responses import RedirectResponse, Response

from app.core.cache import get_stream_cache, set_stream_cache
from app.core.config import get_settings
from app.core.security import tokenizer, verify_internal_secret
from app.schemas.stream import StreamResolveResponse
from app.services.metadata.catalog_aggregator import build_merged_drama_detail
from app.services.streaming.vidsrc_provider import (
    DEFAULT_SUBTITLE_OPTIONS,
    download_vip_subtitle_as_webvtt,
    resolve_masked_streams_and_subs,
)

router = APIRouter(prefix="/api/v1/stream", tags=["Masked Multi-Server Streaming"])

ALLOWED_EMBED_HOSTS = (
    "https://vidlink.pro/",
    "https://player.videasy.net/",
    "https://vidsrc.su/",
    "https://vidsrc.pro/",
    "https://vidsrcme.ru/",
    "https://vidsrc.icu/",
    "https://vidsrc-embed.ru/",
    "https://vidsrc.net/",
    "https://vidsrc.xyz/",
)


@router.get(
    "/resolve/{tmdb_id}",
    response_model=StreamResolveResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def resolve_drama_episode_streams(
    request: Request,
    tmdb_id: int = Path(..., ge=1),
    season: int = Query(1, ge=1, le=50),
    episode: int = Query(1, ge=1, le=500),
    sub_lang: str = Query("en", min_length=2, max_length=5),
    refresh: bool = Query(False),
) -> StreamResolveResponse:
    clean_lang = sub_lang.lower().strip()[:2] or "en"
    cache_key = f"masked_resolve_1080p:{tmdb_id}:s{season}:e{episode}:l{clean_lang}"
    if not refresh:
        cached = get_stream_cache(cache_key)
        if cached is not None:
            return cached

    http_client = request.app.state.http_client

    drama_title = f"Drama #{tmdb_id}"
    origin_country = "KR"
    try:
        drama_res = await build_merged_drama_detail(http_client, tmdb_id, season_number=season)
        drama_title = drama_res.title
        origin_country = drama_res.origin_country
    except Exception:
        pass

    imdb_id, audio_langs, servers, subtitles = await resolve_masked_streams_and_subs(
        http_client=http_client,
        tmdb_id=tmdb_id,
        title=drama_title,
        origin_country=origin_country,
        season=season,
        episode=episode,
        sub_lang=clean_lang,
    )

    payload = StreamResolveResponse(
        tmdb_id=tmdb_id,
        imdb_id=imdb_id,
        title=drama_title,
        origin_country=origin_country,
        season=season,
        episode=episode,
        default_sub_lang=clean_lang,
        available_audio_languages=audio_langs,
        subtitle_language_options=DEFAULT_SUBTITLE_OPTIONS,
        servers=servers,
        subtitles=subtitles,
    )

    if any(s.working for s in servers):
        set_stream_cache(cache_key, payload)
    return payload


@router.get("/embed/{token}")
async def redirect_opaque_embed(token: str):
    settings = get_settings()
    data = tokenizer.decrypt_token(token, expected_kind="embed", ttl=settings.STREAM_TOKEN_TTL)
    target_url: str = data.get("u") or ""
    if not target_url.startswith(ALLOWED_EMBED_HOSTS):
        raise HTTPException(status_code=403, detail="Disallowed embed host")

    return RedirectResponse(
        url=target_url,
        status_code=307,
        headers={
            "Cache-Control": "no-store",
            "Referrer-Policy": "origin",
            "Permissions-Policy": "fullscreen=*, autoplay=*, picture-in-picture=*, encrypted-media=*",
        },
    )


@router.get("/sub/{token}")
async def proxy_opaque_webvtt_subtitle(token: str, request: Request) -> Response:
    settings = get_settings()
    data = tokenizer.decrypt_token(token, expected_kind="sub", ttl=settings.STREAM_TOKEN_TTL)
    raw_ref: str = data.get("u") or ""
    if not raw_ref.startswith("osvip:"):
        raise HTTPException(status_code=400, detail="Unsupported subtitle token")

    file_id = int(raw_ref.split(":", 1)[1])
    vtt_text = await download_vip_subtitle_as_webvtt(request.app.state.http_client, file_id)
    return Response(
        content=vtt_text.encode("utf-8"),
        media_type="text/vtt; charset=utf-8",
        headers={
            "Cache-Control": "public, max-age=3600",
            "Content-Disposition": f'inline; filename="hiondrama-{file_id}.vtt"',
        },
    )