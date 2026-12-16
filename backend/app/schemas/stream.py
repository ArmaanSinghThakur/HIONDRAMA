from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class StreamServer(BaseModel):
    provider_id: str = Field(..., description="Masked internal server ID")
    server_name: str = Field(..., description="Masked public brand name shown in UI")
    badge: str = Field(default="1080p Full HD", description="Capability tag")
    max_resolution: int = Field(default=1080, description="Maximum native vertical resolution e.g. 1080 or 720")
    kind: Literal["embed", "native"] = "embed"
    format: Literal["iframe", "hls", "dash", "mp4"] = "iframe"
    working: bool = Field(..., description="Live health check status; all configured servers remain listed")
    supports_audio_switch: bool = Field(
        default=False,
        description="True ONLY when the embedded player genuinely supports internal multi-audio track switching",
    )
    supports_sub_lang_param: bool = Field(default=False)
    status_message: str = ""
    embed_url: str = Field(..., description="Opaque first-party /api/stream/embed/{token} gateway route")


class AvailableAudioLanguage(BaseModel):
    language_code: str
    label: str
    is_original: bool = False


class SubtitleLanguageOption(BaseModel):
    language_code: str
    label: str


class SubtitleTrackOut(BaseModel):
    id: str
    label: str
    language_code: str
    release: str = ""
    default: bool = False
    url: str = Field(..., description="Opaque first-party /api/stream/sub/{token} WebVTT endpoint")


class StreamResolveResponse(BaseModel):
    tmdb_id: int
    imdb_id: Optional[str] = None
    title: str
    origin_country: str = "KR"
    season: int
    episode: int
    default_sub_lang: str = "en"
    available_audio_languages: List[AvailableAudioLanguage] = []
    subtitle_language_options: List[SubtitleLanguageOption] = []
    servers: List[StreamServer] = []
    subtitles: List[SubtitleTrackOut] = []