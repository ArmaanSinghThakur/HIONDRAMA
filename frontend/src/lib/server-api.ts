export interface StreamQuality {
  quality: string;
  height?: number | null;
  bandwidth?: number | null;
  manifest_url: string;
}

export interface StreamServer {
  provider_id: string;
  server_name: string;
  kind: "embed" | "native";
  format: string;
  working: boolean;
  supports_audio_switch: boolean;
  status_message: string;
  manifest_url?: string | null;
  embed_url?: string | null;
  qualities: StreamQuality[];
}

export interface AvailableAudioLanguage {
  language_code: string;
  label: string;
  is_original: boolean;
}

export interface AudioLanguageGroup {
  language_code: string;
  label: string;
  is_original: boolean;
  servers: StreamServer[];
}

export interface SubtitleTrackOut {
  id: string;
  label: string;
  language_code: string;
  provider_id: string;
  matches_provider: string;
  default: boolean;
  url: string;
}

export interface StreamResolveResponse {
  tmdb_id: number;
  title: string;
  season: number;
  episode: number;
  available_audio_languages: AvailableAudioLanguage[];
  audio_groups: AudioLanguageGroup[];
  servers: StreamServer[];
  subtitles: SubtitleTrackOut[];
}

export function getApiBaseUrl(): string {
  const url =
    process.env.INTERNAL_API_BASE_URL ||
    process.env.NEXT_PUBLIC_API_BASE_URL ||
    "http://127.0.0.1:8086";
  return url.replace(/\/+$/, "");
}

async function fetchFastApiJson<T>(path: string, timeoutMs = 15000): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = path.startsWith("http") ? path : `${baseUrl}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = { Accept: "application/json" };
  const secret = process.env.INTERNAL_API_SECRET;
  if (secret) {
    headers["X-Internal-Secret"] = secret;
    headers["X-API-Key"] = secret;
    headers["Authorization"] = `Bearer ${secret}`;
  }

  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      next: { revalidate: 21600 },
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`FastAPI HTTP ${res.status}: ${text || res.statusText}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Backend timed out after ${timeoutMs / 1000}s`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function getHomeFeed<T = unknown>(): Promise<T> {
  return fetchFastApiJson<T>("/api/v1/catalog/home");
}
export async function getCategoryCatalog<T = unknown>(slug: string, page = 1): Promise<T> {
  return fetchFastApiJson<T>(`/api/v1/catalog/category/${encodeURIComponent(slug)}?page=${page}`);
}
export async function searchCatalog<T = unknown>(query: string, page = 1): Promise<T> {
  return fetchFastApiJson<T>(`/api/v1/catalog/search?q=${encodeURIComponent(query)}&page=${page}`);
}
export async function getDramaDetail<T = unknown>(tmdbId: number | string, season = 1): Promise<T> {
  return fetchFastApiJson<T>(`/api/v1/drama/${tmdbId}?season=${season}`);
}
export async function resolveStream(
  tmdbId: number | string,
  season = 1,
  episode = 1,
  subLang = "en"
): Promise<StreamResolveResponse> {
  return fetchFastApiJson<StreamResolveResponse>(
    `/api/v1/stream/resolve/${tmdbId}?season=${season}&episode=${episode}&sub_lang=${encodeURIComponent(subLang)}`
  );
}

// Backwards-compatible aliases
export const getHomeFeedServer = getHomeFeed;
export const getCategoryCatalogServer = getCategoryCatalog;
export const searchCatalogServer = searchCatalog;
export const getDramaDetailServer = getDramaDetail;
export const resolveStreamServer = resolveStream;