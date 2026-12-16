"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Compass, Film, Search, Sparkles } from "lucide-react";
import { GENRE_CATEGORIES, REGION_CATEGORIES } from "@/lib/categories";
import { normalizeSafeText } from "@/lib/watch-history";

export default function Navbar() {
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [query, setQuery] = useState("");
  const [genreMenuOpen, setGenreMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setGenreMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const canonical = normalizeSafeText(query, 64);
    if (!canonical) return;
    router.push(`/search?q=${encodeURIComponent(canonical)}`);
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "bg-[#07080d]/92 backdrop-blur-xl border-b border-white/10 py-3 shadow-2xl"
          : "bg-gradient-to-b from-black/85 via-black/40 to-transparent py-5"
      }`}
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-5 md:px-10">
        <div className="flex items-center gap-7">
          <Link href="/" className="group flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500 text-white shadow-lg shadow-rose-500/30 transition-transform group-hover:scale-105">
              <Film className="h-5 w-5" />
            </span>
            <span className="text-xl font-black tracking-tight text-white">
              HiOn<span className="text-rose-400">Drama</span>
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-5 text-sm font-semibold text-zinc-300">
            {REGION_CATEGORIES.slice(2, 6).map((cat) => (
              <Link
                key={cat.slug}
                href={`/category/${cat.slug}`}
                className="transition-colors hover:text-rose-400"
              >
                {cat.shortLabel}
              </Link>
            ))}

            <div
              ref={dropdownRef}
              className="relative"
              onMouseEnter={() => setGenreMenuOpen(true)}
              onMouseLeave={() => setGenreMenuOpen(false)}
            >
              <button
                type="button"
                onClick={() => setGenreMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-extrabold text-zinc-100 transition hover:border-rose-500/45 hover:text-rose-300 cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5 text-rose-400" />
                Genres
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    genreMenuOpen ? "rotate-180 text-rose-400" : ""
                  }`}
                />
              </button>

              {genreMenuOpen && (
                <div className="absolute left-0 top-full pt-2 w-[440px]">
                  <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/15 bg-[#0d101b]/98 p-3.5 shadow-[0_25px_60px_rgba(0,0,0,0.85)] backdrop-blur-2xl">
                    {GENRE_CATEGORIES.map((g) => (
                      <Link
                        key={g.slug}
                        href={`/category/${g.slug}`}
                        onClick={() => setGenreMenuOpen(false)}
                        className="group flex flex-col rounded-xl border border-white/5 bg-zinc-900/60 p-2.5 transition hover:border-rose-500/45 hover:bg-rose-500/10"
                      >
                        <span className="text-xs font-extrabold text-white group-hover:text-rose-300">
                          {g.shortLabel}
                        </span>
                        <span className="mt-0.5 line-clamp-1 text-[11px] text-zinc-400">
                          {g.description}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </nav>
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
            <input
              type="text"
              maxLength={64}
              value={query}
              onChange={(e) => setQuery(e.target.value.slice(0, 64))}
              placeholder="Search K-Drama, Rom-Com, Thriller..."
              className="w-48 sm:w-64 md:w-72 rounded-full border border-white/15 bg-black/45 pl-10 pr-4 py-2 text-xs sm:text-sm text-white placeholder-zinc-400 backdrop-blur-md outline-none transition focus:border-rose-400 focus:bg-black/75"
            />
          </div>
          <Link
            href="/category/airing-now"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-bold text-rose-300 transition hover:bg-rose-500 hover:text-white"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simulcasts
          </Link>
        </form>
      </div>
    </header>
  );
}