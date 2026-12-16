import asyncio
from datetime import date, timedelta
from typing import Any, Dict, List, Optional

import httpx
from fastapi import HTTPException, status

from app.core.config import get_settings
from app.core.security import tokenizer
from app.schemas.drama import CastMember, DramaCard, DramaDetail, EpisodeItem, HeroSlide, SeasonSummary

TMDB_API_MIRRORS = [
    "https://api.tmdb.org/3",
    "https://api.themoviedb.org/3",
]

COUNTRY_BADGES = {
    "KR": "K-Drama",
    "CN": "C-Drama",
    "TH": "Thai Drama",
    "JP": "J-Drama",
    "TW": "TW-Drama",
    "HK": "HK-Drama",
}

ASIAN_DRAMA_COUNTRIES = {"KR", "CN", "TH", "JP", "TW", "HK"}
ALL_ASIAN_PIPE = "KR|CN|TH|JP|TW"

TV_GENRES = {
    18: "Drama",
    35: "Rom-Com",
    80: "Crime",
    9648: "Mystery & Thriller",
    10759: "Action",
    10765: "Fantasy & Sci-Fi",
    10768: "Historical & Politics",
    10751: "Melodrama & Family",
}

# Strictly block Animation (16), Reality (10764), Talk (10767), Documentary (99), News (10763), Kids (10762)
EXCLUDED_GENRES = "16,10764,10767,99,10763,10762"


def _make_opaque_img(path: Optional[str], size: str = "w500") -> Optional[str]:
    if not path:
        return None
    settings = get_settings()
    raw_url = f"{settings.TMDB_IMAGE_BASE}/{size}{path}"
    tok = tokenizer.encrypt_url(raw_url, kind="img")
    return f"/api/image/{tok}"


def _auth_params_and_headers() -> tuple[Dict[str, str], Dict[str, str]]:
    settings = get_settings()
    key = (settings.TMDB_API_KEY or "").strip()
    if not key or key == "replace_with_your_tmdb_api_key":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="TMDB_API_KEY is missing in backend/.env",
        )
    if key.startswith("eyJ"):
        return {}, {"Authorization": f"Bearer {key}", "Accept": "application/json"}
    return {"api_key": key}, {"Accept": "application/json"}


async def tmdb_get(client: httpx.AsyncClient, path: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    auth_params, headers = _auth_params_and_headers()
    merged_params: Dict[str, Any] = {"language": "en-US", **(params or {}), **auth_params}

    last_err = "Unknown upstream network failure"
    for base_url in TMDB_API_MIRRORS:
        try:
            resp = await client.get(f"{base_url}{path}", params=merged_params, headers=headers, timeout=7.5)
            if resp.status_code == 200:
                return resp.json()
            if resp.status_code == 404:
                raise HTTPException(status_code=404, detail=f"TMDB resource not found: {path}")
            last_err = f"HTTP {resp.status_code} from {base_url}"
        except HTTPException:
            raise
        except Exception as exc:
            last_err = f"{type(exc).__name__} on {base_url}: {exc}"
            continue

    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"TMDB mirrors unreachable ({last_err})",
    )


def _extract_genre_labels(item: Dict[str, Any]) -> List[str]:
    genre_ids = item.get("genre_ids") or [g.get("id") for g in (item.get("genres") or [])]
    # Prefer specific sub-genres first, keep "Drama" if no sub-genres exist
    specific = [TV_GENRES[gid] for gid in genre_ids if gid in TV_GENRES and gid != 18]
    if specific:
        return specific[:3]
    return ["Drama"]


def _parse_card(item: Dict[str, Any], hero_quality: bool = False) -> DramaCard:
    countries = item.get("origin_country") or []
    origin = next((c for c in countries if c in ASIAN_DRAMA_COUNTRIES), countries[0] if countries else "KR")
    first_air = item.get("first_air_date") or ""
    year = first_air[:4] if len(first_air) >= 4 else ""

    return DramaCard(
        id=int(item["id"]),
        title=item.get("name") or item.get("original_name") or "Untitled Drama",
        original_title=item.get("original_name") or "",
        origin_country=origin,
        category_badge=COUNTRY_BADGES.get(origin, "Asian Drama"),
        genres=_extract_genre_labels(item),
        year=year,
        rating=round(float(item.get("vote_average") or 0.0), 1),
        poster_url=_make_opaque_img(item.get("poster_path"), "w500"),
        backdrop_url=_make_opaque_img(item.get("backdrop_path"), "original" if hero_quality else "w1280"),
    )


def item_to_hero_slide(item: Dict[str, Any]) -> HeroSlide:
    card = _parse_card(item, hero_quality=True)
    return HeroSlide(
        **card.model_dump(),
        overview=item.get("overview") or "",
    )


async def fetch_category_items(
    client: httpx.AsyncClient,
    slug: str,
    page: int = 1,
    country_override: Optional[str] = None,
) -> tuple[List[DramaCard], List[Dict[str, Any]]]:
    today = date.today()
    ninety_days_ago = (today - timedelta(days=90)).isoformat()
    two_weeks_ahead = (today + timedelta(days=14)).isoformat()

    origin_filter = (
        country_override.upper()
        if country_override and country_override.upper() in ASIAN_DRAMA_COUNTRIES
        else ALL_ASIAN_PIPE
    )

    base_discover: Dict[str, Any] = {
        "without_genres": EXCLUDED_GENRES,
        "include_adult": "false",
        "page": page,
    }

    # --- A. REGIONAL & SCHEDULE CATEGORIES ---
    if slug == "k-drama":
        params = {**base_discover, "with_genres": "18", "with_origin_country": "KR", "sort_by": "popularity.desc"}
    elif slug == "c-drama":
        params = {**base_discover, "with_genres": "18", "with_origin_country": "CN", "sort_by": "popularity.desc"}
    elif slug == "thai-drama":
        params = {**base_discover, "with_genres": "18", "with_origin_country": "TH", "sort_by": "popularity.desc"}
    elif slug == "j-drama":
        params = {**base_discover, "with_genres": "18", "with_origin_country": "JP", "sort_by": "popularity.desc"}
    elif slug == "airing-now":
        params = {
            **base_discover,
            "with_genres": "18",
            "with_origin_country": origin_filter,
            "air_date.gte": today.isoformat(),
            "air_date.lte": two_weeks_ahead,
            "first_air_date.gte": ninety_days_ago,
            "sort_by": "popularity.desc",
        }
    elif slug == "top-rated":
        params = {
            **base_discover,
            "with_genres": "18",
            "with_origin_country": origin_filter,
            "vote_count.gte": 120,
            "sort_by": "vote_average.desc",
        }

    # --- B. DEDICATED GENRE SEGREGATION CATEGORIES ---
    elif slug == "romance-comedy":
        # Comedy + Drama OR Romance/Rom-Com TMDB keywords (9840=romance, 9799=rom-com)
        params = {
            **base_discover,
            "with_genres": "18,35",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    elif slug == "thriller-crime":
        # Drama + (Crime OR Mystery/Thriller)
        params = {
            **base_discover,
            "with_genres": "80|9648",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    elif slug == "fantasy-historical":
        # Sci-Fi & Fantasy (Xianxia, Wuxia, Time-Travel, Supernatural, Historical Fantasy)
        params = {
            **base_discover,
            "with_genres": "10765",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    elif slug == "action-survival":
        # Action & Adventure (Survival thrillers, Martial arts, Undercover)
        params = {
            **base_discover,
            "with_genres": "10759",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    elif slug == "youth-school":
        # High school, college, campus youth & coming-of-age keywords (6270=high school, 10873=school, 3616=college, 10683=coming of age)
        params = {
            **base_discover,
            "with_genres": "18",
            "with_keywords": "6270|10873|3616|10683",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    elif slug == "melodrama-family":
        # Emotional Melodrama, Tearjerkers & Family/Life sagas
        params = {
            **base_discover,
            "with_genres": "18,10751",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    elif slug == "medical-legal":
        # Medical, Legal, Prosecutors & Office/Workplace keywords (11612=hospital, 14602=doctor, 10909=lawyer, 9914=courtroom)
        params = {
            **base_discover,
            "with_genres": "18",
            "with_keywords": "11612|14602|10909|9914",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }
    else:  # "trending"
        params = {
            **base_discover,
            "with_genres": "18",
            "with_origin_country": origin_filter,
            "sort_by": "popularity.desc",
        }

    data = await tmdb_get(client, "/discover/tv", params=params)
    raw_results = [
        r for r in (data.get("results") or [])
        if r.get("poster_path") and 16 not in (r.get("genre_ids") or [])
    ]
    return [_parse_card(r) for r in raw_results], raw_results


async def search_dramas(client: httpx.AsyncClient, query: str, page: int = 1) -> List[DramaCard]:
    data = await tmdb_get(client, "/search/tv", params={"query": query, "page": page, "include_adult": "false"})
    filtered: List[DramaCard] = []
    for r in data.get("results") or []:
        countries = set(r.get("origin_country") or [])
        genre_ids = set(r.get("genre_ids") or [])
        if 16 in genre_ids or not r.get("poster_path"):
            continue
        if countries and not (countries & ASIAN_DRAMA_COUNTRIES):
            continue
        filtered.append(_parse_card(r))
    return filtered


async def fetch_drama_detail_with_season(
    client: httpx.AsyncClient,
    tmdb_id: int,
    season_number: int = 1,
) -> DramaDetail:
    detail_task = tmdb_get(
        client,
        f"/tv/{tmdb_id}",
        params={"append_to_response": "alternative_titles,credits,recommendations"},
    )
    season_task = tmdb_get(client, f"/tv/{tmdb_id}/season/{season_number}")

    detail_data, season_data = await asyncio.gather(detail_task, season_task, return_exceptions=True)
    if isinstance(detail_data, Exception):
        raise detail_data

    hero = item_to_hero_slide(detail_data)

    aliases: List[str] = []
    seen = {hero.title.lower()}
    if hero.original_title and hero.original_title.lower() not in seen:
        aliases.append(hero.original_title)
        seen.add(hero.original_title.lower())

    for alt in (detail_data.get("alternative_titles") or {}).get("results") or []:
        t = (alt.get("title") or "").strip()
        if t and t.lower() not in seen:
            aliases.append(t)
            seen.add(t.lower())

    seasons: List[SeasonSummary] = []
    for s in detail_data.get("seasons") or []:
        s_num = int(s.get("season_number") or 0)
        if s_num <= 0:
            continue
        seasons.append(
            SeasonSummary(
                season_number=s_num,
                name=s.get("name") or f"Season {s_num}",
                episode_count=int(s.get("episode_count") or 0),
                air_date=s.get("air_date"),
                poster_url=_make_opaque_img(s.get("poster_path"), "w342"),
            )
        )

    episodes: List[EpisodeItem] = []
    if not isinstance(season_data, Exception):
        for ep in season_data.get("episodes") or []:
            episodes.append(
                EpisodeItem(
                    episode_number=int(ep.get("episode_number") or 1),
                    season_number=int(ep.get("season_number") or season_number),
                    name=ep.get("name") or f"Episode {ep.get('episode_number')}",
                    overview=ep.get("overview") or "",
                    air_date=ep.get("air_date"),
                    runtime=ep.get("runtime"),
                    still_url=_make_opaque_img(ep.get("still_path"), "w500"),
                )
            )

    if not episodes:
        total_eps = int(detail_data.get("number_of_episodes") or 16)
        episodes = [
            EpisodeItem(
                episode_number=i,
                season_number=season_number,
                name=f"Episode {i}",
                overview="",
            )
            for i in range(1, min(total_eps, 100) + 1)
        ]

    cast: List[CastMember] = []
    for c in ((detail_data.get("credits") or {}).get("cast") or [])[:12]:
        cast.append(
            CastMember(
                id=int(c["id"]),
                name=c.get("name") or "",
                character=c.get("character") or "",
                profile_url=_make_opaque_img(c.get("profile_path"), "w185"),
            )
        )

    recs: List[DramaCard] = []
    for r in ((detail_data.get("recommendations") or {}).get("results") or [])[:12]:
        countries = set(r.get("origin_country") or [])
        if r.get("poster_path") and 16 not in (r.get("genre_ids") or []) and (not countries or (countries & ASIAN_DRAMA_COUNTRIES)):
            recs.append(_parse_card(r))

    return DramaDetail(
        **hero.model_dump(exclude={"aliases", "episode_count", "status"}),
        episode_count=detail_data.get("number_of_episodes") or len(episodes),
        status=detail_data.get("status") or "",
        aliases=aliases[:12],
        seasons=seasons,
        episodes=episodes,
        cast=cast,
        recommendations=recs,
    )