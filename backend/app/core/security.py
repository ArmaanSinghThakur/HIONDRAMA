import base64
import hashlib
import hmac
import json
import unicodedata
from typing import Any, Dict, Optional

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request

from app.core.config import get_settings

settings = get_settings()


def normalize_canonical_text(value: Optional[str]) -> str:
    if not value:
        return ""
    text = unicodedata.normalize("NFKC", str(value))
    return " ".join(text.strip().split())


async def verify_internal_secret(request: Request) -> None:
    expected = (getattr(settings, "INTERNAL_API_SECRET", "") or "").strip()
    if not expected:
        return

    provided = (
        request.headers.get("x-internal-secret")
        or request.headers.get("x-api-key")
        or ""
    ).strip()

    if not provided:
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            provided = auth[7:].strip()

    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=403, detail="Forbidden")


class OpaqueTokenizer:
    """Uses Cryptography's Fernet (AES-128-CBC + HMAC-SHA256) for opaque URL tokens."""

    def __init__(self) -> None:
        self._fernet: Optional[Fernet] = None

    def _get_fernet(self) -> Fernet:
        if self._fernet is not None:
            return self._fernet
        raw_key = (getattr(settings, "STREAM_FERNET_KEY", "") or "").strip()
        try:
            self._fernet = Fernet(raw_key.encode("utf-8"))
        except Exception:
            fallback = raw_key or getattr(settings, "INTERNAL_API_SECRET", "") or "hiondrama-default-key"
            derived = base64.urlsafe_b64encode(hashlib.sha256(fallback.encode("utf-8")).digest())
            self._fernet = Fernet(derived)
        return self._fernet

    def encrypt_url(self, url: str, kind: str, extra: Optional[Dict[str, Any]] = None) -> str:
        payload: Dict[str, Any] = {"url": url, "kind": kind}
        if extra:
            payload.update(extra)
        raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return self._get_fernet().encrypt(raw_bytes).decode("utf-8")

    def decrypt_token(self, token: str, expected_kind: str, ttl: int = 10800) -> Dict[str, Any]:
        try:
            decrypted = self._get_fernet().decrypt(token.encode("utf-8"), ttl=ttl)
            data = json.loads(decrypted.decode("utf-8"))
        except (InvalidToken, ValueError, TypeError) as exc:
            raise ValueError("Invalid or expired token") from exc
        if expected_kind and data.get("kind") and data.get("kind") != expected_kind:
            raise ValueError("Token kind mismatch")
        return data


tokenizer = OpaqueTokenizer()