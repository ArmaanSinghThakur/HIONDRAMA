export const revalidate = 21600;

import React from "react";
import Link from "next/link";
import { Star, Calendar, Layers } from "lucide-react";
import { getDramaDetailServer } from "@/lib/server-api";
import DramaCardItem from "@/components/home/DramaCardItem";
import ResumeDramaButton from "@/components/home/ResumeDramaButton";

export default async function DramaDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ season?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tmdbId = Number(id);
  const seasonNum = Math.max(1, Number(sp.season || "1"));

  const drama = await getDramaDetailServer(tmdbId, seasonNum);
  const firstEp = drama.episodes[0]?.episode_number || 1;

  return (
    <div className="pb-16">
      <div className="relative min-h-[540px] w-full overflow-hidden pt-28 pb-12 flex items-end">
        {(drama.backdrop_url || drama.poster_url) && (
          <img
            src={drama.backdrop_url || drama.poster_url || ""}
            alt={drama.title}
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#07080d] via-[#07080d]/75 to-black/60" />

        <div className="relative z-10 mx-auto flex max-w-[1440px] flex-col md:flex-row items-start md:items-end gap-8 px-5 md:px-10">
          {drama.poster_url && (
            <img
              src={drama.poster_url}
              alt={drama.title}
              className="w-44 sm:w-56 shrink-0 rounded-2xl border border-white/15 shadow-2xl"
            />
          )}

          <div className="max-w-3xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-rose-500 px-3 py-1 text-xs font-extrabold text-white">
                {drama.category_badge}
              </span>
              {drama.status && (
                <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-zinc-200">
                  {drama.status}
                </span>
              )}
              {drama.rating > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 border border-amber-400/30 px-3 py-1 text-xs font-bold text-amber-300">
                  <Star className="h-3.5 w-3.5 fill-amber-300" />
                  TMDB {drama.rating}
                </span>
              )}
              {drama.mdl_rating && (
                <span className="rounded-full bg-sky-500/15 border border-sky-400/30 px-3 py-1 text-xs font-bold text-sky-300">
                  MyDramaList {drama.mdl_rating}
                </span>
              )}
            </div>

            {drama.original_title && drama.original_title !== drama.title && (
              <p className="text-sm font-semibold text-rose-300">{drama.original_title}</p>
            )}
            <h1 className="mt-1 text-3xl sm:text-5xl font-black text-white">{drama.title}</h1>

            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-zinc-400">
              {drama.year && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5" /> {drama.year}
                </span>
              )}
              {drama.episode_count && (
                <span className="inline-flex items-center gap-1">
                  <Layers className="h-3.5 w-3.5" /> {drama.episode_count} Episodes
                </span>
              )}
              {drama.genres.map((g) => (
                <span key={g} className="text-zinc-300">
                  Â· {g}
                </span>
              ))}
            </div>

            <p className="mt-4 text-sm sm:text-base text-zinc-200/90 leading-relaxed">
              {drama.overview}
            </p>

            {drama.aliases.length > 0 && (
              <p className="mt-3 text-xs text-zinc-400">
                <span className="font-bold text-zinc-300">Also Known As: </span>
                {drama.aliases.slice(0, 5).join(" Â· ")}
              </p>
            )}

            <div className="mt-6">
              <ResumeDramaButton
                tmdbId={drama.id}
                defaultSeason={seasonNum}
                defaultEpisode={firstEp}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] px-5 md:px-10 mt-8">
        {drama.seasons.length > 1 && (
          <div className="mb-6 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 mr-2">
              Seasons:
            </span>
            {drama.seasons.map((s) => (
              <Link
                key={s.season_number}
                href={`/drama/${drama.id}?season=${s.season_number}`}
                className={`rounded-full px-4 py-1.5 text-xs font-bold transition ${
                  s.season_number === seasonNum
                    ? "bg-rose-500 text-white"
                    : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {s.name} ({s.episode_count} Eps)
              </Link>
            ))}
          </div>
        )}

        <h2 className="mb-4 text-xl sm:text-2xl font-extrabold text-white">
          Episodes ({drama.episodes.length})
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {drama.episodes.map((ep) => (
            <Link
              key={ep.episode_number}
              href={`/watch/${drama.id}?season=${seasonNum}&episode=${ep.episode_number}`}
              className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-900/60 transition hover:border-rose-500/50"
            >
              <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                {ep.still_url || drama.backdrop_url ? (
                  <img
                    src={ep.still_url || drama.backdrop_url || ""}
                    alt={ep.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : null}
                <span className="absolute left-2.5 top-2.5 rounded-md bg-black/80 px-2.5 py-1 text-xs font-extrabold text-rose-400">
                  EP {ep.episode_number}
                </span>
                {ep.runtime && (
                  <span className="absolute bottom-2 right-2 rounded bg-black/80 px-2 py-0.5 text-[11px] text-zinc-300">
                    {ep.runtime}m
                  </span>
                )}
              </div>
              <div className="p-3.5">
                <h3 className="line-clamp-1 text-sm font-bold text-white group-hover:text-rose-400">
                  {ep.name}
                </h3>
                {ep.overview && (
                  <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{ep.overview}</p>
                )}
              </div>
            </Link>
          ))}
        </div>

        {drama.cast.length > 0 && (
          <div className="mt-12">
            <h2 className="mb-4 text-xl font-extrabold text-white">Cast</h2>
            <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2">
              {drama.cast.map((c) => (
                <div
                  key={c.id}
                  className="w-32 shrink-0 rounded-xl border border-white/5 bg-zinc-900/50 p-3 text-center"
                >
                  {c.profile_url ? (
                    <img
                      src={c.profile_url}
                      alt={c.name}
                      loading="lazy"
                      className="mx-auto h-20 w-20 rounded-full object-cover"
                    />
                  ) : (
                    <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-zinc-800 text-xs font-bold text-zinc-400">
                      {c.name.slice(0, 2)}
                    </div>
                  )}
                  <p className="mt-2 truncate text-xs font-bold text-zinc-100">{c.name}</p>
                  <p className="truncate text-[11px] text-zinc-400">{c.character}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {drama.recommendations.length > 0 && (
          <div className="mt-12">
            <h2 className="mb-4 text-xl font-extrabold text-white">You May Also Like</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {drama.recommendations.slice(0, 6).map((rec) => (
                <DramaCardItem key={rec.id} drama={rec} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}