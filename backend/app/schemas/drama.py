from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class DramaCard(BaseModel):
    id: int = Field(..., description="Primary Drama ID (TMDB TV ID)")
    title: str
    original_title: str = ""
    origin_country: str = "KR"
    category_badge: str = "K-Drama"
    genres: List[str] = []
    year: str = ""
    rating: float = 0.0
    mdl_rating: Optional[float] = None
    poster_url: Optional[str] = None
    backdrop_url: Optional[str] = None


class HeroSlide(DramaCard):
    overview: str = ""
    tags: List[str] = []
    episode_count: Optional[int] = None
    status: str = ""
    aliases: List[str] = []


class CategoryRail(BaseModel):
    slug: str
    title: str
    subtitle: str = ""
    group: Literal["region", "genre"] = "region"
    items: List[DramaCard] = []


class HomeFeedResponse(BaseModel):
    hero_slides: List[HeroSlide]
    categories: List[CategoryRail]


class EpisodeItem(BaseModel):
    episode_number: int
    season_number: int
    name: str
    overview: str = ""
    air_date: Optional[str] = None
    runtime: Optional[int] = None
    still_url: Optional[str] = None


class SeasonSummary(BaseModel):
    season_number: int
    name: str
    episode_count: int = 0
    air_date: Optional[str] = None
    poster_url: Optional[str] = None


class CastMember(BaseModel):
    id: int
    name: str
    character: str = ""
    profile_url: Optional[str] = None


class DramaDetail(HeroSlide):
    mdl_slug: Optional[str] = None
    seasons: List[SeasonSummary] = []
    episodes: List[EpisodeItem] = []
    cast: List[CastMember] = []
    recommendations: List[DramaCard] = []