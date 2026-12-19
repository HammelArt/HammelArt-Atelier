import { useSyncExternalStore } from "react";
import { ACCENT_SLOTS } from "../theme";
import { audioController } from "./audioPlayer";
import { clearBackdropCanvases, stepBackdropCanvasFrame } from "./vfxBackdropRenderer";

export const DEFAULT_VFX_TUNING = {
  sensitivity: 1.0,
  kickThreshold: 0.42,
  kickDecay: 0.84,
  kickCooldownMs: 110,
  smoothing: 0.45,
  agcStrength: 0.8,
};

const VFX_PATCH_STORAGE_KEY = "hm_vfx_patch_v1";

export const VFX_STAGE_MODES = [
  { id: "classic", label: "Classic", short: "Classic" },
  { id: "conveyor", label: "Conveyor", short: "Conveyor" },
  { id: "slideshow", label: "Slideshow", short: "Slideshow" },
  { id: "pile", label: "Table Pile", short: "Pile" },
  { id: "wall", label: "Wall", short: "Wall" },
  { id: "music", label: "Music", short: "Music" },
];

const VALID_STAGE_MODE_SET = new Set(VFX_STAGE_MODES.map((m) => m.id));

export function normalizeVfxStageMode(mode) {
  return VALID_STAGE_MODE_SET.has(mode) ? mode : "classic";
}

export const PIPE_OPTIONS = [
  { id: "kick", label: "Kick" },
  { id: "bass", label: "Bass" },
  { id: "mid", label: "Mid" },
  { id: "high", label: "High" },
  { id: "energy", label: "Energy" },
];

export const DEFAULT_VFX_PATCH = {
  enabled: true,
  themeRotation: {
    enabled: false,
    speed: 0.35,
  },
  targets: {
    cardRim: { enabled: false, pipe: "bass", variant: "climb_up", intensity: 0.65, glow: 0.6 },
    cardMotion: { enabled: false, pipe: "energy", variant: "breathe_scale", intensity: 0.45, damping: 0.6 },
    buttons: { enabled: false, pipe: "mid", variant: "btn_aura", intensity: 0.55, bloom: 0.55 },
    typography: { enabled: false, pipe: "high", variant: "halo_headers", intensity: 0.6, glow: 0.6 },
    backdrop: { enabled: true, pipe: "energy", variant: "bloom_both", intensity: 0.55, spread: 0.65 },
    chrome: { enabled: true, pipe: "bass", variant: "fog_both", intensity: 0.5, bloom: 0.55 },
    waveform: { enabled: true, pipe: "kick", variant: "wave_center_out", intensity: 0.7, reach: 0.65 },
  },
};

export const VFX_QUICK_PRESETS = [
  {
    id: "eco_crisp",
    label: "Eco Crisp",
    tier: "eco",
    badge: "Eco",
    hint: "Ultra-light GPU ambient bloom, bar fog & Music waveforms (~0 scroll impact)",
    patch: DEFAULT_VFX_PATCH,
  },
  {
    id: "stage_glow",
    label: "Stage Glow",
    tier: "balanced",
    badge: "Balanced",
    hint: "Crest backdrop, Laser Rim buttons, Inverted Fog & Chroma Headers (no card-grid tax)",
    patch: {
      enabled: true,
      themeRotation: { enabled: false, speed: 0.35 },
      targets: {
        cardRim: { enabled: false, pipe: "bass", variant: "climb_up", intensity: 0.65, glow: 0.6 },
        cardMotion: { enabled: false, pipe: "energy", variant: "breathe_scale", intensity: 0.45, damping: 0.6 },
        buttons: { enabled: true, pipe: "mid", variant: "btn_rim", intensity: 0.6, bloom: 0.6 },
        typography: { enabled: true, pipe: "high", variant: "tide_headers", intensity: 0.6, glow: 0.6 },
        backdrop: { enabled: true, pipe: "energy", variant: "crest_stack", intensity: 0.6, spread: 0.65 },
        chrome: { enabled: true, pipe: "bass", variant: "ifog_both", intensity: 0.55, bloom: 0.6 },
        waveform: { enabled: true, pipe: "kick", variant: "wave_edge_in", intensity: 0.75, reach: 0.65 },
      },
    },
  },
  {
    id: "kinetic_club",
    label: "Kinetic Club",
    tier: "medium",
    badge: "Motion",
    hint: "Sine-wave stage/drawers, Gentle Card Sway, Glass Tint & Aura+Pop buttons (skips Card Rim & Theme Rotation)",
    patch: {
      enabled: true,
      themeRotation: { enabled: false, speed: 0.35 },
      targets: {
        cardRim: { enabled: false, pipe: "bass", variant: "climb_up", intensity: 0.65, glow: 0.6 },
        cardMotion: { enabled: true, pipe: "kick", variant: "sway_tilt", intensity: 0.5, damping: 0.65 },
        buttons: { enabled: true, pipe: "mid", variant: "btn_combo", intensity: 0.6, bloom: 0.55 },
        typography: { enabled: true, pipe: "high", variant: "halo_headers", intensity: 0.6, glow: 0.6 },
        backdrop: { enabled: true, pipe: "energy", variant: "wave_stage_up_drw_down", intensity: 0.6, spread: 0.7 },
        chrome: { enabled: true, pipe: "bass", variant: "tint_both", intensity: 0.55, bloom: 0.6 },
        waveform: { enabled: true, pipe: "kick", variant: "wave_lr", intensity: 0.75, reach: 0.65 },
      },
    },
  },
  {
    id: "full_studio",
    label: "Full Studio",
    tier: "heavy",
    badge: "Heavy",
    hint: "Full showcase: Card Rim, Kinetic Sway, All Typography, Melted Spectrum & Theme Color Rotation (can stutter on dense grids or weaker CPUs)",
    patch: {
      enabled: true,
      themeRotation: { enabled: true, speed: 0.35 },
      targets: {
        cardRim: { enabled: true, pipe: "bass", variant: "climb_lr", intensity: 0.75, glow: 0.65 },
        cardMotion: { enabled: true, pipe: "kick", variant: "sway_combo", intensity: 0.6, damping: 0.7 },
        buttons: { enabled: true, pipe: "mid", variant: "btn_aura", intensity: 0.65, bloom: 0.65 },
        typography: { enabled: true, pipe: "energy", variant: "combo_all", intensity: 0.7, glow: 0.65 },
        backdrop: { enabled: true, pipe: "kick", variant: "spec_both", intensity: 0.65, spread: 0.7 },
        chrome: { enabled: true, pipe: "bass", variant: "ifog_both", intensity: 0.6, bloom: 0.65 },
        waveform: { enabled: true, pipe: "kick", variant: "wave_center_out", intensity: 0.8, reach: 0.7 },
      },
    },
  },
];

export function matchVfxQuickPreset(patch) {
  if (!patch?.targets) return "custom";
  for (const preset of VFX_QUICK_PRESETS) {
    const pt = preset.patch;
    if (Boolean(patch.themeRotation?.enabled) !== Boolean(pt.themeRotation?.enabled)) continue;
    let allMatch = true;
    for (const k of Object.keys(pt.targets)) {
      const a = patch.targets[k];
      const b = pt.targets[k];
      if (!a || Boolean(a.enabled) !== Boolean(b.enabled)) {
        allMatch = false;
        break;
      }
      if (b.enabled && a.variant !== b.variant) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return preset.id;
  }
  return "custom";
}

export const VFX_TARGET_DEFS = [
  {
    id: "cardRim",
    label: "Card Rim & Glow",
    hint: "Climbs, perimeter halos, and ember underglow across cards",
    options: [
      { value: "climb_up", group: "Velvet Border Climb", label: "Climb • Bottom ↑" },
      { value: "climb_down", group: "Velvet Border Climb", label: "Climb • Top ↓" },
      { value: "climb_tb", group: "Velvet Border Climb", label: "Climb • Top & Bottom ↕" },
      { value: "climb_lr", group: "Velvet Border Climb", label: "Climb • Left & Right ↔" },
      { value: "halo_soft", group: "Perimeter Halo", label: "Halo • Full Soft Bloom" },
      { value: "halo_rim", group: "Perimeter Halo", label: "Halo • Crisp Outer Rim" },
      { value: "halo_corner", group: "Perimeter Halo", label: "Halo • Inner Rim Gradient" },
      { value: "ember_bottom", group: "Ember Underglow", label: "Ember • Bottom Horizon" },
      { value: "ember_sides", group: "Ember Underglow", label: "Ember • Dual Sides" },
      { value: "ember_top", group: "Ember Underglow", label: "Ember • Top Crown" },
    ],
    secondary: { key: "glow", label: "Glow", min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
  {
    id: "cardMotion",
    label: "Card Kinetic Motion",
    hint: "Smooth breathe swells, liquid sway, glow combos & rumble",
    options: [
      { value: "breathe_scale", group: "Heartbeat Breathe", label: "Breathe • Uniform Scale" },
      { value: "breathe_float", group: "Heartbeat Breathe", label: "Breathe • Soft Float Y" },
      { value: "breathe_diag", group: "Heartbeat Breathe", label: "Breathe • Diagonal Glide" },
      { value: "breathe_combo", group: "Heartbeat Breathe", label: "Breathe • Scale + Soft Glow" },
      { value: "sway_tilt", group: "Liquid Sway", label: "Sway • Gentle Micro-Tilt" },
      { value: "sway_combo", group: "Liquid Sway", label: "Sway • Drift + Soft Glow" },
      { value: "rumble_cushion", group: "T-Rex Rumble", label: "Rumble • Soft Bass Cushion" },
      { value: "rumble_jolt", group: "T-Rex Rumble", label: "Rumble • Classic Kick Jolt" },
      { value: "rumble_heavy", group: "T-Rex Rumble", label: "Rumble • Heavy Club Impact" },
    ],
    secondary: { key: "damping", label: "Velvet", min: 0.2, max: 0.9, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
  {
    id: "buttons",
    label: "Buttons & Pills",
    hint: "All Atelier & modal buttons react together with audio",
    options: [
      { value: "btn_aura", group: "All Buttons", label: "Inner Aura" },
      { value: "btn_rim", group: "All Buttons", label: "Laser Rim" },
      { value: "btn_shadow", group: "All Buttons", label: "Shadow Bloom" },
      { value: "btn_pop", group: "All Buttons", label: "Tactile Pop" },
      { value: "btn_combo", group: "All Buttons", label: "Inner Aura + Pop" },
    ],
    secondary: { key: "bloom", label: "Bloom", min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
  {
    id: "typography",
    label: "Atelier Typography",
    hint: "Core+halo ink blooms and chroma waves with zero reflow",
    options: [
      { value: "halo_all", group: "Neon Ink Halo", label: "Ink Halo • All UI & Titles" },
      { value: "halo_headers", group: "Neon Ink Halo", label: "Ink Halo • Headers & Sidebar" },
      { value: "halo_tracks", group: "Neon Ink Halo", label: "Ink Halo • Track & Card Labels" },
      { value: "tide_all", group: "Chroma Color Tide", label: "Chroma Tide • All UI & Titles" },
      { value: "tide_headers", group: "Chroma Color Tide", label: "Chroma Tide • Headers & Sidebar" },
      { value: "tide_tracks", group: "Chroma Color Tide", label: "Chroma Tide • Track & Card Labels" },
      { value: "combo_all", group: "Neon + Chroma Combo", label: "Neon + Chroma • All UI & Titles" },
      { value: "combo_headers", group: "Neon + Chroma Combo", label: "Neon + Chroma • Headers & Sidebar" },
      { value: "combo_tracks", group: "Neon + Chroma Combo", label: "Neon + Chroma • Track & Card Labels" },
    ],
    secondary: { key: "glow", label: "Glow", min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
  {
    id: "backdrop",
    label: "Drawers & Stage",
    hint: "Stage, Folder & Settings drawers + Active Folder Row Halo",
    options: [
      { value: "bloom_stage", group: "Abyssal Bloom", label: "Bloom • Stage Center" },
      { value: "bloom_both", group: "Abyssal Bloom", label: "Bloom • Stage + Drawers Center" },
      { value: "bloom_inward", group: "Abyssal Bloom", label: "Bloom • Stage + Drawers Outer → In" },
      { value: "wave_stage", group: "Audio Sine Waves", label: "Sine Waves • Stage Bottom ↑" },
      { value: "wave_both", group: "Audio Sine Waves", label: "Sine Waves • Stage + Drawers ↑" },
      { value: "wave_stage_up_drw_down", group: "Audio Sine Waves", label: "Sine Waves • Stage ↑ / Drawers ↓" },
      { value: "wave_stage_down_drw_up", group: "Audio Sine Waves", label: "Sine Waves • Stage ↓ / Drawers ↑" },
      { value: "crest_eclipse", group: "HammelArt Crest", label: "Crest • Negative-Space Eclipse" },
      { value: "crest_lit", group: "HammelArt Crest", label: "Crest • Luminous Stage Glow" },
      { value: "crest_scatter", group: "HammelArt Crest", label: "Crest • Center + Beat Mini-Crests" },
      { value: "crest_stack", group: "HammelArt Crest", label: "Crest • Center + 4-Stack Drawers" },
      { value: "spec_stage", group: "Melted Spectrum", label: "Spectrum • Stage Bottom Melt" },
      { value: "spec_drawers", group: "Melted Spectrum", label: "Spectrum • Drawers Outer → In" },
      { value: "spec_both", group: "Melted Spectrum", label: "Spectrum • Stage + Drawers Synced" },
    ],
    secondary: { key: "spread", label: "Spread", min: 0.2, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
  {
    id: "chrome",
    label: "Top & Bottom Bars",
    hint: "Atmospheric glass tint & feathered fog along Top & Player bars",
    options: [
      { value: "tint_top", group: "Glass Tint", label: "Glass Tint • Top Bar" },
      { value: "tint_bot", group: "Glass Tint", label: "Glass Tint • Bottom Bar" },
      { value: "tint_both", group: "Glass Tint", label: "Glass Tint • Top & Bottom" },
      { value: "fog_top", group: "Fog Pump (Center → Out)", label: "Fog Pump • Top Bar" },
      { value: "fog_bot", group: "Fog Pump (Center → Out)", label: "Fog Pump • Bottom Bar" },
      { value: "fog_both", group: "Fog Pump (Center → Out)", label: "Fog Pump • Top & Bottom" },
      { value: "ifog_top", group: "Inv. Fog (Edges → In)", label: "Inv. Fog • Top Bar" },
      { value: "ifog_bot", group: "Inv. Fog (Edges → In)", label: "Inv. Fog • Bottom Bar" },
      { value: "ifog_both", group: "Inv. Fog (Edges → In)", label: "Inv. Fog • Top & Bottom" },
    ],
    secondary: { key: "bloom", label: "Glow", min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
  {
    id: "waveform",
    label: "Waveform Punch",
    hint: "Animates inactive song waveforms in Music Vault (active song keeps progress)",
    options: [
      { value: "wave_lr", group: "Spectrum Sweep", label: "Spectrum • Left → Right" },
      { value: "wave_rl", group: "Spectrum Sweep", label: "Spectrum • Right → Left" },
      { value: "wave_center_out", group: "Spectrum Sweep", label: "Spectrum • Center → Edges" },
      { value: "wave_edge_in", group: "Spectrum Sweep", label: "Spectrum • Edges → Center" },
      { value: "wave_bottom_up", group: "Spectrum Sweep", label: "Spectrum • Bottom → Top" },
      { value: "pulse_slow", group: "Full Pulse", label: "Pulse • Slow Decay" },
      { value: "pulse_fast", group: "Full Pulse", label: "Pulse • Fast Decay" },
    ],
    secondary: { key: "reach", label: "Punch", min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  },
];

const LEGACY_VARIANT_MAP = {
  aura_active: "btn_aura",
  aura_primary: "btn_aura",
  aura_all: "btn_aura",
  rim_active: "btn_rim",
  rim_primary: "btn_rim",
  rim_all: "btn_rim",
  shadow_primary: "btn_shadow",
  shadow_all: "btn_shadow",
  pop_play: "btn_pop",
  pop_active: "btn_pop",
  halo_active: "halo_tracks",
  halo_badges: "halo_tracks",
  tide_active: "tide_tracks",
  tide_badges: "tide_tracks",
  line_headers: "halo_headers",
  line_sections: "halo_headers",
  bloom_tree: "bloom_both",
  spine_divider: "bloom_inward",
  spine_rail: "bloom_inward",
  spine_dual: "bloom_inward",
  canopy_top: "bloom_both",
  canopy_full: "bloom_both",
  canopy_active: "bloom_both",
  horizon_bar: "fog_top",
  horizon_drawer: "fog_both",
  horizon_both: "fog_both",
  tint_bar: "tint_top",
  tint_drawer: "tint_both",
  frame_bar: "ifog_top",
  frame_drawer: "ifog_both",
  frame_both: "ifog_both",
};

const VALID_PIPE_SET = new Set(PIPE_OPTIONS.map((p) => p.id));
const VALID_VARIANT_BY_TARGET = Object.fromEntries(
  VFX_TARGET_DEFS.map((d) => [d.id, new Set(d.options.map((o) => o.value))])
);

function migrateLegacyTargets(rawTargets) {
  const rt = rawTargets && typeof rawTargets === "object" ? rawTargets : {};
  const mapped = {};
  for (const [k, v] of Object.entries(rt)) {
    if (!v || typeof v !== "object") continue;
    mapped[k] = v.variant && LEGACY_VARIANT_MAP[v.variant]
      ? { ...v, variant: LEGACY_VARIANT_MAP[v.variant] }
      : v;
  }
  if (mapped.cardRim || mapped.cardMotion || mapped.buttons || mapped.typography || mapped.backdrop || mapped.chrome) {
    return mapped;
  }
  const out = {};
  if (mapped.borderClimb) {
    out.cardRim = { ...mapped.borderClimb, variant: "climb_up" };
  }
  if (mapped.trexRumble || mapped.cardPop) {
    const usePop = mapped.cardPop?.enabled && !mapped.trexRumble?.enabled;
    const srcMotion = usePop ? mapped.cardPop : mapped.trexRumble || mapped.cardPop;
    out.cardMotion = {
      ...srcMotion,
      variant: usePop ? "breathe_scale" : "rumble_jolt",
    };
  }
  if (mapped.stageAura) {
    out.backdrop = { ...mapped.stageAura, variant: "bloom_stage" };
  }
  return out;
}

export function sanitizeVfxPatch(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawTargets = migrateLegacyTargets(src.targets);
  const outTargets = {};
  for (const [k, def] of Object.entries(DEFAULT_VFX_PATCH.targets)) {
    const t = rawTargets[k] && typeof rawTargets[k] === "object" ? rawTargets[k] : {};
    const validVars = VALID_VARIANT_BY_TARGET[k];
    const entry = {
      enabled: t.enabled !== undefined ? Boolean(t.enabled) : def.enabled,
      pipe: VALID_PIPE_SET.has(t.pipe) ? t.pipe : def.pipe,
      variant: validVars?.has(t.variant) ? t.variant : def.variant,
      intensity: clamp(t.intensity, 0, 1, def.intensity),
    };
    if ("glow" in def) entry.glow = clamp(t.glow, 0, 1, def.glow);
    if ("damping" in def) entry.damping = clamp(t.damping, 0.2, 0.9, def.damping);
    if ("bloom" in def) entry.bloom = clamp(t.bloom, 0, 1, def.bloom);
    if ("spread" in def) entry.spread = clamp(t.spread, 0.2, 1, def.spread);
    if ("reach" in def) entry.reach = clamp(t.reach, 0, 1, def.reach);
    outTargets[k] = entry;
  }
  const rawRot = src.themeRotation && typeof src.themeRotation === "object" ? src.themeRotation : {};
  return {
    enabled: src.enabled !== undefined ? Boolean(src.enabled) : DEFAULT_VFX_PATCH.enabled,
    themeRotation: {
      enabled: rawRot.enabled !== undefined ? Boolean(rawRot.enabled) : DEFAULT_VFX_PATCH.themeRotation.enabled,
      speed: clamp(rawRot.speed, 0.05, 1, DEFAULT_VFX_PATCH.themeRotation.speed),
    },
    targets: outTargets,
  };
}

export function buildDefaultPatchForMode(mode = "classic") {
  const m = normalizeVfxStageMode(mode);
  if (m === "pile") {
    return sanitizeVfxPatch({
      ...DEFAULT_VFX_PATCH,
      targets: {
        ...DEFAULT_VFX_PATCH.targets,
        cardMotion: { ...DEFAULT_VFX_PATCH.targets.cardMotion, enabled: false },
      },
    });
  }
  if (m === "slideshow") {
    return sanitizeVfxPatch({
      enabled: true,
      themeRotation: { enabled: false, speed: 0.35 },
      targets: {
        cardRim: { enabled: true, pipe: "bass", variant: "climb_tb", intensity: 0.75, glow: 0.65 },
        cardMotion: { enabled: true, pipe: "energy", variant: "breathe_combo", intensity: 0.55, damping: 0.65 },
        buttons: { enabled: true, pipe: "mid", variant: "btn_aura", intensity: 0.6, bloom: 0.6 },
        typography: { enabled: true, pipe: "high", variant: "halo_headers", intensity: 0.65, glow: 0.65 },
        backdrop: { enabled: true, pipe: "kick", variant: "crest_scatter", intensity: 0.65, spread: 0.7 },
        chrome: { enabled: true, pipe: "bass", variant: "ifog_both", intensity: 0.6, bloom: 0.6 },
        waveform: { enabled: true, pipe: "kick", variant: "wave_center_out", intensity: 0.75, reach: 0.65 },
      },
    });
  }
  return sanitizeVfxPatch(DEFAULT_VFX_PATCH);
}

function sanitizeVfxPatchStore(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  // Seamless migration from legacy flat single-patch format
  if (src.targets && !src.global) {
    return {
      masterPower: true,
      velvetGuard: false,
      velvetAmount: 0.7,
      pileMotionDefaulted: true,
      slideshowShowcaseDefaulted: true,
      global: sanitizeVfxPatch(src),
      overrides: {
        pile: buildDefaultPatchForMode("pile"),
        slideshow: buildDefaultPatchForMode("slideshow"),
      },
    };
  }
  const cleanGlobal = sanitizeVfxPatch(src.global || DEFAULT_VFX_PATCH);
  const rawOverrides = src.overrides && typeof src.overrides === "object" ? src.overrides : {};
  const cleanOverrides = {};
  for (const m of VFX_STAGE_MODES) {
    if (rawOverrides[m.id] && typeof rawOverrides[m.id] === "object") {
      cleanOverrides[m.id] = sanitizeVfxPatch(rawOverrides[m.id]);
    }
  }
  // Seed Table Pile default custom override (Card Kinetic Motion off) once unless already configured
  if (!src.pileMotionDefaulted && !cleanOverrides.pile) {
    cleanOverrides.pile = sanitizeVfxPatch({
      ...cleanGlobal,
      targets: {
        ...cleanGlobal.targets,
        cardMotion: { ...(cleanGlobal.targets?.cardMotion || DEFAULT_VFX_PATCH.targets.cardMotion), enabled: false },
      },
    });
  }
  // Seed Slideshow showcase override once (1-2 frames on screen handle full effects smoothly)
  if (!src.slideshowShowcaseDefaulted && !cleanOverrides.slideshow) {
    cleanOverrides.slideshow = buildDefaultPatchForMode("slideshow");
  }
  return {
    masterPower: src.masterPower !== undefined ? Boolean(src.masterPower) : true,
    velvetGuard: src.velvetGuard !== undefined ? Boolean(src.velvetGuard) : false,
    velvetAmount: clamp(src.velvetAmount, 0.15, 1, 0.7),
    pileMotionDefaulted: true,
    slideshowShowcaseDefaulted: true,
    global: cleanGlobal,
    overrides: cleanOverrides,
  };
}

function loadStoredPatchStore() {
  if (typeof window === "undefined") return sanitizeVfxPatchStore(null);
  try {
    const raw = window.localStorage.getItem(VFX_PATCH_STORAGE_KEY);
    return raw ? sanitizeVfxPatchStore(JSON.parse(raw)) : sanitizeVfxPatchStore(null);
  } catch {
    return sanitizeVfxPatchStore(null);
  }
}

function saveStoredPatchStore(storeObj) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VFX_PATCH_STORAGE_KEY, JSON.stringify(storeObj));
  } catch {}
}

export function getRotationSecsPerTheme(speed = 0.35) {
  const s = clamp(speed, 0.05, 1, 0.35);
  const t = (s - 0.05) / 0.95;
  return Math.max(4, Math.round(45 * Math.pow(4 / 45, t)));
}

export const PIPE_META = [
  { id: "kick", label: "Kick", band: "45–110 Hz Onset", cls: "is-kick" },
  { id: "bass", label: "Bass", band: "40–180 Hz Weight", cls: "is-bass" },
  { id: "mid", label: "Mid", band: "250 Hz–2.5 kHz", cls: "is-mid" },
  { id: "high", label: "High", band: "3–12 kHz Air", cls: "is-high" },
  { id: "energy", label: "Energy", band: "Overall Drive", cls: "is-energy" },
];

function clamp(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
}

export function sanitizeVfxTuning(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    sensitivity: clamp(src.sensitivity, 0.4, 2.5, DEFAULT_VFX_TUNING.sensitivity),
    kickThreshold: clamp(src.kickThreshold, 0.1, 0.9, DEFAULT_VFX_TUNING.kickThreshold),
    kickDecay: clamp(src.kickDecay, 0.65, 0.96, DEFAULT_VFX_TUNING.kickDecay),
    kickCooldownMs: Math.round(clamp(src.kickCooldownMs, 60, 260, DEFAULT_VFX_TUNING.kickCooldownMs)),
    smoothing: clamp(src.smoothing, 0.1, 0.85, DEFAULT_VFX_TUNING.smoothing),
    agcStrength: clamp(src.agcStrength, 0.0, 1.0, DEFAULT_VFX_TUNING.agcStrength),
  };
}

function makeAgcState() {
  return { floor: 0.02, ceil: 0.25 };
}

function bandAverage(bins, sampleRate, fftSize, hzMin, hzMax) {
  if (!bins || !bins.length || !fftSize) return 0;
  const binHz = sampleRate / fftSize;
  const lo = Math.max(1, Math.floor(hzMin / binHz));
  const hi = Math.min(bins.length - 1, Math.ceil(hzMax / binHz));
  if (hi < lo) return 0;
  let sum = 0;
  let count = 0;
  for (let i = lo; i <= hi; i += 1) {
    sum += bins[i] / 255;
    count += 1;
  }
  return count > 0 ? sum / count : 0;
}

function updateAgcAndNormalize(raw, st, dtFactor, agcStrength, sensitivity) {
  // Floor rises gently when above signal, drops quickly when signal drops below it
  if (raw < st.floor) {
    st.floor += (raw - st.floor) * Math.min(1, 0.18 * dtFactor);
  } else {
    st.floor += (raw - st.floor) * Math.min(1, 0.008 * dtFactor);
  }
  // Ceiling tracks peaks rapidly and relaxes smoothly (~2.5s release)
  if (raw > st.ceil) {
    st.ceil += (raw - st.ceil) * Math.min(1, 0.35 * dtFactor);
  } else {
    st.ceil += (raw - st.ceil) * Math.min(1, 0.014 * dtFactor);
  }
  st.ceil = Math.max(st.floor + 0.14, st.ceil);

  const agcNorm = Math.max(0, Math.min(1, (raw - st.floor) / Math.max(0.14, st.ceil - st.floor)));
  const blended = raw * (1 - agcStrength) + agcNorm * agcStrength;
  return Math.max(0, Math.min(1, blended * sensitivity));
}

function timeDomainRms(timeBytes) {
  if (!timeBytes || !timeBytes.length) return 0;
  let sq = 0;
  for (let i = 0; i < timeBytes.length; i += 1) {
    const n = (timeBytes[i] - 128) / 128;
    sq += n * n;
  }
  return Math.min(1, Math.sqrt(sq / timeBytes.length));
}

let beatTimeBins = null;
let smoothFreqBins = null;

let tuning = { ...DEFAULT_VFX_TUNING };
let patchStore = loadStoredPatchStore();
let activeStageMode = "classic";
let conveyorMultiplier = 1.0;
let pipes = { kick: 0, bass: 0, mid: 0, high: 0, energy: 0, kickTriggered: false, active: false };
let lastStepAt = 0;
let lastTrackId = "";
let lastKickAt = 0;
let prevRawKick = 0;
let kickBaseline = 0.05;
let kickArmed = true;

const agcStates = {
  kick: makeAgcState(),
  bass: makeAgcState(),
  mid: makeAgcState(),
  high: makeAgcState(),
};

function resolveEffectivePatch(mode = activeStageMode) {
  const m = normalizeVfxStageMode(mode);
  return patchStore.overrides?.[m] || patchStore.global;
}

let presetStore = null;
let serverLoadPromise = null;
let configSnapshot = {
  tuning: { ...DEFAULT_VFX_TUNING },
  masterPower: Boolean(patchStore.masterPower),
  velvetGuard: Boolean(patchStore.velvetGuard),
  velvetAmount: clamp(patchStore.velvetAmount, 0.15, 1, 0.7),
  patch: resolveEffectivePatch(activeStageMode),
  patchStore,
  activeStageMode,
  isCustom: Boolean(patchStore.overrides?.[activeStageMode]),
  store: null,
  loaded: false,
};
const configListeners = new Set();

function emitConfig() {
  const m = normalizeVfxStageMode(activeStageMode);
  configSnapshot = {
    tuning: { ...tuning },
    masterPower: Boolean(patchStore.masterPower),
    velvetGuard: Boolean(patchStore.velvetGuard),
    velvetAmount: clamp(patchStore.velvetAmount, 0.15, 1, 0.7),
    patch: resolveEffectivePatch(m),
    patchStore,
    activeStageMode: m,
    isCustom: Boolean(patchStore.overrides?.[m]),
    store: presetStore,
    loaded: Boolean(presetStore),
  };
  for (const cb of configListeners) {
    try {
      cb();
    } catch {}
  }
}

export const rhythmBrain = {
  subscribe(cb) {
    configListeners.add(cb);
    return () => configListeners.delete(cb);
  },

  getSnapshot() {
    return configSnapshot;
  },

  getTuning() {
    return { ...tuning };
  },

  setTuning(next) {
    tuning = sanitizeVfxTuning({ ...tuning, ...(next || {}) });
    emitConfig();
    return tuning;
  },

  getPipes() {
    return pipes;
  },

  getSmoothFreqBins() {
    return smoothFreqBins;
  },

  resetAgc() {
    agcStates.kick = makeAgcState();
    agcStates.bass = makeAgcState();
    agcStates.mid = makeAgcState();
    agcStates.high = makeAgcState();
    prevRawKick = 0;
    kickBaseline = 0.05;
    lastKickAt = 0;
    kickArmed = true;
  },

  setPresetStore(nextStore, applyActive = false) {
    presetStore = nextStore || null;
    if (applyActive && presetStore?.presets?.length) {
      const active =
        presetStore.presets.find((p) => p.id === presetStore.active_id) || presetStore.presets[0];
      if (active?.tuning) {
        tuning = sanitizeVfxTuning(active.tuning);
      }
    }
    emitConfig();
  },

  async loadPresetsFromServer(force = false) {
    if (presetStore && !force) return presetStore;
    if (serverLoadPromise && !force) return serverLoadPromise;
    serverLoadPromise = fetch("/api/visualfx/presets", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.ok && data?.store) {
          this.setPresetStore(data.store, true);
        }
        return presetStore;
      })
      .catch(() => presetStore)
      .finally(() => {
        serverLoadPromise = null;
      });
    return serverLoadPromise;
  },

  step(nowMs = typeof performance !== "undefined" ? performance.now() : Date.now()) {
    const pState = audioController.getState();
    const curTrackId = pState?.currentTrack?.id || "";
    if (curTrackId !== lastTrackId) {
      lastTrackId = curTrackId;
      this.resetAgc();
    }

    if (lastStepAt > 0 && nowMs - lastStepAt < 14.5) {
      return pipes;
    }
    const dt = lastStepAt > 0 ? Math.min(50, Math.max(14.5, nowMs - lastStepAt)) : 16.67;
    lastStepAt = nowMs;
    const dtFactor = dt / 16.67;

    const beatAnalyser = audioController.getBeatAnalyser?.() || audioController.getAnalyser?.();
    const smoothAnalyser = audioController.getAnalyser?.();

    if (!pState?.isPlaying || !beatAnalyser || !smoothAnalyser) {
      kickArmed = true;
      const decay = Math.pow(0.82, dtFactor);
      pipes.kick = pipes.kick * decay < 0.005 ? 0 : pipes.kick * decay;
      pipes.bass = pipes.bass * decay < 0.005 ? 0 : pipes.bass * decay;
      pipes.mid = pipes.mid * decay < 0.005 ? 0 : pipes.mid * decay;
      pipes.high = pipes.high * decay < 0.005 ? 0 : pipes.high * decay;
      pipes.energy = pipes.energy * decay < 0.005 ? 0 : pipes.energy * decay;
      pipes.kickTriggered = false;
      pipes.active = false;
      return pipes;
    }

    if (!beatTimeBins || beatTimeBins.length !== beatAnalyser.fftSize) {
      beatTimeBins = new Uint8Array(beatAnalyser.fftSize || 2048);
    }
    if (!smoothFreqBins || smoothFreqBins.length !== smoothAnalyser.frequencyBinCount) {
      smoothFreqBins = new Uint8Array(smoothAnalyser.frequencyBinCount);
    }

    try {
      beatAnalyser.getByteTimeDomainData(beatTimeBins);
      smoothAnalyser.getByteFrequencyData(smoothFreqBins);
    } catch {
      return pipes;
    }

    const sr = audioController.getSampleRate?.() || 48000;
    const kickRms = timeDomainRms(beatTimeBins);
    const rawBass = bandAverage(smoothFreqBins, sr, smoothAnalyser.fftSize || 2048, 40, 180);
    const rawMid = bandAverage(smoothFreqBins, sr, smoothAnalyser.fftSize || 2048, 250, 2500);
    const rawHigh = bandAverage(smoothFreqBins, sr, smoothAnalyser.fftSize || 2048, 3000, 12000);

    // Update sliding min/max AGC envelopes for sustained pipes
    const normBass = updateAgcAndNormalize(rawBass, agcStates.bass, dtFactor, tuning.agcStrength, tuning.sensitivity);
    const normMid = updateAgcAndNormalize(rawMid, agcStates.mid, dtFactor, tuning.agcStrength, tuning.sensitivity);
    const normHigh = updateAgcAndNormalize(rawHigh, agcStates.high, dtFactor, tuning.agcStrength, tuning.sensitivity);

    // Kick onset detector on 115 Hz low-passed RMS waveform:
    // noise-floor gate + relative ratio over rolling baseline + attack flux + Schmitt hysteresis re-arm
    kickBaseline += (kickRms - kickBaseline) * Math.min(1, 0.035 * dtFactor);
    const flux = Math.max(0, kickRms - prevRawKick);
    const aboveBase = Math.max(0, kickRms - kickBaseline);
    prevRawKick = kickRms;

    const ratio = kickRms / Math.max(0.045, kickBaseline);
    const onsetScore =
      kickRms < 0.055
        ? 0
        : (Math.max(0, ratio - 1.0) * 1.15 + (aboveBase * 1.9 + flux * 3.8)) * tuning.sensitivity;

    if (!kickArmed && (onsetScore < tuning.kickThreshold * 0.55 || kickRms < 0.05)) {
      kickArmed = true;
    }

    let nextKick = pipes.kick * Math.pow(tuning.kickDecay, dtFactor);
    let kickTriggered = false;
    if (kickArmed && onsetScore >= tuning.kickThreshold && nowMs - lastKickAt >= tuning.kickCooldownMs) {
      const punch = 0.9 + Math.min(0.1, (onsetScore - tuning.kickThreshold) * 0.35);
      nextKick = Math.min(1, Math.max(nextKick, punch));
      lastKickAt = nowMs;
      kickArmed = false;
      kickTriggered = true;
    }

    const alpha = Math.min(1, (1 - tuning.smoothing * 0.85) * dtFactor);
    const nextBass = pipes.bass + (normBass - pipes.bass) * alpha;
    const nextMid = pipes.mid + (normMid - pipes.mid) * alpha;
    const nextHigh = pipes.high + (normHigh - pipes.high) * alpha;
    const nextEnergy = Math.min(1, nextBass * 0.35 + nextMid * 0.38 + nextHigh * 0.27);

    pipes.kick = nextKick < 0.004 ? 0 : nextKick;
    pipes.bass = nextBass < 0.004 ? 0 : nextBass;
    pipes.mid = nextMid < 0.004 ? 0 : nextMid;
    pipes.high = nextHigh < 0.004 ? 0 : nextHigh;
    pipes.energy = nextEnergy < 0.004 ? 0 : nextEnergy;
    pipes.kickTriggered = kickTriggered;
    pipes.active = true;
    return pipes;
  },

  getActiveStageMode() {
    return activeStageMode;
  },

  setActiveStageMode(mode) {
    const next = normalizeVfxStageMode(mode);
    if (activeStageMode === next) return activeStageMode;
    activeStageMode = next;
    emitConfig();
    syncVisualFxLoop();
    return activeStageMode;
  },

  getPatchStore() {
    return patchStore;
  },

  getEffectivePatch(mode = activeStageMode) {
    return resolveEffectivePatch(mode);
  },

  getPatch(mode = activeStageMode) {
    return resolveEffectivePatch(mode);
  },

  isModeCustom(mode = activeStageMode) {
    const m = normalizeVfxStageMode(mode);
    return Boolean(patchStore.overrides?.[m]);
  },

  getMasterPower() {
    return Boolean(patchStore.masterPower);
  },

  setMasterPower(on) {
    const nextPower = Boolean(on);
    if (Boolean(patchStore.masterPower) === nextPower) return nextPower;
    patchStore = {
      ...patchStore,
      masterPower: nextPower,
    };
    if (!nextPower) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return nextPower;
  },

  getVelvetGuard() {
    return Boolean(patchStore.velvetGuard);
  },

  setVelvetGuard(on) {
    const next = Boolean(on);
    if (Boolean(patchStore.velvetGuard) === next) return next;
    patchStore = {
      ...patchStore,
      velvetGuard: next,
    };
    saveStoredPatchStore(patchStore);
    emitConfig();
    return next;
  },

  getVelvetAmount() {
    return clamp(patchStore.velvetAmount, 0.15, 1, 0.7);
  },

  setVelvetAmount(val) {
    const next = clamp(val, 0.15, 1, 0.7);
    if (Math.abs((patchStore.velvetAmount ?? 0.7) - next) < 0.001) return next;
    patchStore = {
      ...patchStore,
      velvetAmount: next,
    };
    saveStoredPatchStore(patchStore);
    emitConfig();
    return next;
  },

  setModeCustom(mode, isCustom) {
    const m = normalizeVfxStageMode(mode);
    const wantCustom = Boolean(isCustom);
    const curOverrides = { ...(patchStore.overrides || {}) };
    if (wantCustom) {
      if (!curOverrides[m]) {
        curOverrides[m] = sanitizeVfxPatch(patchStore.global);
      }
    } else {
      delete curOverrides[m];
    }
    patchStore = {
      ...patchStore,
      global: patchStore.global,
      overrides: curOverrides,
    };
    const effective = resolveEffectivePatch(activeStageMode);
    if (!effective.enabled || !effective.themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return resolveEffectivePatch(m);
  },

  setMasterEnabled(enabled, mode = activeStageMode) {
    const m = normalizeVfxStageMode(mode);
    const isCust = Boolean(patchStore.overrides?.[m]);
    const nextPatch = { ...resolveEffectivePatch(m), enabled: Boolean(enabled) };
    patchStore = isCust
      ? {
          ...patchStore,
          global: patchStore.global,
          overrides: { ...(patchStore.overrides || {}), [m]: nextPatch },
        }
      : {
          ...patchStore,
          global: nextPatch,
          overrides: patchStore.overrides || {},
        };
    if (!resolveEffectivePatch(activeStageMode).themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return nextPatch;
  },

  setThemeRotation(partial, mode = activeStageMode) {
    const m = normalizeVfxStageMode(mode);
    const base = resolveEffectivePatch(m);
    const nextPatch = sanitizeVfxPatch({
      ...base,
      themeRotation: {
        ...(base.themeRotation || DEFAULT_VFX_PATCH.themeRotation),
        ...(partial || {}),
      },
    });
    const isCust = Boolean(patchStore.overrides?.[m]);
    patchStore = isCust
      ? {
          ...patchStore,
          global: patchStore.global,
          overrides: { ...(patchStore.overrides || {}), [m]: nextPatch },
        }
      : {
          ...patchStore,
          global: nextPatch,
          overrides: patchStore.overrides || {},
        };
    if (!nextPatch.themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    if (!resolveEffectivePatch(activeStageMode).themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return nextPatch;
  },

  updateTarget(targetId, partial, mode = activeStageMode) {
    const m = normalizeVfxStageMode(mode);
    const base = resolveEffectivePatch(m);
    const cur = base.targets?.[targetId];
    if (!cur) return base;
    const nextPatch = sanitizeVfxPatch({
      ...base,
      targets: {
        ...base.targets,
        [targetId]: { ...cur, ...(partial || {}) },
      },
    });
    const isCust = Boolean(patchStore.overrides?.[m]);
    patchStore = isCust
      ? {
          ...patchStore,
          global: patchStore.global,
          overrides: { ...(patchStore.overrides || {}), [m]: nextPatch },
        }
      : {
          ...patchStore,
          global: nextPatch,
          overrides: patchStore.overrides || {},
        };
    if (!resolveEffectivePatch(activeStageMode).themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return nextPatch;
  },

  applyQuickPreset(presetId, mode = activeStageMode) {
    const preset = VFX_QUICK_PRESETS.find((p) => p.id === presetId);
    if (!preset) return resolveEffectivePatch(mode);
    const m = normalizeVfxStageMode(mode);
    const curSpeed = resolveEffectivePatch(m).themeRotation?.speed ?? 0.35;
    const nextPatch = sanitizeVfxPatch({
      ...preset.patch,
      themeRotation: {
        ...preset.patch.themeRotation,
        speed: curSpeed,
      },
    });
    const isCust = Boolean(patchStore.overrides?.[m]);
    patchStore = isCust
      ? {
          ...patchStore,
          global: patchStore.global,
          overrides: { ...(patchStore.overrides || {}), [m]: nextPatch },
        }
      : {
          ...patchStore,
          global: nextPatch,
          overrides: patchStore.overrides || {},
        };
    if (!nextPatch.themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    if (!resolveEffectivePatch(activeStageMode).themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return nextPatch;
  },

  resetPatch(mode = activeStageMode) {
    const m = normalizeVfxStageMode(mode);
    const nextPatch = buildDefaultPatchForMode(m);
    const isCust = Boolean(patchStore.overrides?.[m]);
    patchStore = isCust
      ? {
          ...patchStore,
          global: patchStore.global,
          overrides: { ...(patchStore.overrides || {}), [m]: nextPatch },
        }
      : {
          ...patchStore,
          global: nextPatch,
          overrides: patchStore.overrides || {},
        };
    if (!resolveEffectivePatch(activeStageMode).themeRotation?.enabled) {
      restoreStaticAccentTheme();
    }
    saveStoredPatchStore(patchStore);
    emitConfig();
    syncVisualFxLoop();
    return nextPatch;
  },

  getConveyorMultiplier() {
    return conveyorMultiplier;
  },

  setGallerySuspended(suspended) {
    const next = Boolean(suspended);
    if (gallerySuspended === next) return;
    gallerySuspended = next;
    auraCacheAt = 0;
    vfxRuleCache = Object.create(null);
    syncVisualFxLoop();
  },
};

// =========================================================================
// 60FPS ZERO-RE-RENDER & ZERO-INHERITANCE 6-SLOT CSS DRIVER
// =========================================================================
let vfxRafId = 0;
let gallerySuspended = false;
let rumbleEnergy = 0;
let rumbleAngle = 0;
let motionSignalEnv = 0;
let wavePulseEnv = 0;
let auraLayerCache = null;
let lastAuraOpacity = "";
let lastAuraSpreadScale = "";
let auraCacheAt = 0;
let bpAuraElCache = null;
let bpAuraCacheAt = 0;
let lastBpAuraOpacity = "";
let lastBpAuraScale = "";
let lastDomPushAt = 0;
let lastEnvStepAt = 0;
let domPushCount = 0;
let heavyGridCache = false;
let heavyGridCheckAt = 0;
let galleryDomDirty = false;

// Dynamic OKLab Accent Theme Rotation state
let themeRotPhase = null;
let lastThemeRotPushAt = 0;
let lastDesktopChromeAt = 0;
let desktopTintSupported = true;
let desktopTintInFlight = false;
let pendingDesktopTint = null;
let desktopTintSent = false;
let themeRotDirty = false;
let liveThemeRgb = null;
let rotationPaletteCache = null;

function flushDesktopChromeTint() {
  if (desktopTintInFlight || !pendingDesktopTint || !desktopTintSupported || typeof fetch !== "function") return;
  desktopTintInFlight = true;
  const payload = pendingDesktopTint;
  pendingDesktopTint = null;
  fetch("/api/desktop-chrome-tint", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && d.desktop === false) {
        desktopTintSupported = false;
        pendingDesktopTint = null;
      }
    })
    .catch(() => {})
    .finally(() => {
      desktopTintInFlight = false;
      if (pendingDesktopTint && desktopTintSupported) {
        flushDesktopChromeTint();
      }
    });
}

function pushDesktopChromeTint(stage, accentId, rgbArr) {
  if (!desktopTintSupported || typeof fetch !== "function") return;
  pendingDesktopTint = { stage, accent: accentId, rgb: rgbArr };
  flushDesktopChromeTint();
}

function parseHexOrRgb(str) {
  const s = String(str || "").trim();
  if (s.startsWith("#")) {
    const hex = s.length === 4
      ? `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`
      : s;
    const n = parseInt(hex.slice(1), 16);
    if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const parts = s.split(",").map((x) => parseFloat(x.trim()));
  if (parts.length >= 3 && parts.every(Number.isFinite)) {
    return [parts[0], parts[1], parts[2]];
  }
  return [168, 85, 247];
}

function srgbToOklab(rgb) {
  const toLin = (c) => {
    const v = Math.max(0, Math.min(1, c / 255));
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = toLin(rgb[0]);
  const g = toLin(rgb[1]);
  const b = toLin(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToSrgb(lab) {
  const l_ = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
  const m_ = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
  const s_ = lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2];
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const linR = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const linB = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const toCh = (x) => {
    const c = Math.max(0, Math.min(1, x));
    const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(255, srgb * 255)));
  };
  return [toCh(linR), toCh(linG), toCh(linB)];
}

function getRotationPalette() {
  if (!rotationPaletteCache) {
    rotationPaletteCache = Object.values(ACCENT_SLOTS).map((slot) => ({
      id: slot.id,
      accentLab: srgbToOklab(parseHexOrRgb(slot.rgb || slot.accent)),
      brightLab: srgbToOklab(parseHexOrRgb(slot.accentBright)),
    }));
  }
  return rotationPaletteCache;
}

function restoreStaticAccentTheme() {
  themeRotPhase = null;
  lastThemeRotPushAt = 0;
  lastDesktopChromeAt = 0;
  liveThemeRgb = null;
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.removeAttribute("data-vfx-theme-rot");
  if (!themeRotDirty && !desktopTintSent) return;
  themeRotDirty = false;
  const stage = root.getAttribute("data-stage") || "dark";
  const baseId = root.getAttribute("data-accent") || "cyber_violet";
  const slot = ACCENT_SLOTS[baseId] || ACCENT_SLOTS.cyber_violet;
  if (slot) {
    root.style.setProperty("--hm-accent", slot.accent);
    root.style.setProperty("--hm-accent-bright", slot.accentBright);
    root.style.setProperty("--hm-accent-glow", slot.accentGlow);
    root.style.setProperty("--hm-accent-soft-bg", slot.accentSoftBg);
    root.style.setProperty("--hm-accent-border", slot.accentBorder);
    root.style.setProperty("--hm-accent-rgb", slot.rgb);
  }
  if (desktopTintSent) {
    desktopTintSent = false;
    pushDesktopChromeTint(stage, baseId, null);
  }
}

function stepThemeRotation(nowTs, envDt, rotCfg) {
  if (!rotCfg?.enabled || typeof document === "undefined") {
    if (themeRotDirty || desktopTintSent || themeRotPhase !== null) restoreStaticAccentTheme();
    return null;
  }
  const palette = getRotationPalette();
  if (palette.length < 2) return null;

  const root = document.documentElement;
  if (themeRotPhase === null) {
    const curId = root.getAttribute("data-accent") || "cyber_violet";
    const idx = palette.findIndex((entry) => entry.id === curId);
    themeRotPhase = idx >= 0 ? idx : 0;
    lastThemeRotPushAt = 0;
  }

  const secsPerSlot = getRotationSecsPerTheme(rotCfg.speed);
  themeRotPhase = (themeRotPhase + Math.max(0.001, envDt / 1000) / secsPerSlot) % palette.length;

  // Pace :root CSS variable updates (~3 Hz, relaxed on heavy grids) so color drift stays silky with minimal style recalc
  const rotInterval = heavyGridCache ? 380 : 300;
  if (lastThemeRotPushAt === 0 || nowTs - lastThemeRotPushAt >= rotInterval) {
    lastThemeRotPushAt = nowTs;
    const len = palette.length;
    const i0 = Math.floor(themeRotPhase) % len;
    const i1 = (i0 + 1) % len;
    const frac = themeRotPhase - Math.floor(themeRotPhase);
    const a = palette[i0];
    const b = palette[i1];
    const mainRgb = oklabToSrgb([
      a.accentLab[0] + (b.accentLab[0] - a.accentLab[0]) * frac,
      a.accentLab[1] + (b.accentLab[1] - a.accentLab[1]) * frac,
      a.accentLab[2] + (b.accentLab[2] - a.accentLab[2]) * frac,
    ]);
    const brightRgb = oklabToSrgb([
      a.brightLab[0] + (b.brightLab[0] - a.brightLab[0]) * frac,
      a.brightLab[1] + (b.brightLab[1] - a.brightLab[1]) * frac,
      a.brightLab[2] + (b.brightLab[2] - a.brightLab[2]) * frac,
    ]);
    const rgbStr = `${mainRgb[0]}, ${mainRgb[1]}, ${mainRgb[2]}`;
    liveThemeRgb = rgbStr;
    themeRotDirty = true;
    if (!root.hasAttribute("data-vfx-theme-rot")) {
      root.setAttribute("data-vfx-theme-rot", "1");
    }
    root.style.setProperty("--hm-accent", `rgb(${rgbStr})`);
    root.style.setProperty("--hm-accent-bright", `rgb(${brightRgb[0]}, ${brightRgb[1]}, ${brightRgb[2]})`);
    root.style.setProperty("--hm-accent-glow", `rgba(${rgbStr}, 0.38)`);
    root.style.setProperty("--hm-accent-soft-bg", `rgba(${rgbStr}, 0.14)`);
    root.style.setProperty("--hm-accent-border", `rgba(${rgbStr}, 0.45)`);
    root.style.setProperty("--hm-accent-rgb", rgbStr);

    if (desktopTintSupported && (lastDesktopChromeAt === 0 || nowTs - lastDesktopChromeAt >= 480)) {
      lastDesktopChromeAt = nowTs;
      desktopTintSent = true;
      pushDesktopChromeTint(
        root.getAttribute("data-stage") || "dark",
        root.getAttribute("data-accent") || "cyber_violet",
        mainRgb
      );
    }
  }
  return liveThemeRgb;
}
const attrCache = Object.create(null);
const slotEnv = {
  cardRim: 0,
  cardMotion: 0,
  buttons: 0,
  typography: 0,
  backdrop: 0,
  chrome: 0,
  waveform: 0,
  monitorAura: 0,
};
let vfxSheet = null;
let vfxRules = null;
let vfxRuleCache = Object.create(null);

const VFX_LIVE_CSS = `
  html[data-vfx-rim="1"] .cb-tile-fx::after,
  html[data-vfx-rim="1"] .hm-music-card::after { transform: scaleY(0); opacity: 0; }
  html[data-vfx-rim="1"][data-vfx-rim-split="1"] .cb-tile-fx::before,
  html[data-vfx-rim="1"][data-vfx-rim-split="1"] .hm-music-card::before { transform: scaleY(0); opacity: 0; }
  html[data-vfx-motion="1"] .cb-tile-fx,
  html[data-vfx-motion="1"] .hm-music-card { translate: 0px 0px; scale: 1; rotate: 0deg; }
  html[data-vfx-motion-combo="1"]:not([data-vfx-rim-split="1"]) .cb-tile-fx::before,
  html[data-vfx-motion-combo="1"]:not([data-vfx-rim-split="1"]) .hm-music-card::before { opacity: 0; }
  html:root[data-vfx-btn="1"][data-vfx-active="1"] :is(.hm-btn, .hm-icon-btn, .hm-search-chip, .hm-wm-btn, .hm-wm-tab, .hm-wm-color-btn, .hm-wm-icon-btn, .hm-mode-pill, .hm-mode-play-btn, .hm-music-play-btn, .hm-mini-audio-play-cta, .hm-mini-audio-ico-btn, .hm-drawer-seg-btn, .hm-drawer-tab, .hm-drawer-preset-pill, .hm-drawer-power-btn, .hm-drawer-add-root-btn, .hm-drawer-toggle, .hm-vfx-scope-btn, .hm-vfx-feel-btn, .hm-bp-play-cta, .hm-bp-head-btn, .hm-bp-close-btn, .hm-bp-kick-chip, .hm-bp-mon-tab, .hm-bp-pill-btn, .hm-bp-ico-btn, .hm-bp-time-toggle, .hm-ts-btn-primary, .hm-ts-btn-ghost, .hm-ts-action-chip, .hm-ts-adv-toggle, .hm-ts-keep-date-toggle, .hm-ts-mini-btn, .hm-ts-play-btn, .hm-ts-suno-fetch-btn, .hm-ts-suno-mode-pill, .hm-ts-icon-btn, .hm-dsp-tab, .hm-dsp-seg-btn, .hm-dsp-preset-btn, .hm-dsp-toggle-btn, .hm-dsp-center-btn, .hm-dsp-step-btn, .hm-dsp-head-btn, .hm-pq-tab, .hm-pq-mini-btn, .hm-pq-primary-btn, .hm-pq-ed-title-btn, .hm-flt-chip, .hm-flt-pill, .hm-flt-preset-pill, .hm-btn-discard, .hm-cap-zone-pill, .hm-ft-branch-btn, .hm-ft-fav-toggle, .hm-root-apply-btn, .hm-root-browse-btn, .hm-update-btn, .hm-welcome-btn-primary, .hm-welcome-btn-secondary, .hm-welcome-btn-ghost, .lb-hud-btn, .lb-nav-arrow) { box-shadow: none; scale: 1; }
  html[data-vfx-typo="1"][data-vfx-typo-scope="headers"] :is(.hm-brand-title, .hm-brand-sub, .hm-mode-pill, .hm-drawer-title, .hm-drawer-sec-head span, .hm-vfx-patch-title, .hm-sb-title, .hm-bp-title, .hm-bp-brand, .hm-ts-nav-pos, .hm-ts-suno-section-title, .hm-ts-section-title, .hm-wm-title, .hm-dsp-zone-title, .hm-pq-wing-head, .hm-filter-title, .hm-ft-head-title, .hm-sc-card-title, .lb-hud-filename) { text-shadow: none; color: inherit; transition-property: opacity, background-color; }
  html[data-vfx-typo="1"][data-vfx-typo-scope="tracks"] :is(.hm-sb-row .hm-sb-name, .hm-sb-quick-row span, .hm-sb-root-label, .hm-sb-count, .hm-music-title, .hm-music-artist, .hm-music-dur, .cb-tile-name, .cb-tile-sub, .hm-mini-audio-title, .hm-bp-track-title, .hm-bp-q-title, .hm-ts-field label, .hm-wm-tab, .hm-dsp-tab, .hm-pq-tab, .hm-pq-ed-title, .hm-drawer-tab, .hm-flt-chip, .hm-flt-pill) { text-shadow: none; color: inherit; transition-property: opacity, background-color; }
  html[data-vfx-typo="1"][data-vfx-typo-scope="all"] :is(.hm-brand-title, .hm-brand-sub, .hm-mode-pill, .hm-drawer-title, .hm-drawer-sec-head span, .hm-vfx-patch-title, .hm-sb-title, .hm-sb-row .hm-sb-name, .hm-sb-quick-row span, .hm-sb-root-label, .hm-music-title, .hm-music-artist, .hm-music-dur, .cb-tile-name, .hm-mini-audio-title, .hm-bp-title, .hm-bp-brand, .hm-bp-track-title, .hm-bp-q-title, .hm-ts-nav-pos, .hm-ts-suno-section-title, .hm-ts-section-title, .hm-ts-field label, .hm-wm-title, .hm-wm-tab, .hm-dsp-zone-title, .hm-dsp-tab, .hm-pq-wing-head, .hm-pq-tab, .hm-pq-ed-title, .hm-filter-title, .hm-ft-head-title, .hm-drawer-tab, .hm-flt-chip, .hm-flt-pill, .hm-sc-card-title, .lb-hud-filename) { text-shadow: none; color: inherit; transition-property: opacity, background-color; }
  html[data-vfx-backdrop="1"] .hm-folder-sidebar > .hm-vfx-drawer-bg { opacity: 0; transform: scale(1); }
  html[data-vfx-backdrop="1"] .hm-drawer > .hm-vfx-drawer-bg { opacity: 0; transform: scale(1); }
  html[data-vfx-backdrop="1"] :is(.hm-sb-row.active, .hm-sb-quick-row.active, .hm-sb-root-head.active) { box-shadow: none; }
  html[data-vfx-chrome="1"] .hm-topbar::before { opacity: 0; transform: scale(1); }
  html[data-vfx-chrome="1"] .hm-mini-audio-bar.is-docked::before { opacity: 0; transform: scale(1); }
  html[data-vfx-chrome="1"] .hm-topbar::after { opacity: 0; transform: scale(1); }
  html[data-vfx-chrome="1"] .hm-mini-audio-bar.is-docked::after { opacity: 0; transform: scale(1); }
  html[data-vfx-wave="1"] .hm-music-wave-svg:not(.is-current) .hm-music-wave-vfx-a { opacity: 0; transform: scaleY(1); clip-path: inset(0 0 0 0); }
  html[data-vfx-wave="1"][data-vfx-wave-var="wave_edge_in"] .hm-music-wave-svg:not(.is-current) .hm-music-wave-vfx-b { opacity: 0; transform: scaleY(1); clip-path: inset(0 0 0 0); }
  html[data-vfx-active="1"] .hm-bp-monitor-aura { opacity: 0; transform: scale(1); }
`;

function ensureVfxRules() {
  if (vfxRules || typeof document === "undefined") return vfxRules;
  try {
    if (typeof CSSStyleSheet !== "undefined" && Array.isArray(document.adoptedStyleSheets)) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(VFX_LIVE_CSS);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      vfxSheet = sheet;
    }
  } catch {
    vfxSheet = null;
  }
  if (!vfxSheet) {
    const existing = document.getElementById("hm-vfx-live-sheet");
    const styleEl = existing || document.createElement("style");
    styleEl.id = "hm-vfx-live-sheet";
    styleEl.textContent = VFX_LIVE_CSS;
    if (!existing) document.head.appendChild(styleEl);
    vfxSheet = styleEl.sheet;
  }
  if (vfxSheet?.cssRules?.length >= 18) {
    const r = vfxSheet.cssRules;
    vfxRules = {
      rimRule: r[0],
      rimSplitRule: r[1],
      motionRule: r[2],
      motionComboRule: r[3],
      btnRule: r[4],
      typoHeadersRule: r[5],
      typoTracksRule: r[6],
      typoAllRule: r[7],
      backdropSidebarRule: r[8],
      backdropDrawerRule: r[9],
      backdropRowRule: r[10],
      chromeTopRule: r[11],
      chromeBotRule: r[12],
      chromeTopAfterRule: r[13],
      chromeBotAfterRule: r[14],
      waveRule: r[15],
      waveSplitRule: r[16],
      monitorAuraRule: r[17],
    };
  }
  return vfxRules;
}

function setRuleProp(cacheKey, rule, prop, val) {
  if (!rule || vfxRuleCache[cacheKey] === val) return;
  vfxRuleCache[cacheKey] = val;
  rule.style[prop] = val;
}

function setAttrVal(root, name, val) {
  const next = val ? String(val) : "";
  if (attrCache[name] === next) return;
  attrCache[name] = next;
  if (next) root.setAttribute(name, next);
  else root.removeAttribute(name);
}

function setAttrFlag(root, name, active) {
  setAttrVal(root, name, active ? "1" : "");
}

function getAuraLayer(nowTs) {
  if (typeof document === "undefined") return null;
  if (!auraLayerCache || !auraLayerCache.isConnected || nowTs - auraCacheAt > 240) {
    auraCacheAt = nowTs;
    const preferred =
      document.querySelector(".cb-screensaver-overlay > .hm-vfx-aura-layer") ||
      document.querySelector(".hm-vfx-aura-layer");
    if (preferred !== auraLayerCache) {
      if (auraLayerCache && auraLayerCache.isConnected) {
        auraLayerCache.style.removeProperty("opacity");
        auraLayerCache.style.removeProperty("transform");
      }
      auraLayerCache = preferred;
      lastAuraOpacity = "";
      lastAuraSpreadScale = "";
    }
  }
  return auraLayerCache;
}

function getBpAuraLayer(nowTs) {
  if (typeof document === "undefined") return null;
  const stale = bpAuraElCache && !bpAuraElCache.isConnected;
  if (stale || nowTs - bpAuraCacheAt > 450) {
    bpAuraCacheAt = nowTs;
    const next = document.querySelector(".hm-bp-monitor-aura");
    if (next !== bpAuraElCache) {
      bpAuraElCache = next || null;
      lastBpAuraOpacity = "";
      lastBpAuraScale = "";
    }
  }
  return bpAuraElCache;
}

function clearBackgroundStageDom(includePaintSlots = false) {
  rumbleEnergy = 0;
  motionSignalEnv = 0;
  wavePulseEnv = 0;
  clearBackdropCanvases();
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const attr of [
    "data-vfx-rim",
    "data-vfx-rim-var",
    "data-vfx-rim-split",
    "data-vfx-glow",
    "data-vfx-motion",
    "data-vfx-motion-combo",
    "data-vfx-backdrop",
    "data-vfx-backdrop-var",
    "data-vfx-backdrop-bloom",
    "data-vfx-aura",
    "data-vfx-chrome",
    "data-vfx-chrome-var",
    "data-vfx-wave",
    "data-vfx-wave-var",
  ]) {
    setAttrFlag(root, attr, false);
  }
  if (includePaintSlots) {
    for (const attr of ["data-vfx-btn", "data-vfx-typo", "data-vfx-typo-scope"]) {
      setAttrFlag(root, attr, false);
    }
  }
  if (auraLayerCache && auraLayerCache.isConnected) {
    auraLayerCache.style.removeProperty("opacity");
    auraLayerCache.style.removeProperty("transform");
  }
  lastAuraOpacity = "";
  lastAuraSpreadScale = "";
  if (vfxRules) {
    vfxRules.rimRule.style.transform = "scaleY(0)";
    vfxRules.rimRule.style.opacity = "0";
    vfxRules.rimSplitRule.style.transform = "scaleY(0)";
    vfxRules.rimSplitRule.style.opacity = "0";
    vfxRules.motionRule.style.translate = "0px 0px";
    vfxRules.motionRule.style.scale = "1";
    vfxRules.motionRule.style.rotate = "0deg";
    vfxRules.motionComboRule.style.opacity = "0";
    vfxRules.backdropSidebarRule.style.opacity = "0";
    vfxRules.backdropSidebarRule.style.transform = "scale(1)";
    vfxRules.backdropDrawerRule.style.opacity = "0";
    vfxRules.backdropDrawerRule.style.transform = "scale(1)";
    vfxRules.backdropRowRule.style.boxShadow = "none";
    vfxRules.chromeTopRule.style.opacity = "0";
    vfxRules.chromeTopRule.style.transform = "scale(1)";
    vfxRules.chromeBotRule.style.opacity = "0";
    vfxRules.chromeBotRule.style.transform = "scale(1)";
    vfxRules.chromeTopAfterRule.style.opacity = "0";
    vfxRules.chromeTopAfterRule.style.transform = "scale(1)";
    vfxRules.chromeBotAfterRule.style.opacity = "0";
    vfxRules.chromeBotAfterRule.style.transform = "scale(1)";
    vfxRules.waveRule.style.opacity = "0";
    vfxRules.waveRule.style.transform = "scaleY(1)";
    vfxRules.waveRule.style.clipPath = "inset(0 0 0 0)";
    vfxRules.waveSplitRule.style.opacity = "0";
    vfxRules.waveSplitRule.style.transform = "scaleY(1)";
    vfxRules.waveSplitRule.style.clipPath = "inset(0 0 0 0)";
    if (includePaintSlots) {
      vfxRules.btnRule.style.boxShadow = "none";
      vfxRules.btnRule.style.borderColor = "";
      vfxRules.btnRule.style.scale = "1";
      for (const r of [vfxRules.typoHeadersRule, vfxRules.typoTracksRule, vfxRules.typoAllRule]) {
        r.style.textShadow = "none";
        r.style.color = "";
      }
    }
  }
  vfxRuleCache = Object.create(null);
}

function clearVisualFxDom() {
  conveyorMultiplier = 1.0;
  lastDomPushAt = 0;
  lastEnvStepAt = 0;
  domPushCount = 0;
  heavyGridCheckAt = 0;
  heavyGridCache = false;
  galleryDomDirty = false;
  restoreStaticAccentTheme();
  for (const k of Object.keys(slotEnv)) slotEnv[k] = 0;
  clearBackgroundStageDom(true);
  if (bpAuraElCache && bpAuraElCache.isConnected) {
    bpAuraElCache.style.opacity = "0";
    bpAuraElCache.style.transform = "scale(1)";
  }
  lastBpAuraOpacity = "";
  lastBpAuraScale = "";
  bpAuraElCache = null;
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  setAttrFlag(root, "data-vfx-active", false);
  auraLayerCache = null;
  if (vfxRules) {
    vfxRules.monitorAuraRule.style.opacity = "0";
    vfxRules.monitorAuraRule.style.transform = "scale(1)";
  }
}

function shapeSlotEnvelope(key, rawVal, velvetOn, dtFactor, intensity = 1, velvetAmt = 0.7) {
  // Keep a continuous living resting floor while audio plays so quiet gaps never cut glow to dead zero
  const clamped = Math.max(0, Math.min(1, rawVal));
  const intFactor = Math.max(0, Math.min(1.5, intensity));
  const v = clamp(velvetAmt, 0.15, 1, 0.7);
  const restingFloor = intFactor * (velvetOn ? 0.14 + v * 0.2 : 0.12);
  const target = Math.max(restingFloor, clamped);
  const prev = slotEnv[key] || 0;
  const attack = velvetOn ? Math.min(1, (0.62 - v * 0.44) * dtFactor) : Math.min(1, 0.78 * dtFactor);
  const decay = velvetOn ? Math.min(1, (0.16 - v * 0.115) * dtFactor) : Math.min(1, 0.22 * dtFactor);
  const rate = target >= prev ? attack : decay;
  const next = prev + (target - prev) * rate;
  slotEnv[key] = next < 0.004 ? 0 : next;
  return slotEnv[key];
}

function stepVisualFxFrame(nowTs) {
  vfxRafId = requestAnimationFrame(stepVisualFxFrame);
  const st = audioController.getState();
  const activePatch = resolveEffectivePatch(activeStageMode);
  const t = activePatch.targets;
  const rotCfg = activePatch.themeRotation;
  if (!patchStore.masterPower || !activePatch.enabled || !st?.isPlaying) {
    stopVisualFxDriver();
    return;
  }

  // Always sample audio & Kick transients at full frame rate so hits are never missed
  const p = rhythmBrain.step(nowTs);
  if (!p.active || typeof document === "undefined") return;

  const velvetOn = Boolean(patchStore.velvetGuard);
  const velvetAmt = clamp(patchStore.velvetAmount, 0.15, 1, 0.7);
  const envDt = lastEnvStepAt > 0 ? Math.min(50, Math.max(4, nowTs - lastEnvStepAt)) : 16.67;
  lastEnvStepAt = nowTs;
  const dtFactor = envDt / 16.67;
  const activeAccentRgb = stepThemeRotation(nowTs, envDt, rotCfg);

  const rawPipeVal = (cfg) => Math.max(0, Math.min(1, (p[cfg.pipe] || 0) * (cfg.intensity ?? 0.6)));

  const rimCfg = t.cardRim;
  const motionCfg = t.cardMotion;
  const btnCfg = t.buttons;
  const typoCfg = t.typography;
  const bgCfg = t.backdrop;
  const chromeCfg = t.chrome;
  const waveCfg = t.waveform;

  const modalOnly = Boolean(gallerySuspended);
  const rimOn = !modalOnly && Boolean(rimCfg?.enabled && rimCfg.intensity > 0.01);
  const motionOn = !modalOnly && Boolean(motionCfg?.enabled && motionCfg.intensity > 0.01);
  const btnOn = !modalOnly && Boolean(btnCfg?.enabled && btnCfg.intensity > 0.01);
  const typoOn = !modalOnly && Boolean(typoCfg?.enabled && typoCfg.intensity > 0.01);
  const bgOn = !modalOnly && Boolean(bgCfg?.enabled && bgCfg.intensity > 0.01);
  const chromeOn = !modalOnly && Boolean(chromeCfg?.enabled && chromeCfg.intensity > 0.01);
  const waveModeHasCards = activeStageMode === "music" || activeStageMode === "wall";
  const waveOn = !modalOnly && waveModeHasCards && Boolean(waveCfg?.enabled && waveCfg.intensity > 0.01);

  const rimVal = rimOn ? shapeSlotEnvelope("cardRim", rawPipeVal(rimCfg), velvetOn, dtFactor, rimCfg.intensity ?? 0.6, velvetAmt) : 0;
  const rawMotion = motionOn ? rawPipeVal(motionCfg) : 0;
  const motionVal = motionOn ? shapeSlotEnvelope("cardMotion", rawMotion, velvetOn, dtFactor, motionCfg.intensity ?? 0.6, velvetAmt) : 0;
  if (motionOn) {
    const mAtk = velvetOn ? Math.min(1, (0.62 - velvetAmt * 0.42) * dtFactor) : Math.min(1, 0.78 * dtFactor);
    const mDec = velvetOn ? Math.min(1, (0.16 - velvetAmt * 0.11) * dtFactor) : Math.min(1, 0.18 * dtFactor);
    const mRate = rawMotion >= motionSignalEnv ? mAtk : mDec;
    motionSignalEnv += (rawMotion - motionSignalEnv) * mRate;
    if (motionSignalEnv < 0.004) motionSignalEnv = 0;
  } else {
    motionSignalEnv = 0;
  }
  const btnVal = btnOn ? shapeSlotEnvelope("buttons", rawPipeVal(btnCfg), velvetOn, dtFactor, btnCfg.intensity ?? 0.6, velvetAmt) : 0;
  const typoVal = typoOn ? shapeSlotEnvelope("typography", rawPipeVal(typoCfg), velvetOn, dtFactor, typoCfg.intensity ?? 0.6, velvetAmt) : 0;
  const bgVal = bgOn ? shapeSlotEnvelope("backdrop", rawPipeVal(bgCfg), velvetOn, dtFactor, bgCfg.intensity ?? 0.6, velvetAmt) : 0;
  const chromeVal = chromeOn ? shapeSlotEnvelope("chrome", rawPipeVal(chromeCfg), velvetOn, dtFactor, chromeCfg.intensity ?? 0.6, velvetAmt) : 0;
  const rawWave = waveOn ? rawPipeVal(waveCfg) : 0;
  const waveVal = waveOn ? shapeSlotEnvelope("waveform", rawWave, velvetOn, dtFactor, waveCfg.intensity ?? 0.75, velvetAmt) : 0;
  if (waveOn) {
    const wv = waveCfg?.variant || "wave_center_out";
    const isFastPulse = wv === "pulse_fast";
    const wAtk = Math.min(1, (isFastPulse ? 0.85 : 0.42) * dtFactor);
    const wDec = Math.min(1, (isFastPulse ? 0.3 : 0.055) * dtFactor);
    const wRate = rawWave >= wavePulseEnv ? wAtk : wDec;
    wavePulseEnv += (rawWave - wavePulseEnv) * wRate;
    if (wavePulseEnv < 0.004) wavePulseEnv = 0;
  } else {
    wavePulseEnv = 0;
  }

  // Track spring rumble energy when a Rumble variant is selected
  const isRumbleVariant = motionOn && String(motionCfg.variant || "").startsWith("rumble_");
  if (isRumbleVariant) {
    const v = rawPipeVal(motionCfg);
    const velCap = velvetOn ? Math.min(v, 0.72) : v;
    if (p.kickTriggered && motionCfg.pipe === "kick") {
      rumbleEnergy = Math.max(rumbleEnergy, velCap);
    } else {
      const keep = 0.78 + (1 - (motionCfg.damping ?? 0.6)) * 0.14;
      rumbleEnergy = Math.max(rumbleEnergy * Math.pow(keep, dtFactor), velCap * 0.78);
    }
  } else {
    rumbleEnergy = 0;
  }

  // Cap CSS/canvas pushes to ~60 fps (16 ms), firing immediately on Kick
  if (!p.kickTriggered && lastDomPushAt > 0 && nowTs - lastDomPushAt < 16) {
    return;
  }
  lastDomPushAt = nowTs;

  const root = document.documentElement;
  const rules = modalOnly ? null : ensureVfxRules();

  setAttrFlag(root, "data-vfx-active", true);

  // Pure GPU compositor Kick-driven aura inside Big Player Monitor stage (0ms global stylesheet invalidation)
  const bpAuraEl = getBpAuraLayer(nowTs);
  if (bpAuraEl) {
    const bpRaw = Math.max(p.kick || 0, (p.energy || 0) * 0.28);
    const bpSig = shapeSlotEnvelope("monitorAura", bpRaw, false, dtFactor, 1.0, velvetAmt);
    const nextOp = Math.min(1, 0.16 + bpSig * 0.84).toFixed(2);
    const nextTx = `scale(${(0.92 + bpSig * 0.22).toFixed(3)})`;
    if (lastBpAuraOpacity !== nextOp) {
      lastBpAuraOpacity = nextOp;
      bpAuraEl.style.opacity = nextOp;
    }
    if (lastBpAuraScale !== nextTx) {
      lastBpAuraScale = nextTx;
      bpAuraEl.style.transform = nextTx;
    }
  }

  if (modalOnly) {
    if (galleryDomDirty) {
      galleryDomDirty = false;
      clearBackgroundStageDom(true);
    }
    return;
  }
  galleryDomDirty = true;

  {
    // ── 1. CARD RIM & GLOW ──────────────────────────────────────────────────
    setAttrFlag(root, "data-vfx-rim", rimOn);
    if (rimOn && rules) {
      const rimVar = rimCfg.variant || "climb_up";
      const isSplitRim = rimVar === "climb_tb" || rimVar === "climb_lr";
      const glowAmt = Math.max(0, Math.min(1, rimCfg.glow ?? 0.6));
      const glowTier = glowAmt < 0.03 ? "" : glowAmt < 0.34 ? "1" : glowAmt < 0.67 ? "2" : "3";
      setAttrVal(root, "data-vfx-rim-var", rimVar);
      setAttrFlag(root, "data-vfx-rim-split", isSplitRim);
      setAttrVal(root, "data-vfx-glow", glowTier);

      const floorAlpha = velvetOn ? 0.3 : 0.18;
      const alpha = Math.min(0.94, floorAlpha + rimVal * (0.58 + glowAmt * 0.14)).toFixed(2);
      setRuleProp("rimOpacity", rules.rimRule, "opacity", alpha);
      if (isSplitRim) {
        setRuleProp("rimSplitOpacity", rules.rimSplitRule, "opacity", alpha);
      }

      if (rimVar === "climb_lr") {
        const span = Math.min(1, (velvetOn ? 0.24 : 0.14) + rimVal * 0.76).toFixed(2);
        const tx = `scaleX(${span})`;
        setRuleProp("rimTransform", rules.rimRule, "transform", tx);
        setRuleProp("rimSplitTransform", rules.rimSplitRule, "transform", tx);
      } else if (rimVar.startsWith("climb_")) {
        const span = Math.min(1, (velvetOn ? 0.24 : 0.14) + rimVal * 0.76).toFixed(2);
        const tx = `scaleY(${span})`;
        setRuleProp("rimTransform", rules.rimRule, "transform", tx);
        if (isSplitRim) {
          setRuleProp("rimSplitTransform", rules.rimSplitRule, "transform", tx);
        }
      } else {
        setRuleProp("rimTransform", rules.rimRule, "transform", "scale(1)");
      }
    } else {
      setAttrVal(root, "data-vfx-rim-var", "");
      setAttrFlag(root, "data-vfx-rim-split", false);
      setAttrVal(root, "data-vfx-glow", "");
    }

    // ── 2. CARD KINETIC MOTION ──────────────────────────────────────────────
    setAttrFlag(root, "data-vfx-motion", motionOn);
    const motVar = motionCfg?.variant || "breathe_scale";
    const wantsCombo = motionOn && (motVar === "breathe_combo" || motVar === "sway_combo");
    setAttrFlag(root, "data-vfx-motion-combo", wantsCombo);
    if (motionOn && rules) {
      const softness = motionCfg.damping ?? 0.6;
      const ampScale = velvetOn ? 0.78 : 1.0;
      const m = motionSignalEnv;
      if (isRumbleVariant) {
        if (rumbleEnergy < 0.015) {
          setRuleProp("motTranslate", rules.motionRule, "translate", "0px 0px");
        } else {
          rumbleAngle += motVar === "rumble_cushion" ? 1.15 : 2.35;
          const baseMag =
            motVar === "rumble_heavy" ? 6.2 : motVar === "rumble_jolt" ? 4.4 : 2.6;
          const mag = rumbleEnergy * baseMag * ampScale;
          const rx =
            motVar === "rumble_cushion"
              ? `${(Math.sin(rumbleAngle) * mag * 0.35).toFixed(1)}px`
              : `${(Math.sin(rumbleAngle) * mag).toFixed(1)}px`;
          const ry = `${(Math.cos(rumbleAngle * 1.43) * mag * 0.85).toFixed(1)}px`;
          setRuleProp("motTranslate", rules.motionRule, "translate", `${rx} ${ry}`);
        }
        setRuleProp("motScale", rules.motionRule, "scale", "1");
        setRuleProp("motRotate", rules.motionRule, "rotate", "0deg");
      } else if (motVar === "breathe_float") {
        setRuleProp("motTranslate", rules.motionRule, "translate", `0px ${(-m * 4.5 * ampScale).toFixed(1)}px`);
        setRuleProp("motScale", rules.motionRule, "scale", "1");
        setRuleProp("motRotate", rules.motionRule, "rotate", "0deg");
      } else if (motVar === "breathe_diag") {
        if (m <= 0.01) {
          setRuleProp("motTranslate", rules.motionRule, "translate", "0px 0px");
          setRuleProp("motScale", rules.motionRule, "scale", "1");
        } else {
          rumbleAngle += m * 0.22 * dtFactor;
          setRuleProp(
            "motTranslate",
            rules.motionRule,
            "translate",
            `${(Math.sin(rumbleAngle) * m * 2.2 * ampScale).toFixed(1)}px ${(-m * 3.4 * ampScale).toFixed(1)}px`
          );
          setRuleProp("motScale", rules.motionRule, "scale", (1 + m * 0.028 * ampScale).toFixed(3));
        }
        setRuleProp("motRotate", rules.motionRule, "rotate", "0deg");
      } else if (motVar === "sway_tilt" || motVar === "sway_combo") {
        if (m <= 0.01) {
          setRuleProp("motTranslate", rules.motionRule, "translate", "0px 0px");
          setRuleProp("motScale", rules.motionRule, "scale", "1");
          setRuleProp("motRotate", rules.motionRule, "rotate", "0deg");
        } else {
          rumbleAngle += m * (0.14 + (1 - softness) * 0.14) * dtFactor;
          const deg = (Math.sin(rumbleAngle) * (1.2 + (1 - softness) * 1.1) * m * ampScale).toFixed(2);
          setRuleProp("motTranslate", rules.motionRule, "translate", "0px 0px");
          setRuleProp("motScale", rules.motionRule, "scale", (1 + m * 0.026 * ampScale).toFixed(3));
          setRuleProp("motRotate", rules.motionRule, "rotate", `${deg}deg`);
        }
      } else {
        setRuleProp("motTranslate", rules.motionRule, "translate", "0px 0px");
        setRuleProp("motScale", rules.motionRule, "scale", (1 + m * 0.038 * ampScale).toFixed(3));
        setRuleProp("motRotate", rules.motionRule, "rotate", "0deg");
      }
      if (wantsCombo) {
        setRuleProp("motComboOp", rules.motionComboRule, "opacity", (0.2 + motionVal * 0.65).toFixed(2));
      }
    }
  }

  // ── 3. BUTTONS & PILLS (Runs seamlessly in Stage AND active Modals) ──────
  domPushCount += 1;
  if (nowTs - heavyGridCheckAt > 1400) {
    heavyGridCheckAt = nowTs;
    heavyGridCache = document.querySelectorAll(".cb-tile, .hm-music-card, .hm-pq-row").length >= 36;
  }
  const runPaintSlots = heavyGridCache ? domPushCount % 4 === 0 : domPushCount % 3 === 0;

  setAttrFlag(root, "data-vfx-btn", btnOn);
  if (btnOn && rules && runPaintSlots) {
    const bv = btnCfg.variant || "btn_aura";
    const bloom = btnCfg.bloom ?? 0.55;
    const bq = Math.round(btnVal * 32) / 32;
    const a1 = Math.min(0.98, 0.26 + bq * (0.52 + bloom * 0.24)).toFixed(2);
    const aInner = Math.min(0.72, 0.16 + bq * (0.42 + bloom * 0.22)).toFixed(2);
    const a2 = Math.min(0.88, 0.16 + bq * (0.36 + bloom * 0.24)).toFixed(2);
    const spread = Math.round(7 + bq * (12 + bloom * 16));
    // Compact 2-layer aura: luminous inner glint + vivid outer accent halo
    const auraShadow = `inset 0 0 ${Math.round(spread * 0.78)}px rgba(255, 255, 255, ${aInner}), 0 0 ${Math.round(spread * 1.15)}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${a1})`;

    if (bv === "btn_pop" || bv === "btn_combo") {
      setRuleProp("btnScale", rules.btnRule, "scale", (1 + bq * (velvetOn ? 0.048 : 0.075)).toFixed(3));
      setRuleProp("btnBorder", rules.btnRule, "borderColor", "");
      setRuleProp(
        "btnShadow",
        rules.btnRule,
        "boxShadow",
        bv === "btn_combo"
          ? auraShadow
          : `0 0 ${spread}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${a1})`
      );
    } else if (bv === "btn_rim") {
      setRuleProp("btnScale", rules.btnRule, "scale", "1");
      setRuleProp(
        "btnBorder",
        rules.btnRule,
        "borderColor",
        `rgba(var(--hm-accent-rgb, 168, 85, 247), ${Math.min(1, 0.42 + bq * 0.58).toFixed(2)})`
      );
      setRuleProp(
        "btnShadow",
        rules.btnRule,
        "boxShadow",
        `0 0 0 1px rgba(var(--hm-accent-rgb, 168, 85, 247), ${a2}), 0 0 ${spread}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${a1})`
      );
    } else if (bv === "btn_shadow") {
      setRuleProp("btnScale", rules.btnRule, "scale", "1");
      setRuleProp("btnBorder", rules.btnRule, "borderColor", "");
      setRuleProp(
        "btnShadow",
        rules.btnRule,
        "boxShadow",
        `0 4px ${Math.round(spread * 1.45)}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${a1})`
      );
    } else {
      // btn_aura
      setRuleProp("btnScale", rules.btnRule, "scale", "1");
      setRuleProp("btnBorder", rules.btnRule, "borderColor", "");
      setRuleProp("btnShadow", rules.btnRule, "boxShadow", auraShadow);
    }
  }

  // ── 4. ATELIER TYPOGRAPHY (Unmistakable Multi-Layer Bloom & Chroma) ─────
  setAttrFlag(root, "data-vfx-typo", typoOn);
  if (typoOn && rules) {
    const tv = typoCfg.variant || "halo_all";
    const glow = typoCfg.glow ?? 0.65;
    const scope = tv.endsWith("_headers") ? "headers" : tv.endsWith("_tracks") ? "tracks" : "all";
    setAttrVal(root, "data-vfx-typo-scope", scope);
    if (!runPaintSlots) {
      // Skip shadow recalculation on heavy-grid alternate frames
    } else {
      const targetRule =
        scope === "headers"
          ? rules.typoHeadersRule
          : scope === "tracks"
          ? rules.typoTracksRule
          : rules.typoAllRule;

      const tq = Math.round(typoVal * 30) / 30;
      const aCore = Math.min(1, 0.4 + tq * (0.58 + glow * 0.34)).toFixed(2);
      const aMid = Math.min(0.98, 0.26 + tq * (0.56 + glow * 0.28)).toFixed(2);
      const rCore = Math.round(2 + tq * (4 + glow * 2));
      const rMid = Math.round(9 + tq * (11 + glow * 10));
      // Compact 2-layer glow drops the costly 48px 3rd raster pass on large grids cleanly
      const neonShadow = `0 0 ${rCore}px rgba(255, 255, 255, ${Math.min(0.9, 0.2 + tq * (0.62 + glow * 0.22)).toFixed(2)}), 0 0 ${rMid}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${aCore})`;

      if (tv.startsWith("tide_")) {
        const mixPct = Math.min(100, Math.round(34 + tq * (56 + glow * 14)));
        setRuleProp(
          `typoColor_${scope}`,
          targetRule,
          "color",
          `color-mix(in srgb, var(--hm-accent, #a855f7) ${mixPct}%, var(--stage-text, #f4f4f7))`
        );
        setRuleProp(
          `typoShadow_${scope}`,
          targetRule,
          "textShadow",
          `0 0 ${rCore}px rgba(255, 255, 255, ${Math.min(0.45, tq * 0.42).toFixed(2)}), 0 0 ${Math.round(rMid * 0.9)}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${aMid})`
        );
      } else if (tv.startsWith("combo_")) {
        const mixPct = Math.min(100, Math.round(36 + tq * (54 + glow * 14)));
        setRuleProp(
          `typoColor_${scope}`,
          targetRule,
          "color",
          `color-mix(in srgb, var(--hm-accent, #a855f7) ${mixPct}%, var(--hm-accent-bright, #e9d5ff))`
        );
        setRuleProp(`typoShadow_${scope}`, targetRule, "textShadow", neonShadow);
      } else {
        // halo_*
        setRuleProp(`typoColor_${scope}`, targetRule, "color", "");
        setRuleProp(`typoShadow_${scope}`, targetRule, "textShadow", neonShadow);
      }
    }
  } else {
    setAttrVal(root, "data-vfx-typo-scope", "");
  }

  // ── 5. DRAWERS & STAGE BACKDROP + ACTIVE ROW HALO ───────────────────────
  setAttrFlag(root, "data-vfx-backdrop", bgOn);
  const bv = bgOn ? bgCfg.variant || "bloom_both" : "";
  setAttrVal(root, "data-vfx-backdrop-var", bv);
  const isBloomMode = bgOn && bv.startsWith("bloom_");
  const isDrawersStageCanvas = bgOn && !isBloomMode;
  const wantsAuraLayer = bgOn && (isBloomMode || bv.startsWith("wave_") || bv.startsWith("crest_") || bv.startsWith("spec_"));
  setAttrFlag(root, "data-vfx-aura", wantsAuraLayer);
  setAttrFlag(root, "data-vfx-backdrop-bloom", isBloomMode);

  if (bgOn && rules) {
    const sp = bgCfg.spread ?? 0.65;
    // Active Row Halo is paired smoothly with EVERY Backdrop preset
    if (runPaintSlots) {
      const rowA = Math.min(0.85, 0.2 + bgVal * 0.56).toFixed(2);
      setRuleProp(
        "bgRowShadow",
        rules.backdropRowRule,
        "boxShadow",
        `inset 0 0 ${Math.round(10 + sp * 14)}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${rowA}), 0 0 ${Math.round(8 + bgVal * 12)}px rgba(var(--hm-accent-rgb, 168, 85, 247), ${rowA})`
      );
    }

    const auraEl = getAuraLayer(nowTs);
    if (isBloomMode) {
      clearBackdropCanvases();
      if (auraEl && auraEl.isConnected) {
        const nextOpacity = (0.16 + bgVal * 0.58).toFixed(2);
        const spreadScale = (0.88 + sp * 0.36).toFixed(2);
        if (lastAuraOpacity !== nextOpacity) {
          lastAuraOpacity = nextOpacity;
          auraEl.style.opacity = nextOpacity;
        }
        if (lastAuraSpreadScale !== spreadScale) {
          lastAuraSpreadScale = spreadScale;
          auraEl.style.transform = `scale(${spreadScale})`;
        }
      }
      const wantDrawers = bv === "bloom_both" || bv === "bloom_inward";
      const drwOp = wantDrawers ? (0.24 + bgVal * 0.66).toFixed(2) : "0";
      const drwTx = wantDrawers ? `scale(${(0.95 + sp * 0.14).toFixed(2)})` : "scale(1)";
      setRuleProp("bgSideOp", rules.backdropSidebarRule, "opacity", drwOp);
      setRuleProp("bgSideTx", rules.backdropSidebarRule, "transform", drwTx);
      setRuleProp("bgDrwOp", rules.backdropDrawerRule, "opacity", drwOp);
      setRuleProp("bgDrwTx", rules.backdropDrawerRule, "transform", drwTx);
    } else if (isDrawersStageCanvas) {
      if (auraEl && auraEl.isConnected) {
        if (lastAuraOpacity !== "1") {
          lastAuraOpacity = "1";
          auraEl.style.opacity = "1";
        }
        if (lastAuraSpreadScale !== "1") {
          lastAuraSpreadScale = "1";
          auraEl.style.transform = "scale(1)";
        }
      }
      setRuleProp("bgSideOp", rules.backdropSidebarRule, "opacity", "1");
      setRuleProp("bgSideTx", rules.backdropSidebarRule, "transform", "scale(1)");
      setRuleProp("bgDrwOp", rules.backdropDrawerRule, "opacity", "1");
      setRuleProp("bgDrwTx", rules.backdropDrawerRule, "transform", "scale(1)");
      stepBackdropCanvasFrame({
        variant: bv,
        level: bgVal,
        spread: sp,
        kickTriggered: p.kickTriggered,
        nowTs,
        dtFactor,
        accentRgb: activeAccentRgb,
        freqBins: smoothFreqBins,
      });
    }
  } else {
    clearBackdropCanvases();
  }

  // ── 6. TOP & BOTTOM BARS (Glass Tint, Fog Pump, Inverted Fog Pump) ──────
  setAttrFlag(root, "data-vfx-chrome", chromeOn);
  const cv = chromeOn ? chromeCfg.variant || "fog_both" : "";
  setAttrVal(root, "data-vfx-chrome-var", cv);
  if (chromeOn && rules) {
    const bloom = chromeCfg.bloom ?? 0.6;
    const op = Math.min(0.98, 0.24 + chromeVal * (0.56 + bloom * 0.24)).toFixed(2);
    const topOn = cv.endsWith("_top") || cv.endsWith("_both");
    const botOn = cv.endsWith("_bot") || cv.endsWith("_both");
    const isFogCenter = cv.startsWith("fog_");
    const isFogInv = cv.startsWith("ifog_");

    setRuleProp("chTopOp", rules.chromeTopRule, "opacity", topOn ? op : "0");
    setRuleProp("chBotOp", rules.chromeBotRule, "opacity", botOn ? op : "0");

    if (isFogCenter) {
      // Pure horizontal mirrored expansion from 50% center out to left & right bar edges
      const sx = Math.min(1.06, 0.14 + chromeVal * (0.58 + bloom * 0.42)).toFixed(2);
      setRuleProp("chTopTx", rules.chromeTopRule, "transform", topOn ? `scaleX(${sx})` : "scale(1)");
      setRuleProp("chBotTx", rules.chromeBotRule, "transform", botOn ? `scaleX(${sx})` : "scale(1)");
      setRuleProp("chTopAftOp", rules.chromeTopAfterRule, "opacity", "0");
      setRuleProp("chTopAftTx", rules.chromeTopAfterRule, "transform", "scale(1)");
      setRuleProp("chBotAftOp", rules.chromeBotAfterRule, "opacity", "0");
      setRuleProp("chBotAftTx", rules.chromeBotAfterRule, "transform", "scale(1)");
    } else if (isFogInv) {
      // Symmetrical split inward pump: ::before anchors left edge->center, ::after anchors right edge->center
      const reach = Math.min(1.02, 0.18 + chromeVal * (0.56 + bloom * 0.34)).toFixed(2);
      setRuleProp("chTopTx", rules.chromeTopRule, "transform", topOn ? `scaleX(${reach})` : "scale(1)");
      setRuleProp("chBotTx", rules.chromeBotRule, "transform", botOn ? `scaleX(${reach})` : "scale(1)");
      setRuleProp("chTopAftOp", rules.chromeTopAfterRule, "opacity", topOn ? op : "0");
      setRuleProp("chTopAftTx", rules.chromeTopAfterRule, "transform", topOn ? `scaleX(${reach})` : "scale(1)");
      setRuleProp("chBotAftOp", rules.chromeBotAfterRule, "opacity", botOn ? op : "0");
      setRuleProp("chBotAftTx", rules.chromeBotAfterRule, "transform", botOn ? `scaleX(${reach})` : "scale(1)");
    } else {
      setRuleProp("chTopTx", rules.chromeTopRule, "transform", "scale(1)");
      setRuleProp("chBotTx", rules.chromeBotRule, "transform", "scale(1)");
      setRuleProp("chTopAftOp", rules.chromeTopAfterRule, "opacity", "0");
      setRuleProp("chTopAftTx", rules.chromeTopAfterRule, "transform", "scale(1)");
      setRuleProp("chBotAftOp", rules.chromeBotAfterRule, "opacity", "0");
      setRuleProp("chBotAftTx", rules.chromeBotAfterRule, "transform", "scale(1)");
    }
  }

  // ── 7. WAVEFORM PUNCH (All inactive Music Vault card waveforms, zero drop-shadow) ─
  setAttrFlag(root, "data-vfx-wave", waveOn);
  const wv = waveOn ? waveCfg.variant || "wave_center_out" : "";
  setAttrVal(root, "data-vfx-wave-var", wv);
  if (waveOn && rules && (!heavyGridCache || domPushCount % 2 === 0)) {
    const punch = waveCfg.reach ?? 0.65;
    const isPulse = wv.startsWith("pulse_");
    const env = isPulse ? wavePulseEnv : waveVal;
    const wq = Math.round(env * 30) / 30;
    const span = Math.min(1, Math.max(0.06, 0.1 + wq * (0.68 + punch * 0.34)));
    const pctFill = Math.round(span * 100);
    const liftY = (1 + wq * (0.14 + punch * 0.24)).toFixed(2);
    const op = Math.min(1, (isPulse ? 0.08 : 0.28) + wq * (0.68 + punch * 0.22)).toFixed(2);

    setRuleProp("wvOp", rules.waveRule, "opacity", op);
    if (wv === "wave_lr") {
      setRuleProp("wvClip", rules.waveRule, "clipPath", `inset(0 ${100 - pctFill}% 0 0)`);
      setRuleProp("wvTx", rules.waveRule, "transform", `scaleY(${liftY})`);
    } else if (wv === "wave_rl") {
      setRuleProp("wvClip", rules.waveRule, "clipPath", `inset(0 0 0 ${100 - pctFill}%)`);
      setRuleProp("wvTx", rules.waveRule, "transform", `scaleY(${liftY})`);
    } else if (wv === "wave_center_out") {
      const sideInset = Math.max(0, Math.round(50 - pctFill * 0.5));
      setRuleProp("wvClip", rules.waveRule, "clipPath", `inset(0 ${sideInset}% 0 ${sideInset}%)`);
      setRuleProp("wvTx", rules.waveRule, "transform", `scaleY(${liftY})`);
    } else if (wv === "wave_edge_in") {
      const halfFill = Math.min(50, Math.round(pctFill * 0.5));
      setRuleProp("wvClip", rules.waveRule, "clipPath", `inset(0 ${100 - halfFill}% 0 0)`);
      setRuleProp("wvTx", rules.waveRule, "transform", `scaleY(${liftY})`);
      setRuleProp("wvSOp", rules.waveSplitRule, "opacity", op);
      setRuleProp("wvSClip", rules.waveSplitRule, "clipPath", `inset(0 0 0 ${100 - halfFill}%)`);
      setRuleProp("wvSTx", rules.waveSplitRule, "transform", `scaleY(${liftY})`);
    } else if (wv === "wave_bottom_up") {
      const syUp = Math.min(1.12, 0.14 + wq * (0.76 + punch * 0.22)).toFixed(2);
      setRuleProp("wvClip", rules.waveRule, "clipPath", "inset(0 0 0 0)");
      setRuleProp("wvTx", rules.waveRule, "transform", `scaleY(${syUp})`);
    } else {
      // pulse_slow / pulse_fast
      setRuleProp("wvClip", rules.waveRule, "clipPath", "inset(0 0 0 0)");
      setRuleProp("wvTx", rules.waveRule, "transform", `scaleY(${liftY})`);
    }
    if (wv !== "wave_edge_in") {
      setRuleProp("wvSOp", rules.waveSplitRule, "opacity", "0");
    }
  }
}

function startVisualFxDriver() {
  if (vfxRafId || typeof requestAnimationFrame === "undefined") return;
  vfxRafId = requestAnimationFrame(stepVisualFxFrame);
}

function stopVisualFxDriver() {
  if (vfxRafId && typeof cancelAnimationFrame !== "undefined") {
    cancelAnimationFrame(vfxRafId);
  }
  vfxRafId = 0;
  clearVisualFxDom();
}

function syncVisualFxLoop() {
  const st = audioController.getState();
  const activePatch = resolveEffectivePatch(activeStageMode);
  const hidden = typeof document !== "undefined" && document.hidden;
  if (!hidden && patchStore.masterPower && activePatch.enabled && st?.isPlaying) {
    startVisualFxDriver();
  } else {
    stopVisualFxDriver();
  }
}

if (typeof window !== "undefined") {
  audioController.subscribe(() => {
    syncVisualFxLoop();
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", syncVisualFxLoop);
  }
}

export function updatePctTextNode(el, pct) {
  if (!el) return;
  const s = `${pct}%`;
  const node = el.firstChild;
  if (node && node.nodeType === 3) {
    if (node.nodeValue !== s) node.nodeValue = s;
  } else if (el.textContent !== s) {
    el.textContent = s;
  }
}

export function useRhythmBrainConfig() {
  return useSyncExternalStore(
    rhythmBrain.subscribe,
    rhythmBrain.getSnapshot,
    rhythmBrain.getSnapshot
  );
}
