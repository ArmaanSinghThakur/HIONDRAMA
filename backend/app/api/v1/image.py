import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response, StreamingResponse

from app.core.cache import get_image_cache, set_image_cache
from app.core.config import get_settings
from app.core.security import tokenizer

router = APIRouter(prefix="/api/v1/image", tags=["Opaque Image Proxy"])

FALLBACK_SVG = (
    b'<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750">'
    b'<rect width="500" height="750" fill="#12151f"/>'
    b'<text x="50%" y="50%" fill="#f43f5e" font-family="sans-serif" font-size="22" text-anchor="middle">HiOnDrama</text>'
    b'</svg>'
)


@router.get("/{token}")
async def proxy_encrypted_image(token: str, request: Request):
    settings = get_settings()
    payload = tokenizer.decrypt_token(token, expected_kind="img", ttl=settings.IMAGE_TOKEN_TTL)
    target_url: str = payload.get("u") or ""
    if not target_url.startswith(("https://image.tmdb.org/", "https://i.mydramalist.com/")):
        raise HTTPException(status_code=403, detail="Disallowed image host")

    cache_headers = {"Cache-Control": "public, max-age=86400, immutable"}
    cached = get_image_cache(target_url)
    if cached is not None:
        ctype, data = cached
        return Response(content=data, media_type=ctype, headers=cache_headers)

    client: httpx.AsyncClient = request.app.state.http_client
    try:
        if "/original/" not in target_url and "/w1280/" not in target_url:
            resp = await client.get(target_url, timeout=8.0)
            if resp.status_code != 200:
                return Response(content=FALLBACK_SVG, media_type="image/svg+xml")
            ctype = resp.headers.get("content-type", "image/jpeg")
            if len(resp.content) <= 900_000:
                set_image_cache(target_url, (ctype, resp.content))
            return Response(content=resp.content, media_type=ctype, headers=cache_headers)

        req = client.build_request("GET", target_url, timeout=12.0)
        upstream = await client.send(req, stream=True)
        if upstream.status_code != 200:
            await upstream.aclose()
            return Response(content=FALLBACK_SVG, media_type="image/svg+xml")

        ctype = upstream.headers.get("content-type", "image/jpeg")

        async def iter_backdrop():
            try:
                async for chunk in upstream.aiter_bytes(chunk_size=65536):
                    yield chunk
            finally:
                await upstream.aclose()

        return StreamingResponse(iter_backdrop(), media_type=ctype, headers=cache_headers)
    except Exception:
        return Response(content=FALLBACK_SVG, media_type="image/svg+xml")