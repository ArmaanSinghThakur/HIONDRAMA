"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Clock,
  DollarSign,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Lock,
  Monitor,
  Printer,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";

interface DailyPoint {
  date: string;
  views: number;
  visitors: number;
}

interface PathStat {
  path: string;
  views: number;
  visitors: number;
}

interface ReferrerStat {
  source: string;
  views: number;
  visitors: number;
}

interface DeviceStat {
  device: string;
  views: number;
  visitors: number;
}

interface VisitStats {
  days: number;
  total_views: number;
  unique_visitors: number;
  views_24h: number;
  unique_24h: number;
  period_views: number;
  period_visitors: number;
  views_delta_pct: number | null;
  visitors_delta_pct: number | null;
  avg_daily_views: number;
  projected_monthly_views: number;
  views_per_visitor: number;
  daily: DailyPoint[];
  top_pages: PathStat[];
  referrers: ReferrerStat[];
  devices: DeviceStat[];
}

type RangeOption = 7 | 14 | 30;
type ChartMetric = "views" | "visitors";

function csvCell(value: string | number): string {
  const str = String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatShortDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  const date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function DeltaBadge({ value }: { value: number | null }) {
  if (value === null) {
    return <span className="text-[11px] text-zinc-500">No prior period data</span>;
  }
  const positive = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
        positive ? "text-emerald-400" : "text-rose-400"
      }`}
    >
      {positive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {positive ? "+" : ""}
      {value}% vs prev period
    </span>
  );
}

function DeviceIcon({ device }: { device: string }) {
  const d = device.toLowerCase();
  if (d === "mobile") return <Smartphone className="w-4 h-4 text-sky-400" />;
  if (d === "tablet") return <Tablet className="w-4 h-4 text-amber-400" />;
  return <Monitor className="w-4 h-4 text-emerald-400" />;
}

export default function AdsAnalyticsPage() {
  const [range, setRange] = useState<RangeOption>(14);
  const [chartMetric, setChartMetric] = useState<ChartMetric>("views");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(false);
  const [cpm, setCpm] = useState<number>(1.5);
  const [adSlots, setAdSlots] = useState<number>(2);

  const [accessKey, setAccessKey] = useState<string>("");
  const [keyInput, setKeyInput] = useState<string>("");
  const [needsAuth, setNeedsAuth] = useState<boolean>(false);

  const [stats, setStats] = useState<VisitStats | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem("hiondrama_analytics_key") || "";
      if (saved) {
        setAccessKey(saved);
        setKeyInput(saved);
      }
    } catch {
      // sessionStorage unavailable
    }
  }, []);

  const fetchStats = useCallback(
    async (targetRange: RangeOption, keyOverride?: string) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const keyToUse = keyOverride ?? accessKey;
        const headers: Record<string, string> = {};
        if (keyToUse) headers["x-analytics-key"] = keyToUse;

        const res = await fetch(`/api/v1/analytics/stats?days=${targetRange}`, {
          next: { revalidate: 21600 },
          credentials: "include",
          headers,
        });

        if (seq !== requestSeqRef.current) return;

        if (res.status === 401 || res.status === 403) {
          setNeedsAuth(true);
          setStats(null);
          setError("Enter your analytics access key (or sign in as admin) to view stats.");
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}: Unable to load analytics`);
        }

        const data: VisitStats = await res.json();
        if (seq !== requestSeqRef.current) return;

        setNeedsAuth(false);
        setStats(data);
        setLastUpdated(new Date().toLocaleTimeString());
      } catch (err) {
        if (seq === requestSeqRef.current) {
          setError(err instanceof Error ? err.message : "Failed to fetch analytics");
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [accessKey]
  );

  useEffect(() => {
    fetchStats(range);
  }, [range, fetchStats]);

  useEffect(() => {
    if (!autoRefresh || needsAuth) return;
    const timer = window.setInterval(() => fetchStats(range), 60_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, needsAuth, range, fetchStats]);

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    setAccessKey(trimmed);
    try {
      if (trimmed) sessionStorage.setItem("hiondrama_analytics_key", trimmed);
      else sessionStorage.removeItem("hiondrama_analytics_key");
    } catch {
      // ignore storage errors
    }
    fetchStats(range, trimmed);
  };

  const handleExportCsv = () => {
    if (!stats) return;
    const lines: string[] = [];
    lines.push([csvCell("Section"), csvCell("Label"), csvCell("Views"), csvCell("Unique Visitors")].join(","));
    lines.push([csvCell("Summary"), csvCell("All Time"), csvCell(stats.total_views), csvCell(stats.unique_visitors)].join(","));
    lines.push([csvCell("Summary"), csvCell(`Last ${stats.days} Days`), csvCell(stats.period_views), csvCell(stats.period_visitors)].join(","));
    lines.push([csvCell("Summary"), csvCell("Last 24h"), csvCell(stats.views_24h), csvCell(stats.unique_24h)].join(","));

    for (const point of stats.daily) {
      lines.push([csvCell("Daily (UTC)"), csvCell(point.date), csvCell(point.views), csvCell(point.visitors)].join(","));
    }
    for (const page of stats.top_pages) {
      lines.push([csvCell("Top Page"), csvCell(page.path), csvCell(page.views), csvCell(page.visitors)].join(","));
    }
    for (const ref of stats.referrers) {
      lines.push([csvCell("Referrer"), csvCell(ref.source), csvCell(ref.views), csvCell(ref.visitors)].join(","));
    }
    for (const dev of stats.devices) {
      lines.push([csvCell("Device"), csvCell(dev.device), csvCell(dev.views), csvCell(dev.visitors)].join(","));
    }

    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hiondrama-analytics-${stats.days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const chartMax = useMemo(() => {
    if (!stats || stats.daily.length === 0) return 1;
    return Math.max(
      1,
      ...stats.daily.map((d) => (chartMetric === "views" ? d.views : d.visitors))
    );
  }, [stats, chartMetric]);

  const totalDeviceViews = useMemo(() => {
    if (!stats) return 0;
    return stats.devices.reduce((acc, d) => acc + d.views, 0);
  }, [stats]);

  const totalTopPageViews = useMemo(() => {
    if (!stats) return 0;
    return Math.max(1, stats.period_views || stats.top_pages.reduce((a, p) => a + p.views, 0));
  }, [stats]);

  const effectiveRpm = cpm * adSlots;
  const estMonthlyRevenue = stats
    ? (stats.projected_monthly_views / 1000) * effectiveRpm
    : 0;

  const trafficTier = useMemo(() => {
    const monthly = stats?.projected_monthly_views ?? 0;
    if (monthly >= 50_000) return { label: "50K+ / mo", detail: "Strong baseline for direct sponsorships & mid-tier display networks." };
    if (monthly >= 10_000) return { label: "10Kâ€“50K / mo", detail: "Good range for starter ad networks and initial sponsor packages." };
    return { label: "Under 10K / mo", detail: "Early growth stage â€” focus on SEO, returning visitors, and key landing pages." };
  }, [stats]);

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 px-4 sm:px-6 py-8 sm:py-10">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <BarChart3 className="w-4 h-4" />
              HiOnDrama Ad Traffic Dashboard
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Site Visits &amp; Ad Readiness
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                hiondrama.com
              </span>
              {lastUpdated && <span className="text-zinc-500">â€¢ Updated {lastUpdated}</span>}
              <span className="text-zinc-600">â€¢ Bots &amp; /analytics excluded</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {/* Range selector */}
            <div className="inline-flex p-1 rounded-xl bg-zinc-900 border border-white/10 text-xs">
              {([7, 14, 30] as RangeOption[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setRange(opt)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    range === opt
                      ? "bg-emerald-400 text-zinc-950"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  {opt}D
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                autoRefresh
                  ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                  : "bg-zinc-900 border-white/10 text-zinc-300 hover:text-white"
              }`}
              title="Auto-refresh every 60 seconds"
            >
              <Clock className="w-3.5 h-3.5" />
              {autoRefresh ? "Live (60s)" : "Auto"}
            </button>

            <button
              type="button"
              onClick={() => fetchStats(range)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!stats}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white transition disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={!stats}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-semibold text-white transition disabled:opacity-40"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {/* Optional Key Unlock Prompt */}
        {needsAuth && (
          <form
            onSubmit={handleUnlock}
            className="max-w-md mx-auto p-6 rounded-2xl bg-zinc-900/90 border border-white/10 space-y-4 print:hidden"
          >
            <div className="flex items-center gap-2 text-white font-semibold">
              <Lock className="w-4 h-4 text-emerald-400" />
              Dashboard Protected
            </div>
            <p className="text-xs text-zinc-400">
              Enter your <code className="text-zinc-200">ANALYTICS_ACCESS_KEY</code> or sign in as an admin to view traffic stats.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Access key..."
                className="flex-1 px-3 py-2 rounded-xl bg-zinc-950 border border-white/10 text-sm text-white focus:outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-400 text-zinc-950 text-sm font-semibold hover:bg-emerald-300 transition"
              >
                Unlock
              </button>
            </div>
          </form>
        )}

        {/* Error banner */}
        {error && !needsAuth && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">
            {error} â€” Ensure deployment ran from <code className="text-red-200">E:\kaizen\hiondrama</code> so{" "}
            <code className="text-red-200">/api/v1/analytics/stats</code> reaches FastAPI.
          </div>
        )}

        {/* Primary KPI Cards */}
        {!needsAuth && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-zinc-900/80 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Unique Visitors ({range}D)</span>
                  <Users className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-3xl font-bold text-white tabular-nums">
                  {stats ? stats.period_visitors.toLocaleString() : "â€”"}
                </div>
                <div className="flex flex-col gap-0.5">
                  <DeltaBadge value={stats?.visitors_delta_pct ?? null} />
                  {stats && (
                    <span className="text-[11px] text-zinc-500">
                      All time: {stats.unique_visitors.toLocaleString()}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-900/80 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Page Views ({range}D)</span>
                  <Eye className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-3xl font-bold text-white tabular-nums">
                  {stats ? stats.period_views.toLocaleString() : "â€”"}
                </div>
                <div className="flex flex-col gap-0.5">
                  <DeltaBadge value={stats?.views_delta_pct ?? null} />
                  {stats && (
                    <span className="text-[11px] text-zinc-500">
                      All time: {stats.total_views.toLocaleString()}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-900/80 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Last 24h Traffic</span>
                  <Clock className="w-4 h-4 text-sky-400" />
                </div>
                <div className="text-3xl font-bold text-white tabular-nums">
                  {stats ? stats.views_24h.toLocaleString() : "â€”"}
                </div>
                <span className="text-[11px] text-zinc-500 block">
                  {stats ? `${stats.unique_24h.toLocaleString()} unique visitors` : "Loading..."}
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-zinc-900/80 border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Avg. Views / Visitor</span>
                  <TrendingUp className="w-4 h-4 text-amber-400" />
                </div>
                <div className="text-3xl font-bold text-white tabular-nums">
                  {stats ? stats.views_per_visitor.toFixed(2) : "â€”"}
                </div>
                <span className="text-[11px] text-zinc-500 block">
                  {stats ? `~${stats.avg_daily_views.toLocaleString()} views / day avg` : "Loading..."}
                </span>
              </div>
            </div>

            {/* Daily Trend Chart (Pure CSS/SVG â€” zero extra dependencies) */}
            <div className="p-6 rounded-2xl bg-zinc-900/70 border border-white/10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Daily Traffic Trend ({range} Days, UTC)
                  </h2>
                  <p className="text-xs text-zinc-500">
                    Hover any bar to inspect daily counts
                  </p>
                </div>

                <div className="inline-flex p-1 rounded-xl bg-zinc-950 border border-white/10 text-xs print:hidden">
                  <button
                    type="button"
                    onClick={() => setChartMetric("views")}
                    className={`px-3 py-1 rounded-lg font-semibold transition ${
                      chartMetric === "views"
                        ? "bg-zinc-800 text-emerald-400"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Page Views
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMetric("visitors")}
                    className={`px-3 py-1 rounded-lg font-semibold transition ${
                      chartMetric === "visitors"
                        ? "bg-zinc-800 text-sky-400"
                        : "text-zinc-400 hover:text-white"
                    }`}
                  >
                    Unique Visitors
                  </button>
                </div>
              </div>

              {stats && stats.daily.length > 0 ? (
                <div className="overflow-x-auto pb-2">
                  <div className="h-48 min-w-[420px] flex items-end gap-1.5 pt-6 border-b border-white/10">
                    {stats.daily.map((point) => {
                      const val = chartMetric === "views" ? point.views : point.visitors;
                      const heightPct = val > 0 ? Math.max(4, (val / chartMax) * 100) : 1.5;
                      const showLabel =
                        range === 7 ||
                        range === 14 ||
                        stats.daily.indexOf(point) % 3 === 0 ||
                        stats.daily.indexOf(point) === stats.daily.length - 1;

                      return (
                        <div
                          key={point.date}
                          className="group relative flex-1 h-full flex flex-col justify-end items-center"
                        >
                          <div className="opacity-0 group-hover:opacity-100 pointer-events-none transition absolute -top-2 -translate-y-full z-10 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-white/15 shadow-xl text-[11px] whitespace-nowrap">
                            <div className="font-semibold text-white">
                              {formatShortDate(point.date)}
                            </div>
                            <div className="text-emerald-400">
                              {point.views.toLocaleString()} views
                            </div>
                            <div className="text-sky-400">
                              {point.visitors.toLocaleString()} visitors
                            </div>
                          </div>
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={`w-full rounded-t-md transition-all ${
                              val === 0
                                ? "bg-zinc-800/60"
                                : chartMetric === "views"
                                ? "bg-emerald-400/80 group-hover:bg-emerald-300"
                                : "bg-sky-400/80 group-hover:bg-sky-300"
                            }`}
                          />
                          <span className="mt-2 text-[10px] text-zinc-500 h-3">
                            {showLabel ? formatShortDate(point.date) : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="h-44 flex items-center justify-center text-xs text-zinc-500">
                  {loading ? "Loading chart..." : "No visits recorded in this period yet."}
                </div>
              )}
            </div>

            {/* Breakdown Row: Top Pages + Referrers + Devices */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Top Pages */}
              <div className="lg:col-span-2 p-6 rounded-2xl bg-zinc-900/70 border border-white/10 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <FileText className="w-4 h-4 text-emerald-400" />
                    Top Pages ({range}D)
                  </div>
                  <span className="text-[11px] text-zinc-500">Views / Visitors</span>
                </div>

                {stats && stats.top_pages.length > 0 ? (
                  <div className="space-y-3">
                    {stats.top_pages.map((page) => {
                      const pct = Math.min(100, Math.round((page.views / totalTopPageViews) * 100));
                      return (
                        <div key={page.path} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-3">
                            <span className="font-mono text-zinc-200 truncate">{page.path}</span>
                            <span className="shrink-0 text-zinc-400 tabular-nums">
                              <strong className="text-white">{page.views.toLocaleString()}</strong>{" "}
                              / {page.visitors.toLocaleString()}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden">
                            <div
                              style={{ width: `${Math.max(2, pct)}%` }}
                              className="h-full rounded-full bg-emerald-400/80"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500 py-6 text-center">
                    No page traffic recorded yet.
                  </p>
                )}
              </div>

              {/* Right Column: Referrers + Devices */}
              <div className="space-y-4">
                <div className="p-5 rounded-2xl bg-zinc-900/70 border border-white/10 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <ExternalLink className="w-4 h-4 text-sky-400" />
                    Traffic Sources ({range}D)
                  </div>
                  {stats && stats.referrers.length > 0 ? (
                    <div className="space-y-2.5 text-xs">
                      {stats.referrers.map((r) => (
                        <div key={r.source} className="flex items-center justify-between gap-2">
                          <span className="text-zinc-300 truncate">{r.source}</span>
                          <span className="text-zinc-500 tabular-nums shrink-0">
                            <strong className="text-white">{r.views.toLocaleString()}</strong> ({r.visitors})
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 py-3">No referrer data yet.</p>
                  )}
                </div>

                <div className="p-5 rounded-2xl bg-zinc-900/70 border border-white/10 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <Monitor className="w-4 h-4 text-amber-400" />
                    Device Split ({range}D)
                  </div>
                  {stats && stats.devices.length > 0 ? (
                    <div className="space-y-2.5 text-xs">
                      {stats.devices.map((d) => {
                        const share =
                          totalDeviceViews > 0
                            ? Math.round((d.views / totalDeviceViews) * 100)
                            : 0;
                        return (
                          <div key={d.device} className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 text-zinc-200 capitalize">
                                <DeviceIcon device={d.device} />
                                {d.device}
                              </span>
                              <span className="tabular-nums text-zinc-400">
                                <strong className="text-white">{share}%</strong> ({d.views.toLocaleString()})
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-zinc-950 overflow-hidden">
                              <div
                                style={{ width: `${Math.max(2, share)}%` }}
                                className="h-full rounded-full bg-amber-400/80"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-500 py-3">No device data yet.</p>
                  )}
                </div>
              </div>
            </div>

            {/* Ad Revenue Estimator & Readiness */}
            <div className="p-6 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <DollarSign className="w-4 h-4 text-emerald-400" />
                  Ad Revenue &amp; Readiness Estimator
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-400/30 text-[11px] font-semibold text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {trafficTier.label}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div className="p-4 rounded-xl bg-zinc-950/80 border border-white/5 space-y-2">
                  <label className="block text-xs text-zinc-400">
                    Assumed CPM ($ per 1,000 ad impressions)
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0.25}
                      max={10}
                      step={0.25}
                      value={cpm}
                      onChange={(e) => setCpm(Number(e.target.value))}
                      className="flex-1 accent-emerald-400 print:hidden"
                    />
                    <span className="font-bold text-white tabular-nums w-14 text-right">
                      ${cpm.toFixed(2)}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-zinc-950/80 border border-white/5 space-y-2">
                  <label className="block text-xs text-zinc-400">
                    Ad Slots per Page View
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={1}
                      max={6}
                      step={1}
                      value={adSlots}
                      onChange={(e) => setAdSlots(Number(e.target.value))}
                      className="flex-1 accent-emerald-400 print:hidden"
                    />
                    <span className="font-bold text-white tabular-nums w-14 text-right">
                      {adSlots} slots
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-zinc-950/80 border border-emerald-400/20 flex flex-col justify-center">
                  <span className="text-xs text-zinc-400">
                    Est. Monthly Revenue ({stats ? stats.projected_monthly_views.toLocaleString() : "â€”"} views)
                  </span>
                  <div className="text-2xl font-bold text-emerald-400 tabular-nums">
                    ${estMonthlyRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                  </div>
                  <span className="text-[11px] text-zinc-500">
                    Effective RPM: ${effectiveRpm.toFixed(2)} / 1,000 views
                  </span>
                </div>
              </div>

              <p className="text-xs text-zinc-500">
                {trafficTier.detail} Projections use your trailing {range}-day daily average and exclude ad-blockers, fill-rate variance, and geo-tier CPM differences.
              </p>
            </div>
          </>
        )}
      </div>
    </main>
  );
}