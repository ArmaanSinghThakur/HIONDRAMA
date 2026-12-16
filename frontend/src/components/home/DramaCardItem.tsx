"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { Play, Star } from "lucide-react";
import type { DramaCard } from "@/lib/types";

export default function DramaCardItem({ drama }: { drama: DramaCard }) {
  const cardRef = useRef<HTMLAnchorElement | null>(null);
  const [tiltStyle, setTiltStyle] = useState<React.CSSProperties>({});
  const [spotlightPos, setSpotlightPos] = useState({ x: 50, y: 50, active: false });

  const handleMouseMove = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;
    const pctX = (relX / rect.width) * 100;
    const pctY = (relY / rect.height) * 100;

    const rotateY = ((pctX - 50) / 50) * 6;
    const rotateX = -((pctY - 50) / 50) * 6;

    setTiltStyle({
      transform: `perspective(800px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-4px)`,
    });
    setSpotlightPos({ x: pctX, y: pctY, active: true });
  };

  const handleMouseLeave = () => {
    setTiltStyle({
      transform: "perspective(800px) rotateX(0deg) rotateY(0deg) translateY(0px)",
    });
    setSpotlightPos((p) => ({ ...p, active: false }));
  };

  const primaryGenre =
    drama.genres && drama.genres.length > 0 ? drama.genres[0] : "Drama";

  return (
    <Link
      ref={cardRef}
      href={`/drama/${drama.id}`}
      data-cursor-label="VIEW"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={tiltStyle}
      className="group relative flex flex-col overflow-hidden rounded-xl bg-zinc-900/65 border border-white/10 transition-[transform,border-color,box-shadow] duration-200 ease-out hover:border-rose-500/55 hover:shadow-2xl hover:shadow-rose-500/15 will-change-transform"
    >
      {spotlightPos.active && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-200"
          style={{
            background: `radial-gradient(240px circle at ${spotlightPos.x}% ${spotlightPos.y}%, rgba(244,63,94,0.22), transparent 65%)`,
          }}
        />
      )}

      <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-900">
        {drama.poster_url ? (
          <img
            src={drama.poster_url}
            alt={drama.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-108"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-4 text-center text-xs text-zinc-500">
            {drama.title}
          </div>
        )}

        <div className="absolute inset-x-2 top-2 z-10 flex items-center justify-between gap-1">
          <span className="rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-rose-300 backdrop-blur-md border border-white/10">
            {drama.category_badge}
          </span>
          {(drama.mdl_rating || drama.rating > 0) && (
            <span className="inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-bold text-amber-300 backdrop-blur-md border border-amber-400/20">
              <Star className="h-3 w-3 fill-amber-300" />
              {drama.mdl_rating ? `MDL ${drama.mdl_rating}` : drama.rating}
            </span>
          )}
        </div>

        {/* Bottom Genre Tag on Poster */}
        <div className="absolute bottom-2 left-2 z-10">
          <span className="rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 backdrop-blur-md border border-white/10">
            {primaryGenre}
          </span>
        </div>

        <div className="absolute inset-0 z-10 flex items-center justify-center bg-gradient-to-t from-black/80 via-black/35 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/50 transition-transform duration-300 group-hover:scale-110">
            <Play className="h-5 w-5 fill-white ml-0.5" />
          </span>
        </div>
      </div>

      <div className="relative z-10 flex flex-1 flex-col justify-between p-3">
        <h3 className="line-clamp-1 text-sm font-bold text-zinc-100 group-hover:text-rose-400 transition-colors">
          {drama.title}
        </h3>
        <div className="mt-1 flex items-center justify-between text-xs text-zinc-400">
          <span>{drama.year || "Drama"}</span>
          <span className="rounded bg-white/5 px-1.5 py-0.5 uppercase text-[10px] font-bold text-emerald-300/90">
            1080p
          </span>
        </div>
      </div>
    </Link>
  );
}