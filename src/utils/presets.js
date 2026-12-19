import { matchesFolderSpec } from "./folderTree";
import { isItemMutedInView } from "./folderRules";
import { itemKey } from "./lightboxFlight";
import { buildDefaultStyleParamsMap, SLIDESHOW_STYLES } from "./slideshowStyles";
import { countActiveAdvancedFilters, matchesAdvancedFilter } from "./advancedFilter";

export const DEFAULT_CONVEYOR = {
  flowMode: "snake", // snake | parallel
  sortBy: "newest",
  axis: "horizontal",
  turnStyle: "split",
  lanes: 3,
  laneFill: 100,
  tileShape: "natural",
  gap: 12,
  cornerRadius: 12,
  bend: 0,
  autoSpeed: 54,
  paused: false,
  cursorSteer: true,
  hoverBrake: true,
  edgeFade: true,
  showGuideWire: true,
  showMetadata: true,
  hoverFX: "pop_tilt",
  uncropHover: false,
};

export const DEFAULT_CLASSIC = {
  layoutStyle: "masonry", // grid | masonry
  sortBy: "newest",
  cols: 7,
  sizeFill: 100,
  tileShape: "natural",
  ratioTame: 0, // 0 = full true aspect, 100 = pulled to square
  wideSpan: false, // 2-col span for widescreen shots in Masonry
  gap: 14,
  cornerRadius: 12,
  autoSpeed: 0,
  paused: false,
  edgeFX: "fade", // fade | tilt | pop | curtain
  cursorSteer: true,
  hoverBrake: true,
  loopWrap: false,
  edgeFade: true,
  showMetadata: true,
  hoverFX: "pop_tilt",
  uncropHover: false,
};

export const DEFAULT_SLIDESHOW = {
  styleId: "table_pile",
  sortBy: "newest",
  holdSec: 5,
  shuffle: true,
  ambientHalo: true,
  haloStrength: 55,
  cornerRadius: 12,
  showTimerBar: false,
  hoverControls: true,
  paused: false,
  styleParams: buildDefaultStyleParamsMap(),
};

export function normalizeSlideshowCfg(raw = {}) {
  const defaults = buildDefaultStyleParamsMap();
  const rawParams = raw && typeof raw.styleParams === "object" && raw.styleParams ? raw.styleParams : {};
  const mergedParams = {};
  for (let i = 0; i < SLIDESHOW_STYLES.length; i++) {
    const s = SLIDESHOW_STYLES[i];
    mergedParams[s.id] = {
      ...defaults[s.id],
      ...(rawParams[s.id] && typeof rawParams[s.id] === "object" ? rawParams[s.id] : {}),
    };
  }
  return {
    ...DEFAULT_SLIDESHOW,
    ...(raw && typeof raw === "object" ? raw : {}),
    styleParams: mergedParams,
  };
}

export const DEFAULT_MUSIC = {
  cardStyle: "record_2_3", // "record_2_3" | "sleeve_1_1" | "pure_cover" | "detail_list"
  sortBy: "newest",
  showCoverArt: true,
  vinylPeek: true,
  showPlayBtn: true,
  showTitle: true,
  showArtist: true,
  showDuration: true,
  showFormatBadge: true,
  showWaveform: true,
  cols: 5,
  sizeFill: 92,
  gap: 16,
  cornerRadius: 14,
  hoverFX: "pop",
  edgeFade: true,
  doubleClickAction: "player", // "player" | "editor"
};

export function normalizeMusicCfg(raw) {
  const merged = {
    ...DEFAULT_MUSIC,
    ...(raw && typeof raw === "object" ? raw : {}),
  };
  merged.doubleClickAction = merged.doubleClickAction === "editor" ? "editor" : "player";
  return merged;
}

export const BUILTIN_PRESETS = [
  {
    id: "snake_studio",
    label: "🐍 Snake Split",
    engineMode: "conveyor",
    cfg: { ...DEFAULT_CONVEYOR, flowMode: "snake", lanes: 3, laneFill: 100, showGuideWire: true },
  },
  {
    id: "parallel_streams",
    label: "🌊 Parallel Independent",
    engineMode: "conveyor",
    cfg: {
      ...DEFAULT_CONVEYOR,
      flowMode: "parallel",
      turnStyle: "split",
      lanes: 3,
      laneFill: 100,
      autoSpeed: 48,
      showGuideWire: false,
    },
  },
  {
    id: "filmstrip",
    label: "🎬 32% Filmstrip",
    engineMode: "conveyor",
    cfg: {
      ...DEFAULT_CONVEYOR,
      flowMode: "parallel",
      lanes: 1,
      laneFill: 32,
      autoSpeed: 50,
      showGuideWire: false,
    },
  },
  {
    id: "circular_bowl",
    label: "🎡 Circular Gallery",
    engineMode: "conveyor",
    cfg: {
      ...DEFAULT_CONVEYOR,
      flowMode: "parallel",
      lanes: 1,
      laneFill: 68,
      bend: -4.2,
      autoSpeed: 48,
      showGuideWire: false,
    },
  },
  {
    id: "vertical_duo",
    label: "↕️ Vertical Cascade",
    engineMode: "conveyor",
    cfg: {
      ...DEFAULT_CONVEYOR,
      axis: "vertical",
      flowMode: "snake",
      turnStyle: "split",
      lanes: 7,
      autoSpeed: 48,
      showGuideWire: true,
    },
  },
  {
    id: "classic_explorer",
    label: "📋 Classic Explorer",
    engineMode: "classic",
    cfg: { ...DEFAULT_CLASSIC, layoutStyle: "grid", cols: 7, autoSpeed: 0, edgeFX: "fade" },
  },
  {
    id: "classic_waterfall",
    label: "🏛️ Masonry Auto-Cruise",
    engineMode: "classic",
    cfg: {
      ...DEFAULT_CLASSIC,
      layoutStyle: "masonry",
      cols: 5,
      autoSpeed: 32,
      edgeFX: "tilt",
      hoverFX: "bounce",
    },
  },
  {
    id: "slideshow_pile",
    label: "🃏 Tabletop Photo Pile",
    engineMode: "slideshow",
    cfg: normalizeSlideshowCfg({ styleId: "table_pile", holdSec: 5, shuffle: true, ambientHalo: true }),
  },
  {
    id: "slideshow_silk",
    label: "🎞️ Silk Exhibition",
    engineMode: "slideshow",
    cfg: normalizeSlideshowCfg({ styleId: "silk_crossfade", holdSec: 6, shuffle: true, ambientHalo: true }),
  },
  {
    id: "slideshow_cinema",
    label: "🎥 Cinema Pan & Zoom",
    engineMode: "slideshow",
    cfg: normalizeSlideshowCfg({ styleId: "cinema_drift", holdSec: 7, shuffle: true, ambientHalo: true }),
  },
  {
    id: "slideshow_velvet",
    label: "🖼️ Velvet Glide",
    engineMode: "slideshow",
    cfg: normalizeSlideshowCfg({ styleId: "velvet_glide", holdSec: 6, shuffle: true, ambientHalo: true }),
  },
  {
    id: "slideshow_louvre",
    label: "💎 Louvre Glass Flip",
    engineMode: "slideshow",
    cfg: normalizeSlideshowCfg({ styleId: "louvre_flip", holdSec: 6, shuffle: true, ambientHalo: true }),
  },
];

export function getBaseDefaults(mode) {
  if (mode === "classic") return DEFAULT_CLASSIC;
  if (mode === "slideshow") return DEFAULT_SLIDESHOW;
  if (mode === "music") return DEFAULT_MUSIC;
  return DEFAULT_CONVEYOR;
}

function shallowOrNestedEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (!shallowOrNestedEqual(a[k], b[k])) return false;
  }
  return true;
}

export function isPresetMatched(preset, engineMode, conveyorCfg, classicCfg, slideshowCfg, musicCfg) {
  if (!preset || preset.engineMode !== engineMode) return false;
  if (engineMode === "slideshow") {
    const cur = normalizeSlideshowCfg(slideshowCfg);
    const snap = normalizeSlideshowCfg(preset.cfg);
    return Object.keys(DEFAULT_SLIDESHOW).every((k) => shallowOrNestedEqual(cur[k], snap[k]));
  }
  if (engineMode === "music") {
    const cur = normalizeMusicCfg(musicCfg);
    const snap = normalizeMusicCfg(preset.cfg);
    return Object.keys(DEFAULT_MUSIC).every((k) => shallowOrNestedEqual(cur[k], snap[k]));
  }
  const base = getBaseDefaults(engineMode);
  const activeCfg = engineMode === "classic" ? classicCfg : conveyorCfg;
  const cur = { ...base, ...activeCfg };
  const snap = { ...base, ...preset.cfg };
  return Object.keys(base).every((k) => cur[k] === snap[k]);
}

/**
 * Parse a query string into AND-groups of OR-alternatives plus `-excluded` terms.
 * Supports:
 * - Space or comma separated AND words: `woman, beautiful, blonde, Flux`
 * - Exact quoted phrases: `"dark orchestral"`
 * - Leading `-` exclusions: `-cartoon`, `-"low quality"`
 * - `|` or standalone uppercase `OR` alternatives: `flux | sdxl`
 */
function _shuffleHash32(str, seed) {
  let h = (2166136261 ^ ((Number(seed) || 0) >>> 0)) >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

export function compileSearchQuery(query) {
  const raw = String(query || "").trim();
  if (!raw) return null;

  // Tokenize into { type: 'term'|'exclude'|'or', value: string }
  const isDigit = (ch) => Boolean(ch && ch >= "0" && ch <= "9");
  const isOrSlashAt = (idx) =>
    raw[idx] === "/" && !(idx > 0 && isDigit(raw[idx - 1]) && idx + 1 < n && isDigit(raw[idx + 1]));

  const tokens = [];
  let i = 0;
  const n = raw.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(raw[i])) i += 1;
    if (i >= n) break;

    if (raw[i] === "|" || isOrSlashAt(i)) {
      tokens.push({ type: "or" });
      i += 1;
      continue;
    }

    let neg = false;
    if (raw[i] === "-" && i + 1 < n && !/[\s,|/]/.test(raw[i + 1])) {
      neg = true;
      i += 1;
    }

    if (raw[i] === '"') {
      i += 1;
      let phrase = "";
      while (i < n && raw[i] !== '"') {
        phrase += raw[i];
        i += 1;
      }
      if (i < n && raw[i] === '"') i += 1;
      const clean = phrase.trim().toLowerCase();
      if (clean) tokens.push({ type: neg ? "exclude" : "term", value: clean });
      continue;
    }

    let word = "";
    while (i < n && !/[\s,|]/.test(raw[i]) && !isOrSlashAt(i)) {
      word += raw[i];
      i += 1;
    }
    if (!neg && word === "OR") {
      tokens.push({ type: "or" });
    } else {
      const clean = word.toLowerCase();
      if (clean) tokens.push({ type: neg ? "exclude" : "term", value: clean });
    }
  }

  const excludes = [];
  const groups = [];
  let pendingOr = false;
  for (const tok of tokens) {
    if (tok.type === "exclude") {
      excludes.push(tok.value);
      pendingOr = false;
    } else if (tok.type === "or") {
      pendingOr = groups.length > 0;
    } else if (tok.type === "term") {
      if (pendingOr && groups.length > 0) {
        groups[groups.length - 1].push(tok.value);
      } else {
        groups.push([tok.value]);
      }
      pendingOr = false;
    }
  }
  return excludes.length === 0 && groups.length === 0 ? null : { excludes, groups };
}

export function matchesCompiledSearchQuery(blob, compiled) {
  if (!compiled) return true;
  const hay = String(blob || "").toLowerCase();
  const { excludes, groups } = compiled;
  for (let e = 0; e < excludes.length; e += 1) {
    if (hay.includes(excludes[e])) return false;
  }
  for (let g = 0; g < groups.length; g += 1) {
    const alts = groups[g];
    let hit = false;
    for (let a = 0; a < alts.length; a += 1) {
      if (hay.includes(alts[a])) {
        hit = true;
        break;
      }
    }
    if (!hit) return false;
  }
  return true;
}

export function matchesSearchQuery(blob, query) {
  const compiled = compileSearchQuery(query);
  if (!compiled) return true;
  return matchesCompiledSearchQuery(blob, compiled);
}

export function filterAndSortItems(
  rawItems,
  folderFilter,
  search,
  sortBy,
  shuffleSeed,
  folderCombos = [],
  curationOpts = {}
) {
  const {
    favSet = null,
    pinSet = null,
    purgatorySet = null,
    notesMap = null,
    favoritesOnly = false,
    searchAllFolders = false,
    advancedFilter = null,
    folderRules = null,
    bypassFolderRules = false,
  } = curationOpts;

  const compiledQ = compileSearchQuery(search);
  const effectiveSpec = searchAllFolders ? "ALL" : folderFilter;
  const wantsPurgatory = effectiveSpec === "__PURGATORY__";
  const hasAdv = Boolean(advancedFilter && countActiveAdvancedFilters(advancedFilter) > 0);
  const nowSec = hasAdv ? Date.now() / 1000 : 0;

  const list = rawItems.filter((it) => {
    const key = itemKey(it);
    const isFav = Boolean(favSet && favSet.has(key));
    const isPurg = Boolean(purgatorySet && purgatorySet.has(key));
    if (wantsPurgatory) {
      if (!isPurg) return false;
    } else {
      if (isPurg) return false;
      if (
        folderRules &&
        isItemMutedInView(it, effectiveSpec, folderRules, {
          bypassFolderRules,
          searchAllFolders,
          isPurgatory: false,
        })
      ) {
        return false;
      }
      if (favoritesOnly && !isFav) return false;
      if (!matchesFolderSpec(it.subfolder, effectiveSpec, folderCombos, isFav, isPurg, it.root_id || "root_1"))
        return false;
    }
    if (hasAdv && !matchesAdvancedFilter(it, advancedFilter, { key, pinSet, notesMap }, nowSec)) {
      return false;
    }
    if (compiledQ) {
      const note = notesMap?.[key] || "";
      const blob = `${it.filename} ${it.search_blob || ""} ${it.raw_prompt || ""} ${
        it.model || ""
      } ${it.model_short || ""} ${it.seed || ""} ${note}`;
      if (!matchesCompiledSearchQuery(blob, compiledQ)) return false;
    }
    return true;
  });

  if (sortBy === "newest") list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  else if (sortBy === "oldest") list.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
  else if (sortBy === "size") list.sort((a, b) => (b.file_size_bytes || 0) - (a.file_size_bytes || 0));
  else if (sortBy === "aspect") list.sort((a, b) => (a.aspect_ratio || 1) - (b.aspect_ratio || 1));
  else if (sortBy === "name") list.sort((a, b) => (a.filename || "").localeCompare(b.filename || ""));
  else if (sortBy === "shuffle") {
    const hashMap = new Map();
    for (let i = 0; i < list.length; i += 1) {
      const it = list[i];
      hashMap.set(it, _shuffleHash32(`${it.filename || ""}#${it.subfolder || ""}`, shuffleSeed));
    }
    list.sort((a, b) => hashMap.get(a) - hashMap.get(b));
  }

  // Float pinned items cleanly to the top regardless of active sort
  if (pinSet && pinSet.size > 0 && list.length > 1) {
    const pinned = [];
    const rest = [];
    for (let i = 0; i < list.length; i++) {
      if (pinSet.has(itemKey(list[i]))) pinned.push(list[i]);
      else rest.push(list[i]);
    }
    if (pinned.length > 0) return [...pinned, ...rest];
  }
  return list;
}

export function sortAudioTracksList(tracks = [], sortBy = "newest", pinSet = null) {
  const list = [...tracks];
  if (sortBy === "oldest") {
    list.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
  } else if (sortBy === "az" || sortBy === "name") {
    list.sort((a, b) => (a.title || a.filename || "").localeCompare(b.title || b.filename || ""));
  } else if (sortBy === "za") {
    list.sort((a, b) => (b.title || b.filename || "").localeCompare(a.title || a.filename || ""));
  } else if (sortBy === "duration") {
    list.sort((a, b) => (b.duration_sec || 0) - (a.duration_sec || 0));
  } else if (sortBy === "size") {
    list.sort((a, b) => (b.file_size_bytes || 0) - (a.file_size_bytes || 0));
  } else {
    list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  }

  if (pinSet && pinSet.size > 0 && list.length > 1) {
    const pinned = [];
    const rest = [];
    for (let i = 0; i < list.length; i++) {
      if (pinSet.has(itemKey(list[i]))) pinned.push(list[i]);
      else rest.push(list[i]);
    }
    if (pinned.length > 0) return [...pinned, ...rest];
  }
  return list;
}

export function filterAndSortAudioTracks(tracks = [], opts = {}) {
  const {
    folderFilter = "ALL",
    folderCombos = [],
    formatFilter = "ALL",
    searchQuery = "",
    searchFavOnly = false,
    searchAllFolders = false,
    sortBy = "newest",
    favSet = null,
    pinSet = null,
    purgatorySet = null,
    notesMap = null,
    isPurgatoryView = false,
    advancedFilter = null,
    folderRules = null,
    bypassFolderRules = false,
  } = opts;
  const compiledQ = compileSearchQuery(searchQuery);
  const hasAdv = Boolean(!isPurgatoryView && advancedFilter && countActiveAdvancedFilters(advancedFilter) > 0);
  const nowSec = hasAdv ? Date.now() / 1000 : 0;
  const filtered = tracks.filter((t) => {
    if (!t) return false;
    const k = itemKey(t);
    const isPurg = Boolean(purgatorySet && purgatorySet.has(k));
    const isFav = Boolean(favSet && favSet.has(k));
    if (isPurgatoryView) {
      if (!isPurg) return false;
    } else {
      if (isPurg) return false;
      if (
        folderRules &&
        isItemMutedInView(t, searchAllFolders ? "ALL" : folderFilter, folderRules, {
          bypassFolderRules,
          searchAllFolders,
          isPurgatory: false,
        })
      ) {
        return false;
      }
      if (searchFavOnly && !isFav) return false;
      if (!searchAllFolders && folderFilter && folderFilter !== "ALL") {
        if (!matchesFolderSpec(t, folderFilter, folderCombos, isFav, false, t.root_id || "root_1")) {
          return false;
        }
      }
      if (formatFilter !== "ALL" && (t.format_label || "").toUpperCase() !== formatFilter) {
        return false;
      }
      if (hasAdv && !matchesAdvancedFilter(t, advancedFilter, { key: k, pinSet, notesMap }, nowSec)) {
        return false;
      }
    }
    if (compiledQ) {
      const note = notesMap?.[k] || "";
      const baseBlob =
        t.search_blob ||
        `${t.filename || ""} ${t.title || ""} ${t.artist || ""} ${t.album || ""} ${t.genre || ""} ${t.style_prompt || ""}`;
      const fullBlob = note ? `${baseBlob} ${note}` : baseBlob;
      if (!matchesCompiledSearchQuery(fullBlob, compiledQ)) return false;
    }
    return true;
  });
  return sortAudioTracksList(filtered, sortBy, isPurgatoryView ? null : pinSet);
}
