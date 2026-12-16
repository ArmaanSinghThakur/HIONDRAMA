"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Play,
  SkipForward,
  Trash2,
  X,
} from "lucide-react";
import type { WatchProgressItem } from "@/lib/types";
import {
  clearAllWatchProgress,
  formatSecondsToClock,
  getContinueWatchingList,
  removeWatchProgress,
  subscribeWatchHistory,
} from "@/lib/watch-history";

export default function ContinueWatchingRow() {
  const [items, setItems] = useState<WatchProgressItem[]>([]);
  const [mounted, setMounted] = useState(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
    const sync = () => setItems(getContinueWatchingList());
    sync();
    return subscribeWatchHistory(sync);
  }, []);

  const scrollByAmount = (direction: "left" | "right") => {
    const el = scrollerRef.current;
    if (!el) return;
    const offset = direction === "left" ? -el.clientWidth * 0.75 : el.clientWidth * 0.75;
    el.scrollBy({ left: offset, behavior: "smooth" });
  };

  if (!mounted || items.length === 0) return null;

  return (
    <section className="pb-8 pt-2 border-b border-white/10 mb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2">
            <History className="h-5 w-5 text-rose-400" />
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Continue Watching
            </h2>
            <span className="rounded-full bg-rose-500/15 border border-rose-500/30 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
              {items.length}
            </span>
          </div>
          <p className="mt-0.5 text-xs sm:text-sm text-zinc-400">
            Pick up right where you left off across your active Asian dramas
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => scrollByAmount("left")}
            aria-label="Scroll Continue Watching left"
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-zinc-900 text-zinc-200 transition hover:border-rose-500/50 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => scrollByAmount("right")}
            aria-label="Scroll Continue Watching right"
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-zinc-900 text-zinc-200 transition hover:border-rose-500/50 hover:text-white cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => clearAllWatchProgress()}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-900/90 px-3.5 py-1.5 text-xs font-bold text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear History
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-4 overflow-x-auto no-scrollbar scroll-smooth pb-2"
      >
        {items.map((item) => {
          const isCompletedEp =
            item.progressPercent >= 92 &&
            item.episode < item.totalEpisodesInSeason;

          const targetEp = isCompletedEp ? item.episode + 1 : item.episode;
          const resumeQuery =
            !isCompletedEp && item.currentTimeSec > 15
              ? `&t=${item.currentTimeSec}`
              : "";
          const watchHref = `/watch/${item.tmdbId}?season=${item.season}&episode=${targetEp}${resumeQuery}`;
          const thumb =
            item.stillUrl || item.backdropUrl || item.posterUrl || "";

          return (
            <div
              key={item.tmdbId}
              className="group relative w-[270px] sm:w-[310px] shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-[#10131f] transition duration-300 hover:-translate-y-1 hover:border-rose-500/50 hover:shadow-xl hover:shadow-rose-500/15"
            >
              {/* Remove Single Item Button */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  removeWatchProgress(item.tmdbId);
                }}
                title="Remove from Continue Watching"
                className="absolute right-2.5 top-2.5 z-30 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-zinc-300 opacity-0 backdrop-blur-md border border-white/15 transition group-hover:opacity-100 hover:bg-rose-500 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>

              <Link href={watchHref} className="block">
                {/* 16:9 Episode Still / Backdrop Thumbnail */}
                <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={item.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-zinc-500">
                      {item.title}
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />

                  {/* Top-Left Episode / Up-Next Pill */}
                  <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                    {isCompletedEp ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold uppercase text-zinc-950 shadow">
                        <SkipForward className="h-3 w-3" />
                        Up Next · S{item.season} EP{targetEp}
                      </span>
                    ) : (
                      <span className="rounded-md bg-rose-500 px-2 py-0.5 text-[10px] font-extrabold uppercase text-white shadow">
                        S{item.season} · EP{item.episode}
                      </span>
                    )}
                    <span className="rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-bold text-zinc-200 backdrop-blur-md border border-white/10">
                      {item.categoryBadge}
                    </span>
                  </div>

                  {/* Center Hover Resume Icon */}
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/40">
                      <Play className="h-5 w-5 fill-white ml-0.5" />
                    </span>
                  </div>

                  {/* Bottom Timestamp & Percentage Overlay */}
                  <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between text-[11px] font-semibold text-zinc-200">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3 text-rose-400" />
                      {item.currentTimeSec > 0
                        ? `${formatSecondsToClock(item.currentTimeSec)} / ${formatSecondsToClock(
                            item.durationSec
                          )}`
                        : isCompletedEp
                        ? `Finished EP${item.episode}`
                        : "Started watching"}
                    </span>
                    <span className="text-rose-300 font-bold">
                      {isCompletedEp ? "Next Ready" : `${item.progressPercent}%`}
                    </span>
                  </div>

                  {/* Bottom Progress Track */}
                  <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
                    <div
                      className={`h-full transition-all ${
                        isCompletedEp ? "bg-emerald-400" : "bg-rose-500"
                      }`}
                      style={{ width: `${isCompletedEp ? 100 : item.progressPercent}%` }}
                    />
                  </div>
                </div>

                {/* Card Footer Info */}
                <div className="p-3.5">
                  <h3 className="truncate text-sm font-extrabold text-white group-hover:text-rose-400 transition-colors">
                    {item.title}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-zinc-400">
                    {isCompletedEp
                      ? `Continue to Episode ${targetEp}`
                      : item.episodeName && item.episodeName !== `Episode ${item.episode}`
                      ? `EP${item.episode}: ${item.episodeName}`
                      : `Resume Season ${item.season}, Episode ${item.episode}`}
                  </p>
                </div>
              </Link>
            </div>
          );
        })}
      </div>
    </section>
  );
}