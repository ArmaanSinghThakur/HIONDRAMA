import asyncio
from typing import Dict, List, Literal, Tuple

import httpx

from app.core.cache import get_catalog_cache, set_catalog_cache
from app.schemas.drama import CategoryRail, DramaDetail, HeroSlide, HomeFeedResponse
from app.services.metadata.mdl_service import fetch_mdl_enrichment
from app.services.metadata.tmdb_service import (
    fetch_category_items,
    fetch_drama_detail_with_season,
    item_to_hero_slide,
)

# (slug, title, subtitle, group)
CATEGORY_DEFINITIONS: List[Tuple[str, str, str, Literal["region", "genre"]]] = [
    # Region & Airing Status
    ("trending", "Trending Across Asia", "Most-watched Asian dramas dominating daily rankings", "region"),
    ("airing-now", "Currently Airing Simulcasts", "Fresh weekly episodes airing right now", "region"),
    ("k-drama", "Korean Dramas (K-Drama)", "Hallyu blockbusters, rom-coms & thrillers from Seoul", "region"),
    ("romance-comedy", "Rom-Com & Sweet Romance", "Heart-fluttering chemistry, contract marriages & office love", "genre"),
    ("thriller-crime", "Crime, Revenge & Mystery", "Dark revenge plots, detectives & edge-of-your-seat suspense", "genre"),
    ("c-drama", "Chinese Dramas (C-Drama)", "Wuxia, Xianxia epics & modern urban romances", "region"),
    ("fantasy-historical", "Fantasy, Wuxia & Supernatural", "Immortal realms, time-travel, folklore & royal court epics", "genre"),
    ("action-survival", "Action & Survival Games", "High-stakes survival, martial arts & undercover missions", "genre"),
    ("thai-drama", "Thai & BL Dramas", "Top Thai series, campus romances & intense dramas", "region"),
    ("youth-school", "Youth, Campus & Coming-of-Age", "First love, high school rivalries, university life & friendships", "genre"),
    ("j-drama", "Japanese Dramas (J-Drama)", "Live-action mysteries, slice-of-life & Tokyo romances", "region"),
    ("medical-legal", "Medical, Law & Workplace", "Elite surgeons, sharp prosecutors & high-pressure careers", "genre"),
    ("melodrama-family", "Heartfelt Melodrama & Life", "Emotional healing, tearjerkers & multi-generational stories", "genre"),
    ("top-rated", "All-Time Highest Rated", "Critically acclaimed classics ranked highest by viewers", "region"),
]

_TMDB_CONCURRENCY = asyncio.Semaphore(6)


async def _fetch_rail_guarded(client: httpx.AsyncClient, slug: str):
    async with _TMDB_CONCURRENCY:
        return await fetch_category_items(client, slug, page=1)


async def _enrich_hero_slide(slide: HeroSlide) -> HeroSlide:
    mdl = await fetch_mdl_enrichment(slide.title, slide.year)
    if mdl.get("mdl_rating"):
        slide.mdl_rating = mdl["mdl_rating"]
    if mdl.get("tags"):
        slide.tags = mdl["tags"]
    if mdl.get("aliases"):
        slide.aliases = mdl["aliases"]
    return slide


async def build_home_feed(client: httpx.AsyncClient) -> HomeFeedResponse:
    cached = get_catalog_cache("home_feed_v2_genres")
    if cached is not None:
        return cached

    tasks = [_fetch_rail_guarded(client, slug) for slug, _, _, _ in CATEGORY_DEFINITIONS]
    results = await asyncio.gather(*tasks)

    rails: List[CategoryRail] = []
    raw_by_slug: Dict[str, list] = {}

    for (slug, title, subtitle, grp), (cards, raw_items) in zip(CATEGORY_DEFINITIONS, results):
        rails.append(
            CategoryRail(
                slug=slug,
                title=title,
                subtitle=subtitle,
                group=grp,
                items=cards[:18],
            )
        )
        raw_by_slug[slug] = raw_items

    hero_candidates: List[HeroSlide] = []
    seen_ids: set[int] = set()
    priority_order = ["trending", "k-drama", "romance-comedy", "thriller-crime", "c-drama", "fantasy-historical", "thai-drama"]

    for round_idx in range(3):
        for slug in priority_order:
            items = raw_by_slug.get(slug) or []
            for raw in items[round_idx * 2 : (round_idx + 1) * 2 + 2]:
                rid = int(raw["id"])
                if rid in seen_ids or not raw.get("backdrop_path") or not raw.get("overview"):
                    continue
                seen_ids.add(rid)
                hero_candidates.append(item_to_hero_slide(raw))
                break
            if len(hero_candidates) >= 7:
                break
        if len(hero_candidates) >= 7:
            break

    enriched_heroes = await asyncio.gather(*[_enrich_hero_slide(h) for h in hero_candidates])

    feed = HomeFeedResponse(hero_slides=list(enriched_heroes), categories=rails)
    set_catalog_cache("home_feed_v2_genres", feed)
    return feed


async def build_merged_drama_detail(
    client: httpx.AsyncClient,
    tmdb_id: int,
    season_number: int = 1,
) -> DramaDetail:
    cache_key = f"drama_detail:{tmdb_id}:s{season_number}"
    cached = get_catalog_cache(cache_key)
    if cached is not None:
        return cached

    detail = await fetch_drama_detail_with_season(client, tmdb_id, season_number)
    mdl = await fetch_mdl_enrichment(detail.title, detail.year)

    if mdl.get("mdl_rating"):
        detail.mdl_rating = mdl["mdl_rating"]
    if mdl.get("mdl_slug"):
        detail.mdl_slug = mdl["mdl_slug"]
    if mdl.get("tags"):
        detail.tags = mdl["tags"]

    existing_lower = {a.lower() for a in detail.aliases} | {detail.title.lower()}
    for alias in mdl.get("aliases") or []:
        if alias.lower() not in existing_lower:
            detail.aliases.append(alias)
            existing_lower.add(alias.lower())

    set_catalog_cache(cache_key, detail)
    return detail