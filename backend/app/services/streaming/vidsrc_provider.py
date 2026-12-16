import asyncio
import json
import re
from typing import Any, Dict, List, Optional

import httpx

from app.core.cache import get_subtitle_cache, set_subtitle_cache
from app.core.config import get_settings
from app.core.security import tokenizer
from app.schemas.stream import (
    AvailableAudioLanguage,
    StreamServer,
    SubtitleLanguageOption,
    SubtitleTrackOut,
)
from app.services.metadata.tmdb_service import tmdb_get

BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
)

ORIGIN_LANG_MAP = {
    "KR": ("ko", "Korean"),
    "CN": ("zh", "Mandarin Chinese"),
    "TH": ("th", "Thai"),
    "JP": ("ja", "Japanese"),
    "TW": ("zh", "Mandarin"),
    "HK": ("yue", "Cantonese"),
}

SUBTITLE_LANG_LABELS = {
    "en": "English",
    "hi": "Hindi",
    "id": "Indonesian",
    "es": "Spanish",
    "ar": "Arabic",
    "ko": "Korean",
    "zh": "Chinese",
}

DEFAULT_SUBTITLE_OPTIONS = [
    SubtitleLanguageOption(language_code="en", label="English"),
    SubtitleLanguageOption(language_code="hi", label="Hindi"),
    SubtitleLanguageOption(language_code="id", label="Indonesian"),
    SubtitleLanguageOption(language_code="es", label="Spanish"),
    SubtitleLanguageOption(language_code="ar", label="Arabic"),
]


def make_opaque_embed_route(raw_embed_url: str) -> str:
    tok = tokenizer.encrypt_url(raw_embed_url, kind="embed")
    return f"/api/stream/embed/{tok}"


def make_opaque_sub_route(file_id: int, lang_code: str) -> str:
    tok = tokenizer.encrypt_url(f"osvip:{file_id}", kind="sub", extra={"l": lang_code})
    return f"/api/stream/sub/{tok}"


def normalize_srt_to_webvtt(raw_text: str) -> str:
    cleaned = raw_text.lstrip("\ufeff").strip()
    if not cleaned or cleaned.startswith(("<!DOCTYPE", "<html")):
        return "WEBVTT\n\n"
    if cleaned.startswith("WEBVTT"):
        return cleaned + "\n"
    vtt_body = re.sub(r"(\d{2}:\d{2}:\d{2}),(\d{3})", r"\1.\2", cleaned)
    return f"WEBVTT\n\n{vtt_body}\n"


async def fetch_tmdb_language_and_external_meta(
    http_client: httpx.AsyncClient,
    tmdb_id: int,
    fallback_origin: str = "KR",
) -> tuple[Optional[str], List[AvailableAudioLanguage]]:
    imdb_id: Optional[str] = None
    audio_langs: List[AvailableAudioLanguage] = []
    seen_codes: set[str] = set()

    orig_code, orig_label = ORIGIN_LANG_MAP.get(fallback_origin, ("ko", "Original Audio"))

    try:
        data = await tmdb_get(
            http_client,
            f"/tv/{tmdb_id}",
            params={"append_to_response": "external_ids"},
        )
        ext = data.get("external_ids") or {}
        cand_imdb = (ext.get("imdb_id") or "").strip()
        if cand_imdb.startswith("tt"):
            imdb_id = cand_imdb

        orig_iso = (data.get("original_language") or orig_code).lower()
        for sp in data.get("spoken_languages") or []:
            code = (sp.get("iso_639_1") or "").lower().strip()
            name = (sp.get("english_name") or sp.get("name") or "").strip()
            if code and name and code not in seen_codes:
                seen_codes.add(code)
                audio_langs.append(
                    AvailableAudioLanguage(
                        language_code=code,
                        label=name,
                        is_original=(code == orig_iso),
                    )
                )

        if not audio_langs:
            audio_langs.append(
                AvailableAudioLanguage(language_code=orig_code, label=orig_label, is_original=True)
            )
    except Exception:
        audio_langs = [
            AvailableAudioLanguage(language_code=orig_code, label=orig_label, is_original=True)
        ]

    audio_langs.sort(key=lambda x: 0 if x.is_original else 1)
    return imdb_id, audio_langs


def build_masked_server_candidates(
    tmdb_id: int,
    imdb_id: Optional[str],
    season: int,
    episode: int,
    sub_lang: str = "en",
) -> List[Dict[str, Any]]:
    tid = str(tmdb_id)
    clean_lang = re.sub(r"[^a-z]", "", (sub_lang or "en").lower())[:2] or "en"

    return [
        {
            "provider_id": "hion-nova",
            "server_name": "HiOn Nova",
            "badge": "1080p FHD · Primary",
            "max_resolution": 1080,
            "supports_audio_switch": True,
            "supports_sub_lang_param": False,
            "raw_url": (
                f"https://vidlink.pro/tv/{tid}/{season}/{episode}"
                f"?primaryColor=f43f5e&secondaryColor=18181b&iconColor=ffffff"
                f"&icons=vid&title=false&poster=true&autoplay=true&nextbutton=true&quality=1080p"
            ),
        },
        {
            "provider_id": "hion-pulse",
            "server_name": "HiOn Pulse",
            "badge": "1080p FHD · Dual-Audio",
            "max_resolution": 1080,
            "supports_audio_switch": True,
            "supports_sub_lang_param": False,
            "raw_url": (
                f"https://player.videasy.net/tv/{tid}/{season}/{episode}"
                f"?color=f43f5e&nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&quality=1080"
            ),
        },
        {
            "provider_id": "hion-zenith",
            "server_name": "HiOn Zenith",
            "badge": "1080p FHD · Multi-Track",
            "max_resolution": 1080,
            "supports_audio_switch": True,
            "supports_sub_lang_param": False,
            "raw_url": f"https://vidsrc.su/embed/tv/{tid}/{season}/{episode}",
        },
        {
            "provider_id": "hion-apex",
            "server_name": "HiOn Apex",
            "badge": "1080p FHD · Crisp",
            "max_resolution": 1080,
            "supports_audio_switch": True,
            "supports_sub_lang_param": False,
            "raw_url": f"https://vidsrc.pro/embed/tv/{tid}/{season}/{episode}",
        },
        {
            "provider_id": "hion-alpha",
            "server_name": "HiOn Alpha",
            "badge": "Data Saver · Auto-CC",
            "max_resolution": 720,
            "supports_audio_switch": False,
            "supports_sub_lang_param": True,
            "raw_url": (
                f"https://vidsrcme.ru/embed/tv?tmdb={tid}&season={season}&episode={episode}"
                f"&autoplay=1&autonext=1&ds_lang={clean_lang}"
            ),
        },
    ]


async def _probe_masked_server(http_client: httpx.AsyncClient, item: Dict[str, Any]) -> StreamServer:
    raw_url = item["raw_url"]
    is_working = False
    status_msg = "Standby — try another HiOn 1080p node"

    try:
        resp = await http_client.get(
            raw_url,
            headers={
                "User-Agent": BROWSER_UA,
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            },
            timeout=3.8,
        )
        if resp.status_code in (200, 301, 302, 307, 308):
            head_lower = resp.text[:450].lower()
            if ("404" in head_lower and "not found" in head_lower) or "media not found" in head_lower:
                is_working = False
                status_msg = "Episode not indexed on this node yet"
            else:
                is_working = True
                res_tag = f"{item['max_resolution']}p Full HD" if item["max_resolution"] >= 1080 else "SD/HD Saver"
                status_msg = f"Verified online · {res_tag} (Use ⚙️ inside player to lock 1080p)"
        elif resp.status_code in (403, 429):
            is_working = True
            status_msg = f"Online · {item['max_resolution']}p Browser stream ready"
        else:
            status_msg = f"Node returned status {resp.status_code}"
    except Exception:
        status_msg = "Node timed out on server check (still selectable)"

    return StreamServer(
        provider_id=item["provider_id"],
        server_name=item["server_name"],
        badge=item["badge"],
        max_resolution=int(item["max_resolution"]),
        kind="embed",
        format="iframe",
        working=is_working,
        supports_audio_switch=bool(item["supports_audio_switch"]),
        supports_sub_lang_param=bool(item["supports_sub_lang_param"]),
        status_message=status_msg,
        embed_url=make_opaque_embed_route(raw_url),
    )


async def fetch_direct_subtitles_for_episode(
    http_client: httpx.AsyncClient,
    title: str,
    imdb_id: Optional[str],
    season: int,
    episode: int,
    preferred_lang: str = "en",
) -> List[SubtitleTrackOut]:
    tracks: List[SubtitleTrackOut] = []
    vip_key = (get_settings().OPENSUBTITLES_VIP_KEY or "").strip()
    if not vip_key:
        return tracks

    clean_q = re.sub(r'[\\/:#*?"<>|&,]', " ", title).strip()
    params: Dict[str, Any] = {
        "languages": "en,hi,id,es,ar",
        "season_number": season,
        "episode_number": episode,
    }
    if imdb_id and imdb_id.startswith("tt"):
        try:
            params["parent_imdb_id"] = int(imdb_id.lstrip("t"))
        except ValueError:
            params["query"] = clean_q
    else:
        params["query"] = clean_q

    try:
        resp = await http_client.get(
            "https://vip-api.opensubtitles.com/api/v1/subtitles",
            params=params,
            headers={
                "Api-Key": vip_key,
                "User-Agent": "player2024",
                "Accept": "application/json",
            },
            timeout=4.2,
        )
        data_items = (resp.json().get("data") or []) if resp.status_code == 200 else []
        if not data_items and "parent_imdb_id" in params and clean_q:
            resp2 = await http_client.get(
                "https://vip-api.opensubtitles.com/api/v1/subtitles",
                params={
                    "query": clean_q,
                    "languages": "en,hi,id,es,ar",
                    "season_number": season,
                    "episode_number": episode,
                },
                headers={
                    "Api-Key": vip_key,
                    "User-Agent": "player2024",
                    "Accept": "application/json",
                },
                timeout=4.0,
            )
            if resp2.status_code == 200:
                data_items = resp2.json().get("data") or []

        seen_lang_counts: Dict[str, int] = {}
        default_assigned = False

        for item in data_items:
            attrs = item.get("attributes") or {}
            files = attrs.get("files") or []
            if not files or not files[0].get("file_id"):
                continue
            fid = int(files[0]["file_id"])
            lcode = (attrs.get("language") or "en").lower()
            count = seen_lang_counts.get(lcode, 0)
            if count >= 2:
                continue
            seen_lang_counts[lcode] = count + 1

            lang_name = SUBTITLE_LANG_LABELS.get(lcode, lcode.upper())
            version_tag = f" #{count + 1}" if count > 0 else ""
            is_def = False
            if not default_assigned and lcode == preferred_lang:
                is_def = True
                default_assigned = True

            tracks.append(
                SubtitleTrackOut(
                    id=f"hion-sub-{lcode}-{fid}",
                    label=f"{lang_name}{version_tag}",
                    language_code=lcode,
                    release=str(attrs.get("release") or "")[:48],
                    default=is_def,
                    url=make_opaque_sub_route(fid, lcode),
                )
            )
    except Exception:
        pass

    return tracks


async def download_vip_subtitle_as_webvtt(http_client: httpx.AsyncClient, file_id: int) -> str:
    cache_key = f"vtt_fid:{file_id}"
    cached = get_subtitle_cache(cache_key)
    if cached is not None:
        return cached

    vip_key = (get_settings().OPENSUBTITLES_VIP_KEY or "").strip()
    if not vip_key:
        return "WEBVTT\n\n"

    try:
        resp = await http_client.post(
            "https://vip-api.opensubtitles.com/api/v1/download",
            headers={
                "Api-Key": vip_key,
                "User-Agent": "player2024",
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            content=json.dumps({"file_id": int(file_id)}),
            timeout=6.0,
        )
        if resp.status_code == 200:
            dl_link = (resp.json() or {}).get("link")
            if dl_link:
                srt_resp = await http_client.get(dl_link, timeout=6.0)
                if srt_resp.status_code == 200:
                    raw_srt = srt_resp.content.decode("utf-8-sig", errors="replace")
                    vtt = normalize_srt_to_webvtt(raw_srt)
                    if len(vtt) > 25:
                        set_subtitle_cache(cache_key, vtt)
                    return vtt
    except Exception:
        pass

    return "WEBVTT\n\n"


async def resolve_masked_streams_and_subs(
    http_client: httpx.AsyncClient,
    tmdb_id: int,
    title: str,
    origin_country: str,
    season: int,
    episode: int,
    sub_lang: str = "en",
) -> tuple[Optional[str], List[AvailableAudioLanguage], List[StreamServer], List[SubtitleTrackOut]]:
    imdb_id, audio_langs = await fetch_tmdb_language_and_external_meta(
        http_client, tmdb_id, fallback_origin=origin_country
    )
    candidates = build_masked_server_candidates(
        tmdb_id=tmdb_id,
        imdb_id=imdb_id,
        season=season,
        episode=episode,
        sub_lang=sub_lang,
    )

    servers_task = asyncio.gather(*[_probe_masked_server(http_client, c) for c in candidates])
    subs_task = fetch_direct_subtitles_for_episode(
        http_client=http_client,
        title=title,
        imdb_id=imdb_id,
        season=season,
        episode=episode,
        preferred_lang=sub_lang,
    )

    servers, subtitles = await asyncio.gather(servers_task, subs_task)
    return imdb_id, audio_langs, list(servers), subtitles