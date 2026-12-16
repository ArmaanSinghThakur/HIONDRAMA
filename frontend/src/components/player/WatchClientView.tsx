"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Search, Star } from "lucide-react";
import type { DramaDetail, EpisodeItem, WatchProgressItem } from "@/lib/types";
import { getDramaWatchProgress, subscribeWatchHistory } from "@/lib/watch-history";
import HiOnDramaPlayer from "./HiOnDramaPlayer";

interface Props {
  tmdbId: number;
  season: number;
  episode: number;
  resumeTimeSec?: number;
  drama: DramaDetail | null;
}

export default function WatchClientView({
  tmdbId,
  season,
  episode,
  resumeTimeSec = 0,
  drama,
}: Props) {
  const [theaterWide, setTheaterWide] = useState(false);
  const [epFilter, setEpFilter] = useState("");
  const [savedEntry, setSavedEntry] = useState<WatchProgressItem | null>(null);

  useEffect(() => {
    const sync = () => setSavedEntry(getDramaWatchProgress(tmdbId));
    sync();
    return subscribeWatchHistory(sync);
  }, [tmdbId]);

  const title = drama?.title || `Drama #${tmdbId}`;
  const episodes: EpisodeItem[] = useMemo(() => {
    if (drama?.episodes && drama.episodes.length > 0) return drama.episodes;
    return Array.from({ length: 16 }, (_, idx) => ({
      episode_number: idx + 1,
      season_number: season,
      name: `Episode ${idx + 1}`,
      overview: "",
    }));
  }, [drama, season]);

  const filteredEpisodes = useMemo(() => {
    const q = epFilter.trim().toLowerCase();
    if (!q) return episodes;
    return episodes.filter(
      (ep) =>
        String(ep.episode_number).includes(q) ||
        (ep.name || "").toLowerCase().includes(q)
    );
  }, [episodes, epFilter]);

  const currentEp = episodes.find((e) => e.episode_number === episode);
  const hasPrev = episode > 1;
  const hasNext = episodes.some((e) => e.episode_number === episode + 1);

  return (
    <div className="mx-auto max-w-[1520px] px-4 md:px-8 pt-24 pb-16">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/drama/${tmdbId}?season=${season}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-1 text-xs font-bold text-rose-400 transition hover:bg-rose-500 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Drama Details
            </Link>

            {drama?.category_badge && (
              <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-3 py-1 text-xs font-bold text-rose-300">
                {drama.category_badge}
              </span>
            )}

            {drama?.mdl_rating && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 border border-sky-400/30 px-3 py-1 text-xs font-bold text-sky-300">
                <Star className="h-3 w-3 fill-sky-300" />
                MDL {drama.mdl_rating}
              </span>
            )}
          </div>

          <h1 className="mt-2.5 text-2xl sm:text-3xl font-black tracking-tight text-white">
            {title}{" "}
            <span className="text-rose-400">
              · S{season} EP{episode}
            </span>
            {currentEp?.name && currentEp.name !== `Episode ${episode}` ? (
              <span className="text-zinc-400 font-semibold text-lg"> — {currentEp.name}</span>
            ) : null}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          {hasPrev && (
            <Link
              href={`/watch/${tmdbId}?season=${season}&episode=${episode - 1}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-4 py-2.5 text-xs font-extrabold text-zinc-200 transition hover:border-rose-400 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" /> Prev Episode
            </Link>
          )}
          {hasNext && (
            <Link
              href={`/watch/${tmdbId}?season=${season}&episode=${episode + 1}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-rose-500/25 transition hover:bg-rose-600"
            >
              Next Episode <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={theaterWide ? "lg:col-span-12" : "lg:col-span-8 xl:col-span-9"}>
          <HiOnDramaPlayer
            tmdbId={tmdbId}
            season={season}
            episode={episode}
            resumeTimeSec={resumeTimeSec}
            dramaMeta={drama}
            episodeName={currentEp?.name || `Episode ${episode}`}
            stillUrl={currentEp?.still_url || drama?.backdrop_url || null}
            totalEpisodesInSeason={episodes.length}
            theaterWide={theaterWide}
            onToggleTheater={() => setTheaterWide((w) => !w)}
          />

          <div className="mt-5 rounded-2xl border border-white/10 bg-[#0d101a] p-5">
            {drama?.seasons && drama.seasons.length > 1 && (
              <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 mr-1">
                  Switch Season:
                </span>
                {drama.seasons.map((s) => (
                  <Link
                    key={s.season_number}
                    href={`/watch/${tmdbId}?season=${s.season_number}&episode=1`}
                    className={`rounded-full px-3.5 py-1 text-xs font-bold transition ${
                      s.season_number === season
                        ? "bg-rose-500 text-white"
                        : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    {s.name}
                  </Link>
                ))}
              </div>
            )}

            <p className="text-xs font-extrabold uppercase tracking-wider text-rose-400">
              Season {season} · Episode {episode} Overview
            </p>
            <p className="mt-1.5 text-sm text-zinc-300 leading-relaxed">
              {currentEp?.overview || drama?.overview || "Select an episode on the right to jump straight into playback."}
            </p>
          </div>
        </div>

        <aside
          className={`${
            theaterWide ? "lg:col-span-12" : "lg:col-span-4 xl:col-span-3"
          } rounded-2xl border border-white/10 bg-[#0d101a] p-4 max-h-[700px] flex flex-col`}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-white">
              Episodes ({episodes.length})
            </h2>
            <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-300">
              Season {season}
            </span>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={epFilter}
              onChange={(e) => setEpFilter(e.target.value)}
              placeholder="Filter episode # or title..."
              className="w-full rounded-xl border border-white/10 bg-zinc-900/90 pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 outline-none focus:border-rose-400"
            />
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto pr-1">
            {filteredEpisodes.map((ep) => {
              const active = ep.episode_number === episode;
              const isSavedEp =
                savedEntry &&
                savedEntry.season === season &&
                savedEntry.episode === ep.episode_number;

              return (
                <Link
                  key={ep.episode_number}
                  href={`/watch/${tmdbId}?season=${season}&episode=${ep.episode_number}`}
                  className={`group relative flex items-center gap-3 overflow-hidden rounded-xl border p-2.5 transition ${
                    active
                      ? "border-rose-500 bg-rose-500/15 shadow-md shadow-rose-500/10"
                      : "border-white/5 bg-zinc-900/65 hover:border-white/20 hover:bg-zinc-900"
                  }`}
                >
                  <div
                    className={`flex h-10 w-11 shrink-0 items-center justify-center rounded-lg text-xs font-black ${
                      active
                        ? "bg-rose-500 text-white"
                        : "bg-black/50 text-zinc-300 group-hover:text-rose-400"
                    }`}
                  >
                    {active ? <Play className="h-4 w-4 fill-white" /> : `E${ep.episode_number}`}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-xs font-bold ${
                        active ? "text-rose-300" : "text-zinc-100 group-hover:text-white"
                      }`}
                    >
                      {ep.name || `Episode ${ep.episode_number}`}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                      {ep.runtime ? `${ep.runtime} min` : `Episode ${ep.episode_number}`}
                      {isSavedEp ? ` · ${savedEntry.progressPercent}% watched` : ""}
                    </p>
                  </div>

                  {isSavedEp && (
                    <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
                      <div
                        className="h-full bg-rose-500"
                        style={{ width: `${savedEntry.progressPercent}%` }}
                      />
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}