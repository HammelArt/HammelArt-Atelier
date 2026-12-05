import { useSyncExternalStore } from "react";
import { audioController } from "./audioPlayer";
import { rhythmBrain } from "./rhythmBrain";

const PERF_ENABLED_KEY = "hm_vfx_perf_enabled_v1";

function loadEnabled() {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(PERF_ENABLED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveEnabled(on) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PERF_ENABLED_KEY, on ? "1" : "0");
  } catch {}
}

function summarizeActiveTargets(patch) {
  const out = {};
  const targets = patch?.targets || {};
  for (const [key, cfg] of Object.entries(targets)) {
    if (!cfg?.enabled) continue;
    let extra = "";
    if (cfg.variant) extra += ` ${cfg.variant}`;
    if ("glow" in cfg) extra += ` g${Math.round((cfg.glow ?? 0) * 100)}%`;
    else if ("damping" in cfg) extra += ` v${Math.round((cfg.damping ?? 0) * 100)}%`;
    else if ("bloom" in cfg) extra += ` b${Math.round((cfg.bloom ?? 0) * 100)}%`;
    else if ("spread" in cfg) extra += ` sp${Math.round((cfg.spread ?? 0) * 100)}%`;
    out[key] = `${cfg.pipe} ${Math.round((cfg.intensity ?? 0) * 100)}%${extra}`;
  }
  return out;
}

function countVisibleTiles() {
  if (typeof document === "undefined") return 0;
  return document.querySelectorAll(".cb-tile, .hm-music-card, .cb-slide-print-box").length;
}

let enabled = loadEnabled();
let rafId = 0;
let flushTimer = 0;
let unsubRhythm = null;
let frameCount = 0;
let windowStartAt = 0;
let lastSampleLogAt = 0;
let lastUiEmitAt = 0;
let minFrameDelta = 9999;
let maxFrameDelta = 0;
let lastFrameTs = 0;
let prevSig = "";
let pendingEntries = [];
let cachedTileCount = 0;
let lastTileCountAt = 0;

let snapshot = {
  enabled,
  fps: 0,
  frameMs: 0,
  minFps: 0,
  tiles: 0,
  logCount: 0,
};

const listeners = new Set();

function emit() {
  snapshot = { ...snapshot, enabled };
  for (const cb of listeners) {
    try {
      cb();
    } catch {}
  }
}

function buildEntry(evType, fps, frameMs, minFps, tiles) {
  const rb = rhythmBrain.getSnapshot();
  const audio = audioController.getState();
  return {
    ts: new Date().toISOString(),
    ev: evType,
    fps,
    frameMs: Number(frameMs.toFixed(1)),
    minFps,
    tiles,
    mode: rb.activeStageMode || "classic",
    playing: Boolean(audio?.isPlaying),
    power: Boolean(rb.masterPower),
    profileOn: Boolean(rb.patch?.enabled),
    isCustom: Boolean(rb.isCustom),
    viewport:
      typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : "",
    targets: summarizeActiveTargets(rb.patch),
  };
}

function buildSignature() {
  const rb = rhythmBrain.getSnapshot();
  const audio = audioController.getState();
  const t = rb.patch?.targets;
  const targetsSig = t
    ? Object.keys(t)
        .map((k) => `${k}:${t[k]?.enabled ? 1 : 0}:${t[k]?.pipe || ""}:${t[k]?.variant || ""}`)
        .join("|")
    : "";
  return `${rb.activeStageMode}|${rb.masterPower ? 1 : 0}|${rb.patch?.enabled ? 1 : 0}|${rb.isCustom ? 1 : 0}|${audio?.isPlaying ? 1 : 0}|${targetsSig}`;
}

async function flushPending() {
  if (!pendingEntries.length) return;
  const batch = pendingEntries;
  pendingEntries = [];
  try {
    const res = await fetch("/api/visualfx/perf-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: batch }),
    });
    const data = await res.json().catch(() => null);
    if (data?.ok && Number.isFinite(data.count)) {
      snapshot = { ...snapshot, logCount: data.count };
      emit();
    }
  } catch {}
}

function tickPerf(nowTs) {
  if (typeof document !== "undefined" && document.hidden) {
    frameCount = 0;
    windowStartAt = 0;
    lastFrameTs = 0;
    minFrameDelta = 9999;
    maxFrameDelta = 0;
    rafId = requestAnimationFrame(tickPerf);
    return;
  }
  rafId = requestAnimationFrame(tickPerf);

  if (lastFrameTs > 0) {
    const delta = nowTs - lastFrameTs;
    if (delta > 0 && delta < 1000) {
      if (delta < minFrameDelta) minFrameDelta = delta;
      if (delta > maxFrameDelta) maxFrameDelta = delta;
    }
  }
  lastFrameTs = nowTs;
  frameCount += 1;

  if (!windowStartAt) windowStartAt = nowTs;
  const elapsed = nowTs - windowStartAt;

  // Update FPS pill cleanly (~5 Hz = every ~200 ms) while logging compact 1s snapshots
  if (elapsed >= 200) {
    const fps = Math.max(1, Math.round((frameCount * 1000) / elapsed));
    const frameMs = elapsed / Math.max(1, frameCount);
    const minFps = maxFrameDelta > 0 ? Math.max(1, Math.round(1000 / maxFrameDelta)) : fps;

    if (nowTs - lastTileCountAt > 1000) {
      lastTileCountAt = nowTs;
      cachedTileCount = countVisibleTiles();
    }

    snapshot = {
      ...snapshot,
      fps,
      frameMs,
      minFps,
      tiles: cachedTileCount,
    };

    const curSig = buildSignature();
    const changed = prevSig !== "" && curSig !== prevSig;
    prevSig = curSig;

    if (changed) {
      pendingEntries.push(buildEntry("state_change", fps, frameMs, minFps, cachedTileCount));
      snapshot.logCount += 1;
      lastSampleLogAt = nowTs;
    } else if (!lastSampleLogAt || nowTs - lastSampleLogAt >= 1000) {
      lastSampleLogAt = nowTs;
      pendingEntries.push(buildEntry("sample", fps, frameMs, minFps, cachedTileCount));
      snapshot.logCount += 1;
    }

    lastUiEmitAt = nowTs;
    emit();

    frameCount = 0;
    windowStartAt = nowTs;
    minFrameDelta = 9999;
    maxFrameDelta = 0;
  }
}

function startMonitor() {
  if (typeof window === "undefined" || rafId) return;
  frameCount = 0;
  windowStartAt = 0;
  lastFrameTs = 0;
  lastSampleLogAt = 0;
  lastUiEmitAt = 0;
  minFrameDelta = 9999;
  maxFrameDelta = 0;
  prevSig = buildSignature();
  cachedTileCount = countVisibleTiles();
  lastTileCountAt = performance.now();

  fetch("/api/visualfx/perf-log", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d?.ok && Number.isFinite(d.count)) {
        snapshot = { ...snapshot, logCount: d.count };
        emit();
      }
    })
    .catch(() => {});

  unsubRhythm = rhythmBrain.subscribe(() => {
    const nextSig = buildSignature();
    if (nextSig !== prevSig && snapshot.fps > 0) {
      prevSig = nextSig;
      cachedTileCount = countVisibleTiles();
      pendingEntries.push(
        buildEntry("config_change", snapshot.fps, snapshot.frameMs, snapshot.minFps, cachedTileCount)
      );
      snapshot = { ...snapshot, tiles: cachedTileCount, logCount: snapshot.logCount + 1 };
      emit();
    }
  });

  flushTimer = window.setInterval(flushPending, 4000);
  rafId = requestAnimationFrame(tickPerf);
}

function stopMonitor() {
  if (rafId && typeof cancelAnimationFrame !== "undefined") {
    cancelAnimationFrame(rafId);
  }
  rafId = 0;
  if (flushTimer) {
    clearInterval(flushTimer);
    flushTimer = 0;
  }
  if (unsubRhythm) {
    unsubRhythm();
    unsubRhythm = null;
  }
  flushPending();
}

export const vfxPerfMonitor = {
  subscribe(cb) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },

  getSnapshot() {
    return snapshot;
  },

  setEnabled(nextOn) {
    const clean = Boolean(nextOn);
    if (enabled === clean) return enabled;
    enabled = clean;
    saveEnabled(clean);
    if (clean) startMonitor();
    else stopMonitor();
    emit();
    return enabled;
  },

  refreshCount() {
    if (typeof fetch === "undefined") return;
    fetch("/api/visualfx/perf-log", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && Number.isFinite(d.count)) {
          snapshot = { ...snapshot, logCount: d.count };
          emit();
        }
      })
      .catch(() => {});
  },

  async clearLog() {
    pendingEntries = [];
    snapshot = { ...snapshot, logCount: 0 };
    emit();
    try {
      await fetch("/api/visualfx/perf-log", { method: "DELETE" });
    } catch {}
  },
};

if (typeof window !== "undefined" && enabled) {
  startMonitor();
}

export function useVfxPerfMonitor() {
  return useSyncExternalStore(
    vfxPerfMonitor.subscribe,
    vfxPerfMonitor.getSnapshot,
    vfxPerfMonitor.getSnapshot
  );
}
