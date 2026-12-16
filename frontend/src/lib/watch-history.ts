import type { WatchProgressItem } from "./types";

const STORAGE_KEY = "hiondrama_continue_watching_v1";
const UPDATE_EVENT = "hiondrama:watch-history-updated";
const MAX_HISTORY_ITEMS = 24;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function getContinueWatchingList(): WatchProgressItem[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.tmdbId === "number")
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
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
    title: partial.title || existing?.title || `Drama #${partial.tmdbId}`,
    categoryBadge: partial.categoryBadge || existing?.categoryBadge || "Asian Drama",
    posterUrl: partial.posterUrl ?? existing?.posterUrl ?? null,
    backdropUrl: partial.backdropUrl ?? existing?.backdropUrl ?? null,
    stillUrl: partial.stillUrl ?? (sameEpisode ? existing?.stillUrl : null) ?? null,
    season: partial.season,
    episode: partial.episode,
    episodeName: partial.episodeName || `Episode ${partial.episode}`,
    totalEpisodesInSeason:
      partial.totalEpisodesInSeason || existing?.totalEpisodesInSeason || 16,
    currentTimeSec: curSec,
    durationSec: durSec,
    progressPercent: pct,
    preferredProviderId:
      partial.preferredProviderId || existing?.preferredProviderId || "",
    updatedAt: Date.now(),
  };

  const updated = [
    nextItem,
    ...list.filter((item) => item.tmdbId !== partial.tmdbId),
  ].slice(0, MAX_HISTORY_ITEMS);

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  } catch {
    // Ignore quota errors
  }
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

/**
 * Extracts { currentTime, duration } from postMessage events emitted by
 * HiOn Nova (vidlink.pro), HiOn Pulse (player.videasy.net), and HiOn Alpha/Zenith.
 */
export function extractPlayerTelemetry(rawData: unknown): {
  currentTime: number;
  duration: number;
} | null {
  let obj: any = rawData;
  if (typeof rawData === "string") {
    const trimmed = rawData.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;

  // Format 1: VidLink / Videasy MEDIA_DATA or PLAYER_EVENT wrapper
  const inner = obj.data || obj.payload || obj.progress || obj;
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

  if (cur !== null && cur >= 0) {
    return {
      currentTime: cur,
      duration: dur && dur > 0 ? dur : 3600,
    };
  }

  return null;
}