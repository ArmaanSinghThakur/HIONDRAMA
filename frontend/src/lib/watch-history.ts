import type { WatchProgressItem } from "./types";

const STORAGE_KEY = "hiondrama_continue_watching_v1";
const UPDATE_EVENT = "hiondrama:watch-history-updated";
const MAX_HISTORY_ITEMS = 24;

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

/**
 * Mitigates #16 (Prototype Pollution):
 * JSON.parse reviver that strips __proto__, constructor, and prototype keys at every nesting depth.
 */
export function safeJsonParse<T = unknown>(raw: string): T | null {
  try {
    return JSON.parse(raw, (key, value) => {
      if (FORBIDDEN_PROTO_KEYS.has(key)) {
        return undefined;
      }
      return value;
    }) as T;
  } catch {
    return null;
  }
}

/**
 * Mitigates #20 (Spotify Unicode exploit) & #2 (Oversized string inputs)
 */
export function normalizeSafeText(input: string, maxLen = 100): string {
  if (!input || typeof input !== "string") return "";
  return input.normalize("NFKC").replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim().slice(0, maxLen);
}

/**
 * Mitigates #13 (Predictable Math.random() tokens) using Web Crypto CSPRNG
 */
export function generateCryptoId(prefix = "hion"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}`;
}

export function getContinueWatchingList(): WatchProgressItem[] {
  if (!isBrowser()) return [];
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  const parsed = safeJsonParse<WatchProgressItem[]>(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.tmdbId === "number" &&
        Number.isFinite(item.tmdbId)
    )
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function getDramaWatchProgress(tmdbId: number): WatchProgressItem | null {
  const list = getContinueWatchingList();
  return list.find((item) => item.tmdbId === tmdbId) || null;
}

export function upsertWatchProgress(
  partial: Omit<WatchProgressItem, "updatedAt" | "progressPercent"> & {
    progressPercent?: number;
  }
): WatchProgressItem[] {
  if (!isBrowser()) return [];
  const list = getContinueWatchingList();
  const existing = list.find((x) => x.tmdbId === partial.tmdbId);

  const sameEpisode =
    existing &&
    existing.season === partial.season &&
    existing.episode === partial.episode;

  const curSec =
    partial.currentTimeSec > 0
      ? Math.floor(partial.currentTimeSec)
      : sameEpisode
      ? existing.currentTimeSec
      : 0;

  const durSec =
    partial.durationSec > 0
      ? Math.floor(partial.durationSec)
      : sameEpisode && existing.durationSec > 0
      ? existing.durationSec
      : 3600;

  let pct =
    typeof partial.progressPercent === "number"
      ? partial.progressPercent
      : durSec > 0 && curSec > 0
      ? Math.min(99, Math.max(2, Math.round((curSec / durSec) * 100)))
      : sameEpisode && existing.progressPercent > 0
      ? existing.progressPercent
      : 5;

  pct = Math.min(100, Math.max(2, pct));

  const nextItem: WatchProgressItem = {
    tmdbId: partial.tmdbId,
    title: normalizeSafeText(partial.title || existing?.title || `Drama #${partial.tmdbId}`, 120),
    categoryBadge: normalizeSafeText(
      partial.categoryBadge || existing?.categoryBadge || "Asian Drama",
      32
    ),
    posterUrl: partial.posterUrl ?? existing?.posterUrl ?? null,
    backdropUrl: partial.backdropUrl ?? existing?.backdropUrl ?? null,
    stillUrl: partial.stillUrl ?? (sameEpisode ? existing?.stillUrl : null) ?? null,
    season: Math.max(1, Math.min(50, Math.floor(partial.season))),
    episode: Math.max(1, Math.min(500, Math.floor(partial.episode))),
    episodeName: normalizeSafeText(partial.episodeName || `Episode ${partial.episode}`, 120),
    totalEpisodesInSeason:
      partial.totalEpisodesInSeason || existing?.totalEpisodesInSeason || 16,
    currentTimeSec: curSec,
    durationSec: durSec,
    progressPercent: pct,
    preferredProviderId: normalizeSafeText(
      partial.preferredProviderId || existing?.preferredProviderId || "",
      32
    ),
    updatedAt: Date.now(),
  };

  const updated = [
    nextItem,
    ...list.filter((item) => item.tmdbId !== partial.tmdbId),
  ].slice(0, MAX_HISTORY_ITEMS);

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  } catch {}
  return updated;
}

export function removeWatchProgress(tmdbId: number): WatchProgressItem[] {
  if (!isBrowser()) return [];
  const updated = getContinueWatchingList().filter((item) => item.tmdbId !== tmdbId);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  } catch {}
  return updated;
}

export function clearAllWatchProgress(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  } catch {}
}

export function subscribeWatchHistory(callback: () => void): () => void {
  if (!isBrowser()) return () => {};
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === STORAGE_KEY) callback();
  };
  window.addEventListener(UPDATE_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(UPDATE_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function formatSecondsToClock(sec: number): string {
  if (!sec || sec <= 0) return "0:00";
  const total = Math.floor(sec);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function extractPlayerTelemetry(rawData: unknown): {
  currentTime: number;
  duration: number;
} | null {
  let obj: any = null;
  if (typeof rawData === "string") {
    const trimmed = rawData.trim();
    if (!trimmed.startsWith("{") || trimmed.length > 8192) return null;
    obj = safeJsonParse(trimmed);
  } else if (rawData && typeof rawData === "object") {
    obj = rawData;
  }
  if (!obj || typeof obj !== "object") return null;

  const inner = obj.data || obj.payload || obj.progress || obj;
  if (!inner || typeof inner !== "object") return null;

  const cur =
    typeof inner.currentTime === "number"
      ? inner.currentTime
      : typeof inner.watched === "number"
      ? inner.watched
      : typeof inner.time === "number"
      ? inner.time
      : typeof inner.position === "number"
      ? inner.position
      : null;

  const dur =
    typeof inner.duration === "number"
      ? inner.duration
      : typeof inner.total === "number"
      ? inner.total
      : null;

  if (cur !== null && Number.isFinite(cur) && cur >= 0 && cur <= 86400) {
    const validDur = dur && Number.isFinite(dur) && dur > 0 && dur <= 86400 ? dur : 3600;
    return {
      currentTime: cur,
      duration: validDur,
    };
  }

  return null;
}