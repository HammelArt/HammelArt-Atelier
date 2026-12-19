import { useSyncExternalStore } from "react";

const VOLUME_STORAGE_KEY = "hm_audio_vol_v1";
const DSP_STORAGE_KEY = "hm_audio_dsp_v1";
const RESUME_STORAGE_KEY = "hm_audio_resume_v1";
let lastResumeSaveAt = 0;

function loadResumeSnapshot() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const trackId = String(parsed.trackId || "").trim();
    if (!trackId) return null;
    const currentTime = Math.max(0, Number(parsed.currentTime) || 0);
    const queueIds = Array.isArray(parsed.queueIds)
      ? parsed.queueIds.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 250)
      : [];
    return {
      trackId,
      currentTime,
      queueLocked: Boolean(parsed.queueLocked),
      queueSourceLabel: String(parsed.queueSourceLabel || "Library"),
      queueIds,
      savedAt: Number(parsed.savedAt) || 0,
    };
  } catch {
    return null;
  }
}

function saveResumeSnapshot(force = false) {
  if (typeof window === "undefined") return;
  const track = playerState.currentTrack;
  if (!track || !track.id) return;
  const nowMs = Date.now();
  if (!force && nowMs - lastResumeSaveAt < 2500) return;
  lastResumeSaveAt = nowMs;
  try {
    const el = decks[activeDeckIdx];
    const liveSec =
      el && Number.isFinite(el.currentTime) && el.currentTime >= 0
        ? el.currentTime
        : playerState.currentTime || 0;
    const qIds = Array.isArray(playerState.queue)
      ? playerState.queue.map((t) => t?.id).filter(Boolean).slice(0, 250)
      : [];
    window.localStorage.setItem(
      RESUME_STORAGE_KEY,
      JSON.stringify({
        trackId: track.id,
        currentTime: Math.max(0, Number(liveSec) || 0),
        queueLocked: Boolean(playerState.queueLocked),
        queueSourceLabel: playerState.queueSourceLabel || "Library",
        queueIds: qIds,
        savedAt: nowMs,
      })
    );
  } catch {}
}

export const EQ_BANDS = [
  { id: "sub", freq: 60, type: "lowshelf", q: 0.7, label: "60 Hz", short: "Sub" },
  { id: "warm", freq: 230, type: "peaking", q: 1.0, label: "230 Hz", short: "Warm" },
  { id: "body", freq: 910, type: "peaking", q: 1.0, label: "910 Hz", short: "Body" },
  { id: "pres", freq: 3600, type: "peaking", q: 1.0, label: "3.6 kHz", short: "Pres" },
  { id: "air", freq: 14000, type: "highshelf", q: 0.7, label: "14 kHz", short: "Air" },
];

export const EQ_PRESETS = [
  { id: "flat", label: "Flat", gains: [0, 0, 0, 0, 0] },
  { id: "sub_doom", label: "Sub-Bass Doom", gains: [6.5, 2.5, -1.5, 1.5, 2.0] },
  { id: "warm_acoustic", label: "Warm Acoustic", gains: [2.0, 3.5, 1.0, 1.5, -0.5] },
  { id: "vocal_clarity", label: "Vocal Clarity", gains: [-2.0, -1.0, 2.5, 4.5, 2.0] },
  { id: "late_night", label: "Late Night", gains: [-4.0, 1.5, 1.0, -1.5, -3.5] },
];

export const CROSSFADE_OPTIONS = [0, 2, 4, 6];
export const PLAYBACK_RATES = [0.5, 0.75, 0.85, 1.0, 1.15, 1.25, 1.5, 2.0];

const DEFAULT_DSP = {
  eqEnabled: true,
  eqPreset: "flat",
  eqGains: [0, 0, 0, 0, 0],
  balance: 0,
  monoMode: false,
  limiterEnabled: true,
  playbackRate: 1.0,
  preservesPitch: true,
  crossfadeSec: 0,
  loopMode: "all",
  shuffle: false,
};

function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, n));
}

function loadInitialVolume() {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) {
      return clampNum(raw, 0, 1, 0.85);
    }
  } catch {}
  return 0.85;
}

function loadInitialDspState() {
  if (typeof window === "undefined") {
    return { ...DEFAULT_DSP, eqGains: [...DEFAULT_DSP.eqGains] };
  }
  try {
    const raw = window.localStorage.getItem(DSP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DSP, eqGains: [...DEFAULT_DSP.eqGains] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_DSP, eqGains: [...DEFAULT_DSP.eqGains] };
    }
    const rawGains = Array.isArray(parsed.eqGains) ? parsed.eqGains : DEFAULT_DSP.eqGains;
    const eqGains = EQ_BANDS.map((_, i) => clampNum(rawGains[i], -12, 12, 0));
    const validPresetIds = new Set([...EQ_PRESETS.map((p) => p.id), "custom"]);
    const eqPreset = validPresetIds.has(parsed.eqPreset) ? parsed.eqPreset : "flat";
    const loopMode = ["all", "one", "off"].includes(parsed.loopMode) ? parsed.loopMode : "all";
    const cfRaw = clampNum(parsed.crossfadeSec, 0, 12, 0);
    const crossfadeSec = CROSSFADE_OPTIONS.includes(cfRaw) ? cfRaw : Math.round(cfRaw);
    return {
      eqEnabled: parsed.eqEnabled !== false,
      eqPreset,
      eqGains,
      balance: clampNum(parsed.balance, -1, 1, 0),
      monoMode: Boolean(parsed.monoMode),
      limiterEnabled: parsed.limiterEnabled !== false,
      playbackRate: clampNum(parsed.playbackRate, 0.5, 2.0, 1.0),
      preservesPitch: parsed.preservesPitch !== false,
      crossfadeSec,
      loopMode,
      shuffle: Boolean(parsed.shuffle),
    };
  } catch {
    return { ...DEFAULT_DSP, eqGains: [...DEFAULT_DSP.eqGains] };
  }
}

function saveDspState(st) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DSP_STORAGE_KEY,
      JSON.stringify({
        eqEnabled: Boolean(st.eqEnabled),
        eqPreset: st.eqPreset || "flat",
        eqGains: Array.isArray(st.eqGains) ? st.eqGains.slice(0, EQ_BANDS.length) : [0, 0, 0, 0, 0],
        balance: clampNum(st.balance, -1, 1, 0),
        monoMode: Boolean(st.monoMode),
        limiterEnabled: Boolean(st.limiterEnabled),
        playbackRate: clampNum(st.playbackRate, 0.5, 2.0, 1.0),
        preservesPitch: Boolean(st.preservesPitch),
        crossfadeSec: clampNum(st.crossfadeSec, 0, 12, 0),
        loopMode: st.loopMode || "all",
        shuffle: Boolean(st.shuffle),
      })
    );
  } catch {}
}

export function getAudioStreamUrl(track) {
  if (!track || !track.filename) return "";
  const rootId = encodeURIComponent(track.root_id || "");
  const sub = encodeURIComponent(track.subfolder || "");
  const fn = encodeURIComponent(track.filename || "");
  const v = encodeURIComponent(String(track.mtime || 1));
  return `/api/audio/stream?root_id=${rootId}&subfolder=${sub}&filename=${fn}&v=${v}`;
}

export function getAudioCoverUrl(track) {
  if (!track || !track.has_cover || !track.filename) return null;
  const rootId = encodeURIComponent(track.root_id || "");
  const sub = encodeURIComponent(track.subfolder || "");
  const fn = encodeURIComponent(track.filename || "");
  const v = encodeURIComponent(String(track.cover_mtime || track.mtime || 1));
  return `/api/audio/cover?root_id=${rootId}&subfolder=${sub}&filename=${fn}&v=${v}`;
}

export function formatAudioTime(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const whole = Math.floor(s);
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  const ss = secs < 10 ? `0${secs}` : `${secs}`;
  if (hrs > 0) {
    const mm = mins < 10 ? `0${mins}` : `${mins}`;
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mins}:${ss}`;
}

const initialDsp = loadInitialDspState();
const listeners = new Set();

let playerState = {
  queue: [],
  queueLocked: false,
  queueSourceLabel: "Library",
  currentIndex: -1,
  currentTrack: null,
  isPlaying: false,
  isLoading: false,
  currentTime: 0,
  duration: 0,
  volume: typeof window !== "undefined" ? loadInitialVolume() : 0.85,
  muted: false,
  loopMode: initialDsp.loopMode, // "all" | "one" | "off"
  shuffle: initialDsp.shuffle,
  eqEnabled: initialDsp.eqEnabled,
  eqPreset: initialDsp.eqPreset,
  eqGains: initialDsp.eqGains,
  balance: initialDsp.balance,
  monoMode: initialDsp.monoMode,
  limiterEnabled: initialDsp.limiterEnabled,
  playbackRate: initialDsp.playbackRate,
  preservesPitch: initialDsp.preservesPitch,
  crossfadeSec: initialDsp.crossfadeSec,
  sleepTimerMode: "off", // "off" | "end_of_track" | "timer"
  sleepTimerEndsAt: 0,
  error: null,
};

// Web Audio DSP graph & dual-deck singletons
const decks = [null, null];
let activeDeckIdx = 0;
const deckLoadSeq = [0, 0];
const pendingMetaHandler = [null, null];
let audioCtx = null;
let webAudioReady = false;
let graphInitialized = false;
const deckSources = [null, null];
const deckGains = [null, null];
const fadeOutStopTimers = [null, null];
let eqNodes = [];
let monoNode = null;
let lastAppliedMonoMode = null;
let pannerNode = null;
let limiterNode = null;
let masterGainNode = null;
let beatLowpassNode = null;
let beatTapGainNode = null;
let beatAnalyserNode = null;
let analyserNode = null;
let freqBins = null;
let timeBins = null;

const XFADE_STEPS = 17;
const XFADE_OUT_CURVE = Float32Array.from({ length: XFADE_STEPS }, (_, i) =>
  Math.cos((i / (XFADE_STEPS - 1)) * Math.PI * 0.5)
);
const XFADE_IN_CURVE = Float32Array.from({ length: XFADE_STEPS }, (_, i) =>
  Math.sin((i / (XFADE_STEPS - 1)) * Math.PI * 0.5)
);

let crossfadeTimer = null;
let autoCrossfadeFired = false;
let sleepCheckInterval = null;
let mediaHandlersBound = false;
let resumeGestureBound = false;
let lastPositionSyncAt = 0;

let playbackStatusSnapshot = {
  currentTrack: playerState.currentTrack,
  isPlaying: Boolean(playerState.isPlaying),
  duration: Number(playerState.duration) || 0,
};

function syncPlaybackStatusSnapshot() {
  const nextTrack = playerState.currentTrack;
  const nextPlaying = Boolean(playerState.isPlaying);
  const nextDur = Number(playerState.duration) || 0;
  if (
    playbackStatusSnapshot.currentTrack !== nextTrack ||
    playbackStatusSnapshot.isPlaying !== nextPlaying ||
    playbackStatusSnapshot.duration !== nextDur
  ) {
    playbackStatusSnapshot = {
      currentTrack: nextTrack,
      isPlaying: nextPlaying,
      duration: nextDur,
    };
  }
}

function emitChange() {
  for (const cb of listeners) {
    try {
      cb();
    } catch {}
  }
}

function patchState(patch, { persistDsp = false } = {}) {
  playerState = { ...playerState, ...patch };
  syncPlaybackStatusSnapshot();
  if (persistDsp) saveDspState(playerState);
  emitChange();
}

function activeDeck() {
  return decks[activeDeckIdx];
}

function smoothSetParam(param, value) {
  if (!param) return;
  try {
    if (audioCtx && audioCtx.state === "running" && typeof param.setTargetAtTime === "function") {
      param.setTargetAtTime(value, audioCtx.currentTime, 0.015);
    } else {
      param.value = value;
    }
  } catch {
    try {
      param.value = value;
    } catch {}
  }
}

function resumeAudioContext() {
  if (!audioCtx || audioCtx.state !== "suspended") return;
  audioCtx.resume().catch(() => {});
  if (!resumeGestureBound && typeof window !== "undefined") {
    resumeGestureBound = true;
    const onUnlockGesture = () => {
      resumeGestureBound = false;
      window.removeEventListener("pointerdown", onUnlockGesture, true);
      window.removeEventListener("keydown", onUnlockGesture, true);
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", onUnlockGesture, true);
    window.addEventListener("keydown", onUnlockGesture, true);
  }
}

function applyPlaybackRateToDecks() {
  const rate = clampNum(playerState.playbackRate, 0.5, 2.0, 1.0);
  const preserve = Boolean(playerState.preservesPitch);
  for (const el of decks) {
    if (!el) continue;
    try {
      el.playbackRate = rate;
      if ("preservesPitch" in el) el.preservesPitch = preserve;
      if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = preserve;
    } catch {}
  }
}

function applyDspNodes() {
  if (!webAudioReady || !audioCtx) {
    const el = activeDeck();
    if (el) {
      try {
        el.volume = clampNum(playerState.volume, 0, 1, 0.85);
        el.muted = Boolean(playerState.muted);
      } catch {}
    }
    return;
  }

  for (let i = 0; i < eqNodes.length; i += 1) {
    const node = eqNodes[i];
    if (!node) continue;
    const gainDb = playerState.eqEnabled ? clampNum(playerState.eqGains?.[i], -12, 12, 0) : 0;
    smoothSetParam(node.gain, gainDb);
  }

  if (monoNode) {
    const wantMono = Boolean(playerState.monoMode);
    if (lastAppliedMonoMode !== wantMono) {
      lastAppliedMonoMode = wantMono;
      try {
        monoNode.channelInterpretation = "speakers";
        if (wantMono) {
          monoNode.channelCountMode = "explicit";
          monoNode.channelCount = 1;
        } else {
          monoNode.channelCountMode = "max";
          monoNode.channelCount = 2;
        }
      } catch {}
    }
  }

  if (pannerNode) {
    smoothSetParam(pannerNode.pan, clampNum(playerState.balance, -1, 1, 0));
  }

  if (limiterNode) {
    if (playerState.limiterEnabled) {
      smoothSetParam(limiterNode.threshold, -3);
      smoothSetParam(limiterNode.knee, 12);
      smoothSetParam(limiterNode.ratio, 12);
      smoothSetParam(limiterNode.attack, 0.003);
      smoothSetParam(limiterNode.release, 0.12);
    } else {
      smoothSetParam(limiterNode.threshold, 0);
      smoothSetParam(limiterNode.knee, 0);
      smoothSetParam(limiterNode.ratio, 1);
      smoothSetParam(limiterNode.attack, 0.003);
      smoothSetParam(limiterNode.release, 0.05);
    }
  }

  if (masterGainNode) {
    const targetGain = playerState.muted ? 0 : clampNum(playerState.volume, 0, 1, 0.85);
    smoothSetParam(masterGainNode.gain, targetGain);
  }
}

function syncMediaSessionMetadata(track) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  try {
    if (!track) {
      navigator.mediaSession.metadata = null;
      return;
    }
    if (typeof window.MediaMetadata === "function") {
      const coverPath = getAudioCoverUrl(track);
      const artwork = coverPath
        ? [
            {
              src: `${window.location.origin}${coverPath}`,
              sizes: "512x512",
              type: "image/jpeg",
            },
          ]
        : [];
      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: track.title || track.filename?.replace(/\.[^/.]+$/, "") || "Untitled",
        artist: track.artist || "Unknown Artist",
        album: track.album || track.subfolder || "HammelArt Atelier",
        artwork,
      });
    }
  } catch {}
}

function syncMediaSessionPlaybackState(stateStr) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = stateStr;
  } catch {}
}

function syncMediaSessionPosition(force = false) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  if (typeof navigator.mediaSession.setPositionState !== "function") return;
  const nowMs = performance.now();
  if (!force && nowMs - lastPositionSyncAt < 950) return;
  lastPositionSyncAt = nowMs;

  const el = activeDeck();
  const dur =
    el && Number.isFinite(el.duration) && el.duration > 0
      ? el.duration
      : Number(playerState.duration) || 0;
  if (!(dur > 0)) return;
  const pos =
    el && Number.isFinite(el.currentTime)
      ? Math.max(0, Math.min(dur, el.currentTime))
      : Math.max(0, Math.min(dur, Number(playerState.currentTime) || 0));
  const rate = clampNum(playerState.playbackRate, 0.5, 2.0, 1.0);
  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: rate,
      position: pos,
    });
  } catch {}
}

function bindMediaSessionHandlers() {
  if (mediaHandlersBound || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  mediaHandlersBound = true;
  const ms = navigator.mediaSession;
  const handlers = [
    ["play", () => audioController.togglePlayPause()],
    ["pause", () => audioController.pause()],
    ["previoustrack", () => audioController.prev()],
    ["nexttrack", () => audioController.next()],
    ["stop", () => audioController.stop()],
    [
      "seekto",
      (details) => {
        if (details && Number.isFinite(details.seekTime)) {
          audioController.seek(details.seekTime);
        }
      },
    ],
    ["seekbackward", (details) => audioController.seekBy(-(details?.seekOffset || 10))],
    ["seekforward", (details) => audioController.seekBy(details?.seekOffset || 10)],
  ];
  for (const [action, fn] of handlers) {
    try {
      ms.setActionHandler(action, fn);
    } catch {}
  }
}

function attachDeckEvents(el, deckIdx) {
  el.addEventListener("loadedmetadata", () => {
    if (deckIdx !== activeDeckIdx) return;
    const d =
      Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : playerState.currentTrack?.duration_sec || 0;
    patchState({ duration: d, isLoading: false });
    syncMediaSessionPosition(true);
  });

  el.addEventListener("durationchange", () => {
    if (deckIdx !== activeDeckIdx) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      patchState({ duration: el.duration });
      syncMediaSessionPosition(true);
    }
  });

  el.addEventListener("timeupdate", () => {
    if (deckIdx !== activeDeckIdx) return;
    const t = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    if (Math.abs(t - playerState.currentTime) >= 0.08 || t === 0) {
      patchState({ currentTime: t });
    }
    saveResumeSnapshot(false);
    syncMediaSessionPosition(false);

    const fadeSec = Number(playerState.crossfadeSec) || 0;
    const dur =
      Number.isFinite(el.duration) && el.duration > 0 ? el.duration : playerState.duration || 0;
    const hasNextForXfade =
      playerState.shuffle ||
      playerState.loopMode === "all" ||
      playerState.currentIndex + 1 < playerState.queue.length;
    if (
      fadeSec > 0 &&
      hasNextForXfade &&
      playerState.loopMode !== "one" &&
      playerState.sleepTimerMode !== "end_of_track" &&
      !autoCrossfadeFired &&
      dur > fadeSec + 2 &&
      dur - t <= fadeSec &&
      dur - t > 0.05
    ) {
      autoCrossfadeFired = true;
      advanceOnTrackEnd({ useCrossfade: true });
    }
  });

  el.addEventListener("play", () => {
    if (deckIdx !== activeDeckIdx) return;
    patchState({ isPlaying: true, error: null });
    syncMediaSessionPlaybackState("playing");
    syncMediaSessionPosition(true);
  });

  el.addEventListener("pause", () => {
    if (deckIdx !== activeDeckIdx) return;
    patchState({ isPlaying: false });
    saveResumeSnapshot(true);
    syncMediaSessionPlaybackState(playerState.currentTrack ? "paused" : "none");
  });

  el.addEventListener("waiting", () => {
    if (deckIdx !== activeDeckIdx) return;
    patchState({ isLoading: true });
  });

  el.addEventListener("canplay", () => {
    if (deckIdx !== activeDeckIdx) return;
    patchState({ isLoading: false });
  });

  el.addEventListener("error", () => {
    if (deckIdx !== activeDeckIdx) return;
    patchState({
      isPlaying: false,
      isLoading: false,
      error: "Failed to stream audio file",
    });
    syncMediaSessionPlaybackState("none");
  });

  el.addEventListener("ended", () => {
    if (deckIdx !== activeDeckIdx) return;
    handleTrackEnded();
  });
}

function ensureAudioGraph() {
  if (typeof window === "undefined") return null;
  if (graphInitialized && decks[activeDeckIdx]) {
    resumeAudioContext();
    return decks[activeDeckIdx];
  }

  for (let i = 0; i < 2; i += 1) {
    if (!decks[i]) {
      const el = new Audio();
      el.preload = "metadata";
      el.crossOrigin = "anonymous";
      el.volume = 1;
      el.muted = false;
      attachDeckEvents(el, i);
      decks[i] = el;
    }
  }

  if (!graphInitialized) {
    graphInitialized = true;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      try {
        const ctx = new Ctx();
        audioCtx = ctx;

        eqNodes = EQ_BANDS.map((band) => {
          const filter = ctx.createBiquadFilter();
          filter.type = band.type;
          filter.frequency.value = band.freq;
          filter.Q.value = band.q;
          filter.gain.value = 0;
          return filter;
        });

        monoNode = ctx.createGain();
        lastAppliedMonoMode = null;
        pannerNode = ctx.createStereoPanner();
        limiterNode = ctx.createDynamicsCompressor();
        masterGainNode = ctx.createGain();
        beatLowpassNode = ctx.createBiquadFilter();
        beatLowpassNode.type = "lowpass";
        beatLowpassNode.frequency.value = 115;
        beatLowpassNode.Q.value = 0.707;
        beatAnalyserNode = ctx.createAnalyser();
        beatAnalyserNode.fftSize = 2048;
        beatAnalyserNode.smoothingTimeConstant = 0.0;
        beatTapGainNode = ctx.createGain();
        beatTapGainNode.gain.value = 0.0;
        analyserNode = ctx.createAnalyser();
        analyserNode.fftSize = 2048;
        analyserNode.smoothingTimeConstant = 0.64;

        freqBins = new Uint8Array(analyserNode.frequencyBinCount);
        timeBins = new Uint8Array(analyserNode.fftSize);

        for (let i = 0; i < eqNodes.length - 1; i += 1) {
          eqNodes[i].connect(eqNodes[i + 1]);
        }
        eqNodes[eqNodes.length - 1].connect(monoNode);
        monoNode.connect(pannerNode);
        pannerNode.connect(limiterNode);
        // Main audible path (volume-independent analyser)
        limiterNode.connect(analyserNode);
        analyserNode.connect(masterGainNode);
        masterGainNode.connect(ctx.destination);
        // Parallel 115 Hz low-pass sidechain for clean Kick envelope detection
        limiterNode.connect(beatLowpassNode);
        beatLowpassNode.connect(beatAnalyserNode);
        beatAnalyserNode.connect(beatTapGainNode);
        beatTapGainNode.connect(ctx.destination);

        for (let i = 0; i < 2; i += 1) {
          deckSources[i] = ctx.createMediaElementSource(decks[i]);
          deckGains[i] = ctx.createGain();
          deckGains[i].gain.value = i === activeDeckIdx ? 1.0 : 0.0;
          deckSources[i].connect(deckGains[i]);
          deckGains[i].connect(eqNodes[0]);
        }

        webAudioReady = true;
      } catch {
        webAudioReady = false;
      }
    }
  }

  applyDspNodes();
  applyPlaybackRateToDecks();
  bindMediaSessionHandlers();
  resumeAudioContext();
  return activeDeck();
}

function findTrackIndex(queue, track) {
  if (!Array.isArray(queue) || !track) return -1;
  return queue.findIndex((t) => t && t.id === track.id);
}

function clearFadeOutDeck(idx) {
  if (fadeOutStopTimers[idx]) {
    clearTimeout(fadeOutStopTimers[idx]);
    fadeOutStopTimers[idx] = null;
  }
  const el = decks[idx];
  const g = deckGains[idx];
  const seq = deckLoadSeq[idx];
  const canRamp =
    el &&
    !el.paused &&
    idx !== activeDeckIdx &&
    g &&
    audioCtx &&
    audioCtx.state === "running" &&
    g.gain.value > 0.005;

  if (canRamp) {
    try {
      const now = audioCtx.currentTime;
      if (typeof g.gain.cancelAndHoldAtTime === "function") {
        g.gain.cancelAndHoldAtTime(now);
      } else {
        const curVal = clampNum(g.gain.value, 0, 1.5, 0);
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(curVal, now);
      }
      g.gain.linearRampToValueAtTime(0, now + 0.015);
    } catch {}
    fadeOutStopTimers[idx] = setTimeout(() => {
      fadeOutStopTimers[idx] = null;
      if (deckLoadSeq[idx] !== seq || idx === activeDeckIdx) return;
      const curEl = decks[idx];
      if (curEl) {
        try {
          curEl.pause();
          curEl.removeAttribute("src");
          curEl.load();
        } catch {}
      }
    }, 20);
    return;
  }

  if (el) {
    try {
      el.pause();
      el.removeAttribute("src");
      el.load();
    } catch {}
  }
  if (g && audioCtx) {
    try {
      const now = audioCtx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(0, now);
    } catch {}
  }
}

function cancelCrossfade() {
  if (crossfadeTimer) {
    clearTimeout(crossfadeTimer);
    crossfadeTimer = null;
  }
  const idleIdx = 1 - activeDeckIdx;
  if (decks[idleIdx]) {
    clearFadeOutDeck(idleIdx);
  }
}

function startLoadedTrack(track, queue, idx, seekRatioVal = null, { useCrossfade = false } = {}) {
  ensureAudioGraph();
  if (!track) return;

  const url = getAudioStreamUrl(track);
  if (!url) return;

  const nextQueue = Array.isArray(queue) && queue.length > 0 ? queue : [track];
  const resolvedIdx = idx >= 0 ? idx : findTrackIndex(nextQueue, track);
  const estDuration = Number(track.duration_sec) || 0;
  const wantSeekRatio =
    typeof seekRatioVal === "number" && seekRatioVal > 0 && seekRatioVal < 1
      ? seekRatioVal
      : null;
  const targetSec =
    wantSeekRatio !== null && estDuration > 0
      ? Math.max(0, Math.min(estDuration, estDuration * wantSeekRatio))
      : 0;

  autoCrossfadeFired = false;
  if (crossfadeTimer) {
    clearTimeout(crossfadeTimer);
    crossfadeTimer = null;
  }

  const prevEl = activeDeck();
  const fadeSec = clampNum(playerState.crossfadeSec, 0, 12, 0);
  const canCrossfade = Boolean(
    useCrossfade && webAudioReady && audioCtx && fadeSec > 0 && prevEl && !prevEl.paused
  );

  let loadEl = prevEl;
  if (canCrossfade) {
    const prevIdx = activeDeckIdx;
    const nextIdx = 1 - activeDeckIdx;
    activeDeckIdx = nextIdx;
    loadEl = decks[nextIdx];
    if (fadeOutStopTimers[nextIdx]) {
      clearTimeout(fadeOutStopTimers[nextIdx]);
      fadeOutStopTimers[nextIdx] = null;
    }

    const now = audioCtx.currentTime;
    const gPrev = deckGains[prevIdx]?.gain;
    const gNext = deckGains[nextIdx]?.gain;
    if (gPrev) {
      try {
        if (typeof gPrev.cancelAndHoldAtTime === "function") {
          gPrev.cancelAndHoldAtTime(now);
        } else {
          gPrev.cancelScheduledValues(now);
          gPrev.setValueAtTime(clampNum(gPrev.value, 0.0001, 1.0, 1.0), now);
        }
        try {
          gPrev.setValueCurveAtTime(XFADE_OUT_CURVE, now, fadeSec);
        } catch {
          gPrev.linearRampToValueAtTime(0, now + fadeSec);
        }
      } catch {}
    }
    if (gNext) {
      try {
        if (typeof gNext.cancelAndHoldAtTime === "function") {
          gNext.cancelAndHoldAtTime(now);
        } else {
          gNext.cancelScheduledValues(now);
          gNext.setValueAtTime(0.0001, now);
        }
        try {
          gNext.setValueCurveAtTime(XFADE_IN_CURVE, now, fadeSec);
        } catch {
          gNext.setValueAtTime(0.001, now);
          gNext.linearRampToValueAtTime(1.0, now + fadeSec);
        }
      } catch {}
    }
    crossfadeTimer = setTimeout(() => {
      crossfadeTimer = null;
      clearFadeOutDeck(prevIdx);
    }, Math.ceil(fadeSec * 1000) + 120);
  } else {
    cancelCrossfade();
    const idleIdx = 1 - activeDeckIdx;
    if (fadeOutStopTimers[activeDeckIdx]) {
      clearTimeout(fadeOutStopTimers[activeDeckIdx]);
      fadeOutStopTimers[activeDeckIdx] = null;
    }
    if (webAudioReady && audioCtx) {
      const now = audioCtx.currentTime;
      const gActive = deckGains[activeDeckIdx]?.gain;
      if (gActive) {
        try {
          gActive.cancelScheduledValues(now);
          gActive.setValueAtTime(0.0001, now);
          gActive.linearRampToValueAtTime(1.0, now + 0.015);
        } catch {}
      }
      const gIdle = deckGains[idleIdx]?.gain;
      if (gIdle && !fadeOutStopTimers[idleIdx]) {
        try {
          const curIdle = clampNum(gIdle.value, 0, 1.0, 0);
          gIdle.cancelScheduledValues(now);
          gIdle.setValueAtTime(curIdle, now);
          gIdle.linearRampToValueAtTime(0.0, now + 0.015);
        } catch {}
      }
    }
    loadEl = activeDeck();
  }

  if (!loadEl) return;

  patchState({
    queue: nextQueue,
    currentIndex: resolvedIdx >= 0 ? resolvedIdx : 0,
    currentTrack: track,
    isLoading: true,
    currentTime: targetSec,
    duration: estDuration,
    error: null,
  });

  syncMediaSessionMetadata(track);
  saveResumeSnapshot(true);

  const deckIdx = decks.indexOf(loadEl);
  const loadSeq = deckIdx >= 0 ? ++deckLoadSeq[deckIdx] : 0;
  if (deckIdx >= 0 && pendingMetaHandler[deckIdx]) {
    try {
      loadEl.removeEventListener("loadedmetadata", pendingMetaHandler[deckIdx]);
    } catch {}
    pendingMetaHandler[deckIdx] = null;
  }

  loadEl.src = url;
  loadEl.load();
  applyPlaybackRateToDecks();
  applyDspNodes();

  if (targetSec > 0 || wantSeekRatio !== null) {
    const applySeek = () => {
      if (deckIdx >= 0 && deckLoadSeq[deckIdx] !== loadSeq) return;
      if (deckIdx >= 0) pendingMetaHandler[deckIdx] = null;
      const metaDur =
        Number.isFinite(loadEl.duration) && loadEl.duration > 0 ? loadEl.duration : estDuration;
      const resolvedSeek =
        targetSec > 0
          ? targetSec
          : wantSeekRatio !== null && metaDur > 0
          ? Math.max(0, Math.min(metaDur, metaDur * wantSeekRatio))
          : 0;
      if (resolvedSeek > 0) {
        try {
          loadEl.currentTime = resolvedSeek;
        } catch {}
      }
    };
    if (deckIdx >= 0) pendingMetaHandler[deckIdx] = applySeek;
    loadEl.addEventListener("loadedmetadata", applySeek, { once: true });
  }

  resumeAudioContext();
  const p = loadEl.play();
  if (p && typeof p.catch === "function") {
    p.catch((err) => {
      if (err?.name === "AbortError") return;
      if (deckIdx >= 0 && deckLoadSeq[deckIdx] !== loadSeq) return;
      patchState({ isPlaying: false, isLoading: false });
    });
  }
}

function advanceOnTrackEnd({ useCrossfade = false } = {}) {
  const { queue, currentIndex, loopMode, shuffle, currentTrack } = playerState;
  const el = activeDeck();
  if (!el) return;

  if (loopMode === "one" && currentTrack) {
    autoCrossfadeFired = false;
    el.currentTime = 0;
    const p = el.play();
    if (p?.catch) p.catch(() => {});
    return;
  }

  if (!queue.length) {
    patchState({ isPlaying: false, currentTime: 0 });
    return;
  }

  if (shuffle && queue.length > 1) {
    let nextIdx = currentIndex;
    for (let i = 0; i < 6 && nextIdx === currentIndex; i += 1) {
      nextIdx = Math.floor(Math.random() * queue.length);
    }
    startLoadedTrack(queue[nextIdx], queue, nextIdx, null, { useCrossfade });
    return;
  }

  const nextIdx = currentIndex + 1;
  if (nextIdx < queue.length) {
    startLoadedTrack(queue[nextIdx], queue, nextIdx, null, { useCrossfade });
  } else if (loopMode === "all") {
    startLoadedTrack(queue[0], queue, 0, null, { useCrossfade });
  } else {
    patchState({ isPlaying: false, currentTime: 0 });
    syncMediaSessionPlaybackState("paused");
  }
}

function handleTrackEnded() {
  if (playerState.sleepTimerMode === "end_of_track") {
    patchState({
      isPlaying: false,
      sleepTimerMode: "off",
      sleepTimerEndsAt: 0,
    });
    syncMediaSessionPlaybackState("paused");
    return;
  }
  advanceOnTrackEnd({ useCrossfade: false });
}

function clearSleepInterval() {
  if (sleepCheckInterval) {
    clearInterval(sleepCheckInterval);
    sleepCheckInterval = null;
  }
}

export const audioController = {
  playTrack(track, queue = null, options = {}) {
    if (!track) return;
    ensureAudioGraph();
    const list =
      Array.isArray(queue) && queue.length > 0
        ? queue
        : playerState.queue.length > 0
        ? playerState.queue
        : [track];
    const idx = findTrackIndex(list, track);
    const keepLock = Boolean(options?.keepQueueLock);
    const lockPatch =
      Array.isArray(queue) && !keepLock
        ? {
            queueLocked: Boolean(options?.lockQueue),
            queueSourceLabel: options?.sourceLabel || "Library",
          }
        : {};
    const el = activeDeck();
    if (playerState.currentTrack?.id === track.id && el) {
      cancelCrossfade();
      el.currentTime = 0;
      const nextPatch = { currentTime: 0, ...lockPatch };
      if (Array.isArray(queue) && !keepLock && playerState.queue !== list) {
        nextPatch.queue = list;
        nextPatch.currentIndex = idx >= 0 ? idx : 0;
      }
      patchState(nextPatch);
      resumeAudioContext();
      const p = el.play();
      if (p?.catch) p.catch(() => {});
      return;
    }
    if (Object.keys(lockPatch).length > 0) {
      patchState(lockPatch);
    }
    startLoadedTrack(track, list, idx);
  },

  toggleTrack(track, queue = null, options = {}) {
    if (!track) return;
    ensureAudioGraph();
    const list =
      Array.isArray(queue) && queue.length > 0
        ? queue
        : playerState.queue.length > 0
        ? playerState.queue
        : [track];
    const keepLock = Boolean(options?.keepQueueLock);
    const lockPatch =
      Array.isArray(queue) && !keepLock
        ? {
            queueLocked: Boolean(options?.lockQueue),
            queueSourceLabel: options?.sourceLabel || "Library",
          }
        : {};
    const el = activeDeck();
    if (playerState.currentTrack?.id === track.id && el) {
      if (playerState.queue !== list && Array.isArray(queue)) {
        const idx = findTrackIndex(list, track);
        patchState({ queue: list, currentIndex: idx >= 0 ? idx : 0, ...lockPatch });
      } else if (Object.keys(lockPatch).length > 0) {
        patchState(lockPatch);
      }
      if (el.paused) {
        resumeAudioContext();
        const p = el.play();
        if (p?.catch) p.catch(() => {});
      } else {
        cancelCrossfade();
        el.pause();
      }
      return;
    }
    if (Object.keys(lockPatch).length > 0) {
      patchState(lockPatch);
    }
    const idx = findTrackIndex(list, track);
    startLoadedTrack(track, list, idx);
  },

  playTrackAtRatio(track, ratio, queue = null, options = {}) {
    if (!track) return;
    ensureAudioGraph();
    const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
    const el = activeDeck();
    if (playerState.currentTrack?.id === track.id && el) {
      const dur =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : playerState.duration || track.duration_sec || 0;
      if (dur > 0) {
        el.currentTime = dur * clamped;
        patchState({ currentTime: dur * clamped });
        syncMediaSessionPosition(true);
      }
      if (el.paused) {
        resumeAudioContext();
        const p = el.play();
        if (p?.catch) p.catch(() => {});
      }
      return;
    }
    const list = Array.isArray(queue) && queue.length > 0 ? queue : [track];
    const keepLock = Boolean(options?.keepQueueLock) || queue === playerState.queue;
    if (Array.isArray(queue) && !keepLock) {
      patchState({
        queueLocked: Boolean(options?.lockQueue),
        queueSourceLabel: options?.sourceLabel || "Library",
      });
    }
    const idx = findTrackIndex(list, track);
    startLoadedTrack(track, list, idx, clamped);
  },

  togglePlayPause() {
    const el = ensureAudioGraph();
    if (!el || !playerState.currentTrack) return;
    if (el.paused) {
      resumeAudioContext();
      const p = el.play();
      if (p?.catch) p.catch(() => {});
    } else {
      cancelCrossfade();
      el.pause();
    }
  },

  pause() {
    const el = activeDeck();
    if (el && !el.paused) {
      cancelCrossfade();
      el.pause();
    }
  },

  stop() {
    cancelCrossfade();
    clearSleepInterval();
    for (let i = 0; i < 2; i += 1) {
      if (decks[i]) {
        try {
          decks[i].pause();
          decks[i].removeAttribute("src");
          decks[i].load();
        } catch {}
      }
    }
    syncMediaSessionMetadata(null);
    syncMediaSessionPlaybackState("none");
    patchState({
      currentTrack: null,
      currentIndex: -1,
      isPlaying: false,
      isLoading: false,
      currentTime: 0,
      duration: 0,
      sleepTimerMode: "off",
      sleepTimerEndsAt: 0,
      error: null,
    });
  },

  seek(seconds) {
    const el = ensureAudioGraph();
    if (!el || !playerState.currentTrack) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : playerState.duration;
    const target = Math.max(0, Math.min(dur || 0, Number(seconds) || 0));
    try {
      el.currentTime = target;
      patchState({ currentTime: target });
      syncMediaSessionPosition(true);
    } catch {}
  },

  seekBy(deltaSeconds) {
    const cur = activeDeck()?.currentTime ?? playerState.currentTime ?? 0;
    this.seek(cur + (Number(deltaSeconds) || 0));
  },

  seekRatio(ratio) {
    const dur = playerState.duration || playerState.currentTrack?.duration_sec || 0;
    if (dur <= 0) return;
    this.seek(dur * Math.max(0, Math.min(1, Number(ratio) || 0)));
  },

  next() {
    const { queue, currentIndex, shuffle, crossfadeSec, isPlaying } = playerState;
    if (!queue.length) return;
    const useCrossfade = crossfadeSec > 0 && isPlaying;
    if (shuffle && queue.length > 1) {
      let idx = currentIndex;
      for (let i = 0; i < 6 && idx === currentIndex; i += 1) {
        idx = Math.floor(Math.random() * queue.length);
      }
      startLoadedTrack(queue[idx], queue, idx, null, { useCrossfade });
      return;
    }
    const nextIdx = (currentIndex + 1) % queue.length;
    startLoadedTrack(queue[nextIdx], queue, nextIdx, null, { useCrossfade });
  },

  prev() {
    const { queue, currentIndex, crossfadeSec, isPlaying } = playerState;
    const el = ensureAudioGraph();
    if (el && el.currentTime > 3.5) {
      this.seek(0);
      return;
    }
    if (!queue.length) return;
    const useCrossfade = crossfadeSec > 0 && isPlaying;
    const prevIdx = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1;
    startLoadedTrack(queue[prevIdx], queue, prevIdx, null, { useCrossfade });
  },

  setVolume(val) {
    const v = clampNum(val, 0, 1, 0.85);
    try {
      window.localStorage.setItem(VOLUME_STORAGE_KEY, String(v));
    } catch {}
    patchState({ volume: v, muted: v === 0 });
    applyDspNodes();
  },

  toggleMute() {
    const nextMuted = !playerState.muted;
    patchState({ muted: nextMuted });
    applyDspNodes();
  },

  cycleLoop() {
    const order = ["all", "one", "off"];
    const next = order[(order.indexOf(playerState.loopMode) + 1) % order.length];
    patchState({ loopMode: next }, { persistDsp: true });
  },

  toggleShuffle() {
    patchState({ shuffle: !playerState.shuffle }, { persistDsp: true });
  },

  setEqEnabled(enabled) {
    patchState({ eqEnabled: Boolean(enabled) }, { persistDsp: true });
    applyDspNodes();
  },

  setEqPreset(presetId) {
    const preset = EQ_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    patchState(
      {
        eqEnabled: true,
        eqPreset: preset.id,
        eqGains: [...preset.gains],
      },
      { persistDsp: true }
    );
    applyDspNodes();
  },

  setEqBand(index, gainDb) {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= EQ_BANDS.length) return;
    const nextGains = [...(playerState.eqGains || [0, 0, 0, 0, 0])];
    nextGains[idx] = clampNum(gainDb, -12, 12, 0);
    patchState(
      {
        eqEnabled: true,
        eqPreset: "custom",
        eqGains: nextGains,
      },
      { persistDsp: true }
    );
    applyDspNodes();
  },

  resetEq() {
    patchState(
      {
        eqEnabled: true,
        eqPreset: "flat",
        eqGains: [0, 0, 0, 0, 0],
      },
      { persistDsp: true }
    );
    applyDspNodes();
  },

  setBalance(val) {
    const bal = clampNum(val, -1, 1, 0);
    patchState({ balance: bal }, { persistDsp: true });
    applyDspNodes();
  },

  setMonoMode(enabled) {
    patchState({ monoMode: Boolean(enabled) }, { persistDsp: true });
    applyDspNodes();
  },

  setLimiterEnabled(enabled) {
    patchState({ limiterEnabled: Boolean(enabled) }, { persistDsp: true });
    applyDspNodes();
  },

  setPlaybackRate(rate) {
    const r = clampNum(rate, 0.5, 2.0, 1.0);
    patchState({ playbackRate: r }, { persistDsp: true });
    applyPlaybackRateToDecks();
    syncMediaSessionPosition(true);
  },

  setPreservesPitch(enabled) {
    patchState({ preservesPitch: Boolean(enabled) }, { persistDsp: true });
    applyPlaybackRateToDecks();
  },

  setCrossfadeSec(sec) {
    const cf = clampNum(sec, 0, 12, 0);
    const val = CROSSFADE_OPTIONS.includes(cf) ? cf : Math.round(cf);
    patchState({ crossfadeSec: val }, { persistDsp: true });
  },

  setSleepTimer(modeOrMinutes) {
    clearSleepInterval();
    if (!modeOrMinutes || modeOrMinutes === "off" || modeOrMinutes === 0) {
      patchState({ sleepTimerMode: "off", sleepTimerEndsAt: 0 });
      return;
    }
    if (modeOrMinutes === "end_of_track") {
      patchState({ sleepTimerMode: "end_of_track", sleepTimerEndsAt: 0 });
      return;
    }
    const mins = clampNum(modeOrMinutes, 0.1, 480, 0);
    if (!(mins > 0)) {
      patchState({ sleepTimerMode: "off", sleepTimerEndsAt: 0 });
      return;
    }
    const endsAt = Date.now() + Math.round(mins * 60_000);
    patchState({ sleepTimerMode: "timer", sleepTimerEndsAt: endsAt });
    sleepCheckInterval = setInterval(() => {
      if (playerState.sleepTimerMode !== "timer") {
        clearSleepInterval();
        return;
      }
      if (Date.now() >= playerState.sleepTimerEndsAt) {
        clearSleepInterval();
        this.pause();
        patchState({ sleepTimerMode: "off", sleepTimerEndsAt: 0 });
      }
    }, 1000);
  },

  getLiveCurrentTime() {
    const el = activeDeck();
    if (el && Number.isFinite(el.currentTime) && el.currentTime >= 0) {
      return el.currentTime;
    }
    return Math.max(0, Number(playerState.currentTime) || 0);
  },

  getAnalyser() {
    return analyserNode;
  },

  getBeatAnalyser() {
    return beatAnalyserNode;
  },

  getSampleRate() {
    return audioCtx?.sampleRate || 48000;
  },

  getAudioEnergy() {
    if (!webAudioReady || !analyserNode || !audioCtx || !playerState.isPlaying || !freqBins || !timeBins) {
      return { bass: 0, mid: 0, high: 0, rms: 0, peak: 0, active: false };
    }
    try {
      analyserNode.getByteFrequencyData(freqBins);
      analyserNode.getByteTimeDomainData(timeBins);

      const sampleRate = audioCtx.sampleRate || 48000;
      const binHz = sampleRate / (analyserNode.fftSize || 2048);
      const binCount = freqBins.length;

      let bassSum = 0;
      let bassN = 0;
      let midSum = 0;
      let midN = 0;
      let highSum = 0;
      let highN = 0;

      for (let i = 0; i < binCount; i += 1) {
        const hz = i * binHz;
        const val = freqBins[i] / 255;
        if (hz >= 20 && hz < 250) {
          bassSum += val;
          bassN += 1;
        } else if (hz >= 250 && hz < 2500) {
          midSum += val;
          midN += 1;
        } else if (hz >= 2500 && hz <= 16000) {
          highSum += val;
          highN += 1;
        }
      }

      let sqSum = 0;
      let maxAbs = 0;
      for (let i = 0; i < timeBins.length; i += 1) {
        const norm = (timeBins[i] - 128) / 128;
        const absVal = Math.abs(norm);
        sqSum += norm * norm;
        if (absVal > maxAbs) maxAbs = absVal;
      }

      const rms = Math.min(1, Math.sqrt(sqSum / Math.max(1, timeBins.length)));
      return {
        bass: bassN > 0 ? Math.min(1, bassSum / bassN) : 0,
        mid: midN > 0 ? Math.min(1, midSum / midN) : 0,
        high: highN > 0 ? Math.min(1, highSum / highN) : 0,
        rms: Number.isFinite(rms) ? rms : 0,
        peak: Number.isFinite(maxAbs) ? Math.min(1, maxAbs) : 0,
        active: true,
      };
    } catch {
      return { bass: 0, mid: 0, high: 0, rms: 0, peak: 0, active: false };
    }
  },

  getState() {
    return playerState;
  },

  getResumeSnapshot() {
    return loadResumeSnapshot();
  },

  resumeLastOrFirst(allTracks = []) {
    if (playerState.currentTrack) {
      const wasPlaying = Boolean(playerState.isPlaying);
      this.togglePlayPause();
      return {
        ok: true,
        action: wasPlaying ? "paused" : "resumed",
        track: playerState.currentTrack,
      };
    }
    const tracks = Array.isArray(allTracks) ? allTracks.filter((t) => t && t.id) : [];
    const snap = loadResumeSnapshot();
    if (snap?.trackId && tracks.length > 0) {
      const byId = new Map(tracks.map((t) => [t.id, t]));
      const hit = byId.get(snap.trackId);
      if (hit) {
        let queue = tracks;
        let locked = false;
        let sourceLabel = "Library";
        if (snap.queueLocked && Array.isArray(snap.queueIds) && snap.queueIds.length > 0) {
          const rebuilt = snap.queueIds.map((id) => byId.get(id)).filter(Boolean);
          if (rebuilt.some((t) => t.id === hit.id)) {
            queue = rebuilt;
            locked = true;
            sourceLabel = snap.queueSourceLabel || "Custom Queue";
          }
        }
        const idx = findTrackIndex(queue, hit);
        const estDur = Number(hit.duration_sec) || 0;
        const seekRatio =
          estDur > 3 && snap.currentTime > 1 && snap.currentTime < estDur - 2
            ? snap.currentTime / estDur
            : null;
        ensureAudioGraph();
        patchState({ queueLocked: locked, queueSourceLabel: sourceLabel });
        startLoadedTrack(hit, queue, idx >= 0 ? idx : 0, seekRatio);
        return {
          ok: true,
          action: "restored",
          track: hit,
          restoredSec: Math.floor(snap.currentTime || 0),
        };
      }
    }
    if (tracks.length > 0) {
      ensureAudioGraph();
      patchState({ queueLocked: false, queueSourceLabel: "Library" });
      startLoadedTrack(tracks[0], tracks, 0, null);
      return { ok: true, action: "started", track: tracks[0] };
    }
    return { ok: false };
  },

  setQueue(
    tracks,
    { startIndex = 0, autoplay = false, lockQueue = true, sourceLabel = "Custom Queue" } = {}
  ) {
    const list = Array.isArray(tracks) ? tracks.filter((t) => t && t.id) : [];
    const label = String(sourceLabel || "Custom Queue");
    if (list.length === 0) {
      patchState({
        queue: [],
        currentIndex: -1,
        queueLocked: Boolean(lockQueue),
        queueSourceLabel: label,
      });
      return;
    }
    const idx = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));
    if (autoplay) {
      ensureAudioGraph();
      patchState({
        queueLocked: Boolean(lockQueue),
        queueSourceLabel: label,
      });
      startLoadedTrack(list[idx], list, idx);
      return;
    }
    const foundIdx = playerState.currentTrack ? findTrackIndex(list, playerState.currentTrack) : -1;
    patchState({
      queue: list,
      currentIndex: foundIdx,
      queueLocked: Boolean(lockQueue),
      queueSourceLabel: label,
    });
  },

  enqueueNext(tracksOrOne) {
    const raw = Array.isArray(tracksOrOne) ? tracksOrOne : [tracksOrOne];
    const seenInput = new Set();
    const items = [];
    for (const t of raw) {
      if (t && t.id && !seenInput.has(t.id)) {
        seenInput.add(t.id);
        items.push(t);
      }
    }
    if (items.length === 0) {
      return { added: 0, moved: 0, alreadyCurrent: false, total: playerState.queue.length };
    }

    const curQ = Array.isArray(playerState.queue) ? [...playerState.queue] : [];
    if (curQ.length === 0) {
      patchState({
        queue: items,
        currentIndex: -1,
        queueLocked: true,
        queueSourceLabel: "Custom Queue",
      });
      return { added: items.length, moved: 0, alreadyCurrent: false, total: items.length };
    }

    const nextSourceLabel =
      !playerState.queueLocked || playerState.queueSourceLabel === "Library"
        ? "Custom Queue"
        : playerState.queueSourceLabel;
    const existingIds = new Set(curQ.map((t) => t?.id).filter(Boolean));
    const curIdx = playerState.currentIndex;

    if (curIdx >= 0 && curIdx < curQ.length) {
      const curTrack = curQ[curIdx];
      const curId = curTrack?.id || "";
      const itemsToInsert = items.filter((t) => t.id !== curId);
      if (itemsToInsert.length === 0) {
        return { added: 0, moved: 0, alreadyCurrent: true, total: curQ.length };
      }

      const insertIds = new Set(itemsToInsert.map((t) => t.id));
      let moved = 0;
      let added = 0;
      for (const t of itemsToInsert) {
        if (existingIds.has(t.id)) moved += 1;
        else added += 1;
      }

      const head = curQ.slice(0, curIdx).filter((t) => !insertIds.has(t?.id));
      const tail = curQ.slice(curIdx + 1).filter((t) => !insertIds.has(t?.id));
      const nextQueue = [...head, curTrack, ...itemsToInsert, ...tail];
      patchState({
        queue: nextQueue,
        currentIndex: head.length,
        queueLocked: true,
        queueSourceLabel: nextSourceLabel,
      });
      return { added, moved, alreadyCurrent: false, total: nextQueue.length };
    }

    const insertIds = new Set(items.map((t) => t.id));
    let moved = 0;
    let added = 0;
    for (const t of items) {
      if (existingIds.has(t.id)) moved += 1;
      else added += 1;
    }
    const rest = curQ.filter((t) => !insertIds.has(t?.id));
    const nextQueue = [...items, ...rest];
    patchState({
      queue: nextQueue,
      currentIndex: -1,
      queueLocked: true,
      queueSourceLabel: nextSourceLabel,
    });
    return { added, moved, alreadyCurrent: false, total: nextQueue.length };
  },

  enqueueEnd(tracksOrOne) {
    const raw = Array.isArray(tracksOrOne) ? tracksOrOne : [tracksOrOne];
    const items = raw.filter((t) => t && t.id);
    if (items.length === 0) return { added: 0, skipped: 0, total: playerState.queue.length };

    const curQ = Array.isArray(playerState.queue) ? [...playerState.queue] : [];
    const existing = new Set(curQ.map((t) => t?.id));
    const toAppend = [];
    let skipped = 0;
    for (const t of items) {
      if (existing.has(t.id)) {
        skipped += 1;
      } else {
        existing.add(t.id);
        toAppend.push(t);
      }
    }
    if (toAppend.length === 0) {
      return { added: 0, skipped, total: curQ.length };
    }
    const nextQueue = [...curQ, ...toAppend];
    const nextSourceLabel =
      !playerState.queueLocked || playerState.queueSourceLabel === "Library"
        ? "Custom Queue"
        : playerState.queueSourceLabel;
    patchState({
      queue: nextQueue,
      queueLocked: true,
      queueSourceLabel: nextSourceLabel,
    });
    return { added: toAppend.length, skipped, total: nextQueue.length };
  },

  removeFromQueue(index) {
    const idx = Number(index);
    const curQ = Array.isArray(playerState.queue) ? playerState.queue : [];
    if (!Number.isInteger(idx) || idx < 0 || idx >= curQ.length) return;
    const nextQueue = curQ.filter((_, i) => i !== idx);
    const curIdx = playerState.currentIndex;
    const nextSourceLabel =
      !playerState.queueLocked || playerState.queueSourceLabel === "Library"
        ? "Custom Queue"
        : playerState.queueSourceLabel;

    if (nextQueue.length === 0) {
      this.stop();
      patchState({
        queue: [],
        currentIndex: -1,
        queueLocked: true,
        queueSourceLabel: nextSourceLabel,
      });
      return;
    }

    if (idx < curIdx) {
      patchState({
        queue: nextQueue,
        currentIndex: curIdx - 1,
        queueLocked: true,
        queueSourceLabel: nextSourceLabel,
      });
      return;
    }

    if (idx === curIdx) {
      const nextIdx = Math.min(idx, nextQueue.length - 1);
      if (playerState.isPlaying) {
        patchState({ queueLocked: true, queueSourceLabel: nextSourceLabel });
        startLoadedTrack(nextQueue[nextIdx], nextQueue, nextIdx);
      } else {
        const nextTrack = nextQueue[nextIdx];
        cancelCrossfade();
        const el = activeDeck();
        if (el) {
          const nextUrl = nextTrack ? getAudioStreamUrl(nextTrack) : "";
          try {
            el.pause();
            if (nextUrl) {
              el.src = nextUrl;
            } else {
              el.removeAttribute("src");
            }
            el.load();
          } catch {}
        }
        syncMediaSessionMetadata(nextTrack || null);
        patchState({
          queue: nextQueue,
          currentIndex: nextIdx,
          currentTrack: nextTrack,
          currentTime: 0,
          duration: Number(nextTrack?.duration_sec) || 0,
          queueLocked: true,
          queueSourceLabel: nextSourceLabel,
        });
      }
      return;
    }

    patchState({
      queue: nextQueue,
      queueLocked: true,
      queueSourceLabel: nextSourceLabel,
    });
  },

  moveQueueItem(fromIndex, toIndex) {
    const from = Number(fromIndex);
    const to = Number(toIndex);
    const curQ = Array.isArray(playerState.queue) ? [...playerState.queue] : [];
    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < 0 ||
      from >= curQ.length ||
      to < 0 ||
      to >= curQ.length ||
      from === to
    ) {
      return;
    }
    const [moved] = curQ.splice(from, 1);
    curQ.splice(to, 0, moved);
    const nextCurIdx = playerState.currentTrack
      ? findTrackIndex(curQ, playerState.currentTrack)
      : playerState.currentIndex;
    const nextSourceLabel =
      !playerState.queueLocked || playerState.queueSourceLabel === "Library"
        ? "Custom Queue"
        : playerState.queueSourceLabel;
    patchState({
      queue: curQ,
      currentIndex: nextCurIdx,
      queueLocked: true,
      queueSourceLabel: nextSourceLabel,
    });
  },

  sortQueue(mode) {
    const curQ = Array.isArray(playerState.queue) ? [...playerState.queue] : [];
    if (curQ.length < 2) return;
    const strOf = (t, key) =>
      String(
        (t?.[key] ?? (key === "title" ? t?.filename?.replace(/\.[^/.]+$/, "") : "")) || ""
      ).toLowerCase();

    if (mode === "shuffle_now") {
      const curId = playerState.currentTrack?.id || null;
      const head = curId ? curQ.filter((t) => t?.id === curId) : [];
      const rest = curId ? curQ.filter((t) => t?.id !== curId) : curQ;
      for (let i = rest.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = rest[i];
        rest[i] = rest[j];
        rest[j] = tmp;
      }
      const nextQ = [...head, ...rest];
      const nextIdx = curId ? findTrackIndex(nextQ, playerState.currentTrack) : -1;
      patchState({
        queue: nextQ,
        currentIndex: nextIdx,
        queueLocked: true,
        queueSourceLabel:
          !playerState.queueLocked || playerState.queueSourceLabel === "Library"
            ? "Custom Queue"
            : playerState.queueSourceLabel,
      });
      return;
    }

    curQ.sort((a, b) => {
      if (mode === "title") return strOf(a, "title").localeCompare(strOf(b, "title"));
      if (mode === "artist") {
        return (
          strOf(a, "artist").localeCompare(strOf(b, "artist")) ||
          strOf(a, "title").localeCompare(strOf(b, "title"))
        );
      }
      if (mode === "duration") {
        return (Number(a?.duration_sec) || 0) - (Number(b?.duration_sec) || 0);
      }
      if (mode === "bpm") {
        return (Number(b?.bpm) || 0) - (Number(a?.bpm) || 0);
      }
      if (mode === "newest") {
        return (Number(b?.mtime) || 0) - (Number(a?.mtime) || 0);
      }
      return 0;
    });

    const nextIdx = playerState.currentTrack
      ? findTrackIndex(curQ, playerState.currentTrack)
      : -1;
    patchState({
      queue: curQ,
      currentIndex: nextIdx,
      queueLocked: true,
      queueSourceLabel:
        !playerState.queueLocked || playerState.queueSourceLabel === "Library"
          ? "Custom Queue"
          : playerState.queueSourceLabel,
    });
  },

  clearUpNext() {
    if (playerState.currentTrack) {
      patchState({
        queue: [playerState.currentTrack],
        currentIndex: 0,
        queueLocked: true,
        queueSourceLabel: "Custom Queue",
      });
    } else {
      patchState({
        queue: [],
        currentIndex: -1,
        queueLocked: true,
        queueSourceLabel: "Custom Queue",
      });
    }
  },

  unlockQueueToLibrary(tracks) {
    const list = Array.isArray(tracks) ? tracks : [];
    const idx = playerState.currentTrack ? findTrackIndex(list, playerState.currentTrack) : -1;
    patchState({
      queue: list,
      currentIndex: idx,
      queueLocked: false,
      queueSourceLabel: "Library",
    });
  },

  syncQueue(tracks) {
    if (!Array.isArray(tracks)) return;
    if (playerState.queueLocked) {
      const byId = new Map();
      for (const t of tracks) {
        if (t && t.id) byId.set(t.id, t);
      }
      let changed = false;
      const refreshedQ = (playerState.queue || []).map((qItem) => {
        if (!qItem?.id) return qItem;
        const fresh = byId.get(qItem.id);
        if (fresh && fresh !== qItem) {
          changed = true;
          return fresh;
        }
        return qItem;
      });
      const freshCur =
        playerState.currentTrack?.id ? byId.get(playerState.currentTrack.id) : null;
      if (!changed && (!freshCur || freshCur === playerState.currentTrack)) return;
      patchState({
        queue: refreshedQ,
        ...(freshCur ? { currentTrack: freshCur } : {}),
      });
      return;
    }

    if (!playerState.currentTrack) return;
    const idx = findTrackIndex(tracks, playerState.currentTrack);
    if (idx < 0) return;
    const curQ = playerState.queue;
    if (
      playerState.currentIndex === idx &&
      Array.isArray(curQ) &&
      curQ.length === tracks.length &&
      curQ.every((t, i) => t?.id === tracks[i]?.id)
    ) {
      return;
    }
    patchState({ queue: tracks, currentIndex: idx });
  },

  suspendTrackForEdit(trackId) {
    if (!trackId) return null;
    const isCur = playerState.currentTrack && playerState.currentTrack.id === trackId;
    const targetUrlHint = isCur ? getAudioStreamUrl(playerState.currentTrack).split("&v=")[0] : "";
    let detached = false;
    let savedTime = Number(playerState.currentTime) || 0;
    const wasPlaying = Boolean(isCur && playerState.isPlaying);
    cancelCrossfade();
    for (let i = 0; i < decks.length; i += 1) {
      const el = decks[i];
      if (!el) continue;
      const matchesCur = isCur && i === activeDeckIdx;
      const matchesSrc = Boolean(targetUrlHint && el.currentSrc && el.currentSrc.includes(targetUrlHint));
      if (matchesCur || matchesSrc) {
        if (matchesCur && Number.isFinite(el.currentTime) && el.currentTime > 0) {
          savedTime = el.currentTime;
        }
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
        } catch {}
        detached = true;
      }
    }
    if (!detached) return null;
    if (wasPlaying) {
      patchState({ isPlaying: false });
      syncMediaSessionPlaybackState("paused");
    }
    return { trackId, wasPlaying, currentTime: savedTime };
  },

  resumeTrackAfterEdit(updatedTrack, token) {
    if (!token || !updatedTrack) return;
    if (playerState.currentTrack?.id !== updatedTrack.id && playerState.currentTrack?.id !== token.trackId) {
      return;
    }
    const curEl = activeDeck();
    if (!curEl) return;
    const nextUrl = getAudioStreamUrl({ ...updatedTrack, mtime: updatedTrack.mtime || Date.now() / 1000 });
    if (!nextUrl) return;
    try {
      const deckIdx = decks.indexOf(curEl);
      const loadSeq = deckIdx >= 0 ? ++deckLoadSeq[deckIdx] : 0;
      if (deckIdx >= 0 && pendingMetaHandler[deckIdx]) {
        try {
          curEl.removeEventListener("loadedmetadata", pendingMetaHandler[deckIdx]);
        } catch {}
        pendingMetaHandler[deckIdx] = null;
      }
      curEl.src = nextUrl;
      curEl.load();
      applyPlaybackRateToDecks();
      const onMeta = () => {
        if (deckIdx >= 0 && deckLoadSeq[deckIdx] !== loadSeq) return;
        if (deckIdx >= 0) pendingMetaHandler[deckIdx] = null;
        try {
          if (token.currentTime > 0) curEl.currentTime = token.currentTime;
          if (token.wasPlaying) {
            resumeAudioContext();
            curEl.play()?.catch?.(() => {});
          }
        } catch {}
      };
      if (deckIdx >= 0) pendingMetaHandler[deckIdx] = onMeta;
      curEl.addEventListener("loadedmetadata", onMeta, { once: true });
    } catch {}
  },

  detachTracks(items) {
    const arr = Array.isArray(items) ? items : [items];
    const curId = playerState.currentTrack?.id;
    if (!curId) return;
    const hit = arr.some((it) => it && (it.id === curId || (it.filename && it.filename === playerState.currentTrack?.filename && (it.root_id || "") === (playerState.currentTrack?.root_id || ""))));
    if (hit) {
      this.suspendTrackForEdit(curId);
    }
  },

  updateTrackMeta(updatedTrack, oldId = null) {
    if (!updatedTrack) return;
    const matchId = oldId || updatedTrack.id;
    const nextQueue = Array.isArray(playerState.queue)
      ? playerState.queue.map((t) => (t && t.id === matchId ? { ...t, ...updatedTrack } : t))
      : [];
    const curHit = playerState.currentTrack && playerState.currentTrack.id === matchId;
    const patch = { queue: nextQueue };
    if (curHit) {
      const merged = { ...playerState.currentTrack, ...updatedTrack };
      patch.currentTrack = merged;
      syncMediaSessionMetadata(merged);
      const curEl = activeDeck();
      if (oldId && oldId !== updatedTrack.id && curEl && curEl.getAttribute("src")) {
        const nextUrl = getAudioStreamUrl(updatedTrack);
        const wasPlaying = !curEl.paused;
        const prevTime = Number(curEl.currentTime) || 0;
        if (nextUrl) {
          const deckIdx = decks.indexOf(curEl);
          const loadSeq = deckIdx >= 0 ? ++deckLoadSeq[deckIdx] : 0;
          if (deckIdx >= 0 && pendingMetaHandler[deckIdx]) {
            try {
              curEl.removeEventListener("loadedmetadata", pendingMetaHandler[deckIdx]);
            } catch {}
            pendingMetaHandler[deckIdx] = null;
          }
          curEl.src = nextUrl;
          curEl.load();
          applyPlaybackRateToDecks();
          const onMeta = () => {
            if (deckIdx >= 0 && deckLoadSeq[deckIdx] !== loadSeq) return;
            if (deckIdx >= 0) pendingMetaHandler[deckIdx] = null;
            try {
              if (prevTime > 0) curEl.currentTime = prevTime;
              if (wasPlaying) {
                resumeAudioContext();
                curEl.play()?.catch?.(() => {});
              }
            } catch {}
          };
          if (deckIdx >= 0) pendingMetaHandler[deckIdx] = onMeta;
          curEl.addEventListener("loadedmetadata", onMeta, { once: true });
        }
      }
    }
    patchState(patch);
  },

  subscribe(cb) {
    return subscribe(cb);
  },
};

if (typeof window !== "undefined") {
  window.__hmAudioController = audioController;
  window.addEventListener("beforeunload", () => saveResumeSnapshot(true));
}

function subscribe(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getSnapshot() {
  return playerState;
}

const noopSubscribe = () => () => {};
const getZeroTime = () => 0;
const getStatusSnapshot = () => playbackStatusSnapshot;
const getTimeSnapshot = () => playerState.currentTime;

export function useAudioPlayer() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Subscribe only to track identity, play/pause state, and duration — ignoring
 * per-tick `currentTime` updates so track grids do not re-render every 80 ms.
 */
export function useAudioPlaybackStatus() {
  return useSyncExternalStore(subscribe, getStatusSnapshot, getStatusSnapshot);
}

/**
 * Subscribe to live playback `currentTime` only when `enabled` is true (single active card).
 */
export function useAudioPlaybackTime(enabled = false) {
  return useSyncExternalStore(
    enabled ? subscribe : noopSubscribe,
    enabled ? getTimeSnapshot : getZeroTime,
    getZeroTime
  );
}
