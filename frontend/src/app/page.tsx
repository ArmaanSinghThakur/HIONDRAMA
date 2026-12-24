export const revalidate = 21600;

import React from "react";
import { getHomeFeedServer } from "@/lib/server-api";
import FullscreenHeroCarousel from "@/components/home/FullscreenHeroCarousel";
import CategoryShowcase from "@/components/home/CategoryShowcase";

export default async function HomePage() {
  try {
    const feed = await getHomeFeedServer();
    return (
      <div>
        <FullscreenHeroCarousel slides={feed.hero_slides} />
        <CategoryShowcase categories={feed.categories} />
      </div>
    );
  } catch (err: any) {
    return (
      <div className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center px-6 text-center">
        <h1 className="text-2xl font-black text-white">FastAPI Backend Container Offline</h1>
        <p className="mt-2 text-sm text-zinc-400">
          Make sure your Docker Desktop container <code className="text-rose-400">hiondrama-backend</code> is running on{" "}
          <code className="text-zinc-200">127.0.0.1:8086</code> and{" "}
          <code className="text-zinc-200">frontend/.env.local</code> matches <code className="text-zinc-200">INTERNAL_API_SECRET</code>.
        </p>
        <pre className="mt-4 w-full overflow-x-auto rounded-xl border border-white/10 bg-zinc-900 p-3 text-left text-xs text-rose-300">
          {err?.message || "Connection error"}
        </pre>
      </div>
    );
  }
}