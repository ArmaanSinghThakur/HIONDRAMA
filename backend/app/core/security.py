import base64
import hashlib
import hmac
import json
import time
import unicodedata
from typing import Any, Dict, Optional

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Header, HTTPException, status

from app.core.config import get_settings


def normalize_canonical_text(value: str, max_len: int = 100) -> str:
    """
    Mitigates #20 (Spotify Unicode case-folding exploit) & #7 (ReDoS):
    1. Applies Unicode NFKC normalization first so homoglyphs (e.g., Kelvin K '\u212a',
       fullwidth chars, or Turkish dotted 'İ') collapse to canonical characters.
    2. Strips combining marks and control characters in O(n) linear time without backtracking regexes.
    """
    if not value:
        return ""
    nfkc = unicodedata.normalize("NFKC", value[: max_len * 2])
    cleaned_chars = []
    for ch in nfkc:
        cat = unicodedata.category(ch)
        # Drop control/format/surrogate/combining-mark characters that cause canonical mismatches
        if cat.startswith(("C", "M")):
            continue
        cleaned_chars.append(ch)
        if len(cleaned_chars) >= max_len:
            break
    return "".join(cleaned_chars).strip()


def constant_time_secret_match(provided: str, expected: str) -> bool:
    """
    Mitigates #14 (Timing Attack):
    Hashes both strings with SHA-256 (always 32 bytes) before calling hmac.compare_digest
    so an attacker cannot even measure whether their guess has the right byte length.
    """
    if not provided or not expected:
        return False
    provided_digest = hashlib.sha256(provided.encode("utf-8")).digest()
    expected_digest = hashlib.sha256(expected.encode("utf-8")).digest()
    return hmac.compare_digest(provided_digest, expected_digest)


async def verify_internal_secret(
    x_internal_secret: Optional[str] = Header(default=None, alias="X-Internal-Secret"),
) -> None:
    settings = get_settings()
    expected = (settings.INTERNAL_API_SECRET or "").strip()
    if not expected or not x_internal_secret:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden",
        )
    if not constant_time_secret_match(x_internal_secret.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden",
        )


class OpaqueTokenizer:
    """
    Mitigates #6 (Replay), #8 (Alg Confusion), #13 (Weak PRNG), and #15 (Padding Oracle):
    Uses Cryptography's Fernet (AES-128-CBC + HMAC-SHA256 Encrypt-then-MAC with os.urandom IV).
    """

    def __init__(self) -> None:
        self._fernet: Optional[Fernet] = None

    def _get_fernet(self) -> Fernet:
        if self._fernet is not None:
            return self._fernet
        settings = get_settings()
        raw_key = (settings.STREAM_FERNET_KEY or "").strip()
        try:
            self._fernet = Fernet(raw_key.encode("utf-8"))
        except Exception:
            # Derive a valid 32-byte urlsafe-base64 key deterministically from the configured secret via SHA-256
            seed = (raw_key or settings.INTERNAL_API_SECRET or "hiondrama-fallback-seed").encode("utf-8")
            derived = base64.urlsafe_b64encode(hashlib.sha256(seed).digest())
            self._fernet = Fernet(derived)
        return self._fernet

    def encrypt_url(self, url: str, kind: str, extra: Optional[Dict[str, Any]] = None) -> str:
        payload: Dict[str, Any] = {
            "u": url,
            "k": kind,
            "iat": int(time.time()),
        }
        if extra:
            payload.update(extra)
        raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return self._get_fernet().encrypt(raw_bytes).decode("utf-8")

    def decrypt_token(self, token: str, expected_kind: str, ttl: int = 10800) -> Dict[str, Any]:
        if not token or len(token) > 4096:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid token")
        try:
            # Fernet verifies HMAC-SHA256 signature BEFORE decrypting AES-CBC (zero padding oracle!)
            decrypted = self._get_fernet().decrypt(token.encode("utf-8"), ttl=ttl)
            data = json.loads(decrypted.decode("utf-8"))
        except (InvalidToken, ValueError, Exception):
            # Identical generic error message & status code for expired, bad MAC, or malformed tokens
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid token")

        if data.get("k") != expected_kind:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid token")
        return data


tokenizer = OpaqueTokenizer()