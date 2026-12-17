import React from "react";
import { searchCatalogServer } from "@/lib/server-api";
import DramaCardItem from "@/components/home/DramaCardItem";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const trimmed = q.trim();
  const results = trimmed ? await searchCatalogServer(trimmed, 1) : [];

  return (
    <div className="mx-auto max-w-[1440px] px-5 md:px-10 pt-28 pb-16 min-h-[75vh]">
      <h1 className="text-2xl sm:text-3xl font-black text-white">
        {trimmed ? `Search Results for "${trimmed}"` : "Search Asian Dramas"}
      </h1>
      <p className="mt-1 text-sm text-zinc-400">
        {results.length} live-action dramas matched
      </p>

      {results.length > 0 ? (
        <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {results.map((drama) => (
            <DramaCardItem key={drama.id} drama={drama} />
          ))}
        </div>
      ) : (
        <div className="mt-12 rounded-2xl border border-white/10 bg-zinc-900/40 p-10 text-center text-sm text-zinc-400">
          No dramas matched your query. Try an English or native Korean, Chinese, Thai, or Japanese title.
        </div>
      )}
    </div>
  );
}