"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Captions, CheckCircle2, Loader2, RefreshCw, Upload, Volume2 } from "lucide-react";
import type { StreamResolveResponse, StreamServer, SubtitleTrackOut } from "@/lib/types";

interface Props {
  tmdbId: number;
  season: number;
  episode: number;
}

interface ParsedCue {
  start: number;
  end: number;
  text: string;
}

function parseTimecode(tc: string): number {
  const clean = tc.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 3) {
    return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
  }
  if (parts.length === 2) {
    return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
  }
  return 0;
}

function parseVttOrSrt(rawText: string): ParsedCue[] {
  const cues: ParsedCue[] = [];
  if (!rawText || rawText.includes("<!DOCTYPE") || rawText.includes("<html")) return cues;
  const lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes("-->")) {
      const [startStr, endPart] = line.split("-->");
      const endStr = endPart.trim().split(/\s+/)[0];
      const start = parseTimecode(startStr);
      const end = parseTimecode(endStr);
      const textLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "" && !lines[i].includes("-->")) {
        if (!/^\d+$/.test(lines[i].trim()) || (i + 1 < lines.length && !lines[i + 1].includes("-->"))) {
          textLines.push(lines[i].trim());
        } else {
          break;
        }
        i++;
      }
      const text = textLines.join("<br/>").trim();
      if (text && end > start) cues.push({ start, end, text });
    } else {
      i++;
    }
  }
  return cues;
}

async function fetchDramaHqFromBrowser(
  tmdbId: number,
  season: number,
  episode: number
): Promise<any | null> {
  const endpoints = [
    `https://dramahq.tv/api/v1/extract/warm/tv/${tmdbId}/${season}/${episode}`,
    `https://dramahq.tv/api/v1/extract/tv/${tmdbId}/${season}/${episode}`,
  ];
  for (const url of endpoints) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const res = await fetch(url, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { Accept: "application/json, text/plain, */*" },
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        const payload = json?.payload || json;
        if (Array.isArray(payload?.audioLanguageGroups) && payload.audioLanguageGroups.length > 0) {
          return payload;
        }
      }
    } catch {
      // Try next endpoint or fall back to backend resolver
    }
  }
  return null;
}

export default function HiOnDramaPlayer({ tmdbId, season, episode }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const hlsRef = useRef<any>(null);
  const dashRef = useRef<any>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [data, setData] = useState<StreamResolveResponse | null>(null);

  const [selectedLangCode, setSelectedLangCode] = useState<string>("");
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [hlsLevels, setHlsLevels] = useState<{ index: number; height: number; bitrate: number }[]>([]);
  const [activeHlsLevel, setActiveHlsLevel] = useState<number>(-1);

  const [subtitles, setSubtitles] = useState<(SubtitleTrackOut & { localText?: string })[]>([]);
  const [selectedSubId, setSelectedSubId] = useState<string>("off");
  const [parsedCues, setParsedCues] = useState<ParsedCue[]>([]);
  const [activeCueHtml, setActiveCueHtml] = useState<string>("");
  const [subDelaySec, setSubDelaySec] = useState<number>(0);

  const triggerRetry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg("");
    setParsedCues([]);
    setActiveCueHtml("");
    setHlsLevels([]);

    async function loadEpisodeStreams() {
      try {
        // 1. Extract directly in browser (passes Cloudflare automatically) & tokenize through FastAPI proxy
        const browserExtracted = await fetchDramaHqFromBrowser(tmdbId, season, episode);
        let res: Response;

        if (browserExtracted) {
          res = await fetch("/api/stream/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tmdb_id: tmdbId,
              season,
              episode,
              payload: browserExtracted,
            }),
          });
        } else {
          // 2. Server-side fallback if browser CORS/extension blocked direct fetch
          const refreshParam = retryCount > 0 ? "&refresh=true" : "";
          res = await fetch(
            `/api/stream/resolve?tmdbId=${tmdbId}&season=${season}&episode=${episode}${refreshParam}`
          );
        }

        const body = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(body?.error || `Resolver status ${res.status}`);
        }
        if (!active) return;

        const payload = body as StreamResolveResponse;
        setData(payload);
        setSubtitles(payload.subtitles || []);

        let initialLang = "";
        if (payload.available_audio_languages.length > 0) {
          const orig =
            payload.available_audio_languages.find((l) => l.is_original) ||
            payload.available_audio_languages[0];
          initialLang = orig.language_code;
          setSelectedLangCode(initialLang);
        }

        const initialGroup = payload.audio_groups.find((g) => g.language_code === initialLang);
        const preferred =
          initialGroup?.servers.find((s) => s.working) ||
          payload.servers.find((s) => s.kind === "native" && s.working) ||
          payload.servers.find((s) => s.working) ||
          payload.servers[0];

        if (preferred) {
          setSelectedProviderId(preferred.provider_id);
        }
      } catch (err: any) {
        if (!active) return;
        setErrorMsg(err?.message || "Unable to resolve streams");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadEpisodeStreams();

    return () => {
      active = false;
    };
  }, [tmdbId, season, episode, retryCount]);

  const activeAudioGroup = data?.audio_groups.find((g) => g.language_code === selectedLangCode);

  const displayedServers: StreamServer[] = React.useMemo(() => {
    if (!data) return [];
    const groupServers = activeAudioGroup?.servers || [];
    const byId = new Map<string, StreamServer>();
    for (const s of data.servers) byId.set(s.provider_id, s);
    for (const gs of groupServers) byId.set(gs.provider_id, gs);
    return Array.from(byId.values());
  }, [data, activeAudioGroup]);

  const activeServer: StreamServer | undefined =
    displayedServers.find((s) => s.provider_id === selectedProviderId) ||
    displayedServers.find((s) => s.working) ||
    displayedServers[0];

  const handleSelectAudioLanguage = (langCode: string) => {
    setSelectedLangCode(langCode);
    const targetGroup = data?.audio_groups.find((g) => g.language_code === langCode);
    if (targetGroup && targetGroup.servers.length > 0) {
      const keepCurrent = targetGroup.servers.find((s) => s.provider_id === selectedProviderId && s.working);
      if (!keepCurrent) {
        setSelectedProviderId(targetGroup.servers[0].provider_id);
      }
    }
  };

  useEffect(() => {
    if (!subtitles.length || !activeServer || activeServer.kind === "embed") return;
    const providerMatch = subtitles.find(
      (s) => s.matches_provider === activeServer.provider_id && s.language_code.startsWith("en")
    );
    const anyEnglish = subtitles.find((s) => s.language_code.startsWith("en"));
    const chosen = providerMatch || anyEnglish || subtitles[0];
    if (chosen) {
      setSelectedSubId(chosen.id);
    }
  }, [activeServer?.provider_id, subtitles.length]);

  useEffect(() => {
    let active = true;
    setParsedCues([]);
    setActiveCueHtml("");

    if (selectedSubId === "off") return;
    const track = subtitles.find((s) => s.id === selectedSubId);
    if (!track) return;

    if (track.localText) {
      setParsedCues(parseVttOrSrt(track.localText));
      return;
    }

    fetch(track.url)
      .then((r) => r.text())
      .then((txt) => {
        if (!active) return;
        setParsedCues(parseVttOrSrt(txt));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedSubId, subtitles]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const updateCue = () => {
      if (!parsedCues.length) {
        setActiveCueHtml("");
        return;
      }
      const t = video.currentTime - subDelaySec;
      for (let i = 0; i < parsedCues.length; i++) {
        const c = parsedCues[i];
        if (t >= c.start && t <= c.end) {
          setActiveCueHtml(c.text);
          return;
        }
      }
      setActiveCueHtml("");
    };

    video.addEventListener("timeupdate", updateCue);
    video.addEventListener("seeked", updateCue);
    return () => {
      video.removeEventListener("timeupdate", updateCue);
      video.removeEventListener("seeked", updateCue);
    };
  }, [parsedCues, subDelaySec]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !activeServer || activeServer.kind !== "native" || !activeServer.manifest_url) {
      return;
    }

    const streamUrl = activeServer.manifest_url;
    setHlsLevels([]);
    setActiveHlsLevel(-1);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (dashRef.current) {
      dashRef.current.reset();
      dashRef.current = null;
    }

    let cancelled = false;

    async function bootEngine() {
      if (!videoEl || !activeServer) return;

      if (activeServer.format === "hls") {
        const Hls = (await import("hls.js")).default;
        if (cancelled) return;

        if (Hls.isSupported()) {
          const hls = new Hls({
            enableWorker: true,
            startFragPrefetch: true,
            maxBufferLength: 60,
            maxMaxBufferLength: 120,
            backBufferLength: 45,
          });
          hlsRef.current = hls;
          hls.loadSource(streamUrl);
          hls.attachMedia(videoEl);

          hls.on(Hls.Events.MANIFEST_PARSED, (_: any, manifest: any) => {
            if (cancelled) return;
            const lvls = (manifest.levels || []).map((l: any, idx: number) => ({
              index: idx,
              height: l.height || (idx + 1) * 240,
              bitrate: l.bitrate || 0,
            }));
            setHlsLevels(lvls);

            const hd1080 = lvls.find((l: any) => l.height === 1080);
            if (hd1080) {
              hls.currentLevel = hd1080.index;
              setActiveHlsLevel(hd1080.index);
            }
            videoEl.play().catch(() => {});
          });

          hls.on(Hls.Events.ERROR, (_: any, errData: any) => {
            if (errData.fatal) {
              if (errData.type === Hls.ErrorTypes.NETWORK_ERROR) {
                hls.startLoad();
              } else if (errData.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
              }
            }
          });
        } else if (videoEl.canPlayType("application/vnd.apple.mpegurl")) {
          videoEl.src = streamUrl;
          videoEl.play().catch(() => {});
        }
      } else if (activeServer.format === "dash") {
        const dashMod: any = await import("dashjs");
        if (cancelled) return;
        const dashjs = dashMod.default || dashMod;
        const player = dashjs.MediaPlayer().create();
        dashRef.current = player;
        player.initialize(videoEl, streamUrl, true);
      } else if (activeServer.format === "mp4") {
        videoEl.src = streamUrl;
        videoEl.play().catch(() => {});
      }
    }

    bootEngine();

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (dashRef.current) {
        dashRef.current.reset();
        dashRef.current = null;
      }
    };
  }, [activeServer?.provider_id, activeServer?.manifest_url, activeServer?.format, selectedLangCode]);

  const handleLocalSubtitleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const id = `local-${Date.now()}`;
      const newSub = {
        id,
        label: `Local: ${file.name}`,
        language_code: "en",
        provider_id: "local",
        matches_provider: activeServer?.provider_id || "kisskh",
        default: true,
        url: "",
        localText: String(reader.result || ""),
      };
      setSubtitles((prev) => [newSub, ...prev]);
      setSelectedSubId(id);
    };
    reader.readAsText(file);
  };

  const switchHlsQuality = (lvlIndex: number) => {
    if (!hlsRef.current) return;
    hlsRef.current.currentLevel = lvlIndex;
    setActiveHlsLevel(lvlIndex);
  };

  return (
    <div className="w-full rounded-2xl border border-white/10 bg-[#0d101a] p-4 shadow-2xl">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Servers:
          </span>
          {displayedServers.map((srv) => {
            const isSelected = activeServer?.provider_id === srv.provider_id;
            return (
              <button
                key={srv.provider_id}
                onClick={() => setSelectedProviderId(srv.provider_id)}
                title={srv.status_message}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  isSelected
                    ? "bg-rose-500 text-white shadow-lg shadow-rose-500/25"
                    : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    srv.working ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                <span>{srv.server_name}</span>
                <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] uppercase">
                  {srv.format}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-zinc-400" />
          {data && data.available_audio_languages.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-zinc-400">Audio:</span>
              {data.available_audio_languages.map((lang) => (
                <button
                  key={lang.language_code}
                  onClick={() => handleSelectAudioLanguage(lang.language_code)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                    selectedLangCode === lang.language_code
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                      : "bg-zinc-900 text-zinc-400 hover:text-white"
                  }`}
                >
                  {lang.label}
                  {lang.is_original ? " (Original)" : ""}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs italic text-zinc-400">
              {activeServer?.kind === "embed"
                ? "Embedded server — audio controlled inside player"
                : "Original server audio"}
            </span>
          )}
        </div>
      </div>

      {activeServer?.kind === "native" && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-zinc-400 mr-1">Quality:</span>
            <button
              onClick={() => switchHlsQuality(-1)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                activeHlsLevel === -1
                  ? "bg-emerald-500 text-zinc-950"
                  : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              Auto
            </button>
            {hlsLevels.map((lvl) => (
              <button
                key={lvl.index}
                onClick={() => switchHlsQuality(lvl.index)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                  activeHlsLevel === lvl.index
                    ? "bg-emerald-500 text-zinc-950"
                    : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
                }`}
              >
                {lvl.height}p{lvl.height === 1080 ? " HD" : ""}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Captions className="h-4 w-4 text-rose-400" />
            <select
              value={selectedSubId}
              onChange={(e) => setSelectedSubId(e.target.value)}
              className="rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-100 outline-none focus:border-rose-400"
            >
              <option value="off">Subtitles: Off</option>
              {subtitles.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.label}
                  {sub.matches_provider === activeServer.provider_id ? " ★ Synced" : ""}
                </option>
              ))}
            </select>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              .SRT/.VTT
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".srt,.vtt"
              onChange={handleLocalSubtitleUpload}
              className="hidden"
            />

            {selectedSubId !== "off" && (
              <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-black/40 px-2 py-0.5 text-[11px]">
                <button
                  onClick={() => setSubDelaySec((d) => Math.round((d - 0.5) * 10) / 10)}
                  className="px-1.5 font-bold text-zinc-300 hover:text-white cursor-pointer"
                >
                  -0.5s
                </button>
                <span className="font-mono text-emerald-400">
                  {subDelaySec >= 0 ? `+${subDelaySec.toFixed(1)}s` : `${subDelaySec.toFixed(1)}s`}
                </span>
                <button
                  onClick={() => setSubDelaySec((d) => Math.round((d + 0.5) * 10) / 10)}
                  className="px-1.5 font-bold text-zinc-300 hover:text-white cursor-pointer"
                >
                  +0.5s
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black border border-white/10">
        {loading ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-zinc-300">
            <Loader2 className="h-8 w-8 animate-spin text-rose-500" />
            <p className="text-xs sm:text-sm font-semibold">
              Extracting KissKH & MovieBox streams and encrypting proxy tokens...
            </p>
          </div>
        ) : errorMsg ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center text-rose-300">
            <AlertCircle className="h-8 w-8" />
            <p className="max-w-lg text-xs sm:text-sm font-bold">{errorMsg}</p>
            <button
              onClick={triggerRetry}
              className="inline-flex items-center gap-2 rounded-full bg-rose-500 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-600 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Stream Resolver
            </button>
          </div>
        ) : activeServer?.kind === "native" && activeServer.working && activeServer.manifest_url ? (
          <>
            <video
              ref={videoRef}
              controls
              playsInline
              className="h-full w-full object-contain"
            />
            {activeCueHtml && (
              <div className="pointer-events-none absolute inset-x-6 bottom-14 z-30 flex justify-center text-center">
                <div
                  className="max-w-[90%] rounded-lg bg-black/80 px-4 py-1.5 text-sm sm:text-lg md:text-xl font-bold text-white shadow-lg border border-white/10"
                  dangerouslySetInnerHTML={{ __html: activeCueHtml }}
                />
              </div>
            )}
          </>
        ) : activeServer?.kind === "embed" && activeServer.embed_url ? (
          <iframe
            src={activeServer.embed_url}
            className="h-full w-full border-0"
            allowFullScreen
            allow="autoplay; encrypted-media; picture-in-picture"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
            <AlertCircle className="h-7 w-7 text-amber-400" />
            <p className="text-sm font-bold text-zinc-200">
              {activeServer?.status_message || "Selected server is currently on standby."}
            </p>
            <p className="text-xs text-zinc-400">
              Switch to another verified green server button above to continue watching immediately.
            </p>
          </div>
        )}
      </div>

      {activeServer && (
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2
              className={`h-3.5 w-3.5 ${
                activeServer.working ? "text-emerald-400" : "text-amber-400"
              }`}
            />
            {activeServer.server_name}: {activeServer.status_message}
          </span>
          <button
            onClick={triggerRetry}
            className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" /> Re-check Servers
          </button>
        </div>
      )}
    </div>
  );
}