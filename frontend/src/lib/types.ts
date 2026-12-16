export interface DramaCard {
  id: number;
  title: string;
  original_title: string;
  origin_country: string;
  category_badge: string;
  genres?: string[];
  year: string;
  rating: number;
  mdl_rating?: number | null;
  poster_url?: string | null;
  backdrop_url?: string | null;
}

export interface HeroSlide extends DramaCard {
  overview: string;
  genres: string[];
  tags: string[];
  episode_count?: number | null;
  status: string;
  aliases: string[];
}

export interface CategoryRail {
  slug: string;
  title: string;
  subtitle: string;
  group?: "region" | "genre";
  items: DramaCard[];
}

export interface HomeFeedResponse {
  hero_slides: HeroSlide[];
  categories: CategoryRail[];
}

export interface EpisodeItem {
  episode_number: number;
  season_number: number;
  name: string;
  overview: string;
  air_date?: string | null;
  runtime?: number | null;
  still_url?: string | null;
}

export interface SeasonSummary {
  season_number: number;
  name: string;
  episode_count: number;
  air_date?: string | null;
  poster_url?: string | null;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile_url?: string | null;
}

export interface DramaDetail extends HeroSlide {
  mdl_slug?: string | null;
  seasons: SeasonSummary[];
  episodes: EpisodeItem[];
  cast: CastMember[];
  recommendations: DramaCard[];
}

export interface StreamServer {
  provider_id: string;
  server_name: string;
  badge: string;
  max_resolution?: number;
  kind: "embed" | "native";
  format: "iframe" | "hls" | "dash" | "mp4";
  working: boolean;
  supports_audio_switch: boolean;
  supports_sub_lang_param: boolean;
  status_message: string;
  embed_url: string;
}

export interface AvailableAudioLanguage {
  language_code: string;
  label: string;
  is_original: boolean;
}

export interface SubtitleLanguageOption {
  language_code: string;
  label: string;
}

export interface SubtitleTrackOut {
  id: string;
  label: string;
  language_code: string;
  release: string;
  default: boolean;
  url: string;
}

export interface StreamResolveResponse {
  tmdb_id: number;
  imdb_id?: string | null;
  title: string;
  origin_country: string;
  season: number;
  episode: number;
  default_sub_lang: string;
  available_audio_languages: AvailableAudioLanguage[];
  subtitle_language_options: SubtitleLanguageOption[];
  servers: StreamServer[];
  subtitles: SubtitleTrackOut[];
}

export interface WatchProgressItem {
  tmdbId: number;
  title: string;
  categoryBadge: string;
  posterUrl?: string | null;
  backdropUrl?: string | null;
  stillUrl?: string | null;
  season: number;
  episode: number;
  episodeName: string;
  totalEpisodesInSeason: number;
  currentTimeSec: number;
  durationSec: number;
  progressPercent: number;
  preferredProviderId?: string;
  updatedAt: number;
}