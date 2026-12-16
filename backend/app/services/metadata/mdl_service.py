import asyncio
import urllib.parse
from typing import Any, Dict, List

import httpx
from bs4 import BeautifulSoup

from app.core.cache import get_mdl_cache, set_mdl_cache
from app.core.config import get_settings
from app.core.security import normalize_canonical_text

_MDL_SEM = asyncio.Semaphore(2)
_MDL_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}


def _is_drama_slug(href: str) -> bool:
    """Linear-time O(n) check replacing regex to eliminate ReDoS risk (#7)."""
    if not href or not href.startswith("/") or len(href) > 160:
        return False
    rest = href[1:]
    dash_idx = rest.find("-")
    return dash_idx > 0 and rest[:dash_idx].isdigit()


async def _scrape_mdl_inner(title: str, year: str) -> Dict[str, Any]:
    result: Dict[str, Any] = {"mdl_rating": None, "mdl_slug": None, "aliases": [], "tags": []}
    settings = get_settings()
    base = settings.MDL_SCRAPER_BASE.rstrip("/")
    safe_title = normalize_canonical_text(title, max_len=80)
    if not safe_title:
        return result

    search_url = f"{base}/search?q={urllib.parse.quote(safe_title)}"

    async with _MDL_SEM:
        async with httpx.AsyncClient(follow_redirects=True, verify=False, headers=_MDL_HEADERS, timeout=3.0) as client:
            resp = await client.get(search_url)
            if resp.status_code != 200:
                return result

            # Use Python's built-in html.parser (zero XML external entity / XXE expansion #18)
            soup = BeautifulSoup(resp.text[:250_000], "html.parser")
            chosen_box = None
            for box in soup.select("div.box"):
                title_link = box.select_one("h6.title a")
                if not title_link:
                    continue
                href = str(title_link.get("href") or "")
                if not _is_drama_slug(href):
                    continue
                if year and year in box.get_text(" ", strip=True):
                    chosen_box = box
                    break
                if chosen_box is None:
                    chosen_box = box

            if not chosen_box:
                return result

            link_el = chosen_box.select_one("h6.title a")
            slug = str(link_el.get("href")) if link_el else None
            result["mdl_slug"] = slug

            score_el = chosen_box.select_one("span.score")
            if score_el:
                try:
                    result["mdl_rating"] = round(float(score_el.get_text(strip=True)), 1)
                except ValueError:
                    pass

            if slug and _is_drama_slug(slug):
                detail_resp = await client.get(f"{base}{slug}")
                if detail_resp.status_code == 200:
                    dsoup = BeautifulSoup(detail_resp.text[:250_000], "html.parser")
                    aliases: List[str] = []
                    for li in dsoup.select("ul.list li.list-item"):
                        b_tag = li.find("b")
                        if not b_tag:
                            continue
                        lbl = b_tag.get_text(strip=True).lower()
                        if "native title" in lbl or "also known as" in lbl:
                            b_tag.extract()
                            for val in li.get_text(" ", strip=True).lstrip(":").split(","):
                                cv = normalize_canonical_text(val, max_len=80)
                                if cv and cv not in aliases:
                                    aliases.append(cv)
                    result["aliases"] = aliases[:8]
                    tags = [
                        normalize_canonical_text(
                            a.get_text(strip=True).replace("(Vote or add tags)", ""),
                            max_len=40,
                        )
                        for a in dsoup.select("li.show-tags a")
                    ]
                    result["tags"] = [t for t in tags if t][:6]

    return result


async def fetch_mdl_enrichment(title: str, year: str = "") -> Dict[str, Any]:
    canonical_title = normalize_canonical_text(title, max_len=80).casefold()
    cache_key = f"mdl:{canonical_title}:{year[:4]}"
    cached = get_mdl_cache(cache_key)
    if cached is not None:
        return cached

    empty: Dict[str, Any] = {"mdl_rating": None, "mdl_slug": None, "aliases": [], "tags": []}
    try:
        result = await asyncio.wait_for(_scrape_mdl_inner(title, year), timeout=3.8)
    except Exception:
        result = empty

    set_mdl_cache(cache_key, result)
    return result