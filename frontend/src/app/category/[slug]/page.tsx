export const revalidate = 21600;

import React from "react";
import Link from "next/link";
import { Compass, Globe2 } from "lucide-react";
import { getCategoryCatalogServer } from "@/lib/server-api";
import DramaCardItem from "@/components/home/DramaCardItem";
import {
  COUNTRY_FILTERS,
  GENRE_CATEGORIES,
  REGION_CATEGORIES,
} from "@/lib/categories";

const LOCKED_COUNTRY_SLUGS = new Set([
  "k-drama",
  "c-drama",
  "thai-drama",
  "j-drama",
]);

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string; country?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page || "1"));
  const activeCountry = (sp.country || "ALL").toUpperCase();

  const rail = await getCategoryCatalogServer(
    slug,
    page,
    LOCKED_COUNTRY_SLUGS.has(slug) ? undefined : activeCountry
  );

  const countryQs =
    !LOCKED_COUNTRY_SLUGS.has(slug) && activeCountry !== "ALL"
      ? `&country=${activeCountry}`
      : "";

  return (
    <div className="mx-auto max-w-[1440px] px-5 md:px-10 pt-28 pb-16">
      {/* Dual-Row Switcher: Regions + Genres */}
      <div className="mb-8 rounded-2xl border border-white/10 bg-[#0d101b] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-zinc-400 mr-1">
            <Globe2 className="h-3.5 w-3.5 text-rose-400" />
            Regions:
          </span>
          {REGION_CATEGORIES.map((cat) => (
            <Link
              key={cat.slug}
              href={`/category/${cat.slug}`}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                cat.slug === slug
                  ? "bg-rose-500 text-white shadow"
                  : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {cat.shortLabel}
            </Link>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-zinc-400 mr-1">
            <Compass className="h-3.5 w-3.5 text-emerald-400" />
            Genres:
          </span>
          {GENRE_CATEGORIES.map((g) => (
            <Link
              key={g.slug}
              href={`/category/${g.slug}${
                !LOCKED_COUNTRY_SLUGS.has(slug) && activeCountry !== "ALL"
                  ? `?country=${activeCountry}`
                  : ""
              }`}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                g.slug === slug
                  ? "bg-emerald-500 text-zinc-950 shadow"
                  : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {g.shortLabel}
            </Link>
          ))}
        </div>
      </div>

      {/* Header + Server-Side Country Sub-Filter for Genre Pages */}
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-black text-white">{rail.title}</h1>
          {rail.subtitle && <p className="mt-1 text-sm text-zinc-400">{rail.subtitle}</p>}
        </div>

        {!LOCKED_COUNTRY_SLUGS.has(slug) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {COUNTRY_FILTERS.map((cf) => (
              <Link
                key={cf.code}
                href={`/category/${slug}?page=1${
                  cf.code !== "ALL" ? `&country=${cf.code}` : ""
                }`}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  activeCountry === cf.code
                    ? "bg-rose-500 text-white"
                    : "border border-white/10 bg-zinc-900 text-zinc-400 hover:text-white"
                }`}
              >
                {cf.label}
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
        {rail.items.map((drama) => (
          <DramaCardItem key={drama.id} drama={drama} />
        ))}
      </div>

      <div className="mt-10 flex items-center justify-center gap-4">
        {page > 1 && (
          <Link
            href={`/category/${slug}?page=${page - 1}${countryQs}`}
            className="rounded-full border border-white/15 bg-zinc-900 px-5 py-2 text-xs font-bold text-white hover:bg-zinc-800"
          >
            â† Page {page - 1}
          </Link>
        )}
        <span className="text-xs font-semibold text-zinc-400">Page {page}</span>
        <Link
          href={`/category/${slug}?page=${page + 1}${countryQs}`}
          className="rounded-full bg-rose-500 px-5 py-2 text-xs font-bold text-white hover:bg-rose-600"
        >
          Page {page + 1} â†’
        </Link>
      </div>
    </div>
  );
}