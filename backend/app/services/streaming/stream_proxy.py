import asyncio
import json
import re
import urllib.parse
from typing import Any, Dict, List, Optional, Set

import httpx

from app.core.cache import (
    get_playlist_segments,
    get_segment_cache,
    get_subtitle_cache,
    set_playlist_segments,
    set_segment_cache,
    set_subtitle_cache,
)
from app.core.security import tokenizer
from app.services.streaming.kisskh_provider import decrypt_kisskh_subtitle_payload
from app.services.streaming.moviebox_provider import download_opensubtitles_vip_srt

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

_IN_FLIGHT_PREFETCH: Set[str] = set()


def strip_fake_ts_header(data: bytes) -> bytes:
    n = len(data)
    if n < 564:
        return data
    if data[0] == 0x47 and data[188] == 0x47 and data[376] == 0x47:
        return data
    if b"ftyp" in data[:32] or b"moof" in data[:32] or b"styp" in data[:32]:
        return data
    limit = min(4096, n - 376)
    for i in range(1, limit):
        if data[i] == 0x47 and data[i + 188] == 0x47 and data[i + 376] == 0x47:
            return data[i:]
    return data


def normalize_to_webvtt(raw_text: str) -> str:
    cleaned = raw_text.lstrip("\ufeff").strip()
    if not cleaned or cleaned.startswith(("<!DOCTYPE", "<html")):
        return "WEBVTT\n\n"
    if cleaned.startswith("WEBVTT"):
        return cleaned + "\n"
    vtt_body = re.sub(r"(\d{2}:\d{2}:\d{2}),(\d{3})", r"\1.\2", cleaned)
    return f"WEBVTT\n\n{vtt_body}\n"


def make_manifest_route(url: str, referer: str) -> str:
    tok = tokenizer.encrypt_url(url, kind="manifest", extra={"r": referer})
    return f"/api/stream/manifest/{tok}"


def make_chunk_route(url: str, referer: str) -> str:
    tok = tokenizer.encrypt_url(url, kind="chunk", extra={"r": referer})
    return f"/api/stream/chunk/{tok}"


def make_dash_dir_route(base_dir_url: str, referer: str) -> str:
    tok = tokenizer.encrypt_url(base_dir_url, kind="dash_dir", extra={"r": referer})
    return f"/api/stream/dash/{tok}/"


def make_subtitle_route(url: str, referer: str, provider_id: str) -> str:
    tok = tokenizer.encrypt_url(url, kind="sub", extra={"r": referer, "p": provider_id})
    return f"/api/stream/sub/{tok}"


async def fetch_upstream_bytes(
    http_client: httpx.AsyncClient,
    url: str,
    referer: str,
    range_header: Optional[str] = None,
) -> tuple[int, str, Optional[str], bytes]:
    headers: Dict[str, str] = {"User-Agent": DEFAULT_UA, "Accept": "*/*"}
    if referer:
        headers["Referer"] = referer
    if range_header:
        headers["Range"] = range_header

    try:
        resp = await http_client.get(url, headers=headers, timeout=12.0)
        return (
            resp.status_code,
            resp.headers.get("content-type", "application/octet-stream"),
            resp.headers.get("content-range"),
            resp.content,
        )
    except Exception:
        return 502, "text/plain", None, b""


async def _prefetch_segment_into_ram(http_client: httpx.AsyncClient, seg_url: str, referer: str) -> None:
    if get_segment_cache(seg_url) is not None or seg_url in _IN_FLIGHT_PREFETCH:
        return
    _IN_FLIGHT_PREFETCH.add(seg_url)
    try:
        status, ctype, _, body = await fetch_upstream_bytes(http_client, seg_url, referer)
        if status == 200 and body and len(body) <= 12_000_000:
            clean_body = strip_fake_ts_header(body)
            if len(clean_body) > 188 and clean_body[0] == 0x47 and clean_body[188] == 0x47:
                ctype = "video/mp2t"
            set_segment_cache(seg_url, (ctype, clean_body))
    except Exception:
        pass
    finally:
        _IN_FLIGHT_PREFETCH.discard(seg_url)


def schedule_lookahead_prefetch(
    http_client: httpx.AsyncClient,
    playlist_url: str,
    current_seg_url: Optional[str],
    referer: str,
    count: int = 3,
) -> None:
    segments = get_playlist_segments(playlist_url)
    if not segments:
        return
    if current_seg_url is None:
        targets = segments[:count]
    else:
        try:
            idx = segments.index(current_seg_url)
            targets = segments[idx + 1 : idx + 1 + count]
        except ValueError:
            return
    for t_url in targets:
        if get_segment_cache(t_url) is None and t_url not in _IN_FLIGHT_PREFETCH:
            asyncio.create_task(_prefetch_segment_into_ram(http_client, t_url, referer))


def rewrite_hls_manifest(manifest_text: str, manifest_url: str, referer: str) -> tuple[str, List[str]]:
    out_lines: List[str] = []
    media_segments: List[str] = []
    expect_variant_stream = False

    for line in manifest_text.splitlines():
        stripped = line.strip()
        if not stripped:
            out_lines.append(line)
            continue
        if stripped.startswith("#EXT-X-STREAM-INF"):
            expect_variant_stream = True
            out_lines.append(line)
            continue
        if stripped.startswith("#"):
            if 'URI="' in line:
                is_media_playlist_tag = stripped.startswith("#EXT-X-MEDIA")

                def _replace_uri(match: re.Match) -> str:
                    raw_u = match.group(1)
                    abs_u = urllib.parse.urljoin(manifest_url, raw_u)
                    if is_media_playlist_tag or ".m3u8" in abs_u.lower():
                        proxied = make_manifest_route(abs_u, referer)
                    else:
                        tok = tokenizer.encrypt_url(abs_u, kind="chunk", extra={"r": referer, "pl": manifest_url})
                        proxied = f"/api/stream/chunk/{tok}"
                    return f'URI="{proxied}"'

                out_lines.append(re.sub(r'URI="([^"]+)"', _replace_uri, line))
            else:
                out_lines.append(line)
            continue

        abs_target = urllib.parse.urljoin(manifest_url, stripped)
        if expect_variant_stream or ".m3u8" in abs_target.lower():
            out_lines.append(make_manifest_route(abs_target, referer))
            expect_variant_stream = False
        else:
            media_segments.append(abs_target)
            tok = tokenizer.encrypt_url(abs_target, kind="chunk", extra={"r": referer, "pl": manifest_url})
            out_lines.append(f"/api/stream/chunk/{tok}")

    return "\n".join(out_lines), media_segments


def rewrite_dash_mpd(mpd_text: str, mpd_url: str, referer: str) -> str:
    base_dir = urllib.parse.urljoin(mpd_url, ".")
    opaque_base = make_dash_dir_route(base_dir, referer)
    if "<BaseURL>" in mpd_text:
        return re.sub(r"<BaseURL>https?://[^<]+</BaseURL>", f"<BaseURL>{opaque_base}</BaseURL>", mpd_text)
    return re.sub(r"(<MPD\b[^>]*>)", rf"\1\n  <BaseURL>{opaque_base}</BaseURL>", mpd_text, count=1)


async def fetch_and_decrypt_subtitle(
    http_client: httpx.AsyncClient,
    raw_url: str,
    referer: str,
    provider_id: str,
) -> str:
    cached = get_subtitle_cache(raw_url)
    if cached is not None:
        return cached

    if raw_url.startswith("opensubtitles_fid:"):
        fid = raw_url.split(":", 1)[1]
        raw_text = await download_opensubtitles_vip_srt(http_client, fid)
    else:
        status, _, _, body = await fetch_upstream_bytes(http_client, raw_url, referer)
        if status in (200, 206):
            raw_text = body.decode("utf-8-sig", errors="replace")
        else:
            raw_text = ""

    if provider_id == "kisskh":
        raw_text = decrypt_kisskh_subtitle_payload(raw_text)

    vtt_text = normalize_to_webvtt(raw_text)
    if len(vtt_text) > 25:
        set_subtitle_cache(raw_url, vtt_text)
    return vtt_text


async def fetch_warm_multi_provider_hints(
    http_client: httpx.AsyncClient,
    tmdb_id: int,
    season: int,
    episode: int,
) -> Dict[str, Any]:
    hints: Dict[str, Any] = {"audio_groups": [], "subtitles": []}
    url = f"https://dramahq.tv/api/v1/extract/warm/tv/{tmdb_id}/{season}/{episode}"
    try:
        resp = await http_client.get(
            url,
            headers={"Referer": "https://dramahq.tv/", "Accept": "application/json"},
            timeout=3.5,
        )
        if resp.status_code == 200 and resp.text.lstrip().startswith("{"):
            payload = (json.loads(resp.text).get("payload")) or {}
            hints["audio_groups"] = payload.get("audioLanguageGroups") or []
            hints["subtitles"] = payload.get("subtitleTracks") or []
    except Exception:
        pass
    return hints