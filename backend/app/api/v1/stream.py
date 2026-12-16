import asyncio
import os
import urllib.parse
from typing import Any, Dict, Iterator, List, Optional

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Path, Query, Request
from fastapi.responses import Response, StreamingResponse

from app.core.cache import (
    get_segment_cache,
    get_stream_cache,
    set_playlist_segments,
    set_segment_cache,
    set_stream_cache,
)
from app.core.config import get_settings
from app.core.security import tokenizer, verify_internal_secret
from app.schemas.stream import (
    AudioLanguageGroup,
    AvailableAudioLanguage,
    StreamQuality,
    StreamResolveResponse,
    StreamServer,
    SubtitleTrackOut,
)
from app.services.metadata.catalog_aggregator import build_merged_drama_detail
from app.services.streaming.kisskh_provider import build_kisskh_server_from_dramahq
from app.services.streaming.moviebox_provider import (
    build_moviebox_server_from_dramahq,
    resolve_moviebox_direct_fallback,
)
from app.services.streaming.stream_proxy import (
    fetch_and_decrypt_subtitle,
    fetch_dramahq_extraction,
    fetch_upstream_bytes,
    make_chunk_route,
    make_manifest_route,
    make_subtitle_route,
    rewrite_dash_mpd,
    rewrite_hls_manifest,
    schedule_lookahead_prefetch,
    strip_fake_ts_header,
)

router = APIRouter(prefix="/api/v1/stream", tags=["Streaming & Subtitles"])

IS_VERCEL = bool(os.getenv("VERCEL"))

ORIGIN_TO_LANG = {
    "KR": ("ko", "Korean"),
    "CN": ("zh", "Chinese"),
    "TH": ("th", "Thai"),
    "JP": ("ja", "Japanese"),
    "TW": ("zh", "Mandarin"),
    "HK": ("yue", "Cantonese"),
}


def _iter_chunks(data: bytes, chunk_size: int = 65536) -> Iterator[bytes]:
    for i in range(0, len(data), chunk_size):
        yield data[i : i + chunk_size]


def _abs_dramahq_url(raw_url: str) -> str:
    u = (raw_url or "").strip()
    if not u:
        return ""
    return f"https://dramahq.tv{u}" if u.startswith("/") else u


def _wrap_provider_to_schema(raw_prov: Dict[str, Any]) -> StreamServer:
    fmt = raw_prov["format"]
    raw_manifest = raw_prov.get("raw_manifest_url")
    referer = raw_prov.get("referer") or "NONE"

    opaque_manifest: Optional[str] = None
    if raw_manifest:
        opaque_manifest = (
            make_manifest_route(raw_manifest, referer)
            if fmt in ("hls", "dash")
            else make_chunk_route(raw_manifest, referer)
        )

    qualities_out: List[StreamQuality] = []
    for q in raw_prov.get("qualities") or []:
        q_raw = q.get("raw_url")
        if not q_raw:
            continue
        q_fmt = q.get("format") or fmt
        q_ref = q.get("referer") or referer
        q_opaque = (
            make_manifest_route(q_raw, q_ref)
            if q_fmt in ("hls", "dash")
            else make_chunk_route(q_raw, q_ref)
        )
        qualities_out.append(
            StreamQuality(
                quality=str(q.get("quality") or "HD"),
                height=q.get("height"),
                bandwidth=q.get("bandwidth"),
                manifest_url=q_opaque,
            )
        )

    return StreamServer(
        provider_id=raw_prov["provider_id"],
        server_name=raw_prov["server_name"],
        kind="native",
        format=fmt if fmt in ("hls", "dash", "mp4") else "hls",
        working=bool(raw_prov.get("working", False)),
        supports_audio_switch=bool(raw_prov.get("working", False)),
        status_message=raw_prov.get("status_message") or "",
        manifest_url=opaque_manifest,
        qualities=qualities_out,
    )


def _build_tokenized_response_from_dramahq_payload(
    tmdb_id: int,
    season: int,
    episode: int,
    raw_payload: Dict[str, Any],
) -> StreamResolveResponse:
    payload = raw_payload.get("payload") if isinstance(raw_payload.get("payload"), dict) else raw_payload
    raw_groups = payload.get("audioLanguageGroups") or []
    raw_subs = payload.get("subtitleTracks") or []
    drama_title = str(payload.get("title") or payload.get("name") or f"Drama #{tmdb_id}")

    audio_groups_out: List[AudioLanguageGroup] = []
    available_langs_out: List[AvailableAudioLanguage] = []
    primary_kk: Optional[StreamServer] = None
    primary_mb: Optional[StreamServer] = None

    for g_idx, grp in enumerate(raw_groups):
        g_code = str(grp.get("languageCode") or "ko").lower()
        g_label = str(grp.get("label") or grp.get("language") or "Original")
        is_orig = bool(grp.get("isOriginal", g_idx == 0))
        grp_servers: List[StreamServer] = []

        for srv in grp.get("servers") or []:
            pid = str(srv.get("providerId") or "").lower()
            if pid not in ("kisskh", "moviebox"):
                continue

            direct_cdn = _abs_dramahq_url(srv.get("directCdnUrl") or "")
            dhq_stream = _abs_dramahq_url(srv.get("streamUrl") or "")
            fmt = str(srv.get("format") or ("hls" if pid == "kisskh" else "dash")).lower()
            if fmt not in ("hls", "dash", "mp4"):
                fmt = "hls" if pid == "kisskh" else "dash"

            if pid == "kisskh":
                chosen_raw = direct_cdn or dhq_stream
                chosen_ref = "NONE" if direct_cdn else "https://dramahq.tv/"
            else:
                chosen_raw = dhq_stream or direct_cdn
                chosen_ref = "https://dramahq.tv/" if dhq_stream else "NONE"

            if not chosen_raw:
                continue

            quals: List[Dict[str, Any]] = []
            for q in srv.get("qualities") or []:
                q_u = _abs_dramahq_url(q.get("url") or "")
                if not q_u:
                    continue
                q_fmt = "mp4" if ".mp4" in q_u.lower() else ("hls" if ".m3u8" in q_u.lower() else fmt)
                quals.append({
                    "quality": q.get("quality") or f"{q.get('height', '')}p",
                    "height": q.get("height"),
                    "bandwidth": q.get("bandwidth"),
                    "raw_url": q_u,
                    "referer": "https://dramahq.tv/" if "dramahq.tv" in q_u else "NONE",
                    "format": q_fmt,
                })

            wrapped = _wrap_provider_to_schema({
                "provider_id": pid,
                "server_name": "KissKH" if pid == "kisskh" else "MovieBox",
                "format": fmt,
                "working": True,
                "status_message": f"Verified online ({'KissKH' if pid == 'kisskh' else 'MovieBox'} · {fmt.upper()})",
                "raw_manifest_url": chosen_raw,
                "referer": chosen_ref,
                "qualities": quals,
            })

            grp_servers.append(wrapped)
            if pid == "kisskh" and primary_kk is None:
                primary_kk = wrapped
            elif pid == "moviebox" and primary_mb is None:
                primary_mb = wrapped

        if grp_servers:
            audio_groups_out.append(
                AudioLanguageGroup(
                    language_code=g_code,
                    label=g_label,
                    is_original=is_orig,
                    servers=grp_servers,
                )
            )
            available_langs_out.append(
                AvailableAudioLanguage(
                    language_code=g_code,
                    label=g_label,
                    is_original=is_orig,
                )
            )

    if primary_kk is None:
        primary_kk = StreamServer(
            provider_id="kisskh",
            server_name="KissKH",
            kind="native",
            format="hls",
            working=False,
            supports_audio_switch=False,
            status_message="Not listed for this episode on KissKH",
            qualities=[],
        )

    if primary_mb is None:
        primary_mb = StreamServer(
            provider_id="moviebox",
            server_name="MovieBox",
            kind="native",
            format="dash",
            working=False,
            supports_audio_switch=False,
            status_message="Not listed for this episode on MovieBox",
            qualities=[],
        )

    vidsrc_server = StreamServer(
        provider_id="vidsrc",
        server_name="VidSrc Fallback",
        kind="embed",
        format="iframe",
        working=True,
        supports_audio_switch=False,
        status_message="Embedded backup server ready",
        embed_url=f"https://vidsrc.cc/v2/embed/tv/{tmdb_id}/{season}/{episode}",
        qualities=[],
    )

    subtitles_out: List[SubtitleTrackOut] = []
    seen_sub_urls: set[str] = set()
    default_assigned = False

    for idx, ws in enumerate(raw_subs):
        raw_u = _abs_dramahq_url(ws.get("url") or ws.get("src") or "")
        if not raw_u or raw_u in seen_sub_urls:
            continue
        seen_sub_urls.add(raw_u)

        src_tag = str(ws.get("source") or "kisskh").lower()
        prov = "moviebox" if src_tag == "moviebox" else "kisskh"
        lcode = str(ws.get("language") or "en").lower()
        is_def = False
        if not default_assigned and lcode.startswith("en"):
            is_def = True
            default_assigned = True

        subtitles_out.append(
            SubtitleTrackOut(
                id=str(ws.get("id") or f"sub-{idx}"),
                label=str(ws.get("label") or f"{lcode.upper()} ({prov.title()})"),
                language_code=lcode,
                provider_id=prov,
                matches_provider=prov,
                default=is_def,
                url=make_subtitle_route(raw_u, "https://dramahq.tv/", prov),
            )
        )

    return StreamResolveResponse(
        tmdb_id=tmdb_id,
        title=drama_title,
        season=season,
        episode=episode,
        available_audio_languages=available_langs_out,
        audio_groups=audio_groups_out,
        servers=[primary_kk, primary_mb, vidsrc_server],
        subtitles=subtitles_out,
    )


@router.post(
    "/tokenize",
    response_model=StreamResolveResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def tokenize_browser_extracted_streams(
    body: Dict[str, Any] = Body(...),
) -> StreamResolveResponse:
    tmdb_id = int(body.get("tmdb_id") or 0)
    season = int(body.get("season") or 1)
    episode = int(body.get("episode") or 1)
    raw_payload = body.get("payload") or {}
    if tmdb_id <= 0 or not isinstance(raw_payload, dict):
        raise HTTPException(status_code=400, detail="Invalid extraction payload")

    resp = _build_tokenized_response_from_dramahq_payload(tmdb_id, season, episode, raw_payload)
    if not IS_VERCEL and any(s.kind == "native" and s.working for s in resp.servers):
        set_stream_cache(f"resolve:{tmdb_id}:s{season}:e{episode}", resp)
    return resp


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
    refresh: bool = Query(False),
) -> StreamResolveResponse:
    cache_key = f"resolve:{tmdb_id}:s{season}:e{episode}"
    if not refresh and not IS_VERCEL:
        cached = get_stream_cache(cache_key)
        if cached is not None:
            return cached

    http_client: httpx.AsyncClient = request.app.state.http_client

    drama_title = f"Drama #{tmdb_id}"
    drama_year = ""
    origin_country = "KR"
    search_queries: List[str] = []

    drama_res, dhq_data = await asyncio.gather(
        build_merged_drama_detail(http_client, tmdb_id, season_number=season),
        fetch_dramahq_extraction(tmdb_id, season, episode),
        return_exceptions=True,
    )

    if not isinstance(drama_res, Exception):
        drama_title = drama_res.title
        drama_year = drama_res.year
        origin_country = drama_res.origin_country
        search_queries.append(drama_res.title)
        if drama_res.original_title:
            search_queries.append(drama_res.original_title)
        search_queries.extend(drama_res.aliases)

    if isinstance(dhq_data, Exception) or not isinstance(dhq_data, dict):
        dhq_data = {"ok": False, "audio_groups": [], "subtitles": [], "error": "Extraction exception"}

    default_code, default_label = ORIGIN_TO_LANG.get(origin_country, ("und", "Original"))
    diag_err = dhq_data.get("error") or "Stream standby"

    raw_groups = dhq_data.get("audio_groups") or []
    raw_subs = list(dhq_data.get("subtitles") or [])

    audio_groups_out: List[AudioLanguageGroup] = []
    available_langs_out: List[AvailableAudioLanguage] = []
    primary_kk_server: Optional[StreamServer] = None
    primary_mb_server: Optional[StreamServer] = None

    for g_idx, grp in enumerate(raw_groups):
        g_code = (grp.get("languageCode") or default_code).lower()
        g_label = grp.get("label") or grp.get("language") or default_label
        is_orig = bool(grp.get("isOriginal", g_idx == 0))

        build_tasks = []
        for srv in grp.get("servers") or []:
            pid = (srv.get("providerId") or "").lower()
            if pid == "kisskh":
                build_tasks.append(build_kisskh_server_from_dramahq(srv, g_code, g_label, diag_err))
            elif pid == "moviebox":
                build_tasks.append(build_moviebox_server_from_dramahq(srv, g_code, g_label, diag_err))

        built_raw_servers = await asyncio.gather(*build_tasks) if build_tasks else []
        group_servers: List[StreamServer] = []

        for raw_srv in built_raw_servers:
            wrapped = _wrap_provider_to_schema(raw_srv)
            if wrapped.provider_id == "kisskh" and (primary_kk_server is None or wrapped.working):
                primary_kk_server = wrapped
            if wrapped.provider_id == "moviebox" and (primary_mb_server is None or wrapped.working):
                primary_mb_server = wrapped
            if wrapped.working:
                group_servers.append(wrapped)

        if group_servers:
            audio_groups_out.append(
                AudioLanguageGroup(
                    language_code=g_code,
                    label=g_label,
                    is_original=is_orig,
                    servers=group_servers,
                )
            )
            available_langs_out.append(
                AvailableAudioLanguage(
                    language_code=g_code,
                    label=g_label,
                    is_original=is_orig,
                )
            )

    if primary_mb_server is None or not primary_mb_server.working:
        mb_fb = await resolve_moviebox_direct_fallback(
            drama_title, search_queries, drama_year, season, episode, diag_err
        )
        wrapped_fb = _wrap_provider_to_schema(mb_fb)
        if wrapped_fb.working or primary_mb_server is None:
            primary_mb_server = wrapped_fb
        for s in mb_fb.get("subtitles") or []:
            raw_subs.append({
                "id": s["id"],
                "label": s["label"],
                "language": s["language_code"],
                "source": "moviebox",
                "url": s["raw_url"],
            })

    if primary_kk_server is None:
        primary_kk_server = StreamServer(
            provider_id="kisskh",
            server_name="KissKH",
            kind="native",
            format="hls",
            working=False,
            supports_audio_switch=False,
            status_message=diag_err,
            qualities=[],
        )

    vidsrc_url = f"https://vidsrc.cc/v2/embed/tv/{tmdb_id}/{season}/{episode}"
    vidsrc_server = StreamServer(
        provider_id="vidsrc",
        server_name="VidSrc Fallback",
        kind="embed",
        format="iframe",
        working=True,
        supports_audio_switch=False,
        status_message="Embedded backup server ready",
        embed_url=vidsrc_url,
        qualities=[],
    )

    all_servers: List[StreamServer] = [primary_kk_server, primary_mb_server, vidsrc_server]

    subtitles_out: List[SubtitleTrackOut] = []
    seen_sub_urls: set[str] = set()
    default_assigned = False

    for idx, ws in enumerate(raw_subs):
        raw_u = (ws.get("url") or ws.get("src") or "").strip()
        if not raw_u:
            continue
        full_sub = f"https://dramahq.tv{raw_u}" if raw_u.startswith("/") else raw_u
        if full_sub in seen_sub_urls:
            continue
        seen_sub_urls.add(full_sub)

        src_tag = (ws.get("source") or "kisskh").lower()
        prov = "moviebox" if src_tag == "moviebox" else "kisskh"
        lcode = (ws.get("language") or "en").lower()
        is_def = False
        if not default_assigned and lcode.startswith("en"):
            is_def = True
            default_assigned = True

        subtitles_out.append(
            SubtitleTrackOut(
                id=str(ws.get("id") or f"sub-{idx}"),
                label=str(ws.get("label") or f"{lcode.upper()} ({prov.title()})"),
                language_code=lcode,
                provider_id=prov,
                matches_provider=prov,
                default=is_def,
                url=make_subtitle_route(full_sub, "https://dramahq.tv/", prov),
            )
        )

    response_payload = StreamResolveResponse(
        tmdb_id=tmdb_id,
        title=drama_title,
        season=season,
        episode=episode,
        available_audio_languages=available_langs_out,
        audio_groups=audio_groups_out,
        servers=all_servers,
        subtitles=subtitles_out,
    )
    if not IS_VERCEL and (primary_kk_server.working or primary_mb_server.working):
        set_stream_cache(cache_key, response_payload)
    return response_payload


@router.get("/manifest/{token}")
async def proxy_opaque_manifest(token: str, request: Request) -> Response:
    settings = get_settings()
    data = tokenizer.decrypt_token(token, expected_kind="manifest", ttl=settings.STREAM_TOKEN_TTL)
    target_url: str = data["u"]
    referer: str = data.get("r") or "NONE"

    http_client: httpx.AsyncClient = request.app.state.http_client
    status_code, ctype, _, body = await fetch_upstream_bytes(http_client, target_url, referer)
    if status_code not in (200, 206) or not body:
        raise HTTPException(status_code=502, detail="Upstream manifest unavailable")

    sample = body[:1024].lstrip()
    if sample.startswith(b"#EXTM3U") or ".m3u8" in target_url.lower() or "mpegurl" in ctype.lower():
        text = body.decode("utf-8", errors="replace")
        rewritten, media_segments = rewrite_hls_manifest(text, target_url, referer)
        if media_segments and not IS_VERCEL:
            set_playlist_segments(target_url, media_segments)
            schedule_lookahead_prefetch(http_client, target_url, None, referer, count=3)
        return Response(
            content=rewritten,
            media_type="application/vnd.apple.mpegurl",
            headers={"Cache-Control": "no-store"},
        )

    if b"<MPD" in sample or ".mpd" in target_url.lower() or "dash+xml" in ctype.lower():
        text = body.decode("utf-8", errors="replace")
        rewritten_mpd = rewrite_dash_mpd(text, target_url, referer)
        return Response(
            content=rewritten_mpd,
            media_type="application/dash+xml",
            headers={"Cache-Control": "no-store"},
        )

    raise HTTPException(status_code=502, detail="Unrecognized manifest payload")


@router.get("/chunk/{token}")
async def proxy_opaque_chunk(token: str, request: Request) -> StreamingResponse:
    settings = get_settings()
    data = tokenizer.decrypt_token(token, expected_kind="chunk", ttl=settings.STREAM_TOKEN_TTL)
    target_url: str = data["u"]
    referer: str = data.get("r") or "NONE"
    playlist_url: Optional[str] = data.get("pl")
    range_hdr = request.headers.get("range")

    http_client: httpx.AsyncClient = request.app.state.http_client
    if not range_hdr and not IS_VERCEL:
        cached_seg = get_segment_cache(target_url)
        if cached_seg is not None:
            ctype, clean_bytes = cached_seg
            if playlist_url:
                schedule_lookahead_prefetch(http_client, playlist_url, target_url, referer, count=3)
            return StreamingResponse(
                _iter_chunks(clean_bytes),
                media_type=ctype,
                headers={"Cache-Control": "public, max-age=600"},
            )

    status_code, ctype, crange, body = await fetch_upstream_bytes(http_client, target_url, referer, range_header=range_hdr)
    if status_code not in (200, 206):
        raise HTTPException(status_code=status_code, detail="Upstream segment error")

    clean_bytes = strip_fake_ts_header(body)
    if len(clean_bytes) > 188 and clean_bytes[0] == 0x47 and clean_bytes[188] == 0x47:
        ctype = "video/mp2t"

    if not range_hdr and not IS_VERCEL and status_code == 200 and len(clean_bytes) <= 12_000_000:
        set_segment_cache(target_url, (ctype, clean_bytes))
        if playlist_url:
            schedule_lookahead_prefetch(http_client, playlist_url, target_url, referer, count=3)

    headers = {"Cache-Control": "public, max-age=600", "Accept-Ranges": "bytes"}
    if crange:
        headers["Content-Range"] = crange
    return StreamingResponse(
        _iter_chunks(clean_bytes),
        status_code=status_code,
        media_type=ctype,
        headers=headers,
    )


@router.get("/dash/{token}/{subpath:path}")
async def proxy_opaque_dash_segment(token: str, subpath: str, request: Request) -> StreamingResponse:
    settings = get_settings()
    data = tokenizer.decrypt_token(token, expected_kind="dash_dir", ttl=settings.STREAM_TOKEN_TTL)
    base_dir_url: str = data["u"]
    referer: str = data.get("r") or "NONE"
    target_url = urllib.parse.urljoin(base_dir_url, subpath)
    range_hdr = request.headers.get("range")

    if not range_hdr and not IS_VERCEL:
        cached_seg = get_segment_cache(target_url)
        if cached_seg is not None:
            ctype, seg_bytes = cached_seg
            return StreamingResponse(
                _iter_chunks(seg_bytes),
                media_type=ctype,
                headers={"Cache-Control": "public, max-age=600"},
            )

    http_client: httpx.AsyncClient = request.app.state.http_client
    status_code, ctype, crange, body = await fetch_upstream_bytes(http_client, target_url, referer, range_header=range_hdr)
    if status_code not in (200, 206):
        raise HTTPException(status_code=status_code, detail="Upstream DASH segment error")

    if not range_hdr and not IS_VERCEL and status_code == 200 and len(body) <= 12_000_000:
        set_segment_cache(target_url, (ctype, body))

    headers = {"Cache-Control": "public, max-age=600", "Accept-Ranges": "bytes"}
    if crange:
        headers["Content-Range"] = crange
    return StreamingResponse(
        _iter_chunks(body),
        status_code=status_code,
        media_type=ctype,
        headers=headers,
    )


@router.get("/sub/{token}")
async def proxy_opaque_subtitle(token: str, request: Request) -> Response:
    settings = get_settings()
    data = tokenizer.decrypt_token(token, expected_kind="sub", ttl=settings.STREAM_TOKEN_TTL)
    raw_url: str = data["u"]
    referer: str = data.get("r") or "https://dramahq.tv/"
    provider_id: str = data.get("p") or "kisskh"

    vtt_text = await fetch_and_decrypt_subtitle(
        request.app.state.http_client,
        raw_url=raw_url,
        referer=referer,
        provider_id=provider_id,
    )
    return Response(
        content=vtt_text.encode("utf-8"),
        media_type="text/vtt; charset=utf-8",
        headers={"Cache-Control": "public, max-age=3600"},
    )