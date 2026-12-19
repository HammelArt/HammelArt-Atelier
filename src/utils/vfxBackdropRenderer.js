import { audioController } from "./audioPlayer";
import { HAMMELART_CREST_PATH } from "../theme";

const CREST_PATH_2D = typeof Path2D !== "undefined" ? new Path2D(HAMMELART_CREST_PATH) : null;

const STAGE_W = 360;
const DRAWER_W = 160;
let aspectCheckFrame = 0;

const BIN_COUNT = 24;
const smoothBins = new Float32Array(BIN_COUNT);
let freqBins = null;

let wavePhase = 0;
let accentRgbCache = "168, 85, 247";
let accentReadFrame = 0;

// Sequential 4-stack crest chase state for Drawers
let stackActiveIdx = 0;
let lastStackStepAt = 0;
const stackEnv = new Float32Array(4);

// Random floating mini-crests for stage scatter mode
const scatterSlots = [
  { x: 0.16, y: 0.24, r: 0.14, rot: -0.14, alpha: 0 },
  { x: 0.83, y: 0.22, r: 0.13, rot: 0.16, alpha: 0 },
  { x: 0.2, y: 0.76, r: 0.15, rot: 0.11, alpha: 0 },
  { x: 0.82, y: 0.74, r: 0.14, rot: -0.12, alpha: 0 },
  { x: 0.5, y: 0.16, r: 0.11, rot: 0.05, alpha: 0 },
  { x: 0.34, y: 0.52, r: 0.12, rot: -0.09, alpha: 0 },
];
let lastScatterPopAt = 0;

const sizeCache = new WeakMap();
const observedCanvases = new WeakSet();
const canvasRO =
  typeof ResizeObserver !== "undefined"
    ? new ResizeObserver((entries) => {
        for (let i = 0; i < entries.length; i += 1) {
          const el = entries[i].target;
          const cr = entries[i].contentRect;
          const w = Math.round(cr ? cr.width : el.clientWidth || 0);
          const h = Math.round(cr ? cr.height : el.clientHeight || 0);
          if (w > 0 && h > 0) sizeCache.set(el, { w, h });
        }
      })
    : null;

function ensureObservedSize(el) {
  if (!el) return null;
  if (!observedCanvases.has(el)) {
    observedCanvases.add(el);
    if (canvasRO) {
      try {
        canvasRO.observe(el);
      } catch {}
    }
    const w = el.clientWidth || el.parentElement?.clientWidth || 0;
    const h = el.clientHeight || el.parentElement?.clientHeight || 0;
    if (w > 0 && h > 0) sizeCache.set(el, { w, h });
  }
  return sizeCache.get(el) || null;
}

const canvasCache = {
  stage: null,
  sidebar: null,
  drawer: null,
};
const ctxCache = {
  stage: null,
  sidebar: null,
  drawer: null,
};
const sideEdgeCache = {
  sidebar: null,
  drawer: null,
};
let canvasesDirty = false;

function readAccentRgb() {
  accentReadFrame += 1;
  if (accentReadFrame % 40 !== 1 && accentRgbCache) return accentRgbCache;
  if (typeof document === "undefined") return accentRgbCache;
  try {
    const val = document.documentElement.style.getPropertyValue("--hm-accent-rgb").trim() ||
      getComputedStyle(document.documentElement).getPropertyValue("--hm-accent-rgb").trim();
    if (val) accentRgbCache = val;
  } catch {}
  return accentRgbCache;
}

function syncCanvasAspect(c, zone, hiRes = false) {
  if (!c) return;
  const targetW = zone === "stage" ? (hiRes ? 360 : 120) : (hiRes ? 160 : 64);
  const fallbackH = zone === "stage" ? (hiRes ? 180 : 68) : (hiRes ? 360 : 240);
  const sz = ensureObservedSize(c);
  const cw = sz?.w || 0;
  const ch = sz?.h || 0;
  const rawH = cw > 24 && ch > 24 ? Math.round(targetW * (ch / cw)) : fallbackH;
  const targetH = Math.max(48, Math.min(zone === "stage" ? 480 : 760, rawH));
  if (c.width !== targetW) c.width = targetW;
  if (Math.abs(c.height - targetH) > 2) c.height = targetH;
}

function getZoneCanvas(zone, hiRes = false) {
  if (typeof document === "undefined") return null;
  let c = canvasCache[zone];
  const wantW = zone === "stage" ? (hiRes ? 360 : 120) : (hiRes ? 160 : 64);
  if (zone === "stage" && (!c || !c.isConnected || aspectCheckFrame % 16 === 0)) {
    const preferred =
      document.querySelector(".cb-screensaver-overlay > .hm-vfx-aura-layer .hm-vfx-stage-canvas") ||
      document.querySelector(".hm-vfx-aura-layer .hm-vfx-stage-canvas");
    if (preferred !== c) {
      if (c && c.isConnected) {
        const oldCtx = ctxCache[zone] || c.getContext("2d");
        oldCtx?.clearRect(0, 0, c.width, c.height);
      }
      c = preferred || null;
      canvasCache[zone] = c;
      ctxCache[zone] = c ? c.getContext("2d") : null;
      if (c) syncCanvasAspect(c, zone, hiRes);
      return c;
    }
  }
  if (!c || !c.isConnected) {
    if (zone === "stage") {
      c =
        document.querySelector(".cb-screensaver-overlay > .hm-vfx-aura-layer .hm-vfx-stage-canvas") ||
        document.querySelector(".hm-vfx-aura-layer .hm-vfx-stage-canvas");
    } else if (zone === "sidebar") {
      c = document.querySelector(".hm-folder-sidebar .hm-vfx-drawer-canvas");
    } else if (zone === "drawer") {
      c = document.querySelector(".hm-drawer .hm-vfx-drawer-canvas");
    }
    canvasCache[zone] = c || null;
    ctxCache[zone] = c ? c.getContext("2d") : null;
    if (zone === "sidebar" || zone === "drawer") sideEdgeCache[zone] = null;
    if (c) syncCanvasAspect(c, zone, hiRes);
  } else if (c.width !== wantW || aspectCheckFrame % 16 === 0) {
    syncCanvasAspect(c, zone, hiRes);
  }
  return canvasCache[zone];
}

function getCanvasCtx(zone, hiRes = false) {
  const c = getZoneCanvas(zone, hiRes);
  if (!c) return null;
  const ctx = ctxCache[zone] || c.getContext("2d");
  if (ctx && !ctxCache[zone]) ctxCache[zone] = ctx;
  return ctx ? { c, ctx, w: c.width, h: c.height } : null;
}

function clearZone(zone) {
  const c = canvasCache[zone];
  if (!c) return;
  if (!c.isConnected) {
    canvasCache[zone] = null;
    ctxCache[zone] = null;
    return;
  }
  const ctx = ctxCache[zone] || c.getContext("2d");
  if (ctx) ctx.clearRect(0, 0, c.width, c.height);
}

export function clearBackdropCanvases() {
  if (!canvasesDirty) return;
  canvasesDirty = false;
  clearZone("stage");
  clearZone("sidebar");
  clearZone("drawer");
  smoothBins.fill(0);
  stackEnv.fill(0);
  for (let i = 0; i < scatterSlots.length; i += 1) {
    scatterSlots[i].alpha = 0;
  }
}

function getSideEdgeDirection(zone, canvasEl = null) {
  if (typeof document === "undefined") return zone === "sidebar" ? "left" : "right";
  if (sideEdgeCache[zone] && aspectCheckFrame % 64 !== 1) return sideEdgeCache[zone];
  const c = canvasEl || canvasCache[zone];
  if (zone === "sidebar") {
    const el = c?.closest?.(".hm-folder-sidebar") || document.querySelector(".hm-folder-sidebar");
    sideEdgeCache[zone] = el?.classList.contains("side-right") ? "right" : "left";
    return sideEdgeCache[zone];
  }
  const el = c?.closest?.(".hm-drawer") || document.querySelector(".hm-drawer");
  sideEdgeCache[zone] = el?.classList.contains("dock-left") ? "left" : "right";
  return sideEdgeCache[zone];
}

function drawCrestShape(ctx, cx, cy, sizePx, rot = 0) {
  if (!CREST_PATH_2D) return;
  ctx.save();
  ctx.translate(cx, cy);
  if (rot) ctx.rotate(rot);
  const s = sizePx / 1024;
  ctx.scale(s, s);
  ctx.translate(-512, -480);
  ctx.fill(CREST_PATH_2D);
  ctx.restore();
}

function drawWaveToCtx(ctx, w, h, rgb, level, spread, dir, isDrawer) {
  ctx.clearRect(0, 0, w, h);
  if (level <= 0.005) return;

  // Decouple reach (Spread) from color richness/luminance (Intensity-scaled level)
  const ampReach = 0.24 + spread * 0.46 + level * 0.16;
  const fromTop = dir === "down";
  const layers = [
    { freq: 1.85, speed: 1.0, phaseOff: 0.0, scaleH: 1.0, alpha: 0.12 + level * 0.34 },
    { freq: 2.75, speed: -1.35, phaseOff: 2.1, scaleH: 0.82, alpha: 0.14 + level * 0.4 },
    { freq: 3.6, speed: 1.7, phaseOff: 4.3, scaleH: 0.64, alpha: 0.12 + level * 0.42 },
  ];

  // Soft gradient fills inside half-res buffers blur naturally via GPU CSS upscaling (0ms CPU filter cost)
  const padX = 6;
  const baseEdgeY = fromTop ? -6 : h + 6;
  const steps = isDrawer ? 16 : 24;
  for (let li = 0; li < layers.length; li += 1) {
    const lay = layers[li];
    const bandPx = h * ampReach * lay.scaleH;
    const g = ctx.createLinearGradient(0, fromTop ? 0 : h, 0, fromTop ? bandPx * 1.18 : h - bandPx * 1.18);
    g.addColorStop(0, `rgba(${rgb}, ${(lay.alpha * 0.92).toFixed(2)})`);
    g.addColorStop(0.55, `rgba(${rgb}, ${(lay.alpha * 0.45).toFixed(2)})`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);

    ctx.beginPath();
    ctx.moveTo(-padX, baseEdgeY);
    for (let s = 0; s <= steps; s += 1) {
      const frac = s / steps;
      const x = -padX + frac * (w + padX * 2);
      const n1 = Math.sin(frac * Math.PI * lay.freq + wavePhase * lay.speed + lay.phaseOff);
      const n2 = Math.cos(frac * Math.PI * (lay.freq * 0.6) - wavePhase * 0.8 + li);
      const yWave = Math.max(0.12, 0.54 + 0.32 * n1 + 0.14 * n2);
      const reach = bandPx * yWave;
      const y = fromTop ? reach : h - reach;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w + padX, baseEdgeY);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
  }
}

function drawCrestVariant(variant, rgb, level, spread, kickTriggered, nowTs, dtFactor) {
  // Stage center crest is shared across all 4 crest options
  const st = getCanvasCtx("stage", true);
  // Decouple physical size/aura radius (Spread) from luminance (Intensity/level)
  const crestScale = 0.46 + spread * 0.4;
  const stageSize = st ? Math.min(st.w, st.h) * (crestScale + level * 0.05) : 140;

  if (st) {
    const { ctx, w, h } = st;
    ctx.clearRect(0, 0, w, h);
    if (level > 0.005) {
      const cx = w * 0.5;
      const cy = h * 0.5;

      if (variant === "crest_eclipse") {
        // Wide outer corona + clean dark negative-space silhouette punched in center
        const rad = Math.max(w, h) * (0.24 + spread * 0.28 + level * 0.06);
        const halo = ctx.createRadialGradient(cx, cy, stageSize * 0.14, cx, cy, rad);
        halo.addColorStop(0, `rgba(${rgb}, ${(0.14 + level * 0.66).toFixed(2)})`);
        halo.addColorStop(0.48, `rgba(${rgb}, ${(0.08 + level * 0.32).toFixed(2)})`);
        halo.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);

        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "rgba(0, 0, 0, 0.92)";
        drawCrestShape(ctx, cx, cy, stageSize * 0.94, 0);
        ctx.restore();
      } else {
        // Wide ambient backlight so glow peeks generously behind thumbnail grids
        const haloRad = Math.max(w, h) * (0.22 + spread * 0.28);
        const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, haloRad);
        halo.addColorStop(0, `rgba(${rgb}, ${(0.08 + level * 0.38).toFixed(2)})`);
        halo.addColorStop(0.55, `rgba(${rgb}, ${(0.03 + level * 0.16).toFixed(2)})`);
        halo.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, w, h);

        // Luminous center crest itself pulsing cleanly to beat
        ctx.fillStyle = `rgba(${rgb}, ${(0.12 + level * 0.5).toFixed(2)})`;
        drawCrestShape(ctx, cx, cy, stageSize, 0);

        // Scattered ghost mini-crests spawning & melting smoothly on beat peaks
        if (variant === "crest_scatter") {
          const popHit =
            (kickTriggered && nowTs - lastScatterPopAt > 160) ||
            (level > 0.35 && nowTs - lastScatterPopAt > 440);
          if (popHit) {
            lastScatterPopAt = nowTs;
            const pick = Math.floor(Math.random() * scatterSlots.length);
            const sl = scatterSlots[pick];
            sl.x = 0.12 + Math.random() * 0.76;
            sl.y = 0.14 + Math.random() * 0.72;
            // Avoid sitting squarely on the center logo
            if (Math.hypot(sl.x - 0.5, sl.y - 0.5) < 0.22) {
              sl.x = sl.x < 0.5 ? 0.18 : 0.82;
            }
            sl.rot = (Math.random() - 0.5) * 0.42;
            sl.r = 0.12 + Math.random() * 0.08;
            sl.alpha = Math.min(0.55, 0.24 + level * 0.36);
          }

          const decay = Math.pow(0.935, dtFactor);
          for (let i = 0; i < scatterSlots.length; i += 1) {
            const sl = scatterSlots[i];
            sl.alpha *= decay;
            if (sl.alpha < 0.015) continue;
            const px = sl.x * w;
            const py = sl.y * h;
            const sz = Math.min(w, h) * sl.r;
            const mg = ctx.createRadialGradient(px, py, 0, px, py, sz * 1.1);
            mg.addColorStop(0, `rgba(${rgb}, ${(sl.alpha * 0.55).toFixed(2)})`);
            mg.addColorStop(1, `rgba(${rgb}, 0)`);
            ctx.fillStyle = mg;
            ctx.beginPath();
            ctx.arc(px, py, sz * 1.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = `rgba(${rgb}, ${sl.alpha.toFixed(2)})`;
            drawCrestShape(ctx, px, py, sz, sl.rot);
          }
        }
      }
    }
  }

  // Drawer 4-stack fixed sequential crest chase (`crest_stack`)
  if (variant === "crest_stack") {
    const advance =
      (kickTriggered && nowTs - lastStackStepAt > 150) ||
      (level > 0.18 && nowTs - lastStackStepAt > 560);
    if (advance) {
      lastStackStepAt = nowTs;
      stackActiveIdx = (stackActiveIdx + 1) % 4;
      stackEnv[stackActiveIdx] = 1.0;
    }
    const trailDecay = Math.pow(0.91, dtFactor);
    for (let i = 0; i < 4; i += 1) {
      if (i === stackActiveIdx && level > 0.08) {
        stackEnv[i] = Math.max(stackEnv[i] * trailDecay, 0.38 + level * 0.62);
      } else {
        stackEnv[i] *= trailDecay;
      }
    }

    for (const zone of ["sidebar", "drawer"]) {
      const dr = getCanvasCtx(zone, true);
      if (!dr) continue;
      const { ctx, w, h } = dr;
      ctx.clearRect(0, 0, w, h);
      if (level <= 0.005) continue;

      const sz = Math.min(w * (0.44 + spread * 0.32), h * (0.13 + spread * 0.09));
      for (let slot = 0; slot < 4; slot += 1) {
        const yFrac = 0.14 + slot * 0.24;
        const cx = w * 0.5;
        const cy = h * yFrac;
        const energy = Math.min(1, stackEnv[slot] * (0.38 + level * 0.72));
        const idleAlpha = 0.04 + level * 0.08;
        const alpha = Math.max(idleAlpha, energy * (0.34 + level * 0.28));

        if (energy > 0.04) {
          const hg = ctx.createRadialGradient(cx, cy, 0, cx, cy, sz * (0.9 + spread * 0.45));
          hg.addColorStop(0, `rgba(${rgb}, ${(energy * (0.18 + level * 0.26)).toFixed(2)})`);
          hg.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(cx, cy, sz * (0.9 + spread * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(2)})`;
        drawCrestShape(ctx, cx, cy, sz, 0);
      }
    }
  } else {
    clearZone("sidebar");
    clearZone("drawer");
  }
}

function updateSmoothedSpectrum(level, dtFactor, sharedFreqBins = null) {
  let activeBins = sharedFreqBins;
  if (!activeBins || !activeBins.length) {
    const analyser = audioController.getAnalyser?.();
    if (!analyser || level <= 0.005) {
      const decay = Math.pow(0.84, dtFactor);
      for (let i = 0; i < BIN_COUNT; i += 1) smoothBins[i] *= decay;
      return;
    }
    if (!freqBins || freqBins.length !== analyser.frequencyBinCount) {
      freqBins = new Uint8Array(analyser.frequencyBinCount);
    }
    try {
      analyser.getByteFrequencyData(freqBins);
      activeBins = freqBins;
    } catch {
      return;
    }
  } else if (level <= 0.005) {
    const decay = Math.pow(0.84, dtFactor);
    for (let i = 0; i < BIN_COUNT; i += 1) smoothBins[i] *= decay;
    return;
  }
  const maxUseful = Math.max(BIN_COUNT, Math.floor(activeBins.length * 0.66));
  const lerp = Math.min(1, 0.28 * dtFactor);
  for (let i = 0; i < BIN_COUNT; i += 1) {
    const lo = Math.floor(Math.pow(i / BIN_COUNT, 1.45) * maxUseful);
    const hi = Math.max(lo + 1, Math.ceil(Math.pow((i + 1) / BIN_COUNT, 1.45) * maxUseful));
    let sum = 0;
    for (let j = lo; j < hi && j < activeBins.length; j += 1) sum += activeBins[j];
    const avg = (sum / Math.max(1, hi - lo) / 255) * (0.45 + level * 0.85);
    smoothBins[i] += (Math.min(1, avg) - smoothBins[i]) * lerp;
  }
}

function drawSpectrumVariant(variant, rgb, level, spread, dtFactor, sharedFreqBins = null) {
  updateSmoothedSpectrum(level, dtFactor, sharedFreqBins);
  const wantStage = variant === "spec_stage" || variant === "spec_both";
  const wantDrawers = variant === "spec_drawers" || variant === "spec_both";

  if (wantStage) {
    const st = getCanvasCtx("stage");
    if (st) {
      const { ctx, w, h } = st;
      ctx.clearRect(0, 0, w, h);
      if (level > 0.005) {
        const reach = 0.24 + spread * 0.54;
        const step = w / BIN_COUNT;
        const barW = step * 0.78;
        const maxH = h * reach;
        const grad = ctx.createLinearGradient(0, h, 0, h - maxH);
        grad.addColorStop(0, `rgba(${rgb}, ${(0.18 + level * 0.56).toFixed(2)})`);
        grad.addColorStop(0.55, `rgba(${rgb}, ${(0.1 + level * 0.32).toFixed(2)})`);
        grad.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        for (let i = 0; i < BIN_COUNT; i += 1) {
          const amp = Math.max(0.08, smoothBins[i]);
          const bh = amp * maxH;
          ctx.rect(i * step + (step - barW) * 0.5, h - bh, barW, bh + 6);
        }
        ctx.fill();
      }
    }
  } else {
    clearZone("stage");
  }

  if (wantDrawers) {
    for (const zone of ["sidebar", "drawer"]) {
      const dr = getCanvasCtx(zone);
      if (!dr) continue;
      const { ctx, w, h } = dr;
      ctx.clearRect(0, 0, w, h);
      if (level <= 0.005) continue;

      const edge = getSideEdgeDirection(zone, dr.c); // "left" -> grows right, "right" -> grows left
      const fromRight = edge === "right";
      const reach = 0.28 + spread * 0.56;
      const maxLen = w * reach;
      const step = h / BIN_COUNT;
      const barH = step * 0.8;
      const grad = ctx.createLinearGradient(fromRight ? w : 0, 0, fromRight ? w - maxLen : maxLen, 0);
      grad.addColorStop(0, `rgba(${rgb}, ${(0.16 + level * 0.44).toFixed(2)})`);
      grad.addColorStop(0.6, `rgba(${rgb}, ${(0.06 + level * 0.22).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let i = 0; i < BIN_COUNT; i += 1) {
        const amp = Math.max(0.08, smoothBins[i]);
        const bw = amp * maxLen;
        const y = i * step + (step - barH) * 0.5;
        ctx.rect(fromRight ? w - bw : -6, y, bw + 6, barH);
      }
      ctx.fill();
    }
  } else {
    clearZone("sidebar");
    clearZone("drawer");
  }
}

export function stepBackdropCanvasFrame({ variant, level, spread, kickTriggered, nowTs, dtFactor, accentRgb, freqBins: sharedFreqBins = null }) {
  canvasesDirty = true;
  aspectCheckFrame += 1;
  const rgb = accentRgb || readAccentRgb();
  wavePhase += (0.045 + level * 0.09) * dtFactor;

  if (variant.startsWith("wave_")) {
    const st = getCanvasCtx("stage");
    if (st) {
      const stageDir = variant === "wave_stage_down_drw_up" ? "down" : "up";
      drawWaveToCtx(st.ctx, st.w, st.h, rgb, level, spread, stageDir, false);
    }
    if (variant === "wave_stage") {
      clearZone("sidebar");
      clearZone("drawer");
    } else {
      const drwDir = variant === "wave_stage_up_drw_down" ? "down" : "up";
      for (const zone of ["sidebar", "drawer"]) {
        const dr = getCanvasCtx(zone);
        if (dr) drawWaveToCtx(dr.ctx, dr.w, dr.h, rgb, level, spread, drwDir, true);
      }
    }
    return;
  }

  if (variant.startsWith("crest_")) {
    drawCrestVariant(variant, rgb, level, spread, kickTriggered, nowTs, dtFactor);
    return;
  }

  if (variant.startsWith("spec_")) {
    drawSpectrumVariant(variant, rgb, level, spread, dtFactor, sharedFreqBins);
    return;
  }

  clearBackdropCanvases();
}
