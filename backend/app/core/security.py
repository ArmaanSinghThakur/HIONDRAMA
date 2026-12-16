import base64
import hashlib
import hmac
import json
from typing import Any, Dict

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Header, HTTPException, status

from app.core.config import get_settings


class OpaqueTokenizer:
    """
    Encrypts upstream URLs (TMDB/MDL images, KissKH .m3u8/.ts, MovieBox .mpd/.srt)
    into opaque Fernet tokens so zero external domains or keys leak to the browser.
    """

    def __init__(self) -> None:
        settings = get_settings()
        raw_key = (settings.STREAM_FERNET_KEY or settings.INTERNAL_API_SECRET or "hiondrama-fallback-dev-key").strip()
        try:
            # Use directly if already a valid 32-byte urlsafe base64 Fernet key
            self._fernet = Fernet(raw_key.encode("utf-8"))
        except Exception:
            # Deterministically derive a valid 32-byte Fernet key via SHA-256
            derived = base64.urlsafe_b64encode(hashlib.sha256(raw_key.encode("utf-8")).digest())
            self._fernet = Fernet(derived)

    def encrypt_url(self, url: str, kind: str = "img", extra: Dict[str, Any] | None = None) -> str:
        payload: Dict[str, Any] = {"u": url, "k": kind}
        if extra:
            payload.update(extra)
        raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        token = self._fernet.encrypt(raw_bytes).decode("utf-8")
        return token.rstrip("=")

    def decrypt_token(self, token: str, expected_kind: str | None = None, ttl: int | None = None) -> Dict[str, Any]:
        padded = token + ("=" * (-len(token) % 4))
        try:
            decrypted = self._fernet.decrypt(padded.encode("utf-8"), ttl=ttl)
            data = json.loads(decrypted.decode("utf-8"))
        except (InvalidToken, ValueError):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Expired or invalid media token",
            )
        if expected_kind and data.get("k") != expected_kind:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Token scope mismatch",
            )
        return data


tokenizer = OpaqueTokenizer()


async def verify_internal_secret(
    x_internal_secret: str = Header(default="", alias="X-Internal-Secret"),
) -> None:
    """
    Ensures only the Next.js Server / BFF layer can query FastAPI JSON endpoints.
    """
    settings = get_settings()
    expected = (settings.INTERNAL_API_SECRET or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="INTERNAL_API_SECRET is missing in backend/.env",
        )
    if not x_internal_secret or not hmac.compare_digest(x_internal_secret, expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Direct external access is forbidden",
        )