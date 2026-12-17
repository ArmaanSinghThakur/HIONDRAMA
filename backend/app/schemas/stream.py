from typing import List, Optional
from pydantic import BaseModel, Field


class StreamQuality(BaseModel):
    quality: str = "HD"
    height: Optional[int] = None
    bandwidth: Optional[int] = None
    manifest_url: str


class StreamServer(BaseModel):
    provider_id: str
    server_name: str
    kind: str = "embed"
    format: str = "iframe"
    working: bool = True
    supports_audio_switch: bool = False
    status_message: str = "Ready"
    manifest_url: Optional[str] = None
    embed_url: Optional[str] = None
    qualities: List[StreamQuality] = Field(default_factory=list)


class AvailableAudioLanguage(BaseModel):
    language_code: str
    label: str
    is_original: bool = False


class AudioLanguageGroup(BaseModel):
    language_code: str
    label: str
    is_original: bool = False
    servers: List[StreamServer] = Field(default_factory=list)


class SubtitleTrackOut(BaseModel):
    id: str
    label: str
    language_code: str = "en"
    provider_id: str = "hion_nova"
    matches_provider: str = "hion_nova"
    default: bool = False
    url: str


class StreamResolveResponse(BaseModel):
    tmdb_id: int
    title: str
    season: int
    episode: int
    available_audio_languages: List[AvailableAudioLanguage] = Field(default_factory=list)
    audio_groups: List[AudioLanguageGroup] = Field(default_factory=list)
    servers: List[StreamServer] = Field(default_factory=list)
    subtitles: List[SubtitleTrackOut] = Field(default_factory=list)