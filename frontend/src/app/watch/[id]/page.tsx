import React from "react";
import { getDramaDetailServer } from "@/lib/server-api";
import WatchClientView from "@/components/player/WatchClientView";
import type { DramaDetail } from "@/lib/types";

export default async function WatchDramaPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ season?: string; episode?: string; t?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tmdbId = Number(id);
  const season = Math.max(1, Number(sp.season || "1"));
  const episode = Math.max(1, Number(sp.episode || "1"));
  const resumeTimeSec = Math.max(0, Number(sp.t || "0"));

  let drama: DramaDetail | null = null;
  try {
    drama = await getDramaDetailServer(tmdbId, season);
  } catch {
    drama = null;
  }

  return (
    <WatchClientView
      tmdbId={tmdbId}
      season={season}
      episode={episode}
      resumeTimeSec={resumeTimeSec}
      drama={drama}
    />
  );
}