import asyncio
import json
import re
import urllib.parse
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional

import httpx

from app.services.streaming.kisskh_provider import probe_url_alive

MOVIEBOX_BFF_HOSTS = [
    "https://h5.aoneroom.com",
    "https://moviebox.ng",
]

OPENSUBTITLES_VIP_KEY = "ZRN9QpqcTxje5UH3bV1RuugwitxkqB53"


def _similarity(a: str, b: str) -> float:
    clean_a = re.sub(r"[^a-z0-9]+", " ", a.lower()).strip()
    clean_b = re.sub(r"[^a-z0-9]+", " ", b.lower()).strip()
    if not clean_a or not clean_b:
        return 0.0
    score = SequenceMatcher(None, clean_a, clean_b).ratio()
    if clean_a in clean_b or clean_b in clean_a:
        score += 0.25
    return score


async def download_opensubtitles_vip_srt(http_client: httpx.AsyncClient, file_id: str) -> str:
    try:
        resp = await http_client.post(
            "https://vip-api.opensubtitles.com/api/v1/download",
            headers={
                "Api-Key": OPENSUBTITLES_VIP_KEY,
                "User-Agent": "player2024",
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            content=json.dumps({"file_id": int(file_id)}),
            timeout=6.0,
        )
        if resp.status_code == 200 and resp.text.lstrip().startswith("{"):
            dl_link = json.loads(resp.text).get("link")
            if dl_link:
                srt_resp = await http_client.get(dl_link, timeout=6.0)
                if srt_resp.status_code == 200:
                    return srt_resp.content.decode("utf-8-sig", errors="replace")
    except Exception:
        pass
    return ""


async def _resolve_moviebox_inner(
    http_client: httpx.AsyncClient,
    title: str,
    queries: List[str],
    year: str,
    season: int,
    episode: int,
    warm_hint: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    raw_stream_url: Optional[str] = None
    stream_format = "dash"
    referer_used = "https://h5.aoneroom.com/"
    qualities: List[Dict[str, Any]] = []
    subtitles: List[Dict[str, Any]] = []
    subject_id: Optional[str] = None
    lang_code = "und"
    lang_label = "Original"

    if warm_hint:
        if warm_hint.get("language_code"):
            lang_code = warm_hint["language_code"]
        if warm_hint.get("language_label"):
            lang_label = warm_hint["language_label"]
        mb_srv = warm_hint.get("server") or {}
        cand_cdn = mb_srv.get("directCdnUrl") or ""
        if cand_cdn:
            m = re.search(r"/dash/(\d+)_", cand_cdn)
            if m:
                subject_id = m.group(1)

    if not subject_id:
        for host in MOVIEBOX_BFF_HOSTS:
            for q in ([title] + queries)[:2]:
                if not q:
                    continue
                try:
                    s_resp = await http_client.post(
                        f"{host}/wefeed-h5-bff/web/subject/search",
                        headers={
                            "Referer": f"{host}/",
                            "Origin": host,
                            "Content-Type": "application/json",
                            "X-Client-Info": '{"timezone":"Asia/Kolkata"}',
                        },
                        content=json.dumps({"keyword": q, "page": 1, "perPage": 6, "subjectType": 2}),
                        timeout=3.0,
                    )
                    if s_resp.status_code != 200 or not s_resp.text.lstrip().startswith("{"):
                        continue
                    items = ((json.loads(s_resp.text).get("data") or {}).get("items")) or []
                    best_sid = None
                    best_score = 0.0
                    for it in items:
                        sc = _similarity(q, str(it.get("title") or ""))
                        if year and year in str(it.get("releaseDate") or ""):
                            sc += 0.15
                        if sc > best_score and sc >= 0.55:
                            best_score = sc
                            best_sid = str(it.get("subjectId") or "")
                    if best_sid:
                        subject_id = best_sid
                        referer_used = f"{host}/"
                        break
                except Exception:
                    continue
            if subject_id:
                break

    if subject_id:
        for host in MOVIEBOX_BFF_HOSTS:
            try:
                p_resp = await http_client.get(
                    f"{host}/wefeed-h5-bff/web/subject/play?subjectId={subject_id}&se={season}&ep={episode}",
                    headers={"Referer": f"{host}/", "X-Client-Info": '{"timezone":"Asia/Kolkata"}'},
                    timeout=3.0,
                )
                if p_resp.status_code == 200 and p_resp.text.lstrip().startswith("{"):
                    p_data = (json.loads(p_resp.text).get("data")) or {}
                    for st in p_data.get("streams") or p_data.get("list") or []:
                        u = (st.get("url") or "").strip()
                        if not u:
                            continue
                        res_num = int(st.get("resolutions") or st.get("height") or 720)
                        fmt = "dash" if ".mpd" in u else ("hls" if ".m3u8" in u else "mp4")
                        qualities.append({
                            "quality": f"{res_num}p",
                            "height": res_num,
                            "bandwidth": st.get("size"),
                            "raw_url": u,
                            "referer": f"{host}/",
                            "format": fmt,
                        })
                    if qualities:
                        qualities.sort(key=lambda x: x.get("height") or 0, reverse=True)
                        raw_stream_url = qualities[0]["raw_url"]
                        stream_format = qualities[0]["format"]
                        referer_used = f"{host}/"
                        break
            except Exception:
                continue

    if warm_hint:
        mb_srv = warm_hint.get("server") or {}
        if not raw_stream_url and mb_srv.get("directCdnUrl"):
            raw_stream_url = mb_srv["directCdnUrl"]
            stream_format = (mb_srv.get("format") or "dash").lower()
            referer_used = "https://dramahq.tv/"
        for idx, ws in enumerate(warm_hint.get("subtitles") or []):
            raw_u = ws.get("url") or ws.get("src") or ""
            if raw_u:
                full_sub = f"https://dramahq.tv{raw_u}" if raw_u.startswith("/") else raw_u
                subtitles.append({
                    "id": ws.get("id") or f"mb-sub-{idx}",
                    "label": ws.get("label") or "Subtitle (MovieBox)",
                    "language_code": (ws.get("language") or "en").lower(),
                    "provider_id": "moviebox",
                    "matches_provider": "moviebox",
                    "default": False,
                    "raw_url": full_sub,
                    "referer": "https://dramahq.tv/",
                })

    if not subtitles:
        try:
            clean_q = re.sub(r'[\\/:#*?"<>|&,]', " ", title).strip()
            vip_url = (
                f"https://vip-api.opensubtitles.com/api/v1/subtitles"
                f"?query={urllib.parse.quote(clean_q)}&languages=en,hi,id"
                f"&season_number={season}&episode_number={episode}"
            )
            vip_resp = await http_client.get(
                vip_url,
                headers={
                    "Api-Key": OPENSUBTITLES_VIP_KEY,
                    "User-Agent": "player2024",
                    "Accept": "application/json",
                },
                timeout=3.5,
            )
            if vip_resp.status_code == 200 and vip_resp.text.lstrip().startswith("{"):
                for idx, item in enumerate((json.loads(vip_resp.text).get("data") or [])[:3]):
                    attrs = item.get("attributes") or {}
                    files = attrs.get("files") or []
                    if files and files[0].get("file_id"):
                        fid = files[0]["file_id"]
                        lcode = (attrs.get("language") or "en").lower()
                        subtitles.append({
                            "id": f"mb-vip-{lcode}-{idx}",
                            "label": f"{lcode.upper()} (MovieBox VIP)",
                            "language_code": lcode,
                            "provider_id": "moviebox",
                            "matches_provider": "moviebox",
                            "default": False,
                            "raw_url": f"opensubtitles_fid:{fid}",
                            "referer": "https://vip-api.opensubtitles.com/",
                        })
        except Exception:
            pass

    is_working = False
    status_msg = "Stream standby on MovieBox (use verified active server)"
    if raw_stream_url:
        is_working = await probe_url_alive(http_client, raw_stream_url, referer_used)
        if not is_working and referer_used != "https://www.movieboxpro.app/":
            is_working = await probe_url_alive(http_client, raw_stream_url, "https://www.movieboxpro.app/")
            if is_working:
                referer_used = "https://www.movieboxpro.app/"
        status_msg = f"Verified online ({stream_format.upper()})" if is_working else "MovieBox CDN stream standby"

    return {
        "provider_id": "moviebox",
        "server_name": "MovieBox",
        "format": stream_format,
        "working": is_working,
        "status_message": status_msg,
        "language_code": lang_code,
        "language_label": lang_label,
        "raw_manifest_url": raw_stream_url,
        "referer": referer_used,
        "qualities": qualities,
        "subtitles": subtitles,
    }


async def resolve_moviebox_direct(
    http_client: httpx.AsyncClient,
    title: str,
    queries: List[str],
    year: str,
    season: int,
    episode: int,
    warm_hint: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    try:
        return await asyncio.wait_for(
            _resolve_moviebox_inner(http_client, title, queries, year, season, episode, warm_hint),
            timeout=6.0,
        )
    except Exception:
        return {
            "provider_id": "moviebox",
            "server_name": "MovieBox",
            "format": "dash",
            "working": False,
            "status_message": "MovieBox upstream timed out during check",
            "language_code": "und",
            "language_label": "Original",
            "raw_manifest_url": None,
            "referer": "https://moviebox.ng/",
            "qualities": [],
            "subtitles": [],
        }