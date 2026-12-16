from typing import Dict, List, Literal, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.core.cache import get_catalog_cache, set_catalog_cache
from app.core.security import verify_internal_secret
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


@router.get("/home", response_model=HomeFeedResponse)
async def get_home_catalog(request: Request) -> HomeFeedResponse:
    client = request.app.state.http_client
    return await build_home_feed(client)


@router.get("/category/{slug}", response_model=CategoryRail)
async def get_category_page(
    slug: str,
    request: Request,
    page: int = Query(1, ge=1, le=50),
    country: Optional[str] = Query(None, min_length=2, max_length=2),
) -> CategoryRail:
    if slug not in VALID_SLUGS:
        raise HTTPException(status_code=404, detail=f"Unknown drama category or genre '{slug}'")

    clean_country = country.upper().strip() if country else None
    cache_key = f"cat_v2:{slug}:c{clean_country or 'ALL'}:p{page}"
    cached = get_catalog_cache(cache_key)
    if cached is not None:
        return cached

    title, subtitle, grp = VALID_SLUGS[slug]
    cards, _ = await fetch_category_items(
        request.app.state.http_client,
        slug,
        page=page,
        country_override=clean_country,
    )
    rail = CategoryRail(slug=slug, title=title, subtitle=subtitle, group=grp, items=cards)
    set_catalog_cache(cache_key, rail)
    return rail


@router.get("/search", response_model=List[DramaCard])
async def search_catalog(
    request: Request,
    q: str = Query(..., min_length=1, max_length=100),
    page: int = Query(1, ge=1, le=20),
) -> List[DramaCard]:
    cache_key = f"search_v2:{q.lower().strip()}:p{page}"
    cached = get_catalog_cache(cache_key)
    if cached is not None:
        return cached

    results = await search_dramas(request.app.state.http_client, q.strip(), page=page)
    set_catalog_cache(cache_key, results)
    return results