import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Disc3,
  Globe,
  Image as ImageIcon,
  ListMusic,
  Mic2,
  Music2,
  Pause,
  Pencil,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { HAMMELART_CREST_PATH } from "../theme";
import {
  audioController,
  EQ_PRESETS,
  formatAudioTime,
  getAudioCoverUrl,
  useAudioPlayer,
} from "../utils/audioPlayer";
import { FavMark } from "../utils/curation";
import {
  applyTrackLrcOffsetUpdate,
  findActiveLyricIndex,
  findActiveWordState,
  formatOffsetSec,
  parseLrcLyrics,
} from "../utils/lyricsSync";
import { openExternalUrlRequest, resolveSunoBrowserUrl } from "../utils/radialBuilders";
import { rhythmBrain, updatePctTextNode } from "../utils/rhythmBrain";
import { PlaylistQueueWing } from "./PlaylistQueueWing";
import { StudioDspRack } from "./StudioDspRack";

const MONITOR_MODE_KEY = "hm_bp_monitor_mode_v1";
const RACK_OPEN_KEY = "hm_bp_rack_open_v1";
const QUEUE_OPEN_KEY = "hm_bp_queue_open_v1";

function readStoredFlag(key, fallback = false) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === "1";
  } catch {
    return fallback;
  }
}

function readStoredMonitor() {
  try {
    const v = window.localStorage.getItem(MONITOR_MODE_KEY);
    return ["cover", "vinyl", "lyrics", "spectrum"].includes(v) ? v : "cover";
  } catch {
    return "cover";
  }
}

const ORIGIN_LABELS = {
  suno: "Suno",
  comfyui: "ComfyUI",
  standard: "Standard ID3",
  untagged: "Untagged",
};

export function BigAudioPlayerModal({
  isOpen,
  onClose,
  onOpenTrackStudio,
  onPrioritizeTrack,
  curation,
  allTracks = [],
  playlists = [],
  requestedQueueTab = null,
  requestedMonitorTab = null,
  trackRevision = null,
  onTrackUpdated = null,
}) {
  const player = useAudioPlayer();
  const track = player.currentTrack || (allTracks.length > 0 ? allTracks[0] : null);
  const activeQueue = player.queue.length > 0 ? player.queue : allTracks;
  const isCurrentTrack = Boolean(track && player.currentTrack?.id === track.id);
  const isPlaying = Boolean(isCurrentTrack && player.isPlaying);

  const [monitorMode, setMonitorMode] = useState(readStoredMonitor);
  const [rackOpen, setRackOpen] = useState(() => readStoredFlag(RACK_OPEN_KEY, false));
  const [queueOpen, setQueueOpen] = useState(() => readStoredFlag(QUEUE_OPEN_KEY, false));
  const [showRemaining, setShowRemaining] = useState(false);
  const [detailByTrackId, setDetailByTrackId] = useState({});
  const [coverErr, setCoverErr] = useState(false);
  const [lyricsViewMode, setLyricsViewMode] = useState("stage");
  const [liveLyricTime, setLiveLyricTime] = useState(0);

  const waveRef = useRef(null);
  const waveDraggingRef = useRef(false);
  const lyricsScrollRef = useRef(null);
  const activeLineRef = useRef(null);
  const spectrumWrapRef = useRef(null);
  const spectrumCanvasRef = useRef(null);
  const specKickChipRef = useRef(null);
  const specValRefs = useRef({ kick: null, bass: null, mid: null, high: null });

  useEffect(() => {
    if (!requestedQueueTab?.nonce) return;
    setQueueOpen(true);
    try {
      window.localStorage.setItem(QUEUE_OPEN_KEY, "1");
    } catch {}
  }, [requestedQueueTab?.nonce]);

  const updateMonitorMode = useCallback((mode) => {
    setMonitorMode(mode);
    try {
      window.localStorage.setItem(MONITOR_MODE_KEY, mode);
    } catch {}
  }, []);

  useEffect(() => {
    if (!requestedMonitorTab?.nonce || !requestedMonitorTab?.mode) return;
    updateMonitorMode(requestedMonitorTab.mode);
  }, [requestedMonitorTab?.nonce, requestedMonitorTab?.mode, updateMonitorMode]);

  const toggleRackOpen = useCallback(() => {
    setRackOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(RACK_OPEN_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  const toggleQueueOpen = useCallback(() => {
    setQueueOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(QUEUE_OPEN_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  // Sync / invalidate cached track details immediately whenever Track Studio or Suno Complete saves updates
  useEffect(() => {
    const rev = trackRevision?.nonce || 0;
    if (!rev) return;
    const tid = trackRevision.trackId;
    const oid = trackRevision.oldId;
    const nextDetail = trackRevision.detail || null;
    setDetailByTrackId((prev) => {
      const next = { ...prev };
      if (oid && oid !== tid) delete next[oid];
      if (tid) {
        if (nextDetail) next[tid] = nextDetail;
        else delete next[tid];
      }
      return next;
    });
  }, [trackRevision?.nonce]);

  // Fetch detailed track info (lyrics, synced LRC/SYLT, style prompt, BPM, key) while open
  const trackId = track?.id || "";
  const detail = trackId ? detailByTrackId[trackId] || null : null;
  const hasDetail = Boolean(detail);

  useEffect(() => {
    if (!isOpen || !track?.filename || !trackId) return undefined;
    if (!track.waveform_ready) {
      onPrioritizeTrack?.(track);
    }
    if (hasDetail) return undefined;

    const ctrl = new AbortController();
    const qs = new URLSearchParams({
      root_id: track.root_id || "",
      subfolder: track.subfolder || "",
      filename: track.filename || "",
    });
    fetch(`/api/audio/track-detail?${qs.toString()}`, { cache: "no-store", signal: ctrl.signal })
      .then((r) => r.json())
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res?.ok && res.detail) {
          setDetailByTrackId((prev) => ({ ...prev, [trackId]: res.detail }));
        }
      })
      .catch(() => {});

    return () => ctrl.abort();
  }, [isOpen, trackId, track?.filename, track?.root_id, track?.subfolder, track?.waveform_ready, trackRevision?.nonce, hasDetail]);

  const coverUrl = getAudioCoverUrl(
    track
      ? {
          ...track,
          has_cover: detail ? detail.has_cover : track.has_cover,
          cover_mtime: detail ? detail.cover_mtime : track.cover_mtime,
        }
      : null
  );
  useEffect(() => {
    setCoverErr(false);
  }, [coverUrl]);

  const duration = isCurrentTrack
    ? player.duration > 0
      ? player.duration
      : detail?.duration_sec || track?.duration_sec || 0
    : detail?.duration_sec || track?.duration_sec || 0;
  const currentTime = isCurrentTrack ? player.currentTime : 0;
  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  const rawLyricsText = detail?.synced_lyrics || detail?.lyrics || "";
  const parsedLyrics = useMemo(() => parseLrcLyrics(rawLyricsText), [rawLyricsText]);

  // Keep fallback time synced cleanly only when rAF live-lyrics clock is inactive
  useEffect(() => {
    if (!isOpen || monitorMode !== "lyrics" || !parsedLyrics.synced || !isPlaying) {
      setLiveLyricTime(currentTime);
    }
  }, [isOpen, monitorMode, parsedLyrics.synced, isPlaying, currentTime]);

  // High-precision audio clock (~30fps) ONLY while word/line synced lyrics are visible & playing
  useEffect(() => {
    if (!isOpen || monitorMode !== "lyrics" || !parsedLyrics.synced || !isPlaying) {
      return undefined;
    }
    let rafId = 0;
    let lastUpdate = 0;
    const tick = (now) => {
      if (now - lastUpdate >= 33) {
        lastUpdate = now;
        setLiveLyricTime(audioController.getLiveCurrentTime());
      }
      rafId = requestAnimationFrame(tick);
    };
    setLiveLyricTime(audioController.getLiveCurrentTime());
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, monitorMode, parsedLyrics.synced, isPlaying]);

  const effectiveLyricTime =
    isOpen && monitorMode === "lyrics" && parsedLyrics.synced && isPlaying
      ? liveLyricTime
      : currentTime;

  const activeLyricIdx = useMemo(
    () => (parsedLyrics.synced ? findActiveLyricIndex(parsedLyrics.lines, effectiveLyricTime) : -1),
    [parsedLyrics, effectiveLyricTime]
  );

  const activeLine = activeLyricIdx >= 0 ? parsedLyrics.lines[activeLyricIdx] || null : null;
  const activeWordState = useMemo(
    () =>
      activeLine?.words
        ? findActiveWordState(activeLine.words, effectiveLyricTime)
        : { wordIdx: -1, isSingingNow: false, progress: 0 },
    [activeLine, effectiveLyricTime]
  );
  const showWordStage = Boolean(parsedLyrics.hasWordTiming && lyricsViewMode === "stage");
  const canAdjustLrcOffset = Boolean(parsedLyrics.synced && detail?.has_lrc_sidecar && track?.filename);

  const setTrackLrcOffset = useCallback(
    (nextMs) => {
      if (!canAdjustLrcOffset || !detail) return;
      applyTrackLrcOffsetUpdate(track, detail, nextMs, {
        onLocalUpdate: (optimisticDetail) => {
          setDetailByTrackId((prev) => ({ ...prev, [trackId]: optimisticDetail }));
          onTrackUpdated?.(track, trackId, optimisticDetail);
        },
        onSaved: (snapTrack, savedDetail) => {
          const sid = snapTrack.id || trackId;
          setDetailByTrackId((prev) => ({ ...prev, [sid]: savedDetail }));
          onTrackUpdated?.(snapTrack, sid, savedDetail);
        },
        onError: (msg) => curation?.showToast?.(msg),
      });
    },
    [canAdjustLrcOffset, detail, track, trackId, onTrackUpdated, curation]
  );

  // Auto-scroll active synced lyric line gently inside ONLY the scroll list container (never outer monitor)
  useEffect(() => {
    if (!isOpen || monitorMode !== "lyrics" || showWordStage || activeLyricIdx < 0) return;
    const container = lyricsScrollRef.current;
    const el = activeLineRef.current;
    if (!container || !el || typeof container.scrollTo !== "function") return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const nextTop =
      container.scrollTop + (eRect.top - cRect.top) - (cRect.height / 2 - eRect.height / 2);
    container.scrollTo({
      top: Math.max(0, nextTop),
      behavior: "smooth",
    });
  }, [isOpen, monitorMode, showWordStage, activeLyricIdx]);

  // Live Web Audio Spectrum Monitor rAF loop (active ONLY when monitorMode === "spectrum" & modal open)
  useEffect(() => {
    if (!isOpen || monitorMode !== "spectrum") return undefined;
    const wrap = spectrumWrapRef.current;
    const canvas = spectrumCanvasRef.current;
    if (!wrap || !canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let cssW = Math.max(240, wrap.clientWidth || 560);
    let cssH = Math.max(120, wrap.clientHeight || 220);
    let dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);

    const syncCanvasSize = () => {
      const rect = wrap.getBoundingClientRect();
      cssW = Math.max(200, Math.round(rect.width || wrap.clientWidth || 560));
      cssH = Math.max(120, Math.round(rect.height || wrap.clientHeight || 220));
      dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
    };

    syncCanvasSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncCanvasSize) : null;
    ro?.observe(wrap);

    let rafId = 0;
    let bins = null;
    let lastDrawAt = 0;
    let lastMeterSync = 0;
    const barCount = 48;
    const smoothBars = new Float32Array(barCount);

    const readAccent = () => {
      try {
        const cs = getComputedStyle(document.documentElement);
        return {
          accent: cs.getPropertyValue("--hm-accent").trim() || "#a855f7",
          bright: cs.getPropertyValue("--hm-accent-bright").trim() || "#e9d5ff",
        };
      } catch {
        return { accent: "#a855f7", bright: "#e9d5ff" };
      }
    };

    let colors = readAccent();
    let cachedGrad = null;
    let cachedGradH = 0;
    let cachedGradAccent = "";
    let cachedGradBright = "";
    let lastKickHit = false;
    let frameNum = 0;

    const draw = (nowTs) => {
      rafId = requestAnimationFrame(draw);
      frameNum += 1;
      if (frameNum % 45 === 0) colors = readAccent();
      const dtMs = lastDrawAt > 0 ? Math.min(50, Math.max(2, nowTs - lastDrawAt)) : 16.67;
      lastDrawAt = nowTs;
      const dtFactor = dtMs / 16.67;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const pipe = rhythmBrain.step(nowTs);
      const analyser = audioController.getAnalyser();
      const isLive = Boolean(analyser && (pipe.active || audioController.getState()?.isPlaying));
      if (nowTs - lastMeterSync > 32) {
        lastMeterSync = nowTs;
        const energy = !pipe.active && isLive ? audioController.getAudioEnergy() : null;
        const kickPct = Math.round((pipe.active ? pipe.kick : 0) * 100);
        const bassPct = Math.round((pipe.active ? pipe.bass : energy?.bass || 0) * 100);
        const midPct = Math.round((pipe.active ? pipe.mid : energy?.mid || 0) * 100);
        const highPct = Math.round((pipe.active ? pipe.high : energy?.high || 0) * 100);
        const kickHit = Boolean(pipe.kickTriggered);
        if (specKickChipRef.current && kickHit !== lastKickHit) {
          lastKickHit = kickHit;
          specKickChipRef.current.classList.toggle("is-hit", kickHit);
        }
        const vr = specValRefs.current;
        updatePctTextNode(vr.kick, kickPct);
        updatePctTextNode(vr.bass, bassPct);
        updatePctTextNode(vr.mid, midPct);
        updatePctTextNode(vr.high, highPct);
      }

      if (isLive) {
        if (!bins || bins.length !== analyser.frequencyBinCount) {
          bins = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(bins);
        const maxUseful = Math.max(barCount, Math.floor(bins.length * 0.68));
        for (let i = 0; i < barCount; i += 1) {
          const loFrac = Math.pow(i / barCount, 1.55);
          const hiFrac = Math.pow((i + 1) / barCount, 1.55);
          const iStart = Math.min(maxUseful - 1, Math.floor(loFrac * maxUseful));
          const iEnd = Math.max(iStart + 1, Math.min(maxUseful, Math.ceil(hiFrac * maxUseful)));
          let sum = 0;
          for (let j = iStart; j < iEnd; j += 1) sum += bins[j];
          const avg = sum / Math.max(1, iEnd - iStart) / 255;
          const shaped = Math.pow(avg, 1.12);
          const prev = smoothBars[i];
          if (shaped >= prev) {
            smoothBars[i] = prev + (shaped - prev) * Math.min(1, 0.48 * dtFactor);
          } else {
            smoothBars[i] = prev + (shaped - prev) * Math.min(1, 0.2 * dtFactor);
          }
        }
      } else {
        const tSec = nowTs * 0.0022;
        for (let i = 0; i < barCount; i += 1) {
          const wave = 0.05 + 0.04 * Math.sin(tSec + i * 0.25);
          smoothBars[i] = smoothBars[i] * 0.85 + wave * 0.15;
        }
      }

      const padX = 14;
      const padY = 16;
      const plotW = cssW - padX * 2;
      const plotH = cssH - padY * 2;
      const step = plotW / barCount;
      const barW = Math.max(4, step - 3);

      if (
        !cachedGrad ||
        cachedGradH !== cssH ||
        cachedGradAccent !== colors.accent ||
        cachedGradBright !== colors.bright
      ) {
        cachedGradH = cssH;
        cachedGradAccent = colors.accent;
        cachedGradBright = colors.bright;
        cachedGrad = ctx.createLinearGradient(0, cssH - padY, 0, padY);
        cachedGrad.addColorStop(0, colors.accent);
        cachedGrad.addColorStop(1, colors.bright);
      }

      ctx.fillStyle = cachedGrad;
      for (let i = 0; i < barCount; i += 1) {
        const amp = Math.max(0.03, Math.min(1, smoothBars[i]));
        const bh = Math.max(4, amp * plotH);
        const bx = padX + i * step;
        const by = cssH - padY - bh;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(bx, by, barW, bh, 3);
        } else {
          ctx.rect(bx, by, barW, bh);
        }
        ctx.fill();
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [isOpen, monitorMode]);

  // Keyboard shortcuts while Big Player is open
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable) {
        return;
      }
      if (e.key === "Escape") {
        if (document.querySelector(".hm-themed-menu")) return;
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      } else if (e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (isCurrentTrack) audioController.togglePlayPause();
        else if (track) audioController.toggleTrack(track, activeQueue);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) audioController.prev();
        else audioController.seekBy(-5);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) audioController.next();
        else audioController.seekBy(5);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        e.stopPropagation();
        audioController.toggleMute();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, onClose, isCurrentTrack, track, activeQueue]);

  if (!isOpen) return null;

  const titleText =
    detail?.title || track?.title || track?.filename?.replace(/\.[^/.]+$/, "") || "No Track Selected";
  const artistText = detail?.artist || track?.artist || "Unknown Artist";
  const resolvedOrigin =
    detail?.audio_origin || track?.audio_origin || (track?.has_workflow ? "comfyui" : "");
  const originLabel = ORIGIN_LABELS[resolvedOrigin] || "";
  const sunoUrl = resolveSunoBrowserUrl(detail?.source_url || track?.source_url);
  const peaks =
    Array.isArray(track?.waveform_peaks) && track.waveform_peaks.length > 0
      ? track.waveform_peaks
      : Array(72).fill(0.3);
  const isFav = track ? curation?.isFavorited?.(track) : false;

  const scrubAtClientX = (clientX) => {
    if (!track || !waveRef.current) return;
    const rect = waveRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    audioController.playTrackAtRatio(track, ratio, activeQueue);
  };

  const handleWavePointerDown = (e) => {
    if (e.button !== 0 || !track) return;
    e.preventDefault();
    waveDraggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrubAtClientX(e.clientX);
  };

  const handleWavePointerMove = (e) => {
    if (!waveDraggingRef.current) return;
    scrubAtClientX(e.clientX);
  };

  const handleWavePointerUp = (e) => {
    if (!waveDraggingRef.current) return;
    waveDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
  };

  const eqPresetObj = EQ_PRESETS.find((p) => p.id === player.eqPreset);
  const eqLabel = !player.eqEnabled
    ? "Bypass"
    : eqPresetObj
    ? eqPresetObj.label
    : "Custom";

  const dspChips = [];
  if (!player.eqEnabled || player.eqPreset !== "flat") {
    dspChips.push(`EQ: ${eqLabel}`);
  }
  if (Math.abs(player.balance || 0) >= 0.05) {
    const pct = Math.round(Math.abs(player.balance) * 100);
    dspChips.push(player.balance < 0 ? `Bal: L ${pct}%` : `Bal: R ${pct}%`);
  }
  if (player.monoMode) dspChips.push("Mono");
  if (player.limiterEnabled === false) dspChips.push("Limiter: Off");
  if (Math.abs((player.playbackRate || 1) - 1) >= 0.02) {
    dspChips.push(`${player.playbackRate.toFixed(2).replace(/\.00$/, "")}×`);
  }
  if ((player.crossfadeSec || 0) > 0) dspChips.push(`Fade ${player.crossfadeSec}s`);
  if (player.sleepTimerMode === "end_of_track") dspChips.push("Sleep: End");
  else if (player.sleepTimerMode === "timer" && player.sleepTimerEndsAt > Date.now()) {
    const minsLeft = Math.max(1, Math.ceil((player.sleepTimerEndsAt - Date.now()) / 60000));
    dspChips.push(`Sleep: ${minsLeft}m`);
  }

  const loopTitle =
    player.loopMode === "one"
      ? "Repeat One"
      : player.loopMode === "all"
      ? "Repeat Queue"
      : "Repeat Off";

  const currentQueueIdx = track
    ? activeQueue.findIndex((t) => t && t.id === track.id)
    : -1;

  return (
    <div
      className="hm-bp-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Atelier Big Player"
    >
      <div
        className={`hm-bp-shell ${queueOpen ? "has-queue" : ""} ${rackOpen ? "has-rack" : ""}`}
      >
        {/* Top Header */}
        <header className="hm-bp-header">
          <div className="hm-bp-head-left">
            <span className="hm-bp-brand">
              <svg viewBox="0 0 120 120" width="16" height="16" aria-hidden="true">
                <path d={HAMMELART_CREST_PATH} fill="currentColor" />
              </svg>
              <span>Atelier Studio Player</span>
            </span>

            {originLabel && (
              <span className={`hm-bp-pill is-origin is-${resolvedOrigin}`}>
                {originLabel}
              </span>
            )}

            {activeQueue.length > 0 && currentQueueIdx >= 0 && (
              <span className="hm-bp-pill">
                {currentQueueIdx + 1} / {activeQueue.length}
              </span>
            )}

            {dspChips.map((chip) => (
              <span key={chip} className="hm-bp-pill is-dsp">
                {chip}
              </span>
            ))}
          </div>

          <div className="hm-bp-head-right">
            <button
              type="button"
              className={`hm-bp-head-btn ${rackOpen ? "is-on" : ""}`}
              onClick={toggleRackOpen}
              title="Toggle Studio DSP / EQ Cockpit Drawer"
            >
              <SlidersHorizontal size={13} />
              <span>Studio Rack</span>
            </button>

            <button
              type="button"
              className={`hm-bp-head-btn ${queueOpen ? "is-on" : ""}`}
              onClick={toggleQueueOpen}
              title="Toggle Queue & Playlist Wing"
            >
              <ListMusic size={13} />
              <span>Queue</span>
              {activeQueue.length > 0 && (
                <span className="hm-bp-count-badge">{activeQueue.length}</span>
              )}
            </button>

            <button
              type="button"
              className="hm-bp-close-btn"
              onClick={onClose}
              title="Close Big Player (Esc)"
              aria-label="Close Big Player"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Middle Workspace: Core Player Console + Slide-Open Right Queue Wing */}
        <div className="hm-bp-workspace">
          <section className="hm-bp-main-col">
            {/* Multi-Mode Visual Monitor */}
            <div className="hm-bp-monitor-card">
              <div className="hm-bp-monitor-bar">
                <span className="hm-bp-monitor-label">Monitor</span>
                <div className="hm-bp-monitor-tabs" role="tablist" aria-label="Monitor display mode">
                  {[
                    { id: "cover", label: "Cover", icon: <ImageIcon size={12} /> },
                    { id: "vinyl", label: "Vinyl", icon: <Disc3 size={12} /> },
                    { id: "lyrics", label: "Lyrics", icon: <Mic2 size={12} /> },
                    { id: "spectrum", label: "Spectrum", icon: <Activity size={12} /> },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={monitorMode === tab.id}
                      className={`hm-bp-mon-tab ${monitorMode === tab.id ? "is-active" : ""}`}
                      onClick={() => updateMonitorMode(tab.id)}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className={`hm-bp-monitor-stage mode-${monitorMode}`}>
                <div className="hm-bp-monitor-aura" aria-hidden="true" />
                {monitorMode === "cover" && (
                  <div className="hm-bp-cover-view">
                    {coverUrl && !coverErr && (
                      <div
                        className="hm-bp-cover-ambient"
                        style={{ backgroundImage: `url("${coverUrl}")` }}
                        aria-hidden="true"
                      />
                    )}
                    <div className="hm-bp-cover-frame">
                      {coverUrl && !coverErr ? (
                        <img
                          src={coverUrl}
                          alt={titleText}
                          draggable={false}
                          onError={() => setCoverErr(true)}
                        />
                      ) : (
                        <div className="hm-bp-cover-fallback">
                          <Disc3 size={68} strokeWidth={1.4} />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {monitorMode === "vinyl" && (
                  <div className="hm-bp-vinyl-view">
                    <div className={`hm-bp-vinyl-platter ${isPlaying ? "is-spinning" : ""}`}>
                      <div className="hm-bp-vinyl-grooves" />
                      <div className="hm-bp-vinyl-label">
                        {coverUrl && !coverErr ? (
                          <img
                            src={coverUrl}
                            alt=""
                            draggable={false}
                            onError={() => setCoverErr(true)}
                          />
                        ) : (
                          <Music2 size={28} />
                        )}
                      </div>
                      <div className="hm-bp-vinyl-spindle" />
                    </div>
                  </div>
                )}

                {monitorMode === "lyrics" && (
                  <div className="hm-bp-lyrics-view">
                    <div className="hm-bp-lyrics-meta-bar">
                      <span className={`hm-bp-lyrics-tag ${parsedLyrics.synced ? "is-synced" : ""}`}>
                        {parsedLyrics.hasWordTiming
                          ? "Word Sync · LRC"
                          : parsedLyrics.synced
                          ? "Synced LRC"
                          : "Lyrics (USLT)"}
                      </span>
                      {(detail?.style_prompt || track?.style_prompt) && (
                        <span
                          className="hm-bp-style-snippet"
                          title={detail?.style_prompt || track?.style_prompt}
                        >
                          {detail?.style_prompt || track?.style_prompt}
                        </span>
                      )}
                      {(canAdjustLrcOffset || parsedLyrics.hasWordTiming) && (
                        <div className="hm-bp-lyrics-controls">
                          {canAdjustLrcOffset && (
                            <div className="hm-lrc-offset-pill" role="group" aria-label="Lyric timing offset">
                              <button
                                type="button"
                                className="hm-lrc-offset-step"
                                onClick={() => setTrackLrcOffset((parsedLyrics.offsetMs || 0) - 100)}
                                title="Shift lyrics 0.1s earlier (-100ms)"
                              >
                                −
                              </button>
                              <button
                                type="button"
                                className={`hm-lrc-offset-val ${
                                  parsedLyrics.offsetMs !== 0 ? "is-tweaked" : ""
                                }`}
                                onClick={() => {
                                  if (parsedLyrics.offsetMs !== 0) {
                                    setTrackLrcOffset(0);
                                    curation?.showToast?.("Reset lyric timing offset to 0.0s");
                                  }
                                }}
                                title={
                                  parsedLyrics.offsetMs !== 0
                                    ? `Click to reset sync offset (${
                                        parsedLyrics.offsetMs > 0 ? "+" : ""
                                      }${parsedLyrics.offsetMs}ms → 0ms)`
                                    : "Lyric sync offset (0.0s) · tap − or + to nudge live"
                                }
                              >
                                {formatOffsetSec(parsedLyrics.offsetMs)}
                              </button>
                              <button
                                type="button"
                                className="hm-lrc-offset-step"
                                onClick={() => setTrackLrcOffset((parsedLyrics.offsetMs || 0) + 100)}
                                title="Shift lyrics 0.1s later (+100ms)"
                              >
                                +
                              </button>
                            </div>
                          )}
                          {parsedLyrics.hasWordTiming && (
                            <div className="hm-bp-lyric-mode-toggle" role="group" aria-label="Lyric view mode">
                              <button
                                type="button"
                                className={`hm-bp-lyric-mode-btn ${lyricsViewMode === "stage" ? "active" : ""}`}
                                onClick={() => setLyricsViewMode("stage")}
                                title="Cinematic word-by-word pop view"
                              >
                                Stage
                              </button>
                              <button
                                type="button"
                                className={`hm-bp-lyric-mode-btn ${lyricsViewMode === "full" ? "active" : ""}`}
                                onClick={() => setLyricsViewMode("full")}
                                title="Full scrolling lyric sheet"
                              >
                                Full
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {parsedLyrics.lines.length > 0 ? (
                      showWordStage ? (
                        (() => {
                          const timedLines = parsedLyrics.lines;
                          const prevLine = activeLyricIdx > 0 ? timedLines[activeLyricIdx - 1] : null;
                          const nextIdx = activeLyricIdx + 1;
                          const nextLine = nextIdx < timedLines.length ? timedLines[nextIdx] : null;
                          const isBreak =
                            !activeLine ||
                            (typeof activeLine.endSec === "number" &&
                              effectiveLyricTime > activeLine.endSec + 1.35 &&
                              (!nextLine ||
                                typeof nextLine.timeSec !== "number" ||
                                nextLine.timeSec - activeLine.endSec > 1.8));

                          const seekToLine = (ln) => {
                            if (!ln || typeof ln.timeSec !== "number" || !track) return;
                            if (!isCurrentTrack) {
                              audioController.playTrack(track, activeQueue);
                            }
                            audioController.seek(ln.timeSec);
                          };

                          return (
                            <div className="hm-bp-lyrics-stage">
                              {prevLine && prevLine.text && !isBreak ? (
                                <button
                                  type="button"
                                  className="hm-bp-stage-context is-prev"
                                  onClick={() => seekToLine(prevLine)}
                                  title="Jump to previous line"
                                >
                                  {prevLine.text}
                                </button>
                              ) : (
                                <div className="hm-bp-stage-context is-empty" />
                              )}

                              {isBreak ? (
                                <div className="hm-bp-stage-break">
                                  <div className="hm-bp-stage-break-dots" aria-hidden="true">
                                    <span />
                                    <span />
                                    <span />
                                  </div>
                                  <div className="hm-bp-stage-break-label">
                                    {activeLyricIdx < 0 ? "Intro" : "Instrumental"}
                                    {nextLine && typeof nextLine.timeSec === "number"
                                      ? ` · Next in ${Math.max(1, Math.ceil(nextLine.timeSec - effectiveLyricTime))}s`
                                      : ""}
                                  </div>
                                </div>
                              ) : (
                                <div
                                  key={activeLyricIdx}
                                  className="hm-bp-stage-hero"
                                >
                                  {Array.isArray(activeLine?.words) && activeLine.words.length > 0 ? (
                                    activeLine.words.map((w, wi) => {
                                      const isNow =
                                        wi === activeWordState.wordIdx && activeWordState.isSingingNow;
                                      const isSung =
                                        wi < activeWordState.wordIdx ||
                                        (wi === activeWordState.wordIdx && !activeWordState.isSingingNow);
                                      return (
                                        <span
                                          key={`${activeLyricIdx}_${wi}`}
                                          className={`hm-bp-pop-word ${
                                            isNow ? "is-now" : isSung ? "is-sung" : "is-upcoming"
                                          }`}
                                          onClick={() => {
                                            if (!track) return;
                                            if (!isCurrentTrack) {
                                              audioController.playTrack(track, activeQueue);
                                            }
                                            audioController.seek(w.startSec);
                                          }}
                                          title={`Jump to "${w.text}"`}
                                        >
                                          {w.text}
                                        </span>
                                      );
                                    })
                                  ) : (
                                    <span className="hm-bp-pop-word is-now">{activeLine?.text}</span>
                                  )}
                                </div>
                              )}

                              {nextLine && nextLine.text ? (
                                <button
                                  type="button"
                                  className="hm-bp-stage-context is-next"
                                  onClick={() => seekToLine(nextLine)}
                                  title="Jump to next line"
                                >
                                  {nextLine.text}
                                </button>
                              ) : (
                                <div className="hm-bp-stage-context is-empty" />
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        <div ref={lyricsScrollRef} className="hm-bp-lyrics-scroll">
                          {parsedLyrics.lines.map((line, idx) => {
                            if (!line.text) {
                              return <div key={idx} className="hm-bp-lyric-spacer" />;
                            }
                            const isActive = parsedLyrics.synced && idx === activeLyricIdx;
                            return (
                              <div
                                key={idx}
                                ref={isActive ? activeLineRef : undefined}
                                className={`hm-bp-lyric-line ${line.isSection ? "is-section" : ""} ${
                                  isActive ? "is-active" : ""
                                } ${parsedLyrics.synced && line.timeSec !== null ? "is-clickable" : ""}`}
                                onClick={() => {
                                  if (parsedLyrics.synced && line.timeSec !== null && track) {
                                    if (!isCurrentTrack) {
                                      audioController.playTrack(track, activeQueue);
                                    }
                                    audioController.seek(line.timeSec);
                                  }
                                }}
                              >
                                {isActive && Array.isArray(line.words) && line.words.length > 0
                                  ? line.words.map((w, wi) => (
                                      <span
                                        key={wi}
                                        className={`hm-bp-inline-word ${
                                          wi === activeWordState.wordIdx && activeWordState.isSingingNow
                                            ? "is-now"
                                            : wi <= activeWordState.wordIdx
                                            ? "is-sung"
                                            : ""
                                        }`}
                                      >
                                        {w.text}{" "}
                                      </span>
                                    ))
                                  : line.text}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : (
                      <div className="hm-bp-lyrics-empty">
                        <Mic2 size={26} />
                        <span>No lyrics stored on this track yet.</span>
                        {track && onOpenTrackStudio && (
                          <button
                            type="button"
                            className="hm-bp-pill-btn"
                            onClick={() => onOpenTrackStudio(track)}
                          >
                            <Pencil size={12} />
                            <span>Add Lyrics in Track Studio</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {monitorMode === "spectrum" && (
                  <div className="hm-bp-spectrum-view">
                    <div ref={spectrumWrapRef} className="hm-viz-canvas-wrap">
                      <canvas
                        ref={spectrumCanvasRef}
                        className="hm-bp-spectrum-canvas"
                      />
                    </div>
                    <div className="hm-bp-spectrum-meters">
                      <span ref={specKickChipRef} className="hm-bp-meter hm-bp-kick-chip">
                        <span>Kick</span>
                        <b ref={(el) => { specValRefs.current.kick = el; }} className="hm-bp-meter-val">0%</b>
                      </span>
                      <span className="hm-bp-meter">
                        <span>Bass</span>
                        <b ref={(el) => { specValRefs.current.bass = el; }} className="hm-bp-meter-val">0%</b>
                      </span>
                      <span className="hm-bp-meter">
                        <span>Mid</span>
                        <b ref={(el) => { specValRefs.current.mid = el; }} className="hm-bp-meter-val">0%</b>
                      </span>
                      <span className="hm-bp-meter">
                        <span>High</span>
                        <b ref={(el) => { specValRefs.current.high = el; }} className="hm-bp-meter-val">0%</b>
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Track Identity & Quick Actions */}
            <div className="hm-bp-identity-row">
              <div className="hm-bp-title-block">
                <div className="hm-bp-track-title" title={titleText}>
                  {titleText}
                </div>
                <div className="hm-bp-track-sub">
                  <span className="hm-bp-track-artist">{artistText}</span>
                  {track?.format_label && (
                    <span className="hm-bp-spec-tag">{track.format_label.toUpperCase()}</span>
                  )}
                  {(detail?.bitrate_kbps || track?.bitrate_kbps) > 0 && (
                    <span className="hm-bp-spec-tag">
                      {detail?.bitrate_kbps || track.bitrate_kbps} kbps
                    </span>
                  )}
                  {(detail?.bpm || track?.bpm) && (
                    <span className="hm-bp-spec-tag">{detail?.bpm || track.bpm} BPM</span>
                  )}
                  {detail?.musical_key && (
                    <span className="hm-bp-spec-tag">{detail.musical_key}</span>
                  )}
                  {(detail?.ai_model || track?.ai_model) && (
                    <span className="hm-bp-spec-tag">{detail?.ai_model || track.ai_model}</span>
                  )}
                </div>
              </div>

              <div className="hm-bp-quick-actions">
                {track && (
                  <button
                    type="button"
                    className={`hm-bp-pill-btn ${isFav ? "is-on" : ""}`}
                    onClick={() => curation?.toggleFavorite?.(track)}
                    title={isFav ? "Remove from Favorites" : "Favorite Track"}
                  >
                    <FavMark favIcon={curation?.favIcon} filled={isFav} size={13} />
                    <span>{isFav ? "Favorited" : "Favorite"}</span>
                  </button>
                )}

                {track && onOpenTrackStudio && (
                  <button
                    type="button"
                    className="hm-bp-pill-btn"
                    onClick={() => onOpenTrackStudio(track)}
                    title="Open Track Studio Tag & Cover Editor"
                  >
                    <Pencil size={12} />
                    <span>Track Studio</span>
                  </button>
                )}

                {sunoUrl && (
                  <button
                    type="button"
                    className="hm-bp-pill-btn"
                    onClick={async () => {
                      const ok = await openExternalUrlRequest(sunoUrl);
                      curation?.showToast?.(
                        ok ? "Opened Suno song in external browser" : "Could not open external browser"
                      );
                    }}
                    title="Open song page on suno.com in external browser"
                  >
                    <Globe size={12} />
                    <span>Suno</span>
                  </button>
                )}
              </div>
            </div>

            {/* Full-Width Interactive Waveform Scrubber */}
            <div className="hm-bp-scrubber-wrap">
              <div
                ref={waveRef}
                className="hm-bp-wave"
                onPointerDown={handleWavePointerDown}
                onPointerMove={handleWavePointerMove}
                onPointerUp={handleWavePointerUp}
                onPointerCancel={handleWavePointerUp}
                role="slider"
                aria-label="Track seek waveform"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(currentTime)}
                title="Click or drag anywhere to seek"
              >
                {peaks.map((pk, idx) => {
                  const ratio = (idx + 0.5) / peaks.length;
                  const lit = isCurrentTrack && ratio <= progress;
                  return (
                    <span
                      key={idx}
                      className={`hm-bp-wave-bar ${lit ? "is-lit" : ""}`}
                      style={{
                        height: `${Math.round(Math.max(12, Math.min(100, (Number(pk) || 0.2) * 100)))}%`,
                      }}
                    />
                  );
                })}
              </div>

              <div className="hm-bp-time-row">
                <span>{formatAudioTime(currentTime)}</span>
                <button
                  type="button"
                  className="hm-bp-time-toggle"
                  onClick={() => setShowRemaining((v) => !v)}
                  title="Toggle remaining / total duration"
                >
                  {showRemaining
                    ? `-${formatAudioTime(Math.max(0, duration - currentTime))}`
                    : formatAudioTime(duration)}
                </button>
              </div>
            </div>

            {/* Generous Transport Console */}
            <div className="hm-bp-transport-row">
              <div className="hm-bp-trans-left">
                <button
                  type="button"
                  className={`hm-bp-ico-btn ${player.shuffle ? "is-on" : ""}`}
                  onClick={() => audioController.toggleShuffle()}
                  title="Shuffle Queue"
                >
                  <Shuffle size={15} />
                </button>
                <button
                  type="button"
                  className={`hm-bp-ico-btn ${player.loopMode !== "off" ? "is-on" : ""}`}
                  onClick={() => audioController.cycleLoop()}
                  title={loopTitle}
                >
                  {player.loopMode === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
                </button>
              </div>

              <div className="hm-bp-trans-center">
                <button
                  type="button"
                  className="hm-bp-ico-btn"
                  onClick={() => audioController.seekBy(-10)}
                  disabled={!isCurrentTrack}
                  title="Rewind 10s (← is -5s)"
                >
                  <RotateCcw size={15} />
                </button>

                <button
                  type="button"
                  className="hm-bp-ico-btn lg"
                  onClick={() => audioController.prev()}
                  disabled={!activeQueue.length}
                  title="Previous Track (Shift+←)"
                >
                  <SkipBack size={18} />
                </button>

                <button
                  type="button"
                  className={`hm-bp-play-cta ${isPlaying ? "is-playing" : ""}`}
                  disabled={!track}
                  onClick={() => {
                    if (isCurrentTrack) audioController.togglePlayPause();
                    else if (track) audioController.toggleTrack(track, activeQueue);
                  }}
                  title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                  aria-label={isPlaying ? "Pause" : "Play"}
                >
                  {isPlaying ? (
                    <Pause size={22} fill="currentColor" />
                  ) : (
                    <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
                  )}
                </button>

                <button
                  type="button"
                  className="hm-bp-ico-btn lg"
                  onClick={() => audioController.next()}
                  disabled={!activeQueue.length}
                  title="Next Track (Shift+→)"
                >
                  <SkipForward size={18} />
                </button>

                <button
                  type="button"
                  className="hm-bp-ico-btn"
                  onClick={() => audioController.seekBy(10)}
                  disabled={!isCurrentTrack}
                  title="Forward 10s (→ is +5s)"
                >
                  <RotateCw size={15} />
                </button>
              </div>

              <div className="hm-bp-trans-right">
                <button
                  type="button"
                  className="hm-bp-ico-btn"
                  onClick={() => audioController.toggleMute()}
                  title={player.muted ? "Unmute (M)" : "Mute (M)"}
                >
                  {player.muted || player.volume === 0 ? (
                    <VolumeX size={15} />
                  ) : (
                    <Volume2 size={15} />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={player.muted ? 0 : player.volume}
                  onChange={(e) => audioController.setVolume(parseFloat(e.target.value))}
                  className="hm-bp-vol-slider"
                  aria-label="Master Volume"
                />
                <span className="hm-bp-vol-pct">
                  {Math.round((player.muted ? 0 : player.volume) * 100)}%
                </span>
              </div>
            </div>
          </section>

          {/* Right Slide-Open Wing: Playlist & Queue Studio */}
          {queueOpen && (
            <PlaylistQueueWing
              player={player}
              allTracks={allTracks}
              playlists={playlists}
              curation={curation}
              requestedTab={requestedQueueTab}
            />
          )}
        </div>

        {/* Bottom Slide-Open Studio Rack Drawer */}
        {rackOpen && <StudioDspRack player={player} />}
      </div>
    </div>
  );
}
