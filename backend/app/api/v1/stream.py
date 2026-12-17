import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from app.core.config import get_settings
from app.schemas.stream import (
    AudioLanguageGroup,
    AvailableAudioLanguage,
    StreamResolveResponse,
    StreamServer,
)

settings = get_settings()
router = APIRouter(prefix="/api/v1/stream", tags=["stream"])


def _build_hion_servers(tmdb_id: int, season: int, episode: int) -> list[StreamServer]:
    return [
        StreamServer(
            provider_id="hion_pulse",
            server_name="HiOn Pulse",
            kind="embed",
            format="iframe",
            working=True,
            supports_audio_switch=True,
            status_message="Ready • frameXTV Multi-Tier",
            embed_url=f"https://framextv.fun/embed/{tmdb_id}/{season}/{episode}?autoplay=1&muted=0",
            qualities=[],
        ),
        StreamServer(
            provider_id="hion_nova",
            server_name="HiOn Nova",
            kind="embed",
            format="iframe",
            working=True,
            supports_audio_switch=True,
            status_message="Ready • VidLink Pro HD",
            embed_url=f"https://vidlink.pro/tv/{tmdb_id}/{season}/{episode}",
            qualities=[],
        ),
        StreamServer(
            provider_id="hion_prime",
            server_name="HiOn Prime",
            kind="embed",
            format="iframe",
            working=True,
            supports_audio_switch=False,
            status_message="Ready • AutoEmbed Primary",
            embed_url=f"https://autoembed.sbs/embed/tv/{tmdb_id}/{season}/{episode}/",
            qualities=[],
        ),
        StreamServer(
            provider_id="hion_core",
            server_name="HiOn Core",
            kind="embed",
            format="iframe",
            working=True,
            supports_audio_switch=False,
            status_message="Ready • 2Embed HD",
            embed_url=f"https://www.2embed.cc/embedtv/{tmdb_id}&s={season}&e={episode}",
            qualities=[],
        ),
        StreamServer(
            provider_id="hion_max",
            server_name="HiOn Max",
            kind="embed",
            format="iframe",
            working=True,
            supports_audio_switch=False,
            status_message="Ready • 2Embed Org",
            embed_url=f"https://2embed.org/embed/series?tmdb={tmdb_id}&s={season}&e={episode}",
            qualities=[],
        ),
    ]


async def _fetch_tmdb_title(client: httpx.AsyncClient, tmdb_id: int) -> str:
    if not getattr(settings, "TMDB_API_KEY", None):
        return f"Show {tmdb_id}"
    base = getattr(settings, "TMDB_BASE_URL", "https://api.themoviedb.org/3").rstrip("/")
    try:
        resp = await client.get(
            f"{base}/tv/{tmdb_id}",
            params={"api_key": settings.TMDB_API_KEY},
            timeout=8.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            return data.get("name") or data.get("original_name") or f"Show {tmdb_id}"
    except httpx.HTTPError:
        pass
    return f"Show {tmdb_id}"


async def _resolve_logic(
    request: Request,
    tmdb_id: int,
    season: int,
    episode: int,
) -> StreamResolveResponse:
    client: httpx.AsyncClient = request.app.state.http_client
    title = await _fetch_tmdb_title(client, tmdb_id)
    servers = _build_hion_servers(tmdb_id, season, episode)
    if not servers:
        raise HTTPException(status_code=404, detail="No servers available")

    default_audio = AvailableAudioLanguage(
        language_code="orig",
        label="Original Audio (Subbed)",
        is_original=True,
    )
    return StreamResolveResponse(
        tmdb_id=tmdb_id,
        title=title,
        season=season,
        episode=episode,
        available_audio_languages=[default_audio],
        audio_groups=[
            AudioLanguageGroup(
                language_code="orig",
                label="Original Audio (Subbed)",
                is_original=True,
                servers=servers,
            )
        ],
        servers=servers,
        subtitles=[],
    )


@router.get("/resolve/{tmdb_id}", response_model=StreamResolveResponse)
async def resolve_stream_path(
    request: Request,
    tmdb_id: int,
    season: int = Query(1, ge=1),
    episode: int = Query(1, ge=1),
    sub_lang: str = Query("en"),
):
    return await _resolve_logic(request, tmdb_id, season, episode)


@router.get("/resolve", response_model=StreamResolveResponse)
async def resolve_stream_query(
    request: Request,
    tmdb_id: int = Query(...),
    season: int = Query(1, ge=1),
    episode: int = Query(1, ge=1),
    sub_lang: str = Query("en"),
):
    return await _resolve_logic(request, tmdb_id, season, episode)