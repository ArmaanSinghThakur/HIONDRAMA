import json
from typing import Optional

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response

from app.core.security import tokenizer

router = APIRouter(prefix="/api/v1/image", tags=["image"])

IMAGE_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
}


async def _stream_remote_image(request: Request, url: str) -> Response:
    client: httpx.AsyncClient = request.app.state.http_client
    try:
        upstream = await client.get(url, headers=IMAGE_HEADERS, timeout=15.0)
        if upstream.status_code != 200:
            raise HTTPException(
                status_code=upstream.status_code,
                detail=f"Upstream image returned {upstream.status_code}",
            )
        return Response(
            content=upstream.content,
            media_type=upstream.headers.get("content-type", "image/jpeg"),
            headers={"Cache-Control": "public, max-age=86400"},
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Image fetch failed: {exc}") from exc


def _extract_url_from_token(token: str) -> Optional[str]:
    for kind in ("image", "img", "poster", "backdrop", "still"):
        try:
            payload = tokenizer.decrypt_token(token, expected_kind=kind, ttl=86400 * 30)
            if isinstance(payload, dict):
                url = payload.get("url") or payload.get("u") or payload.get("src")
                if url:
                    return str(url)
        except Exception:
            continue
    try:
        raw_bytes = tokenizer._get_fernet().decrypt(token.encode("utf-8"))
        data = json.loads(raw_bytes.decode("utf-8"))
        if isinstance(data, dict):
            return data.get("url") or data.get("u") or data.get("src")
    except Exception:
        return None
    return None


@router.get("/proxy")
async def proxy_by_query(request: Request, url: str = Query(...)):
    return await _stream_remote_image(request, url)


@router.get("")
async def proxy_root(request: Request, url: str = Query(...)):
    return await _stream_remote_image(request, url)


@router.get("/tmdb/{size}/{file_path:path}")
async def proxy_tmdb(request: Request, size: str, file_path: str):
    return await _stream_remote_image(request, f"https://image.tmdb.org/t/p/{size}/{file_path.lstrip('/')}")


@router.get("/{token}")
async def proxy_fernet_token(request: Request, token: str):
    target_url = _extract_url_from_token(token)
    if not target_url:
        raise HTTPException(status_code=400, detail="Invalid or expired image token")
    return await _stream_remote_image(request, target_url)