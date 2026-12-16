from typing import Dict, List, Literal, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.core.cache import get_catalog_cache, set_catalog_cache
from app.core.security import normalize_canonical_text, verify_internal_secret
from app.schemas.drama import CategoryRail, DramaCard, HomeFeedResponse
from app.services.metadata.catalog_aggregator import CATEGORY_DEFINITIONS, build_home_feed
from app.services.metadata.tmdb_service import fetch_category_items, search_dramas

router = APIRouter(
    prefix="/api/v1/catalog",
    tags=["Catalog"],
    dependencies=[Depends(verify_internal_secret)],
)

VALID_SLUGS: Dict[str, Tuple[str, str, Literal["region", "genre"]]] = {
    slug: (title, sub, grp) for slug, title, sub, grp in CATEGORY_DEFINITIONS
}

ALLOWED_COUNTRY_CODES = {"ALL", "KR", "CN", "TH", "JP", "TW", "HK"}


@router.get("/home", response_model=HomeFeedResponse)
async def get_home_catalog(request: Request) -> HomeFeedResponse:
    client = request.app.state.http_client
    return await build_home_feed(client)


@router.get("/category/{slug}", response_model=CategoryRail)
async def get_category_page(
    slug: str,
    request: Request,
    page: int = Query(1, ge=1, le=50),
    country: Optional[str] = Query(None, min_length=2, max_length=3),
) -> CategoryRail:
    canonical_slug = normalize_canonical_text(slug, max_len=32).casefold()
    if canonical_slug not in VALID_SLUGS:
        raise HTTPException(status_code=404, detail="Unknown drama category or genre")

    clean_country = None
    if country:
        cand = normalize_canonical_text(country, max_len=3).upper()
        if cand in ALLOWED_COUNTRY_CODES and cand != "ALL":
            clean_country = cand

    cache_key = f"cat_v2:{canonical_slug}:c{clean_country or 'ALL'}:p{page}"
    cached = get_catalog_cache(cache_key)
    if cached is not None:
        return cached

    title, subtitle, grp = VALID_SLUGS[canonical_slug]
    cards, _ = await fetch_category_items(
        request.app.state.http_client,
        canonical_slug,
        page=page,
        country_override=clean_country,
    )
    rail = CategoryRail(slug=canonical_slug, title=title, subtitle=subtitle, group=grp, items=cards)
    set_catalog_cache(cache_key, rail)
    return rail


@router.get("/search", response_model=List[DramaCard])
async def search_catalog(
    request: Request,
    q: str = Query(..., min_length=1, max_length=64),
    page: int = Query(1, ge=1, le=20),
) -> List[DramaCard]:
    # Mitigate #2 (52+ char overflow) & #20 (Spotify Unicode homoglyph / Turkish 'İ' exploit)
    safe_q = normalize_canonical_text(q, max_len=64)
    if not safe_q:
        return []

    cache_key = f"search_v2:{safe_q.casefold()}:p{page}"
    cached = get_catalog_cache(cache_key)
    if cached is not None:
        return cached

    results = await search_dramas(request.app.state.http_client, safe_q, page=page)
    set_catalog_cache(cache_key, results)
    return results