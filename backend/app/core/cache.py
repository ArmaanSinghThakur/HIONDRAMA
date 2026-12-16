import threading
from typing import Any
from cachetools import LRUCache, TTLCache

from app.core.config import get_settings

_settings = get_settings()

_catalog_lock = threading.Lock()
_mdl_lock = threading.Lock()
_image_lock = threading.Lock()
_stream_lock = threading.Lock()
_subtitle_lock = threading.Lock()
_segment_lock = threading.Lock()

catalog_cache: TTLCache = TTLCache(maxsize=512, ttl=_settings.CATALOG_CACHE_TTL)
mdl_cache: TTLCache = TTLCache(maxsize=1024, ttl=7200)
image_cache: TTLCache = TTLCache(maxsize=256, ttl=3600)
stream_resolve_cache: TTLCache = TTLCache(maxsize=256, ttl=900)
subtitle_text_cache: TTLCache = TTLCache(maxsize=256, ttl=7200)
segment_ram_cache: TTLCache = TTLCache(maxsize=48, ttl=300)
playlist_index_cache: LRUCache = LRUCache(maxsize=64)


def _get(cache: Any, lock: threading.Lock, key: str) -> Any:
    with lock:
        return cache.get(key)


def _set(cache: Any, lock: threading.Lock, key: str, value: Any) -> None:
    with lock:
        cache[key] = value


def get_catalog_cache(key: str) -> Any:
    return _get(catalog_cache, _catalog_lock, key)


def set_catalog_cache(key: str, value: Any) -> None:
    _set(catalog_cache, _catalog_lock, key, value)


def get_mdl_cache(key: str) -> Any:
    return _get(mdl_cache, _mdl_lock, key)


def set_mdl_cache(key: str, value: Any) -> None:
    _set(mdl_cache, _mdl_lock, key, value)


def get_image_cache(key: str) -> Any:
    return _get(image_cache, _image_lock, key)


def set_image_cache(key: str, value: Any) -> None:
    _set(image_cache, _image_lock, key, value)


def get_stream_cache(key: str) -> Any:
    return _get(stream_resolve_cache, _stream_lock, key)


def set_stream_cache(key: str, value: Any) -> None:
    _set(stream_resolve_cache, _stream_lock, key, value)


def get_subtitle_cache(key: str) -> Any:
    return _get(subtitle_text_cache, _subtitle_lock, key)


def set_subtitle_cache(key: str, value: Any) -> None:
    _set(subtitle_text_cache, _subtitle_lock, key, value)


def get_segment_cache(key: str) -> Any:
    return _get(segment_ram_cache, _segment_lock, key)


def set_segment_cache(key: str, value: Any) -> None:
    _set(segment_ram_cache, _segment_lock, key, value)


def get_playlist_segments(playlist_url: str) -> list[str]:
    return _get(playlist_index_cache, _segment_lock, playlist_url) or []


def set_playlist_segments(playlist_url: str, segments: list[str]) -> None:
    _set(playlist_index_cache, _segment_lock, playlist_url, segments)