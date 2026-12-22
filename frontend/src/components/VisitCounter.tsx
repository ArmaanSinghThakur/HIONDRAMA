"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Users, Eye } from "lucide-react";

interface VisitStats {
  total_views: number;
  unique_visitors: number;
}

export default function VisitCounter({
  showBadge = true,
}: {
  showBadge?: boolean;
}) {
  const pathname = usePathname() || "/";
  const [stats, setStats] = useState<VisitStats | null>(null);

  useEffect(() => {
    if (pathname.startsWith("/analytics") || pathname.startsWith("/admin")) {
      return;
    }

    const params = new URLSearchParams({ path: pathname });
    if (typeof document !== "undefined" && document.referrer) {
      params.set("ref", document.referrer);
    }

    fetch(`/api/v1/analytics/visit?${params.toString()}`, {
      method: "POST",
      credentials: "include",
    })
      .then(() => {
        if (!showBadge) return null;
        return fetch("/api/v1/analytics/stats?days=1", {
          next: { revalidate: 21600 },
        }).then((res) => (res.ok ? res.json() : null));
      })
      .then((data) => {
        if (data) setStats(data);
      })
      .catch(() => {});
  }, [pathname, showBadge]);

  if (!showBadge || !stats) return null;

  return (
    <div className="inline-flex items-center gap-3 px-3 py-1.5 rounded-full bg-zinc-900/90 border border-white/10 text-xs text-zinc-300">
      <span className="inline-flex items-center gap-1.5" title="Unique visitors (all time)">
        <Users className="w-3.5 h-3.5 text-emerald-400" />
        <strong className="text-white">{stats.unique_visitors.toLocaleString()}</strong>
        <span className="text-zinc-500">visitors</span>
      </span>
      <span className="text-zinc-700">|</span>
      <span className="inline-flex items-center gap-1.5" title="Total views (all time)">
        <Eye className="w-3.5 h-3.5 text-emerald-400" />
        <strong className="text-white">{stats.total_views.toLocaleString()}</strong>
        <span className="text-zinc-500">views</span>
      </span>
    </div>
  );
}