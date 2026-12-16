"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ArrowRight } from "lucide-react";
import type { CategoryRail } from "@/lib/types";
import DramaCardItem from "./DramaCardItem";

export default function DramaRow({ rail }: { rail: CategoryRail }) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByAmount = (direction: "left" | "right") => {
    const el = scrollerRef.current;
    if (!el) return;
    const offset = direction === "left" ? -el.clientWidth * 0.8 : el.clientWidth * 0.8;
    el.scrollBy({ left: offset, behavior: "smooth" });
  };

  if (!rail.items.length) return null;

  return (
    <section className="py-6">
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            {rail.title}
          </h2>
          {rail.subtitle && (
            <p className="mt-0.5 text-xs sm:text-sm text-zinc-400">{rail.subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => scrollByAmount("left")}
            aria-label={`Scroll ${rail.title} left`}
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-zinc-900 text-zinc-200 transition hover:border-rose-500/50 hover:text-white cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => scrollByAmount("right")}
            aria-label={`Scroll ${rail.title} right`}
            className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-zinc-900 text-zinc-200 transition hover:border-rose-500/50 hover:text-white cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <Link
            href={`/category/${rail.slug}`}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-bold text-rose-300 transition hover:bg-rose-500 hover:text-white"
          >
            Explore All
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-4 overflow-x-auto no-scrollbar scroll-smooth pb-2"
      >
        {rail.items.map((item) => (
          <div key={item.id} className="w-[155px] sm:w-[185px] md:w-[205px] shrink-0">
            <DramaCardItem drama={item} />
          </div>
        ))}
      </div>
    </section>
  );
}