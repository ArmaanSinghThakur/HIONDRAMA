from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "HiOnDrama-API"
    APP_ENV: str = "development"
    HOST: str = "0.0.0.0"
    PORT: int = 8086

    TMDB_API_KEY: str = ""
    TMDB_BASE_URL: str = "https://api.themoviedb.org/3"
    TMDB_IMAGE_BASE: str = "https://image.tmdb.org/t/p"
    MDL_SCRAPER_BASE: str = "https://mydramalist.com"
    OPENSUBTITLES_VIP_KEY: str = ""

    INTERNAL_API_SECRET: str = ""
    STREAM_FERNET_KEY: str = ""

    CATALOG_CACHE_TTL: int = 1800
    IMAGE_TOKEN_TTL: int = 86400
    STREAM_TOKEN_TTL: int = 10800
    RATE_LIMIT_DEFAULT: str = "600/minute"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()