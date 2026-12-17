"use client";

import { useEffect, useRef } from "react";

interface AdBannerProps {
  zoneId?: string;
  className?: string;
}

export default function AdBanner({ zoneId, className = "" }: AdBannerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const enabled = process.env.NEXT_PUBLIC_ADS_ENABLED === "true";

  useEffect(() => {
    if (!enabled || !zoneId || !containerRef.current) return;
    // Inject your chosen ad network's banner script here
  }, [enabled, zoneId]);

  if (!enabled) return null;

  return (
    <div
      ref={containerRef}
      className={`my-4 flex min-h-[90px] w-full items-center justify-center rounded-lg border border-white/10 bg-white/5 text-xs text-white/40 ${className}`}
    >
      {/* Ad network slot renders here */}
    </div>
  );
}