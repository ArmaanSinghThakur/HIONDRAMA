import React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { getDramaDetailServer } from "@/lib/server-api";
import HiOnDramaPlayer from "@/components/player/HiOnDramaPlayer";
import type { DramaDetail } from "@/lib/types";

export default async function WatchDramaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ season?: string; episode?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tmdbId = Number(id);
  const season = Math.max(1, Number(sp.season || "1"));
  const episode = Math.max(1, Number(sp.episode || "1"));

  let drama: DramaDetail | null = null;
  try {
    drama = await getDramaDetailServer(tmdbId, season);
  } catch {
    drama = null;
  }

  const title = drama?.title || `Drama #${tmdbId}`;
  const episodes =
    drama?.episodes && drama.episodes.length > 0
      ? drama.episodes
      : Array.from({ length: 16 }, (_, idx) => ({
          episode_number: idx + 1,
          season_number: season,
          name: `Episode ${idx + 1}`,
          overview: "",
        }));

  const currentEp = episodes.find((e) => e.episode_number === episode);
  const hasPrev = episode > 1;
  const hasNext = episodes.some((e) => e.episode_number === episode + 1);

  return (
    <div className="mx-auto max-w-[1440px] px-4 md:px-8 pt-24 pb-16">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href={`/drama/${tmdbId}?season=${season}`}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to {title}
          </Link>
          <h1 className="mt-1 text-xl sm:text-2xl font-black text-white">
            {title}{" "}
            <span className="text-rose-400">
              · S{season} EP{episode}
            </span>
            {currentEp?.name && currentEp.name !== `Episode ${episode}` ? (
              <span className="text-zinc-400 font-semibold text-base"> — {currentEp.name}</span>
            ) : null}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {hasPrev && (
            <Link
              href={`/watch/${tmdbId}?season=${season}&episode=${episode - 1}`}
              className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-zinc-900 px-3.5 py-2 text-xs font-bold text-zinc-200 hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" /> Prev Ep
            </Link>
          )}
          {hasNext && (
            <Link
              href={`/watch/${tmdbId}?season=${season}&episode=${episode + 1}`}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-600"
            >
              Next Ep <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-9">
          <HiOnDramaPlayer tmdbId={tmdbId} season={season} episode={episode} />
          {currentEp?.overview && (
            <div className="mt-4 rounded-xl border border-white/10 bg-zinc-900/40 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Episode {episode} Synopsis
              </p>
              <p className="mt-1 text-sm text-zinc-300">{currentEp.overview}</p>
            </div>
          )}
        </div>

        <aside className="lg:col-span-3 rounded-2xl border border-white/10 bg-[#0d101a] p-4 max-h-[640px] flex flex-col">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-zinc-300">
              Season {season} Episodes
            </h2>
            <span className="text-xs text-zinc-500">{episodes.length} total</span>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-3 gap-2 overflow-y-auto pr-1">
            {episodes.map((ep) => {
              const active = ep.episode_number === episode;
              return (
                <Link
                  key={ep.episode_number}
                  href={`/watch/${tmdbId}?season=${season}&episode=${ep.episode_number}`}
                  className={`flex items-center justify-center rounded-xl py-2.5 text-xs font-extrabold transition ${
                    active
                      ? "bg-rose-500 text-white shadow-md shadow-rose-500/30"
                      : "border border-white/5 bg-zinc-900 text-zinc-300 hover:border-rose-500/40 hover:text-white"
                  }`}
                >
                  EP {ep.episode_number}
                </Link>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}