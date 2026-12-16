"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Info, Play, Star } from "lucide-react";
import type { HeroSlide } from "@/lib/types";

interface Props {
  slides: HeroSlide[];
}

export default function FullscreenHeroCarousel({ slides }: Props) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = slides.length;

  const nextSlide = useCallback(() => {
    if (count <= 1) return;
    setActiveIndex((prev) => (prev + 1) % count);
  }, [count]);

  const prevSlide = useCallback(() => {
    if (count <= 1) return;
    setActiveIndex((prev) => (prev - 1 + count) % count);
  }, [count]);

  useEffect(() => {
    if (paused || count <= 1) return;
    const timer = setInterval(nextSlide, 7500);
    return () => clearInterval(timer);
  }, [paused, count, nextSlide]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") nextSlide();
      if (e.key === "ArrowLeft") prevSlide();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nextSlide, prevSlide]);

  if (!count) return null;

  const active = slides[activeIndex];

  return (
    <section
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative h-[100dvh] min-h-[650px] w-full overflow-hidden bg-[#07080d] select-none"
    >
      {/* Fullscreen Crossfading 4K Backdrop Layers */}
      {slides.map((slide, idx) => {
        const isCurrent = idx === activeIndex;
        const bgSrc = slide.backdrop_url || slide.poster_url || "";
        return (
          <div
            key={slide.id}
            aria-hidden={!isCurrent}
            className={`absolute inset-0 transition-opacity duration-1000 ease-out ${
              isCurrent ? "opacity-100 z-0" : "opacity-0 -z-10 pointer-events-none"
            }`}
          >
            {bgSrc && (
              <img
                src={bgSrc}
                alt={slide.title}
                className={`h-full w-full object-cover object-center transition-transform duration-[9000ms] ease-out ${
                  isCurrent ? "scale-105" : "scale-100"
                }`}
              />
            )}
          </div>
        );
      })}

      {/* Cinema Vignette & Readability Gradients */}
      <div className="absolute inset-0 z-10 bg-gradient-to-r from-[#07080d] via-[#07080d]/70 to-transparent" />
      <div className="absolute inset-0 z-10 bg-gradient-to-t from-[#07080d] via-[#07080d]/25 to-black/30" />

      {/* Main Spotlight Title & CTA Content */}
      <div className="relative z-20 mx-auto flex h-full max-w-[1440px] flex-col justify-end pb-24 pt-28 px-5 md:px-10">
        <div key={active.id} className="max-w-3xl animate-hero-reveal">
          {/* Metadata Pill Bar */}
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <span className="rounded-full bg-rose-500 px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-white shadow-lg shadow-rose-500/25">
              {active.category_badge}
            </span>

            {active.year && (
              <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-zinc-200 backdrop-blur-md">
                {active.year}
              </span>
            )}

            {active.rating > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/15 px-3 py-1 text-xs font-bold text-amber-300 backdrop-blur-md">
                <Star className="h-3.5 w-3.5 fill-amber-300" />
                TMDB {active.rating}
              </span>
            )}

            {active.mdl_rating && (
              <span className="rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-300 backdrop-blur-md">
                MDL {active.mdl_rating}
              </span>
            )}

            {active.genres.map((g) => (
              <span
                key={g}
                className="rounded-full border border-white/10 bg-black/40 px-3 py-1 text-xs text-zinc-300 backdrop-blur-sm"
              >
                {g}
              </span>
            ))}
          </div>

          {/* Native Script / Original Title Accent */}
          {active.original_title && active.original_title !== active.title && (
            <p className="mb-1.5 text-sm md:text-base font-semibold tracking-widest text-rose-300/90 uppercase">
              {active.original_title}
            </p>
          )}

          {/* Oversized Fullscreen Hero Title Effect */}
          <h1 className="hero-glow-title text-4xl sm:text-6xl lg:text-7xl font-black tracking-tight text-white leading-[1.04]">
            {active.title}
          </h1>

          {/* Curated MDL Tags */}
          {active.tags && active.tags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {active.tags.slice(0, 4).map((tag) => (
                <span
                  key={tag}
                  className="text-xs font-medium text-rose-200/80 before:content-['#'] before:text-rose-400"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Synopsis */}
          <p className="mt-4 max-w-2xl line-clamp-3 text-sm sm:text-base md:text-lg text-zinc-200/90 leading-relaxed">
            {active.overview}
          </p>

          {/* Primary Action Buttons */}
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Link
              href={`/watch/${active.id}?season=1&episode=1`}
              className="inline-flex items-center gap-2.5 rounded-full bg-rose-500 px-7 py-3.5 text-sm sm:text-base font-extrabold text-white shadow-xl shadow-rose-500/30 transition hover:bg-rose-600 hover:scale-[1.02]"
            >
              <Play className="h-5 w-5 fill-white" />
              Watch Episode 1
            </Link>

            <Link
              href={`/drama/${active.id}`}
              className="inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-white/10 px-6 py-3.5 text-sm sm:text-base font-bold text-white backdrop-blur-md transition hover:bg-white/20"
            >
              <Info className="h-5 w-5" />
              Episodes & Details
            </Link>
          </div>
        </div>

        {/* Bottom Interactive Carousel Strip + Prev/Next Controls */}
        <div className="mt-10 flex items-end justify-between gap-4">
          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1">
            {slides.map((s, idx) => {
              const activeCard = idx === activeIndex;
              return (
                <button
                  key={s.id}
                  onClick={() => setActiveIndex(idx)}
                  className={`group relative flex items-center gap-3 rounded-xl border p-2 text-left transition-all cursor-pointer ${
                    activeCard
                      ? "w-56 sm:w-64 border-rose-400 bg-black/75 shadow-lg shadow-rose-500/20"
                      : "w-12 sm:w-44 border-white/10 bg-black/40 opacity-70 hover:opacity-100"
                  }`}
                >
                  {s.poster_url && (
                    <img
                      src={s.poster_url}
                      alt={s.title}
                      className="h-12 w-9 shrink-0 rounded-md object-cover"
                    />
                  )}
                  <div className={`${activeCard ? "block" : "hidden sm:block"} overflow-hidden`}>
                    <p className="truncate text-[10px] font-bold uppercase tracking-wider text-rose-400">
                      {s.category_badge}
                    </p>
                    <p className="truncate text-xs font-bold text-white">{s.title}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-2">
            <button
              onClick={prevSlide}
              aria-label="Previous featured drama"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-md transition hover:border-rose-400 hover:bg-rose-500 cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              onClick={nextSlide}
              aria-label="Next featured drama"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/50 text-white backdrop-blur-md transition hover:border-rose-400 hover:bg-rose-500 cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}