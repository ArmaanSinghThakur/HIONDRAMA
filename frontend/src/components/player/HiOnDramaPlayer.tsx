"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Captions,
  CheckCircle2,
  Columns2,
  Download,
  Expand,
  Globe,
  History,
  Loader2,
  Minimize,
  Moon,
  RefreshCw,
  Server,
  Sparkles,
  Sun,
  Tv,
  Volume2,
} from "lucide-react";
import type { DramaDetail, StreamResolveResponse, StreamServer, SubtitleTrackOut } from "@/lib/types";
import {
  extractPlayerTelemetry,
  formatSecondsToClock,
  getDramaWatchProgress,
  upsertWatchProgress,
} from "@/lib/watch-history";

interface Props {
  tmdbId: number;
  season: number;
  episode: number;
  resumeTimeSec?: number;
  dramaMeta?: DramaDetail | null;
  episodeName?: string;
  stillUrl?: string | null;
  totalEpisodesInSeason?: number;
  theaterWide?: boolean;
  onToggleTheater?: () => void;
}

export default function HiOnDramaPlayer({
  tmdbId,
  season,
  episode,
  resumeTimeSec = 0,
  dramaMeta = null,
  episodeName = "",
  stillUrl = null,
  totalEpisodesInSeason = 16,
  theaterWide = false,
  onToggleTheater,
}: Props) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lastSaveMsRef = useRef<number>(0);
  const receivedLiveTelemetryRef = useRef<boolean>(false);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [subLang, setSubLang] = useState<string>("en");
  const [lightsOff, setLightsOff] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [targetRes, setTargetRes] = useState<"1080" | "720">("1080");
  const [hdEnhancer, setHdEnhancer] = useState<boolean>(true);

  const [data, setData] = useState<StreamResolveResponse | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [selectedSubTrackId, setSelectedSubTrackId] = useState<string>("");
  const [subPreviewOpen, setSubPreviewOpen] = useState(false);
  const [subPreviewLines, setSubPreviewLines] = useState<string[]>([]);
  const [savedClock, setSavedClock] = useState<number>(resumeTimeSec);

  const triggerRetry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  const persistProgress = useCallback(
    (curSec: number, durSec: number, providerOverride?: string) => {
      const resolvedTitle =
        dramaMeta?.title || data?.title || `Drama #${tmdbId}`;
      const badge = dramaMeta?.category_badge || "Asian Drama";

      upsertWatchProgress({
        tmdbId,
        title: resolvedTitle,
        categoryBadge: badge,
        posterUrl: dramaMeta?.poster_url ?? null,
        backdropUrl: dramaMeta?.backdrop_url ?? null,
        stillUrl: stillUrl ?? dramaMeta?.backdrop_url ?? null,
        season,
        episode,
        episodeName: episodeName || `Episode ${episode}`,
        totalEpisodesInSeason,
        currentTimeSec: curSec,
        durationSec: durSec,
        preferredProviderId: providerOverride ?? selectedProviderId,
      });

      if (curSec > 0) {
        setSavedClock(Math.floor(curSec));
      }
    },
    [
      tmdbId,
      dramaMeta,
      data?.title,
      stillUrl,
      season,
      episode,
      episodeName,
      totalEpisodesInSeason,
      selectedProviderId,
    ]
  );

  useEffect(() => {
    const onFsChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        null;
      setIsFullscreen(Boolean(fsEl));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  const toggleNativeFullscreen = useCallback(async () => {
    const el = viewportRef.current as any;
    if (!el) return;
    const currentFs =
      document.fullscreenElement || (document as any).webkitFullscreenElement;
    try {
      if (!currentFs) {
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      } else {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if ((document as any).webkitExitFullscreen)
          (document as any).webkitExitFullscreen();
      }
    } catch {}
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg("");
    receivedLiveTelemetryRef.current = false;

    const existingHistory = getDramaWatchProgress(tmdbId);
    const initialSec =
      resumeTimeSec > 0
        ? resumeTimeSec
        : existingHistory &&
          existingHistory.season === season &&
          existingHistory.episode === episode
        ? existingHistory.currentTimeSec
        : 0;
    setSavedClock(initialSec);

    fetch(
      `/api/stream/resolve?tmdbId=${tmdbId}&season=${season}&episode=${episode}&subLang=${encodeURIComponent(subLang)}`
    )
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(body?.error || `Resolver status ${res.status}`);
        }
        return body as StreamResolveResponse;
      })
      .then((payload) => {
        if (!active) return;
        setData(payload);

        // Always prioritize verified 1080p FHD nodes (HiOn Nova / Pulse / Zenith / Apex) over 480p/720p HiOn Alpha!
        setSelectedProviderId((prev) => {
          if (prev && payload.servers.some((s) => s.provider_id === prev)) {
            return prev;
          }
          const savedProv = existingHistory?.preferredProviderId;
          if (
            savedProv &&
            savedProv !== "hion-alpha" &&
            payload.servers.some((s) => s.provider_id === savedProv && s.working)
          ) {
            return savedProv;
          }
          const first1080Working = payload.servers.find(
            (s) => s.working && (s.max_resolution || 1080) >= 1080
          );
          const fallbackWorking =
            first1080Working ||
            payload.servers.find((s) => s.working) ||
            payload.servers[0];
          return fallbackWorking ? fallbackWorking.provider_id : "";
        });

        const defSub =
          payload.subtitles.find((s) => s.default) ||
          payload.subtitles.find((s) => s.language_code === subLang) ||
          payload.subtitles[0];
        setSelectedSubTrackId(defSub ? defSub.id : "");
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err?.message || "Unable to load HiOn streaming nodes");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tmdbId, season, episode, subLang, retryCount, resumeTimeSec]);

  useEffect(() => {
    if (!data || !selectedProviderId) return;
    const existing = getDramaWatchProgress(tmdbId);
    const startSec =
      resumeTimeSec > 0
        ? resumeTimeSec
        : existing && existing.season === season && existing.episode === episode
        ? existing.currentTimeSec
        : 0;
    const durSec =
      existing && existing.season === season && existing.episode === episode && existing.durationSec > 0
        ? existing.durationSec
        : 3600;

    persistProgress(startSec, durSec, selectedProviderId);
  }, [data?.tmdb_id, season, episode, selectedProviderId]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin === window.location.origin) return;
      const telemetry = extractPlayerTelemetry(event.data);
      if (!telemetry) return;

      receivedLiveTelemetryRef.current = true;
      const now = Date.now();
      if (now - lastSaveMsRef.current < 4000) return;
      lastSaveMsRef.current = now;

      persistProgress(telemetry.currentTime, telemetry.duration);
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [persistProgress]);

  useEffect(() => {
    if (loading || errorMsg) return;
    const fallbackTimer = setInterval(() => {
      if (receivedLiveTelemetryRef.current || document.hidden) return;
      const existing = getDramaWatchProgress(tmdbId);
      const baseSec =
        existing && existing.season === season && existing.episode === episode
          ? existing.currentTimeSec
          : 0;
      const estDuration = 3600;
      const nextSec = Math.min(estDuration - 60, baseSec + 15);
      persistProgress(nextSec, estDuration);
    }, 15000);

    return () => clearInterval(fallbackTimer);
  }, [loading, errorMsg, tmdbId, season, episode, persistProgress]);

  const activeServer: StreamServer | undefined = data?.servers.find(
    (s) => s.provider_id === selectedProviderId
  );

  const activeSubtitle: SubtitleTrackOut | undefined = data?.subtitles.find(
    (s) => s.id === selectedSubTrackId
  );

  useEffect(() => {
    if (!subPreviewOpen || !activeSubtitle) return;
    let active = true;
    setSubPreviewLines(["Loading decrypted WebVTT cues from server..."]);
    fetch(activeSubtitle.url)
      .then((r) => r.text())
      .then((txt) => {
        if (!active) return;
        const lines = txt
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l && l !== "WEBVTT" && !/^\d+$/.test(l))
          .slice(0, 14);
        setSubPreviewLines(lines.length ? lines : ["Subtitle file empty"]);
      })
      .catch(() => {
        if (active) setSubPreviewLines(["Failed to preview subtitle file"]);
      });
    return () => {
      active = false;
    };
  }, [subPreviewOpen, activeSubtitle]);

  const handleResolutionPreset = (mode: "1080" | "720") => {
    setTargetRes(mode);
    if (!data) return;
    if (mode === "1080") {
      // Ensure we are on a verified 1080p FHD node (not 480p/720p HiOn Alpha)
      if (!activeServer || (activeServer.max_resolution || 1080) < 1080) {
        const fhdNode = data.servers.find(
          (s) => s.working && (s.max_resolution || 1080) >= 1080
        );
        if (fhdNode) handleSelectServer(fhdNode.provider_id);
      }
    } else {
      const saverNode = data.servers.find((s) => s.provider_id === "hion-alpha" && s.working);
      if (saverNode) handleSelectServer(saverNode.provider_id);
    }
  };

  const switchToMultiAudioServer = () => {
    if (!data) return;
    const multiAudioNode = data.servers.find((s) => s.supports_audio_switch && s.working);
    if (multiAudioNode) {
      handleSelectServer(multiAudioNode.provider_id);
    }
  };

  const handleSelectServer = (providerId: string) => {
    setSelectedProviderId(providerId);
    const chosen = data?.servers.find((s) => s.provider_id === providerId);
    if (chosen) {
      setTargetRes((chosen.max_resolution || 1080) >= 1080 ? "1080" : "720");
    }
    const existing = getDramaWatchProgress(tmdbId);
    persistProgress(
      existing?.currentTimeSec || savedClock || 0,
      existing?.durationSec || 3600,
      providerId
    );
  };

  return (
    <>
      {lightsOff && (
        <div
          onClick={() => setLightsOff(false)}
          className="fixed inset-0 z-40 bg-black/88 backdrop-blur-sm transition-opacity"
        />
      )}

      <div
        className={`relative ${
          lightsOff ? "z-50" : "z-10"
        } w-full rounded-2xl border border-white/10 bg-gradient-to-b from-[#111524] to-[#0b0d16] p-4 sm:p-5 shadow-[0_25px_70px_rgba(0,0,0,0.75)]`}
      >
        {/* Row 1: Masked 1080p HiOn Server Cards + Resolution Lock & Cinema Controls */}
        <div className="mb-3.5 flex flex-col gap-3 border-b border-white/10 pb-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-300">
                <Server className="h-4 w-4 text-rose-400" />
                1080p Streaming Nodes
              </span>

              {/* 1080p Full HD Priority Toggle */}
              <div className="inline-flex items-center rounded-lg border border-white/10 bg-black/45 p-0.5">
                <button
                  onClick={() => handleResolutionPreset("1080")}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-extrabold transition cursor-pointer ${
                    targetRes === "1080"
                      ? "bg-emerald-500 text-zinc-950 shadow"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Tv className="h-3 w-3" />
                  1080p Full HD
                </button>
                <button
                  onClick={() => handleResolutionPreset("720")}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                    targetRes === "720"
                      ? "bg-zinc-700 text-white"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Data Saver
                </button>
              </div>

              {/* Crisp HD Contrast/Sharpness Enhancer for High-DPI Displays */}
              <button
                onClick={() => setHdEnhancer((v) => !v)}
                title="Enhances micro-contrast and clarity on 2K/Retina screens"
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  hdEnhancer
                    ? "border-rose-500/45 bg-rose-500/15 text-rose-300"
                    : "border-white/10 bg-zinc-900 text-zinc-400 hover:text-white"
                }`}
              >
                <Sparkles className="h-3 w-3" />
                HD Clarity {hdEnhancer ? "ON" : "OFF"}
              </button>

              {savedClock > 10 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                  <History className="h-3 w-3" />
                  {formatSecondsToClock(savedClock)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setLightsOff((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900/90 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-rose-500/40 hover:text-white cursor-pointer"
              >
                {lightsOff ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
                {lightsOff ? "Lights On" : "Lights Off"}
              </button>

              {onToggleTheater && (
                <button
                  onClick={onToggleTheater}
                  className="hidden lg:inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900/90 px-3 py-1.5 text-xs font-bold text-zinc-300 transition hover:border-rose-500/40 hover:text-white cursor-pointer"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  {theaterWide ? "Default View" : "Theater Mode"}
                </button>
              )}

              <button
                onClick={toggleNativeFullscreen}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-md shadow-rose-500/25 transition hover:bg-rose-600 cursor-pointer"
              >
                {isFullscreen ? (
                  <>
                    <Minimize className="h-3.5 w-3.5" />
                    Exit Fullscreen
                  </>
                ) : (
                  <>
                    <Expand className="h-3.5 w-3.5" />
                    Fullscreen
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5">
            {(data?.servers || []).map((srv) => {
              const isSelected = selectedProviderId === srv.provider_id;
              const isFhd = (srv.max_resolution || 1080) >= 1080;
              return (
                <button
                  key={srv.provider_id}
                  onClick={() => handleSelectServer(srv.provider_id)}
                  title={srv.status_message}
                  className={`group flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                    isSelected
                      ? "border-rose-500 bg-rose-500/15 shadow-lg shadow-rose-500/15"
                      : "border-white/10 bg-zinc-900/75 hover:border-white/25 hover:bg-zinc-900"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-extrabold text-white">
                      {srv.server_name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isFhd && (
                        <span className="rounded bg-emerald-500/20 border border-emerald-400/30 px-1.5 py-0.2 text-[9px] font-black text-emerald-300">
                          1080P
                        </span>
                      )}
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          srv.working
                            ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                            : "bg-amber-400"
                        }`}
                      />
                    </div>
                  </div>
                  <span
                    className={`mt-1 text-[10px] font-bold uppercase tracking-wide ${
                      isSelected ? "text-rose-300" : "text-zinc-400"
                    }`}
                  >
                    {srv.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Honest Audio / Language System + Fetched Server-Side Subtitles */}
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/5 bg-black/35 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Volume2 className="h-4 w-4 text-rose-400 shrink-0" />
            <span className="text-xs font-bold text-zinc-300">Audio:</span>

            {(data?.available_audio_languages || []).map((lang) => (
              <span
                key={lang.language_code}
                className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-300"
              >
                {lang.label}
                {lang.is_original ? " (Original)" : ""}
              </span>
            ))}

            {activeServer?.supports_audio_switch ? (
              <span className="rounded-md border border-sky-400/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
                1080p &amp; Multi-Audio Ready (Click ⚙️ inside player to lock 1080p)
              </span>
            ) : (
              <button
                onClick={switchToMultiAudioServer}
                className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-zinc-800/90 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-300 hover:border-rose-400 hover:text-white cursor-pointer"
              >
                <Globe className="h-3 w-3 text-rose-400" />
                Switch to HiOn Nova or Pulse for 1080p + Multi-Audio
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Captions className="h-4 w-4 text-rose-400 shrink-0" />
            <span className="text-xs font-bold text-zinc-300">CC Lang:</span>
            <select
              value={subLang}
              onChange={(e) => setSubLang(e.target.value)}
              className="rounded-lg border border-white/15 bg-zinc-900 px-2.5 py-1 text-xs font-bold text-white outline-none focus:border-rose-400"
            >
              {(data?.subtitle_language_options || [
                { language_code: "en", label: "English" },
                { language_code: "hi", label: "Hindi" },
                { language_code: "id", label: "Indonesian" },
                { language_code: "es", label: "Spanish" },
                { language_code: "ar", label: "Arabic" },
              ]).map((opt) => (
                <option key={opt.language_code} value={opt.language_code}>
                  {opt.label}
                </option>
              ))}
            </select>

            {data && data.subtitles.length > 0 && (
              <>
                <select
                  value={selectedSubTrackId}
                  onChange={(e) => setSelectedSubTrackId(e.target.value)}
                  className="max-w-[180px] rounded-lg border border-white/15 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-200 outline-none focus:border-rose-400"
                >
                  {data.subtitles.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label} ({st.language_code.toUpperCase()})
                    </option>
                  ))}
                </select>

                {activeSubtitle && (
                  <a
                    href={activeSubtitle.url}
                    download={`HiOnDrama-S${season}E${episode}-${activeSubtitle.language_code}.vtt`}
                    title="Download WebVTT file (or load via player CC -> Upload Subtitle)"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-1 text-xs font-bold text-rose-300 transition hover:bg-rose-500 hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .VTT ({data.subtitles.length})
                  </a>
                )}

                <button
                  onClick={() => setSubPreviewOpen((o) => !o)}
                  className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1 text-[11px] font-bold text-zinc-300 hover:text-white cursor-pointer"
                >
                  {subPreviewOpen ? "Hide Cues" : "Verify Cues"}
                </button>
              </>
            )}
          </div>
        </div>

        {subPreviewOpen && activeSubtitle && (
          <div className="mb-3.5 rounded-xl border border-emerald-500/25 bg-black/60 p-3 text-xs text-emerald-200 font-mono max-h-36 overflow-y-auto">
            <p className="mb-1 font-sans font-bold text-emerald-400">
              Server-Fetched WebVTT Track: {activeSubtitle.label} {activeSubtitle.release ? `(${activeSubtitle.release})` : ""} — Load inside player CC or download .VTT
            </p>
            {subPreviewLines.map((ln, idx) => (
              <div key={idx} className="text-[11px] text-zinc-300">
                {ln}
              </div>
            ))}
          </div>
        )}

        {/* Responsive 16:9 Cinema Viewport (data-cursor-hide restores standard OS cursor over video controls) */}
        <div
          ref={viewportRef}
          data-cursor-hide="true"
          className={`group/vp relative w-full overflow-hidden bg-black ${
            isFullscreen
              ? "h-screen w-screen rounded-none border-0"
              : "aspect-video rounded-xl border border-white/10 shadow-inner"
          }`}
        >
          {loading ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-zinc-300">
              <Loader2 className="h-9 w-9 animate-spin text-rose-500" />
              <p className="text-xs sm:text-sm font-bold tracking-wide">
                Connecting to {activeServer?.server_name || "HiOn"} 1080p Full HD node...
              </p>
            </div>
          ) : errorMsg ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center text-rose-300">
              <AlertCircle className="h-8 w-8" />
              <p className="max-w-lg text-xs sm:text-sm font-bold">{errorMsg}</p>
              <button
                onClick={triggerRetry}
                className="inline-flex items-center gap-2 rounded-full bg-rose-500 px-5 py-2 text-xs font-extrabold text-white hover:bg-rose-600 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Reconnect Nodes
              </button>
            </div>
          ) : activeServer?.embed_url ? (
            <>
              <iframe
                key={`${activeServer.provider_id}-${tmdbId}-${season}-${episode}-${subLang}-${targetRes}`}
                src={
                  resumeTimeSec > 15 &&
                  (activeServer.provider_id === "hion-nova" ||
                    activeServer.provider_id === "hion-pulse")
                    ? `${activeServer.embed_url}?startAt=${resumeTimeSec}`
                    : activeServer.embed_url
                }
                className={`h-full w-full border-0 transition-[filter] duration-300 ${
                  hdEnhancer ? "contrast-[1.04] saturate-[1.06]" : ""
                }`}
                allowFullScreen={true}
                referrerPolicy="origin"
                allow="autoplay *; fullscreen *; encrypted-media *; picture-in-picture *; gyroscope *; accelerometer *"
              />

              {isFullscreen && (
                <button
                  onClick={toggleNativeFullscreen}
                  className="absolute right-4 top-4 z-50 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3.5 py-1.5 text-xs font-extrabold text-white opacity-0 backdrop-blur-md transition-opacity group-hover/vp:opacity-100 hover:bg-rose-500 cursor-pointer"
                >
                  <Minimize className="h-3.5 w-3.5" />
                  Exit Fullscreen (Esc)
                </button>
              )}
            </>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-zinc-400">
              <AlertCircle className="h-7 w-7 text-amber-400" />
              <p className="text-sm font-bold text-zinc-200">
                Choose a 1080p streaming node above to begin playback.
              </p>
            </div>
          )}
        </div>

        {/* Footer Health & 1080p Gear Hint Bar */}
        {activeServer && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2
                className={`h-3.5 w-3.5 ${
                  activeServer.working ? "text-emerald-400" : "text-amber-400"
                }`}
              />
              <strong className="text-zinc-200">{activeServer.server_name}:</strong>{" "}
              {activeServer.status_message}
            </span>
            <span>
              Tip: If adaptive bitrate starts at 720p on slow Wi-Fi, click ⚙️ inside player → select <strong>1080p</strong>
            </span>
          </div>
        )}
      </div>
    </>
  );
}