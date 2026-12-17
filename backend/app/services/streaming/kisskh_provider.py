import asyncio
import base64
import json
import re
import struct
import urllib.parse
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional

import httpx
from Crypto.Cipher import AES
from Crypto.Util.Padding import unpad

KISSKH_DOMAINS = [
    "https://kisskh.co",
    "https://kisskh.do",
]

KISSKH_AES_KEYS = [
    (
        b"AmSmZVcH93UQUezi",
        struct.pack(">4I", 1382367819, 1465333859, 1902406224, 1164854838),
    ),
    (
        b"8056483646328763",
        b"6852612370185273",
    ),
]

B64_LINE_RE = re.compile(r"^[A-Za-z0-9+/=]+$")


def decrypt_kisskh_line(line: str) -> str:
    s = line.strip()
    if not s or s.isdigit() or "-->" in s or s.startswith("WEBVTT"):
        return line
    if len(s) % 4 != 0 or not B64_LINE_RE.match(s):
        return line
    try:
        cipher_bytes = base64.b64decode(s)
        if not cipher_bytes or len(cipher_bytes) % 16 != 0:
            return line
        for key, iv in KISSKH_AES_KEYS:
            try:
                cipher = AES.new(key, AES.MODE_CBC, iv)
                plain = unpad(cipher.decrypt(cipher_bytes), AES.block_size).decode("utf-8")
                if plain and all(ord(ch) >= 9 for ch in plain):
                    return plain
            except Exception:
                continue
    except Exception:
        pass
    return line


def decrypt_kisskh_subtitle_payload(raw_text: str) -> str:
    return "\n".join(decrypt_kisskh_line(line) for line in raw_text.splitlines())


def _normalize_title(text: str) -> str:
    return re.sub(r"[^a-z0-9\u0080-\uffff]+", " ", text.lower()).strip()


def _score_candidate(candidate_title: str, queries: List[str], season: int) -> float:
    norm_cand = _normalize_title(candidate_title)
    best = 0.0
    for q in queries:
        norm_q = _normalize_title(q)
        if not norm_q:
            continue
        score = SequenceMatcher(None, norm_q, norm_cand).ratio()
        if norm_q in norm_cand or norm_cand in norm_q:
            score += 0.25
        if season > 1 and (f"season"subtitles") or []):
            raw_u = ws.get("url") or ws.get("src") or ""
            if raw_u:
                full_sub = f"https://dramahq.tv{raw_u}" if raw_u.startswith("/") else raw_u
                subtitles.append({
                    "id": ws.get("id") or f"kk-sub-{idx}",
                    "label": ws.get("label") or "English (KissKH)",
                    "language_code": (ws.get("language") or "en").lower(),
                    "provider_id": "kisskh",
                    "matches_provider": "kisskh",
                    "default": (ws.get("language") or "").lower() == "en",
                    "raw_url": full_sub,
                    "referer": "https://dramahq.tv/",
                })

    is_working = False
    status_msg = "Stream standby on KissKH (use verified active server)"
    if direct_hls_url:
        is_working = await probe_url_alive(http_client, direct_hls_url, referer_used)
        if not is_working and referer_used != "https://kisskh.co/":
            is_working = await probe_url_alive(http_client, direct_hls_url, "https://kisskh.co/")
            if is_working:
                referer_used = "https://kisskh.co/"
        status_msg = "Verified online (Adaptive HLS up to 1080p)" if is_working else "KissKH CDN stream standby"

    return {
        "provider_id": "kisskh",
        "server_name": "KissKH",
        "format": "hls",
        "working": is_working,
        "status_message": status_msg,
        "language_code": lang_code,
        "language_label": lang_label,
        "raw_manifest_url": direct_hls_url,
        "referer": referer_used,
        "qualities": qualities,
        "subtitles": subtitles,
    }


async def resolve_kisskh_direct(
    http_client: httpx.AsyncClient,
    queries: List[str],
    season: int,
    episode: int,
    warm_hint: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    try:
        return await asyncio.wait_for(
            _resolve_kisskh_inner(http_client, queries, season, episode, warm_hint),
            timeout=6.0,
        )
    except Exception:
        return {
            "provider_id": "kisskh",
            "server_name": "KissKH",
            "format": "hls",
            "working": False,
            "status_message": "KissKH upstream timed out during check",
            "language_code": "und",
            "language_label": "Original",
            "raw_manifest_url": None,
            "referer": "https://kisskh.co/",
            "qualities": [],
            "subtitles": [],
        }