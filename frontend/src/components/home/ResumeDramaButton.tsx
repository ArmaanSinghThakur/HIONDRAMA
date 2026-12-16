"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { History, Play } from "lucide-react";
import type { WatchProgressItem } from "@/lib/types";
import {
  formatSecondsToClock,
  getDramaWatchProgress,
  subscribeWatchHistory,
} from "@/lib/watch-history";

interface Props {
  tmdbId: number;
  defaultSeason: number;
  defaultEpisode: number;
}

export default function ResumeDramaButton({
  tmdbId,
  defaultSeason,
  defaultEpisode,
}: Props) {
  const [saved, setSaved] = useState<WatchProgressItem | null>(null);

  useEffect(() => {
    const sync = () => setSaved(getDramaWatchProgress(tmdbId));
    sync();
    return subscribeWatchHistory(sync);
  }, [tmdbId]);

  if (!saved) {
    return (
      <Link
        href={`/watch/${tmdbId}?season=${defaultSeason}&episode=${defaultEpisode}`}
        className="inline-flex items-center gap-2.5 rounded-full bg-rose-500 px-7 py-3.5 text-sm font-extrabold text-white shadow-xl shadow-rose-500/30 transition hover:bg-rose-600"
      >
        <Play className="h-5 w-5 fill-white" />
        Stream Season {defaultSeason} · Episode {defaultEpisode}
      </Link>
    );
  }

  const isDone =
    saved.progressPercent >= 92 && saved.episode < saved.totalEpisodesInSeason;
  const targetEp = isDone ? saved.episode + 1 : saved.episode;
  const tQuery = !isDone && saved.currentTimeSec > 15 ? `&t=${saved.currentTimeSec}` : "";

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        href={`/watch/${tmdbId}?season=${saved.season}&episode=${targetEp}${tQuery}`}
        className="inline-flex items-center gap-2.5 rounded-full bg-rose-500 px-7 py-3.5 text-sm font-extrabold text-white shadow-xl shadow-rose-500/30 transition hover:bg-rose-600"
      >
        <History className="h-5 w-5" />
        {isDone
          ? `Continue S${saved.season} · EP${targetEp}`
          : `Resume S${saved.season} · EP${saved.episode}${
              saved.currentTimeSec > 15
                ? ` (${formatSecondsToClock(saved.currentTimeSec)})`
                : ""
            }`}
      </Link>

      {(saved.episode !== defaultEpisode || saved.season !== defaultSeason) && (
        <Link
          href={`/watch/${tmdbId}?season=${defaultSeason}&episode=${defaultEpisode}`}
          className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-5 py-3.5 text-xs font-bold text-zinc-200 backdrop-blur-md transition hover:bg-white/20"
        >
          <Play className="h-4 w-4" />
          Start from S{defaultSeason} · EP{defaultEpisode}
        </Link>
      )}
    </div>
  );
}