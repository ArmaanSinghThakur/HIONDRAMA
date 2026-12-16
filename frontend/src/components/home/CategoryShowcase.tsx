"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Compass, Globe2, Layers, Sparkles } from "lucide-react";
import type { CategoryRail, DramaCard } from "@/lib/types";
import ContinueWatchingRow from "./ContinueWatchingRow";
import DramaRow from "./DramaRow";
import DramaCardItem from "./DramaCardItem";

const REGION_TO_COUNTRY: Record<string, string> = {
  "k-drama": "KR",
  "c-drama": "CN",
  "thai-drama": "TH",
  "j-drama": "JP",
};

export default function CategoryShowcase({ categories }: { categories: CategoryRail[] }) {
  const [selectedRegion, setSelectedRegion] = useState<string>("all");
  const [selectedGenre, setSelectedGenre] = useState<string>("all");

  const regionRails = useMemo(
    () => categories.filter((c) => (c.group || "region") === "region"),
    [categories]
  );

  const genreRails = useMemo(
    () => categories.filter((c) => c.group === "genre"),
    [categories]
  );

  // Deduplicated master pool across all 14 rails for instant zero-latency Region x Genre cross-filtering
  const allUniqueDramas = useMemo(() => {
    const map = new Map<number, DramaCard>();
    for (const rail of categories) {
      for (const item of rail.items) {
        if (!map.has(item.id)) {
          map.set(item.id, item);
        }
      }
    }
    return Array.from(map.values());
  }, [categories]);

  const isAllView = selectedRegion === "all" && selectedGenre === "all";

  const filteredGrid = useMemo(() => {
    if (isAllView) return [];

    // Start from the chosen genre rail if a specific genre is selected, else from the chosen region rail
    let pool: DramaCard[] = [];
    if (selectedGenre !== "all") {
      const gRail = categories.find((c) => c.slug === selectedGenre);
      pool = gRail ? [...gRail.items] : [...allUniqueDramas];
    } else if (selectedRegion !== "all") {
      const rRail = categories.find((c) => c.slug === selectedRegion);
      pool = rRail ? [...rRail.items] : [];
    }

    // Apply cross-axis region filter when both a Region AND a Genre are selected!
    if (selectedGenre !== "all" && selectedRegion !== "all") {
      const targetCountry = REGION_TO_COUNTRY[selectedRegion];
      if (targetCountry) {
        // Also pull matching items from the region rail that share the genre label
        const gRail = categories.find((c) => c.slug === selectedGenre);
        const rRail = categories.find((c) => c.slug === selectedRegion);
        const genreIds = new Set((gRail?.items || []).map((i) => i.id));

        const merged = new Map<number, DramaCard>();
        for (const it of pool) {
          if (it.origin_country === targetCountry) merged.set(it.id, it);
        }
        for (const it of rRail?.items || []) {
          if (genreIds.has(it.id)) merged.set(it.id, it);
        }
        pool = Array.from(merged.values());
      }
    }

    return pool;
  }, [isAllView, selectedGenre, selectedRegion, categories, allUniqueDramas]);

  const activeGenreObj = genreRails.find((g) => g.slug === selectedGenre);
  const activeRegionObj = regionRails.find((r) => r.slug === selectedRegion);

  const exploreFullHref =
    selectedGenre !== "all"
      ? `/category/${selectedGenre}${
          REGION_TO_COUNTRY[selectedRegion]
            ? `?country=${REGION_TO_COUNTRY[selectedRegion]}`
            : ""
        }`
      : selectedRegion !== "all"
      ? `/category/${selectedRegion}`
      : "/category/trending";

  return (
    <div className="mx-auto max-w-[1440px] px-5 md:px-10 py-10">
      <ContinueWatchingRow />

      {/* Dual-Axis Segregation Control Deck */}
      <div className="mb-9 rounded-2xl border border-white/10 bg-[#0d101b]/90 p-4 sm:p-5 shadow-xl backdrop-blur-md">
        {/* Axis 1: Region & Airing Status */}
        <div className="flex flex-wrap items-center gap-2 pb-3.5 border-b border-white/10">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-zinc-400 mr-2">
            <Globe2 className="h-3.5 w-3.5 text-rose-400" />
            Region:
          </span>

          <button
            onClick={() => setSelectedRegion("all")}
            className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition cursor-pointer ${
              selectedRegion === "all"
                ? "bg-rose-500 text-white shadow-md shadow-rose-500/25"
                : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            All Regions
          </button>

          {regionRails.map((r) => (
            <button
              key={r.slug}
              onClick={() => setSelectedRegion(r.slug)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
                selectedRegion === r.slug
                  ? "bg-rose-500 text-white shadow-md shadow-rose-500/25"
                  : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {r.title.split("(")[0].trim()}
            </button>
          ))}
        </div>

        {/* Axis 2: Drama Genre Segregation */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-zinc-400 mr-2">
            <Compass className="h-3.5 w-3.5 text-emerald-400" />
            Genre:
          </span>

          <button
            onClick={() => setSelectedGenre("all")}
            className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition cursor-pointer ${
              selectedGenre === "all"
                ? "bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/25"
                : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
            }`}
          >
            All Genres
          </button>

          {genreRails.map((g) => (
            <button
              key={g.slug}
              onClick={() => setSelectedGenre(g.slug)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
                selectedGenre === g.slug
                  ? "bg-emerald-500 text-zinc-950 shadow-md shadow-emerald-500/25"
                  : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {g.title}
            </button>
          ))}
        </div>
      </div>

      {/* Render All 14 Segregated Rails OR Instant Cross-Filtered Genre/Region Grid */}
      {isAllView ? (
        <div className="space-y-2 divide-y divide-white/5">
          {categories.map((rail) => (
            <DramaRow key={rail.slug} rail={rail} />
          ))}
        </div>
      ) : (
        <div>
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-rose-400">
                <Sparkles className="h-3.5 w-3.5" />
                Segregated Collection
              </div>
              <h2 className="mt-1 text-2xl sm:text-3xl font-black text-white">
                {activeRegionObj ? activeRegionObj.title.split("(")[0].trim() : "All Asian"}
                {activeGenreObj ? ` · ${activeGenreObj.title}` : ""}
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                {activeGenreObj?.subtitle || activeRegionObj?.subtitle}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={() => {
                  setSelectedRegion("all");
                  setSelectedGenre("all");
                }}
                className="rounded-full border border-white/15 bg-zinc-900 px-4 py-2 text-xs font-bold text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                Reset Filters
              </button>

              <Link
                href={exploreFullHref}
                className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-5 py-2 text-xs font-extrabold text-white shadow-lg shadow-rose-500/25 hover:bg-rose-600"
              >
                Full Multi-Page Catalog
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {filteredGrid.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {filteredGrid.map((item) => (
                <DramaCardItem key={item.id} drama={item} />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-zinc-900/45 p-10 text-center">
              <Layers className="mx-auto h-8 w-8 text-rose-400" />
              <p className="mt-3 text-sm font-bold text-white">
                Want deeper pages for this Region + Genre combination?
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Load the dedicated server-side catalog page to query all matching dramas directly.
              </p>
              <Link
                href={exploreFullHref}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-5 py-2 text-xs font-extrabold text-white hover:bg-rose-600"
              >
                Load Full {activeGenreObj?.title || "Category"} Catalog
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}