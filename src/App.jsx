import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { logBreadcrumb } from "./utils/diagLog";
import {
  Search,
  X,
  LayoutGrid,
  GitCommitHorizontal,
  Presentation,
  Layers,
  SlidersHorizontal,
  Globe,
  Eye,
  Flame,
  Trash2,
  RotateCcw,
  Folder,
  AlertTriangle,
  Check,
  HelpCircle,
  Upload,
  Maximize2,
  Minimize2,
  Bookmark,
  BookmarkPlus,
  Workflow,
  FolderOpen,
  Power,
  RefreshCw,
  Music,
  Play,
  Pause,
  Disc3,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  Copy,
  ListMusic,
  Sparkles,
  ArrowLeft,
  Tag,
  Gamepad2,
} from "lucide-react";
import { HAMMELART_CREST_PATH, ACCENT_SLOTS, applyThemeToDOM } from "./theme";
import { FavMark, useCuration } from "./utils/curation";
import { audioController, getAudioCoverUrl, useAudioPlaybackStatus } from "./utils/audioPlayer";
import { rhythmBrain } from "./utils/rhythmBrain";
import { playlistStore, useAudioPlaylists } from "./utils/audioPlaylists";
import { getMediaUrl, getThumbnailUrl, itemKey } from "./utils/lightboxFlight";
import { captureTileFxTarget } from "./utils/deletionFx";
import {
  buildStageRadialItems,
  buildTileRadialItems,
  buildBurstStackRadialItems,
  buildMusicTileRadialItems,
  buildDuplicatesTileRadialItems,
  buildDuplicatesStageRadialItems,
  recycleItemRequest,
  batchDeleteItemsRequest,
  moveBatchItemsRequest,
  copyBatchItemsRequest,
  createFolderRequest,
  renameFolderRequest,
  deleteFolderRequest,
  openFolderExplorerRequest,
} from "./utils/radialBuilders";
import {
  loadComfyCfg,
  saveComfyCfg,
  deriveComfyUiState,
  fetchComfyStatus,
  publishComfyState,
  installComfyBridgeRequest,
  openComfyFolderRequest,
} from "./utils/comfyBridge";
import {
  collapseBurstStacks,
  getBurstStackKey,
  loadStackNames,
  migrateMovedStackNames,
  saveStackNames,
} from "./utils/burstStack";
import ConveyorBrick from "./components/ConveyorBrick";
import ClassicGridEngine from "./components/ClassicGridEngine";
import SlideshowEngine from "./components/SlideshowEngine";
import ZoneWallRenderer from "./components/ZoneWallRenderer";
import { MusicEngine } from "./components/MusicEngine";
import { TrackStudioModal } from "./components/TrackStudioModal";
import { MiniAudioPlayerBar } from "./components/MiniAudioPlayerBar";
import { BigAudioPlayerModal } from "./components/BigAudioPlayerModal";
import {
  WatermarkStudioModal,
  WatermarkBatchConfirmModal,
  WatermarkBatchProgressOverlay,
} from "./components/WatermarkStudioModal";
import PurgatoryView, { DEFAULT_PURGATORY_CFG } from "./components/PurgatoryView";
import DuplicatesView, { DEFAULT_DUPLICATES_CFG } from "./components/DuplicatesView";
import DeletionFxOverlay from "./components/DeletionFxOverlay";
import FolderSidebar from "./components/FolderSidebar";
import CustomizeDrawer from "./components/CustomizeDrawer";
import FolderSourceBar from "./components/FolderSourceBar";
import FolderTreeModal from "./components/FolderTreeModal";
import InspectModal from "./components/InspectModal";
import RadialMenu from "./components/RadialMenu";
import NotePopover from "./components/NotePopover";
import WelcomeModal from "./components/WelcomeModal";
import FilterOverlayModal from "./components/FilterOverlayModal";
import ThemedSelect from "./components/ThemedSelect";
import SpotlightTour from "./components/SpotlightTour";
import { VfxFpsPill } from "./components/VfxFpsPill";
import {
  RAMBUSH_UNLOCK_KEY,
  RambushTeaserModal,
  RambushView,
} from "./components/RambushView";
import {
  AddRootModal,
  RemoveRootConfirmModal,
  DropActionPopover,
  ScanProgressOverlay,
} from "./components/RootManagerModals";
import {
  DEFAULT_CONVEYOR,
  DEFAULT_CLASSIC,
  DEFAULT_SLIDESHOW,
  DEFAULT_MUSIC,
  BUILTIN_PRESETS,
  filterAndSortItems,
  filterAndSortAudioTracks,
  isPresetMatched,
  normalizeSlideshowCfg,
  normalizeMusicCfg,
} from "./utils/presets";
import {
  DEFAULT_ADVANCED_FILTER,
  buildActiveFilterPills,
  cloneAdvancedFilter,
  countActiveAdvancedFilters,
  doesFilterPresetMatchCurrent,
  normalizeSavedFilterPreset,
  suggestFilterPresetName,
} from "./utils/advancedFilter";
import {
  applyRootRemovalToState,
  flattenQuickFolderEntries,
  getFolderSpecLabel,
  isFolderSpecUnmountedRoot,
  matchesFolderSpec,
  normalizeSubfolder,
  parseScopedFolderPath,
  remapFolderSpecForTreeOp,
  remapSubfolderPrefix,
  removeRootPermaPins,
  normalizeRootKind,
  rootSupportsWorld,
} from "./utils/folderTree";
import { isItemMutedInView } from "./utils/folderRules";
import {
  applyPresetObjectToZone,
  areTreesEquivalent,
  buildBuiltinWallPresets,
  cloneTreeWithFreshIds,
  countZones,
  createZone,
  findZone,
  listZones,
  migrateZoneNode,
  removeZone,
  splitZone,
  swapZones,
  updateSplitRatio,
  updateZone,
} from "./utils/zoneTree";

function loadSaved(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function loadInitialWallTree() {
  try {
    const rawTree = localStorage.getItem("argon_cb_wall_tree_v3");
    if (rawTree) {
      const parsed = JSON.parse(rawTree);
      if (parsed && (parsed.type === "zone" || parsed.type === "split")) {
        return migrateZoneNode(parsed);
      }
    }
  } catch {}

  const rawMigratedMode = localStorage.getItem("argon_cb_mode_v2");
  if (rawMigratedMode) {
    const migratedMode = rawMigratedMode === "horizon" ? "slideshow" : rawMigratedMode;
    return createZone({
      id: "z_main",
      engineMode: migratedMode,
      conveyorCfg: loadSaved("argon_cb_conveyor_v2", DEFAULT_CONVEYOR),
      classicCfg: loadSaved("argon_cb_classic_v2", DEFAULT_CLASSIC),
      slideshowCfg: normalizeSlideshowCfg(),
      activePresetId:
        migratedMode === "conveyor"
          ? "snake_studio"
          : migratedMode === "slideshow"
          ? "slideshow_pile"
          : null,
    });
  }

  return {
    type: "split",
    id: "s_main",
    dir: "row",
    ratio: 0.62,
    a: createZone({
      id: "z_main",
      engineMode: "classic",
      classicCfg: { ...DEFAULT_CLASSIC, cols: 5 },
      activePresetId: null,
    }),
    b: createZone({
      id: "z_zone2",
      engineMode: "classic",
      folderFilter: "__EMPTY_ZONE__",
      classicCfg: { ...DEFAULT_CLASSIC, cols: 4 },
      activePresetId: null,
    }),
  };
}

function loadInitialSingleCfgs() {
  const defaults = {
    classic: { ...DEFAULT_CLASSIC },
    conveyor: { ...DEFAULT_CONVEYOR },
    slideshow: normalizeSlideshowCfg(),
    music: { ...DEFAULT_MUSIC },
    presetIds: {
      classic: "classic_explorer",
      conveyor: "snake_studio",
      slideshow: "slideshow_pile",
      music: null,
    },
    lastUserPresetIds: {
      classic: null,
      conveyor: null,
      slideshow: null,
      music: null,
    },
  };
  try {
    const raw = localStorage.getItem("argon_cb_single_v4");
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        classic: { ...DEFAULT_CLASSIC, ...parsed.classic },
        conveyor: { ...DEFAULT_CONVEYOR, ...parsed.conveyor },
        slideshow: normalizeSlideshowCfg(parsed.slideshow),
        music: normalizeMusicCfg(parsed.music),
        presetIds: { ...defaults.presetIds, ...parsed.presetIds },
        lastUserPresetIds: { ...defaults.lastUserPresetIds, ...parsed.lastUserPresetIds },
      };
    }
    return {
      ...defaults,
      classic: loadSaved("argon_cb_classic_v2", DEFAULT_CLASSIC),
      conveyor: loadSaved("argon_cb_conveyor_v2", DEFAULT_CONVEYOR),
    };
  } catch {
    return defaults;
  }
}

function formatAspectTag(aspect) {
  if (!Number.isFinite(aspect) || aspect <= 0) return "16:9";
  if (Math.abs(aspect - 32 / 9) < 0.25) return "32:9";
  if (Math.abs(aspect - 21 / 9) < 0.28) return "21:9";
  if (Math.abs(aspect - 16 / 9) < 0.14) return "16:9";
  if (Math.abs(aspect - 16 / 10) < 0.1) return "16:10";
  return `${aspect.toFixed(2)}:1`;
}

export default function App() {
  const [rawItems, setRawItems] = useState([]);
  const [stageMode, setStageMode] = useState(() => {
    try {
      const m = localStorage.getItem("argon_cb_stage_mode_v1");
      return m === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  const [accentId, setAccentId] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_accent_id_v1") || "cyber_violet";
    } catch {
      return "cyber_violet";
    }
  });
  const [inspectPayload, setInspectPayload] = useState(null);
  const [tablePileQueue, setTablePileQueue] = useState([]);
  const [tablePilePushNonce, setTablePilePushNonce] = useState(0);

  // Step 4 Top-Level App Mode: "classic" | "conveyor" | "slideshow" | "wall"
  const [appMode, setAppMode] = useState(() => {
    try {
      const saved = localStorage.getItem("argon_cb_app_mode_v4");
      if (saved === "horizon") return "slideshow";
      if (
        saved === "classic" ||
        saved === "conveyor" ||
        saved === "slideshow" ||
        saved === "wall" ||
        saved === "music"
      ) {
        return saved;
      }
      if (localStorage.getItem("argon_cb_wall_tree_v3")) {
        const tree = loadInitialWallTree();
        if (countZones(tree) > 1) return "wall";
      }
      const v2 = localStorage.getItem("argon_cb_mode_v2") || "classic";
      return v2 === "horizon" ? "slideshow" : v2;
    } catch {
      return "classic";
    }
  });

  // Independent Single-Mode Configs (Classic / Conveyor / Slideshow)
  const [singleCfgs, setSingleCfgs] = useState(loadInitialSingleCfgs);

  // Global Filter & Sort state
  const curation = useCuration();
  const favSet = curation?.favSet;
  const pinSet = curation?.pinSet;
  const purgatorySet = curation?.purgatorySet;
  const notesMap = curation?.notesMap;
  const folderRules = curation?.folderRules;
  const bypassFolderRules = curation?.bypassFolderRules;
  const favIcon = curation?.favIcon || "star";
  const deleteFx = curation?.deleteFx || "ember";

  const [purgatoryOpen, setPurgatoryOpen] = useState(false);
  const [purgatoryTab, setPurgatoryTab] = useState("visual");
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [duplicatesTab, setDuplicatesTab] = useState("visual");
  const openPurgatoryWithTab = (nextOpen) => {
    const resolvedOpen = typeof nextOpen === "function" ? nextOpen(purgatoryOpen) : Boolean(nextOpen);
    if (resolvedOpen && !purgatoryOpen) {
      setDuplicatesOpen(false);
      const visCnt = purgatorySet
        ? rawItems.filter((it) => purgatorySet.has(itemKey(it))).length
        : 0;
      const musCnt = purgatorySet
        ? audioTracks.filter((it) => purgatorySet.has(itemKey(it))).length
        : 0;
      let nextTab = appMode === "music" ? "music" : "visual";
      if (nextTab === "music" && musCnt === 0 && visCnt > 0) nextTab = "visual";
      else if (nextTab === "visual" && visCnt === 0 && musCnt > 0) nextTab = "music";
      setPurgatoryTab(nextTab);
    }
    setPurgatoryOpen(resolvedOpen);
  };
  const [duplicatesCfg, setDuplicatesCfg] = useState(() =>
    loadSaved("argon_cb_duplicates_cfg_v1", DEFAULT_DUPLICATES_CFG)
  );
  const patchDuplicates = (patch) =>
    setDuplicatesCfg((prev) => ({ ...DEFAULT_DUPLICATES_CFG, ...prev, ...patch }));
  const [dupScanData, setDupScanData] = useState({
    loading: false,
    error: "",
    visualGroups: [],
    musicGroups: [],
    scanned: null,
    scanSeq: 0,
  });
  const [radialDupBurnRequest, setRadialDupBurnRequest] = useState(null);
  const dupScanAbortRef = useRef(null);
  const refreshDuplicates = useCallback(async ({ force = false, bumpSeq = false } = {}) => {
    try {
      dupScanAbortRef.current?.abort?.();
    } catch {}
    const ctrl = new AbortController();
    dupScanAbortRef.current = ctrl;
    setDupScanData((prev) => ({ ...prev, loading: true, error: "" }));
    try {
      const url = force ? "/api/duplicates?force=1" : "/api/duplicates";
      const res = await fetch(url, { signal: ctrl.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Duplicate scan failed (${res.status})`);
      }
      setDupScanData((prev) => ({
        loading: false,
        error: "",
        visualGroups: Array.isArray(data.visual_groups) ? data.visual_groups : [],
        musicGroups: Array.isArray(data.music_groups) ? data.music_groups : [],
        scanned: data.scanned || null,
        scanSeq: force || bumpSeq ? (prev.scanSeq || 0) + 1 : prev.scanSeq || 1,
      }));
    } catch (err) {
      if (err?.name === "AbortError") return;
      setDupScanData((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || "Could not complete duplicate scan",
      }));
    }
  }, []);

  const openDuplicatesWithTab = (nextOpen) => {
    const resolvedOpen = typeof nextOpen === "function" ? nextOpen(duplicatesOpen) : Boolean(nextOpen);
    if (resolvedOpen && !duplicatesOpen) {
      setPurgatoryOpen(false);
      setPresetMenuOpen(false);
      setCrossModePrompt(null);
      setDuplicatesTab(appMode === "music" ? "music" : "visual");
      refreshDuplicates({ force: false, bumpSeq: true });
    }
    setDuplicatesOpen(resolvedOpen);
  };
  const [purgatoryCfg, setPurgatoryCfg] = useState(() =>
    loadSaved("argon_cb_purgatory_cfg_v1", DEFAULT_PURGATORY_CFG)
  );
  const patchPurgatory = (patch) =>
    setPurgatoryCfg((prev) => ({ ...DEFAULT_PURGATORY_CFG, ...prev, ...patch }));
  const [purgatoryPulsing, setPurgatoryPulsing] = useState(false);
  const [purgatoryBusy, setPurgatoryBusy] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [vanishingKeys, setVanishingKeys] = useState(() => new Set());
  const [dockBurnArmed, setDockBurnArmed] = useState(false);
  const [stackBurstsByMode, setStackBurstsByMode] = useState(() => {
    try {
      const saved = window.localStorage.getItem("argon_cb_stack_bursts_by_mode_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          classic: Boolean(parsed?.classic),
          conveyor: Boolean(parsed?.conveyor),
        };
      }
      const legacy = window.localStorage.getItem("argon_cb_stack_bursts_v1") === "1";
      return { classic: legacy, conveyor: false };
    } catch {
      return { classic: false, conveyor: false };
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(
        "argon_cb_stack_bursts_by_mode_v1",
        JSON.stringify(stackBurstsByMode)
      );
    } catch {}
  }, [stackBurstsByMode]);
  const toggleStackBurstsForMode = useCallback((mode) => {
    const m = mode === "conveyor" ? "conveyor" : "classic";
    setStackBurstsByMode((prev) => ({ ...prev, [m]: !prev[m] }));
  }, []);
  const [stackNames, setStackNames] = useState(() => loadStackNames());
  useEffect(() => {
    saveStackNames(stackNames);
  }, [stackNames]);
  const [activeStackKey, setActiveStackKey] = useState(null);
  const [stackRenaming, setStackRenaming] = useState(false);
  const [stackNameDraft, setStackNameDraft] = useState("");
  const lastSelectedKeyRef = useRef("");
  const fxOverlayRef = useRef(null);

  const createEmptyFilterBundle = () => ({
    search: "",
    searchFavOnly: false,
    searchAllFolders: false,
    advancedFilter: DEFAULT_ADVANCED_FILTER,
  });

  const [visualFilterState, setVisualFilterState] = useState(createEmptyFilterBundle);
  const [musicFilterState, setMusicFilterState] = useState(createEmptyFilterBundle);
  const [trackStudioState, setTrackStudioState] = useState(null); // { trackId, listIds }
  const [watermarkTarget, setWatermarkTarget] = useState(null);
  const [wmBatchConfirm, setWmBatchConfirm] = useState(null);
  const [wmBatchStatus, setWmBatchStatus] = useState(null);
  const [bigPlayerOpen, setBigPlayerOpen] = useState(false);
  const [playerDockMode, setPlayerDockMode] = useState(() => {
    try {
      const v = window.localStorage.getItem("hm_audio_dock_v1");
      if (v === "float" || v === "right" || v === "left") return "float";
      return "bottom";
    } catch {
      return "bottom";
    }
  });
  const handleChangePlayerDockMode = useCallback((nextMode) => {
    const clean = nextMode === "float" || nextMode === "right" || nextMode === "left" ? "float" : "bottom";
    setPlayerDockMode(clean);
    try {
      window.localStorage.setItem("hm_audio_dock_v1", clean);
    } catch {}
  }, []);
  const handleOpenBigPlayer = useCallback(() => {
    logBreadcrumb("bigPlayer", "open");
    setBigPlayerOpen(true);
  }, []);
  const [coverPicker, setCoverPicker] = useState(null); // { track, prevFolderFilter, pickedItem }
  const [stagedStudioCover, setStagedStudioCover] = useState(null); // { trackId, url, label, isObjectUrl, nonce }
  const { playlists: audioPlaylists } = useAudioPlaylists();
  const [newPlaylistDraft, setNewPlaylistDraft] = useState(null); // { tracks, name }
  const [requestedQueueTab, setRequestedQueueTab] = useState(null);
  const [requestedMonitorTab, setRequestedMonitorTab] = useState(null);
  useEffect(() => {
    playlistStore.load();
  }, []);
  const coverDiskInputRef = useRef(null);
  const activeFilterWorld = coverPicker
    ? "visual"
    : appMode === "music"
    ? "music"
    : "visual";
  const activeFilterBundle =
    activeFilterWorld === "music" ? musicFilterState : visualFilterState;
  const { search, searchFavOnly, searchAllFolders, advancedFilter } = activeFilterBundle;

  const patchActiveFilterBundle = useCallback(
    (updater) => {
      const setter =
        activeFilterWorld === "music" ? setMusicFilterState : setVisualFilterState;
      setter((prev) => updater(prev));
    },
    [activeFilterWorld]
  );

  const setSearch = useCallback(
    (nextOrUpdater) =>
      patchActiveFilterBundle((prev) => ({
        ...prev,
        search:
          typeof nextOrUpdater === "function" ? nextOrUpdater(prev.search) : nextOrUpdater,
      })),
    [patchActiveFilterBundle]
  );

  const setSearchFavOnly = useCallback(
    (nextOrUpdater) =>
      patchActiveFilterBundle((prev) => ({
        ...prev,
        searchFavOnly:
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev.searchFavOnly)
            : nextOrUpdater,
      })),
    [patchActiveFilterBundle]
  );

  const setSearchAllFolders = useCallback(
    (nextOrUpdater) =>
      patchActiveFilterBundle((prev) => ({
        ...prev,
        searchAllFolders:
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev.searchAllFolders)
            : nextOrUpdater,
      })),
    [patchActiveFilterBundle]
  );

  const setAdvancedFilter = useCallback(
    (nextOrUpdater) =>
      patchActiveFilterBundle((prev) => ({
        ...prev,
        advancedFilter:
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev.advancedFilter)
            : nextOrUpdater,
      })),
    [patchActiveFilterBundle]
  );
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [savedFilterPresets, setSavedFilterPresets] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_saved_filters_v1");
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.map(normalizeSavedFilterPreset) : [];
    } catch {
      return [];
    }
  });
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [presetSaveOpen, setPresetSaveOpen] = useState(false);
  const [presetSaveName, setPresetSaveName] = useState("");
  const presetMenuRef = useRef(null);
  const presetSaveInputRef = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_saved_filters_v1", JSON.stringify(savedFilterPresets));
    } catch {}
  }, [savedFilterPresets]);

  useEffect(() => {
    if (!presetMenuOpen) {
      setPresetSaveOpen(false);
      return undefined;
    }
    const onDown = (e) => {
      if (e.target?.closest?.(".hm-themed-menu")) return;
      if (presetMenuRef.current && !presetMenuRef.current.contains(e.target)) {
        setPresetMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (document.querySelector(".hm-themed-menu")) return;
        e.stopPropagation();
        if (presetSaveOpen) {
          setPresetSaveOpen(false);
        } else {
          setPresetMenuOpen(false);
        }
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [presetMenuOpen, presetSaveOpen]);

  useEffect(() => {
    if (presetSaveOpen) {
      requestAnimationFrame(() => presetSaveInputRef.current?.focus?.());
    }
  }, [presetSaveOpen]);

  const activeAdvCount = useMemo(
    () => countActiveAdvancedFilters(advancedFilter),
    [advancedFilter]
  );
  const hasAnyTempFilter = Boolean(
    search.trim() || searchFavOnly || searchAllFolders || activeAdvCount > 0
  );
  const [filterGlowPulse, setFilterGlowPulse] = useState("");
  const prevHasFilterRef = useRef({ world: activeFilterWorld, has: hasAnyTempFilter });
  useEffect(() => {
    const prev = prevHasFilterRef.current;
    prevHasFilterRef.current = { world: activeFilterWorld, has: hasAnyTempFilter };
    if (prev.world !== activeFilterWorld || prev.has === hasAnyTempFilter) return undefined;
    setFilterGlowPulse(hasAnyTempFilter ? "enter" : "leave");
    const timer = setTimeout(() => setFilterGlowPulse(""), 580);
    return () => clearTimeout(timer);
  }, [activeFilterWorld, hasAnyTempFilter]);

  const clearAllTempFilters = useCallback(() => {
    patchActiveFilterBundle(() => createEmptyFilterBundle());
  }, [patchActiveFilterBundle]);

  const activeFilterPills = useMemo(
    () =>
      buildActiveFilterPills(
        { search, searchFavOnly, searchAllFolders, advancedFilter },
        { setSearch, setSearchFavOnly, setSearchAllFolders, setAdvancedFilter }
      ),
    [search, searchFavOnly, searchAllFolders, advancedFilter, setSearch, setSearchFavOnly, setSearchAllFolders, setAdvancedFilter]
  );

  const visibleSavedFilterPresets = useMemo(
    () => savedFilterPresets.filter((p) => (p.world || "visual") === activeFilterWorld),
    [savedFilterPresets, activeFilterWorld]
  );

  const activeFilterPreset = useMemo(() => {
    const cur = { search, searchFavOnly, searchAllFolders, advancedFilter };
    return visibleSavedFilterPresets.find((p) => doesFilterPresetMatchCurrent(p, cur)) || null;
  }, [visibleSavedFilterPresets, search, searchFavOnly, searchAllFolders, advancedFilter]);

  const handleSelectFilterPresetById = useCallback(
    (presetId) => {
      if (!presetId) {
        clearAllTempFilters();
        return;
      }
      const preset = visibleSavedFilterPresets.find((p) => p.id === presetId);
      if (!preset) return;
      patchActiveFilterBundle(() => ({
        search: String(preset.search || ""),
        searchFavOnly: Boolean(preset.searchFavOnly),
        searchAllFolders: Boolean(preset.searchAllFolders),
        advancedFilter: cloneAdvancedFilter(preset.advancedFilter),
      }));
      setPresetSaveOpen(false);
    },
    [visibleSavedFilterPresets, clearAllTempFilters, patchActiveFilterBundle]
  );

  const handleSaveFilterPreset = useCallback(
    (payload) => {
      const normalized = normalizeSavedFilterPreset({
        world: activeFilterWorld,
        ...payload,
        updatedAt: Date.now(),
      });
      setSavedFilterPresets((prev) => {
        const idx = prev.findIndex((p) => p.id === normalized.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = normalized;
          return next;
        }
        return [normalized, ...prev];
      });
      return normalized;
    },
    [activeFilterWorld]
  );

  const handleDeleteFilterPreset = useCallback((presetId) => {
    if (!presetId) return;
    setSavedFilterPresets((prev) => prev.filter((p) => p.id !== presetId));
  }, []);
  const [folderFilter, setFolderFilter] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_folder_filter_v4");
      if (!raw) return "ALL";
      if (raw.startsWith("{") || raw.startsWith('"')) {
        const parsed = JSON.parse(raw);
        return parsed || "ALL";
      }
      return raw;
    } catch {
      return "ALL";
    }
  });
  const [sortBy, setSortBy] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_sort_by_v4") || "newest";
    } catch {
      return "newest";
    }
  });
  const activeSortBy =
    appMode === "classic"
      ? singleCfgs.classic?.sortBy || sortBy
      : appMode === "conveyor"
      ? singleCfgs.conveyor?.sortBy || sortBy
      : appMode === "slideshow"
      ? singleCfgs.slideshow?.sortBy || sortBy
      : appMode === "music"
      ? singleCfgs.music?.sortBy || "newest"
      : sortBy;
  const [shuffleSeed, setShuffleSeed] = useState(0);

  // Wall Mode Multi-Zone BSP Tree
  const [wallTree, setWallTree] = useState(loadInitialWallTree);
  const [activeZoneId, setActiveZoneId] = useState(() => {
    const list = listZones(loadInitialWallTree());
    return list[0]?.id || "z_main";
  });
  const [seamGap, setSeamGap] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_wall_gap_v3");
      if (raw === null) return 8;
      const g = Number(raw);
      return Number.isFinite(g) ? Math.max(0, Math.min(18, g)) : 8;
    } catch {
      return 8;
    }
  });
  const [soloZoneId, setSoloZoneId] = useState(null);
  const [swapSourceId, setSwapSourceId] = useState(null);
  const [pulseZoneId, setPulseZoneId] = useState(null);
  const zonePulseTimerRef = useRef(null);
  const triggerZonePulse = useCallback((zoneId) => {
    if (!zoneId) return;
    if (zonePulseTimerRef.current) clearTimeout(zonePulseTimerRef.current);
    setPulseZoneId(zoneId);
    zonePulseTimerRef.current = setTimeout(() => {
      zonePulseTimerRef.current = null;
      setPulseZoneId(null);
    }, 950);
  }, []);
  useEffect(() => {
    return () => {
      if (zonePulseTimerRef.current) clearTimeout(zonePulseTimerRef.current);
    };
  }, []);

  // Step 4 Customize Drawer State (Drawer Closed = Pure Locked Showcase · Drawer Open = Edit Mode)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingDiscardIntent, setPendingDiscardIntent] = useState(null);
  useEffect(() => {
    if (!pendingDiscardIntent) return undefined;
    const onEsc = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPendingDiscardIntent(null);
      }
    };
    window.addEventListener("keydown", onEsc, true);
    return () => window.removeEventListener("keydown", onEsc, true);
  }, [pendingDiscardIntent]);
  const [dockSide, setDockSide] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_drawer_side_v4") === "left" ? "left" : "right";
    } catch {
      return "right";
    }
  });
  const [folderSidebarMode, setFolderSidebarMode] = useState(() => {
    try {
      const m = localStorage.getItem("argon_cb_folder_sidebar_v1");
      return m === "off" || m === "hover" || m === "static" ? m : "static";
    } catch {
      return "static";
    }
  });
  const [extraFolders, setExtraFolders] = useState([]);
  const [extraFoldersByRoot, setExtraFoldersByRoot] = useState({});
  const [roots, setRoots] = useState([]);
  const [activeRootPath, setActiveRootPath] = useState("");
  const [rootsLoaded, setRootsLoaded] = useState(false);
  const [addRootOpen, setAddRootOpen] = useState(false);
  const [pendingRemoveRoot, setPendingRemoveRoot] = useState(null);
  const [pendingDropChoice, setPendingDropChoice] = useState(null);
  const [scanOverlayStatus, setScanOverlayStatus] = useState(null);
  const [dropActionMode, setDropActionMode] = useState(() => {
    try {
      const v = localStorage.getItem("argon_cb_drop_action_v1");
      return v === "move" || v === "copy" || v === "ask" ? v : "ask";
    } catch {
      return "ask";
    }
  });
  const [welcomeDismissed, setWelcomeDismissed] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_welcome_dismissed_v1") === "true";
    } catch {
      return false;
    }
  });
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomeInitialTab, setWelcomeInitialTab] = useState("welcome");
  const [tourOpen, setTourOpen] = useState(false);
  const welcomeAutoCheckedRef = useRef(false);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateActionResult, setUpdateActionResult] = useState(null);

  const checkForUpdates = useCallback(async (force = false) => {
    setCheckingUpdates(true);
    try {
      const res = await fetch(`/api/update/status${force ? "?force=1" : ""}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          setUpdateInfo(data);
        }
      }
    } catch {} finally {
      setCheckingUpdates(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      checkForUpdates(false);
    }, 1400);
    return () => clearTimeout(t);
  }, [checkForUpdates]);

  const handleRunUpdate = useCallback(async () => {
    setApplyingUpdate(true);
    setUpdateActionResult(null);
    try {
      const res = await fetch("/api/update/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ zipUrl: updateInfo?.zipUrl || null }),
      });
      const data = await res.json();
      setUpdateActionResult(data);
      if (data?.ok) {
        await checkForUpdates(true);
      }
    } catch {
      setUpdateActionResult({
        ok: false,
        message: "Failed to contact Atelier server while applying update.",
      });
    } finally {
      setApplyingUpdate(false);
    }
  }, [updateInfo?.zipUrl, checkForUpdates]);

  const handleRestartApp = useCallback(async () => {
    try {
      const res = await fetch("/api/restart", { method: "POST" });
      const data = await res.json().catch(() => null);
      setUpdateActionResult((prev) => ({
        ...(prev || {}),
        ok: true,
        restarting: true,
        message: "Restarting HammelArt Atelier…",
      }));
      if (data?.mode === "browser" || (typeof window !== "undefined" && !window.pywebview)) {
        const deadline = Date.now() + 20000;
        const pollReload = async () => {
          if (Date.now() > deadline) {
            setUpdateActionResult((prev) => ({
              ...(prev || {}),
              ok: false,
              restarting: false,
              message: "Restart is taking longer than expected — please refresh or relaunch Atelier.",
            }));
            return;
          }
          try {
            const ping = await fetch("/api/roots", { cache: "no-store" });
            if (ping.ok) {
              window.location.reload();
              return;
            }
          } catch {}
          setTimeout(pollReload, 350);
        };
        setTimeout(pollReload, 1100);
      }
    } catch {}
  }, []);
  const [libraryRefreshing, setLibraryRefreshing] = useState(false);
  const refreshInFlightRef = useRef(false);
  const pendingSseRefreshRef = useRef(false);
  const lastLibrarySyncRef = useRef(0);
  const lastMutationAtRef = useRef(0);
  const [activeDrag, setActiveDrag] = useState(null);
  const [externalDragHover, setExternalDragHover] = useState(null);
  const [importingFiles, setImportingFiles] = useState(false);
  const importingFilesRef = useRef(false);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const [drawerTab, setDrawerTab] = useState("wall");
  const [blueprintMode, setBlueprintMode] = useState(false);
  const draftSnapshotRef = useRef(null);
  const [draftRevision, setDraftRevision] = useState(0);

  // Viewport geometry for Aspect-True Scaled Preview when Drawer is Open
  const viewportRef = useRef(null);
  const [viewportBox, setViewportBox] = useState({ w: 1280, h: 700 });
  const [fullStageAspect, setFullStageAspect] = useState(16 / 9);

  // Layer 1 & Layer 2 Presets (filtering out removed Horizon 3D presets cleanly)
  const [userPresets, setUserPresets] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_user_presets_v2");
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((p) => p && p.engineMode !== "horizon") : [];
    } catch {
      return [];
    }
  });
  const builtinWallPresets = useMemo(() => buildBuiltinWallPresets(), []);
  const [activeWallPresetId, setActiveWallPresetId] = useState(null);
  const [lastUserWallPresetId, setLastUserWallPresetId] = useState(null);
  const [userWallPresets, setUserWallPresets] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_wall_presets_v3");
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list)
        ? list.map((wp) => (wp?.tree ? { ...wp, tree: migrateZoneNode(wp.tree) } : wp))
        : [];
    } catch {
      return [];
    }
  });
  const [hoveredBarZoneId, setHoveredBarZoneId] = useState(null);
  const [treeModalTarget, setTreeModalTarget] = useState(null);
  const [radialMenu, setRadialMenu] = useState(null);
  const [comfyCfg, setComfyCfg] = useState(() => loadComfyCfg());
  const [comfyStatus, setComfyStatus] = useState({
    ok: true,
    online: false,
    state: "offline",
    url: "",
    clients: 0,
    capabilities: [],
    bundled_version: "",
    bridge_version: "",
    installed_on_disk: false,
    installed_disk_version: "",
    restart_needed: false,
    update_available: false,
    rootPath: "",
    customNodesPath: "",
    workflowsPath: "",
    folders: {},
  });
  const [comfyPopoverOpen, setComfyPopoverOpen] = useState(false);
  const [comfyBusy, setComfyBusy] = useState(false);
  const [comfyPopMsg, setComfyPopMsg] = useState(null); // { ok?: boolean, text: string } | null
  const [comfyToast, setComfyToast] = useState(null); // { tone, text, key }
  const comfyToastTimerRef = useRef(null);
  const comfyFirstProbeDoneRef = useRef(false);
  const prevComfyUiStateRef = useRef(null);
  const comfyPopoverRef = useRef(null);
  const comfyCfgRef = useRef(comfyCfg);
  comfyCfgRef.current = comfyCfg;

  const comfyUiState = useMemo(
    () => deriveComfyUiState(comfyCfg, comfyStatus),
    [comfyCfg, comfyStatus]
  );

  const triggerComfyToast = useCallback((tone, text, durationMs = 3000) => {
    if (comfyToastTimerRef.current) clearTimeout(comfyToastTimerRef.current);
    setComfyToast({ tone, text, durationMs, key: Date.now() });
    comfyToastTimerRef.current = setTimeout(() => {
      setComfyToast(null);
    }, durationMs);
  }, []);

  const refreshComfyStatus = useCallback(async (overrideCfg = null) => {
    const activeCfg = overrideCfg || comfyCfgRef.current;
    const res = await fetchComfyStatus(activeCfg);
    if (!res || typeof res !== "object") return res;
    setComfyStatus((prev) => {
      if (prev && JSON.stringify(prev) === JSON.stringify(res)) return prev;
      return res;
    });

    let nextCfg = activeCfg;
    if (res.online && (res.rootPath || res.customNodesPath || res.workflowsPath)) {
      const nextRoot = res.rootPath || activeCfg.rootPath;
      const nextCn = res.customNodesPath || activeCfg.customNodesPath;
      const nextWf = res.workflowsPath || activeCfg.workflowsPath;
      if (
        nextRoot !== activeCfg.rootPath ||
        nextCn !== activeCfg.customNodesPath ||
        nextWf !== activeCfg.workflowsPath
      ) {
        nextCfg = saveComfyCfg({
          rootPath: nextRoot,
          customNodesPath: nextCn,
          workflowsPath: nextWf,
        });
        setComfyCfg(nextCfg);
      }
    }
    const snap = publishComfyState(nextCfg, res);
    if (!comfyFirstProbeDoneRef.current) {
      comfyFirstProbeDoneRef.current = true;
      prevComfyUiStateRef.current = snap.uiState;
      if (snap.uiState === "connected") {
        triggerComfyToast("connected", "ComfyUI Connected", 2800);
      }
    }
    return res;
  }, [triggerComfyToast]);

  useEffect(() => {
    if (!comfyFirstProbeDoneRef.current) return;
    const prev = prevComfyUiStateRef.current;
    if (prev === comfyUiState) return;
    prevComfyUiStateRef.current = comfyUiState;

    if (comfyUiState === "connected") {
      triggerComfyToast("connected", "ComfyUI Connected", 3000);
    } else if (prev === "connected" && comfyUiState === "sleeping") {
      triggerComfyToast("disconnected", "ComfyUI Disconnected (Sleeping)", 3400);
    } else if (
      (prev === "connected" || prev === "sleeping") &&
      (comfyUiState === "off" || comfyUiState === "detected")
    ) {
      triggerComfyToast("disconnected", "ComfyUI Disconnected", 2800);
    }
  }, [comfyUiState, triggerComfyToast]);

  useEffect(() => {
    publishComfyState(comfyCfg, comfyStatus);
  }, [comfyCfg, comfyStatus]);

  useEffect(() => {
    const onCfgSync = (ev) => {
      const next = ev?.detail || loadComfyCfg();
      setComfyCfg(next);
    };
    const onRefreshReq = () => {
      refreshComfyStatus();
    };
    const onOpenHub = () => {
      setComfyPopoverOpen(false);
      setTourOpen(false);
      setWelcomeInitialTab("comfy");
      setWelcomeOpen(true);
    };
    const onCustomToast = (ev) => {
      const detail = ev?.detail;
      if (detail?.text) {
        triggerComfyToast(detail.tone || "info", detail.text, detail.durationMs || 3400);
      }
    };
    window.addEventListener("hm:comfy-cfg-sync", onCfgSync);
    window.addEventListener("hm:comfy-refresh-request", onRefreshReq);
    window.addEventListener("hm:open-comfy-hub", onOpenHub);
    window.addEventListener("hm:comfy-toast", onCustomToast);
    return () => {
      window.removeEventListener("hm:comfy-cfg-sync", onCfgSync);
      window.removeEventListener("hm:comfy-refresh-request", onRefreshReq);
      window.removeEventListener("hm:open-comfy-hub", onOpenHub);
      window.removeEventListener("hm:comfy-toast", onCustomToast);
    };
  }, [refreshComfyStatus, triggerComfyToast]);

  useEffect(() => {
    const bootTimer = setTimeout(() => {
      refreshComfyStatus();
    }, 650);
    const intervalId = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      refreshComfyStatus();
    }, 8000);
    const onFocusOrVis = () => {
      if (typeof document === "undefined" || !document.hidden) {
        refreshComfyStatus();
      }
    };
    window.addEventListener("focus", onFocusOrVis);
    document.addEventListener("visibilitychange", onFocusOrVis);
    return () => {
      clearTimeout(bootTimer);
      clearInterval(intervalId);
      window.removeEventListener("focus", onFocusOrVis);
      document.removeEventListener("visibilitychange", onFocusOrVis);
    };
  }, [refreshComfyStatus]);

  useEffect(() => {
    if (!comfyPopoverOpen) return;
    const onDown = (e) => {
      if (comfyPopoverRef.current && !comfyPopoverRef.current.contains(e.target)) {
        setComfyPopoverOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setComfyPopoverOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [comfyPopoverOpen]);
  const [noteTarget, setNoteTarget] = useState(null);
  const [lightboxExiting, setLightboxExiting] = useState(false);
  const [peekLabels, setPeekLabels] = useState(false);
  const [hoverFolderGlow, setHoverFolderGlow] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_hover_glow_folder_v1") !== "false";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_hover_glow_folder_v1", hoverFolderGlow ? "true" : "false");
    } catch {}
  }, [hoverFolderGlow]);
  const [hoverOwnerTargets, setHoverOwnerTargets] = useState([]);
  const hoverOwnerTimerRef = useRef(null);
  const lastHoverOwnerKeyRef = useRef("");
  const topbarRowRef = useRef(null);
  const [topbarForceTwoRow, setTopbarForceTwoRow] = useState(false);
  const [screensaverMin, setScreensaverMin] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_screensaver_min_v1");
      if (raw === null) return 4;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? n : 4;
    } catch {
      return 4;
    }
  });
  const [screensaverSource, setScreensaverSource] = useState(() => {
    try {
      const v = localStorage.getItem("argon_cb_screensaver_src_v1");
      return v === "favorites" || v === "all" ? v : "current";
    } catch {
      return "current";
    }
  });
  const [screensaverActive, setScreensaverActive] = useState(false);
  const [rambushUnlocked, setRambushUnlocked] = useState(() => {
    try {
      return localStorage.getItem(RAMBUSH_UNLOCK_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [rambushTeaserOpen, setRambushTeaserOpen] = useState(false);
  const [rambushOpen, setRambushOpen] = useState(false);
  const handleOpenGameCorner = useCallback(() => {
    if (rambushUnlocked) {
      setDrawerOpen(false);
      setRambushOpen(true);
    } else {
      setRambushTeaserOpen(true);
    }
  }, [rambushUnlocked]);
  const effectiveVfxMode = screensaverActive ? "slideshow" : appMode;
  const activeVfxStageMode =
    effectiveVfxMode === "slideshow" && singleCfgs?.slideshow?.styleId === "table_pile"
      ? "pile"
      : effectiveVfxMode || "classic";

  useEffect(() => {
    rhythmBrain.setActiveStageMode(activeVfxStageMode);
  }, [activeVfxStageMode]);

  useEffect(() => {
    rhythmBrain.setGallerySuspended(
      Boolean(
        bigPlayerOpen ||
          watermarkTarget ||
          trackStudioState ||
          inspectPayload ||
          rambushOpen ||
          filterModalOpen ||
          treeModalTarget ||
          welcomeOpen
      )
    );
  }, [
    bigPlayerOpen,
    watermarkTarget,
    trackStudioState,
    inspectPayload,
    rambushOpen,
    filterModalOpen,
    treeModalTarget,
    welcomeOpen,
  ]);
  const lastTabInputAtRef = useRef(Date.now());
  const [folderCombos, setFolderCombos] = useState(() => {
    try {
      const raw = localStorage.getItem("argon_cb_folder_combos_v4");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [buttonTheme, setButtonTheme] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_btn_theme_v1") || "candy";
    } catch {
      return "candy";
    }
  });
  const [buttonCrispText, setButtonCrispText] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_btn_crisp_v1") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    applyThemeToDOM(stageMode, accentId, buttonTheme, buttonCrispText);
  }, [stageMode, accentId, buttonTheme, buttonCrispText]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_btn_crisp_v1", String(buttonCrispText));
    } catch {}
  }, [buttonCrispText]);

  // Delegated cursor light-track (Silk/Jelly/Bio) & tactile click burst across all button themes
  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_btn_theme_v1", buttonTheme);
    } catch {}
    const BTN_SEL =
      ".hm-btn, .hm-icon-btn, .hm-mode-pill, .hm-drawer-seg-btn, .hm-drawer-preset-pill, .hm-sb-zone-pill, .hm-search-chip, .hm-purg-seg-btn, .hm-purg-btn, .hm-cap-sb-pill, .hm-wm-btn, .hm-wm-icon-btn, .hm-wm-tab, .hm-ts-btn-ghost, .hm-ts-btn-primary, .hm-ts-icon-btn, .hm-ts-mini-btn, .hm-ts-suno-open-btn, .hm-ts-suno-fetch-btn, .hm-bp-head-btn, .hm-bp-close-btn, .hm-bp-pill-btn, .hm-bp-ico-btn, .hm-mini-audio-ico-btn, .hm-side-player-chip";
    const needsMove = buttonTheme === "silk" || buttonTheme === "jelly" || buttonTheme === "bio";
    const onMove = needsMove
      ? (e) => {
          const btn = e.target?.closest?.(BTN_SEL);
          if (!btn) return;
          const r = btn.getBoundingClientRect();
          btn.style.setProperty("--hm-bx", `${(((e.clientX - r.left) / Math.max(1, r.width)) * 100).toFixed(1)}%`);
          btn.style.setProperty("--hm-by", `${(((e.clientY - r.top) / Math.max(1, r.height)) * 100).toFixed(1)}%`);
        }
      : null;
    const onClick = (e) => {
      const btn = e.target?.closest?.(BTN_SEL);
      if (!btn || btn.disabled) return;
      if (buttonTheme === "bio") {
        const r = btn.getBoundingClientRect();
        btn.style.setProperty("--hm-rx", `${(e.clientX - r.left).toFixed(1)}px`);
        btn.style.setProperty("--hm-ry", `${(e.clientY - r.top).toFixed(1)}px`);
        delete btn.dataset.hmBioKick;
        void btn.offsetWidth;
        btn.dataset.hmBioKick = "1";
        setTimeout(() => {
          delete btn.dataset.hmBioKick;
        }, 540);
        return;
      }
      delete btn.dataset.hmKick;
      void btn.offsetWidth;
      btn.dataset.hmKick = "1";
      setTimeout(() => {
        delete btn.dataset.hmKick;
      }, 460);
    };
    if (onMove) window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("click", onClick, true);
    return () => {
      if (onMove) window.removeEventListener("pointermove", onMove);
      window.removeEventListener("click", onClick, true);
    };
  }, [buttonTheme]);

  // Track viewport size cleanly; record true full-screen aspect when Drawer is closed
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 60 && rect.height > 60) {
        setViewportBox({ w: rect.width, h: rect.height });
        if (!drawerOpen) {
          setFullStageAspect(rect.width / rect.height);
        }
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawerOpen]);

  // Persistence
  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_stage_mode_v1", stageMode);
    } catch {}
  }, [stageMode]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_accent_id_v1", accentId);
    } catch {}
  }, [accentId]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_folder_filter_v4", JSON.stringify(folderFilter));
    } catch {}
  }, [folderFilter]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_sort_by_v4", sortBy);
    } catch {}
  }, [sortBy]);

  useEffect(() => {
    if (rootsLoaded && roots.length > 0 && isFolderSpecUnmountedRoot(folderFilter, roots, folderCombos)) {
      setFolderFilter("ALL");
    }
  }, [rootsLoaded, roots, folderFilter, folderCombos]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_app_mode_v4", appMode);
    } catch {}
  }, [appMode]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_welcome_dismissed_v1", welcomeDismissed ? "true" : "false");
    } catch {}
  }, [welcomeDismissed]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_drop_action_v1", dropActionMode);
    } catch {}
  }, [dropActionMode]);

  useEffect(() => {
    if (!rootsLoaded || welcomeAutoCheckedRef.current) return;
    welcomeAutoCheckedRef.current = true;
    if (roots.length === 0 || !welcomeDismissed) {
      setWelcomeInitialTab("welcome");
      setWelcomeOpen(true);
    }
  }, [rootsLoaded, roots.length, welcomeDismissed]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_purgatory_cfg_v1", JSON.stringify(purgatoryCfg));
    } catch {}
  }, [purgatoryCfg]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_duplicates_cfg_v1", JSON.stringify(duplicatesCfg));
    } catch {}
  }, [duplicatesCfg]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_single_v4", JSON.stringify(singleCfgs));
    } catch {}
  }, [singleCfgs]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_drawer_side_v4", dockSide);
    } catch {}
  }, [dockSide]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_folder_sidebar_v1", folderSidebarMode);
    } catch {}
  }, [folderSidebarMode]);

  const [desktopFsActive, setDesktopFsActive] = useState(false);

  useEffect(() => {
    const syncFs = () => setIsNativeFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFs);
    const onDesktopFsSync = (e) => {
      if (typeof e?.detail === "boolean") setDesktopFsActive(e.detail);
    };
    window.addEventListener("hm:desktop-fs-sync", onDesktopFsSync);
    if (typeof window !== "undefined" && window.pywebview) {
      fetch("/api/desktop-fullscreen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: true }),
      })
        .then((r) => (r.ok ? r.json().catch(() => null) : null))
        .then((d) => {
          if (d?.ok && d?.desktop) setDesktopFsActive(Boolean(d.fullscreen));
        })
        .catch(() => {});
    }
    return () => {
      document.removeEventListener("fullscreenchange", syncFs);
      window.removeEventListener("hm:desktop-fs-sync", onDesktopFsSync);
    };
  }, []);

  const toggleAppFullscreen = useCallback(() => {
    fetch("/api/desktop-fullscreen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.desktop) {
          const fsNow = Boolean(d.fullscreen);
          setDesktopFsActive(fsNow);
          window.dispatchEvent(new CustomEvent("hm:desktop-fs-sync", { detail: fsNow }));
        } else {
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen?.().catch(() => {});
          } else {
            document.exitFullscreen?.().catch(() => {});
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onGlobalF11 = (e) => {
      if (e.key !== "F11") return;
      e.preventDefault();
      toggleAppFullscreen();
    };
    window.addEventListener("keydown", onGlobalF11);
    return () => window.removeEventListener("keydown", onGlobalF11);
  }, [toggleAppFullscreen]);

  const [viewportBarOpen, setViewportBarOpen] = useState(false);
  const [viewportInfo, setViewportInfo] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1480,
    h: typeof window !== "undefined" ? window.innerHeight : 920,
    dpr: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    note: "",
  }));

  useEffect(() => {
    const onShortcut = (e) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.key.toLowerCase() !== "v") return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      e.preventDefault();
      setViewportBarOpen((prev) => !prev);
    };
    window.addEventListener("keydown", onShortcut, true);
    return () => window.removeEventListener("keydown", onShortcut, true);
  }, []);

  useEffect(() => {
    if (!viewportBarOpen) return undefined;
    const syncSize = () => {
      setViewportInfo((prev) => ({
        ...prev,
        w: window.innerWidth,
        h: window.innerHeight,
        dpr: window.devicePixelRatio || 1,
      }));
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [viewportBarOpen]);

  const applyViewportPreset = useCallback(async (preset) => {
    try {
      const payload = preset.restore
        ? { restore: true }
        : { width: preset.w, height: preset.h, dpr: window.devicePixelRatio || 1 };
      const res = await fetch("/api/desktop-viewport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (data && data.desktop === false) {
        setViewportInfo((prev) => ({ ...prev, note: "Browser: press F12 → Ctrl+Shift+M" }));
      } else {
        setViewportInfo((prev) => ({ ...prev, note: "" }));
      }
    } catch {}
  }, []);

  const anyModalOpen = Boolean(
    inspectPayload ||
      treeModalTarget ||
      filterModalOpen ||
      welcomeOpen ||
      addRootOpen ||
      pendingRemoveRoot ||
      noteTarget ||
      tourOpen ||
      pendingDropChoice ||
      pendingDiscardIntent ||
      screensaverActive ||
      watermarkTarget ||
      rambushOpen ||
      rambushTeaserOpen ||
      wmBatchConfirm ||
      newPlaylistDraft ||
      (trackStudioState && !coverPicker) ||
      (bigPlayerOpen && !trackStudioState && !coverPicker)
  );

  const screensaverDesktopFsRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.pywebview) return undefined;
    let cancelled = false;
    if (screensaverActive) {
      fetch("/api/desktop-fullscreen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullscreen: true, topmost: true }),
      })
        .then((res) => (res.ok ? res.json().catch(() => null) : null))
        .then((data) => {
          if (data?.ok) {
            window.dispatchEvent(new CustomEvent("hm:desktop-fs-sync", { detail: Boolean(data.fullscreen) }));
            if (cancelled) {
              fetch("/api/desktop-fullscreen", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ fullscreen: false, topmost: false }),
              })
                .then((r) => (r.ok ? r.json().catch(() => null) : null))
                .then((d) => {
                  if (d?.ok) window.dispatchEvent(new CustomEvent("hm:desktop-fs-sync", { detail: Boolean(d.fullscreen) }));
                })
                .catch(() => {});
            } else {
              screensaverDesktopFsRef.current = true;
            }
          }
        })
        .catch(() => {});
    } else if (screensaverDesktopFsRef.current) {
      screensaverDesktopFsRef.current = false;
      fetch("/api/desktop-fullscreen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullscreen: false, topmost: false }),
      })
        .then((res) => (res.ok ? res.json().catch(() => null) : null))
        .then((data) => {
          if (data?.ok) {
            window.dispatchEvent(new CustomEvent("hm:desktop-fs-sync", { detail: Boolean(data.fullscreen) }));
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [screensaverActive]);

  useEffect(() => {
    return () => {
      if (screensaverDesktopFsRef.current) {
        screensaverDesktopFsRef.current = false;
        fetch("/api/desktop-fullscreen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fullscreen: false, topmost: false }),
        }).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_wall_tree_v3", JSON.stringify(wallTree));
    } catch {}
  }, [wallTree]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_wall_gap_v3", String(seamGap));
    } catch {}
  }, [seamGap]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_user_presets_v2", JSON.stringify(userPresets));
    } catch {}
  }, [userPresets]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_wall_presets_v3", JSON.stringify(userWallPresets));
    } catch {}
  }, [userWallPresets]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_folder_combos_v4", JSON.stringify(folderCombos));
    } catch {}
  }, [folderCombos]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_screensaver_min_v1", String(screensaverMin));
    } catch {}
  }, [screensaverMin]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_screensaver_src_v1", screensaverSource);
    } catch {}
  }, [screensaverSource]);

  // Global Whole-PC Idle + Active-Tab Screensaver Controller
  useEffect(() => {
    if (screensaverMin <= 0) {
      setScreensaverActive(false);
      return;
    }

    if (!screensaverActive) {
      lastTabInputAtRef.current = Date.now();
      const bump = () => {
        lastTabInputAtRef.current = Date.now();
      };
      const onVis = () => {
        if (document.visibilityState === "visible") {
          lastTabInputAtRef.current = Date.now();
        }
      };

      window.addEventListener("pointerdown", bump, { passive: true });
      window.addEventListener("mousemove", bump, { passive: true });
      window.addEventListener("keydown", bump, { passive: true });
      window.addEventListener("wheel", bump, { passive: true });
      window.addEventListener("touchstart", bump, { passive: true });
      document.addEventListener("visibilitychange", onVis);

      const isDesktopShell = typeof window !== "undefined" && Boolean(window.pywebview);
      const targetMs = screensaverMin * 60 * 1000;
      let cancelled = false;
      let activeIdleCtrl = null;
      const timer = setInterval(async () => {
        if (drawerOpen || rambushOpen || anyModalOpen || document.fullscreenElement || desktopFsActive) {
          lastTabInputAtRef.current = Date.now();
          return;
        }
        if (!isDesktopShell && document.visibilityState !== "visible") return;
        const activeVideo = document.querySelector(".cb-lightbox-backdrop video, .lb-root video");
        if (activeVideo && !activeVideo.paused && !activeVideo.ended) {
          lastTabInputAtRef.current = Date.now();
          return;
        }
        const tabIdle = Date.now() - lastTabInputAtRef.current;
        if (tabIdle < targetMs - 1500) return;

        let effectiveIdle = tabIdle;
        try {
          activeIdleCtrl?.abort();
          activeIdleCtrl = new AbortController();
          const res = await fetch("/api/idle", { signal: activeIdleCtrl.signal });
          if (cancelled) return;
          if (res.ok) {
            const data = await res.json();
            if (cancelled) return;
            if (data?.supported && typeof data.idle_ms === "number" && data.idle_ms >= 0) {
              effectiveIdle = Math.min(tabIdle, data.idle_ms);
            }
          }
        } catch {}
        if (cancelled) return;

        const latestTabIdle = Date.now() - lastTabInputAtRef.current;
        if (
          (isDesktopShell || document.visibilityState === "visible") &&
          !document.fullscreenElement &&
          !desktopFsActive &&
          latestTabIdle >= targetMs &&
          effectiveIdle >= targetMs
        ) {
          setScreensaverActive(true);
        }
      }, 4000);

      return () => {
        cancelled = true;
        activeIdleCtrl?.abort();
        clearInterval(timer);
        window.removeEventListener("pointerdown", bump);
        window.removeEventListener("mousemove", bump);
        window.removeEventListener("keydown", bump);
        window.removeEventListener("wheel", bump);
        window.removeEventListener("touchstart", bump);
        document.removeEventListener("visibilitychange", onVis);
      };
    }

    // Active Screensaver wake listeners (capture-phase so wake input stays clean & doesn't click behind)
    let armed = false;
    let originPos = null;
    const armTimer = setTimeout(() => {
      armed = true;
    }, 520);

    const dismiss = (e) => {
      if (!armed) return;
      if (e && typeof e.preventDefault === "function") {
        e.preventDefault();
        e.stopPropagation();
      }
      lastTabInputAtRef.current = Date.now();
      setScreensaverActive(false);
    };

    const onMove = (e) => {
      if (!armed) return;
      if (!originPos) {
        originPos = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.hypot(e.clientX - originPos.x, e.clientY - originPos.y) > 14) {
        lastTabInputAtRef.current = Date.now();
        setScreensaverActive(false);
      }
    };

    const isDesktopShell = typeof window !== "undefined" && Boolean(window.pywebview);
    const onVisHide = () => {
      if (!isDesktopShell && document.visibilityState !== "visible") {
        lastTabInputAtRef.current = Date.now();
        setScreensaverActive(false);
      }
    };

    window.addEventListener("keydown", dismiss, true);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("wheel", dismiss, { capture: true, passive: false });
    window.addEventListener("touchstart", dismiss, true);
    window.addEventListener("mousemove", onMove, true);
    document.addEventListener("visibilitychange", onVisHide);

    return () => {
      clearTimeout(armTimer);
      window.removeEventListener("keydown", dismiss, true);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("wheel", dismiss, true);
      window.removeEventListener("touchstart", dismiss, true);
      window.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("visibilitychange", onVisHide);
    };
  }, [screensaverMin, screensaverActive, drawerOpen, desktopFsActive, rambushOpen, anyModalOpen]);

  // Fetch gallery metadata (reusable for manual refresh + throttled focus sync)
  const showToastRef = useRef(curation?.showToast);
  showToastRef.current = curation?.showToast;

  // Unified Music Library state (mounted via roots_config.json with kind="music"|"hybrid")
  const audioPlayer = useAudioPlaybackStatus();
  const [audioTracks, setAudioTracks] = useState([]);
  const [audioFolders, setAudioFolders] = useState([]);
  const [audioFoldersByRoot, setAudioFoldersByRoot] = useState({});
  const [audioNeedsSetup, setAudioNeedsSetup] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [waveformStatus, setWaveformStatus] = useState(null);
  const [addRootDefaultKind, setAddRootDefaultKind] = useState("visual");
  const [crossModePrompt, setCrossModePrompt] = useState(null);
  const lastVisualModeRef = useRef("classic");
  const audioLoadedOnceRef = useRef(false);
  const audioRefreshInFlightRef = useRef(false);
  const pendingAudioRefreshRef = useRef(false);
  const wmPollTimerRef = useRef(null);
  const [musicFolderFilter, setMusicFolderFilter] = useState(() => {
    try {
      return localStorage.getItem("argon_cb_music_folder_v1") || "ALL";
    } catch {
      return "ALL";
    }
  });

  useEffect(() => {
    if (appMode === "classic" || appMode === "conveyor" || appMode === "slideshow") {
      lastVisualModeRef.current = appMode;
    }
  }, [appMode]);

  useEffect(() => {
    try {
      localStorage.setItem("argon_cb_music_folder_v1", musicFolderFilter || "ALL");
    } catch {}
  }, [musicFolderFilter]);

  const refreshAudioLibrary = useCallback(async ({ silent = false } = {}) => {
    if (audioRefreshInFlightRef.current) {
      pendingAudioRefreshRef.current = true;
      return;
    }
    audioRefreshInFlightRef.current = true;
    setAudioLoading(true);
    let done = false;
    let pollTimer = null;
    const pollCtrl = new AbortController();
    const delayTimer = setTimeout(() => {
      if (done) return;
      const poll = async () => {
        if (done) return;
        try {
          const sr = await fetch("/api/roots/scan-status", { cache: "no-store", signal: pollCtrl.signal });
          const sd = sr.ok ? await sr.json() : null;
          if (!done && sd?.active) {
            setScanOverlayStatus(sd);
          }
        } catch {}
      };
      poll();
      pollTimer = setInterval(poll, 180);
    }, 450);

    try {
      const r = await fetch("/api/audio/tracks", { cache: "no-store" });
      const d = r.ok ? await r.json() : null;
      if (d?.ok) {
        setAudioTracks(Array.isArray(d.tracks) ? d.tracks : []);
        setAudioFolders(Array.isArray(d.folders) ? d.folders : []);
        if (d.folders_by_root && typeof d.folders_by_root === "object") {
          setAudioFoldersByRoot(d.folders_by_root);
        } else {
          setAudioFoldersByRoot({});
        }
        if (Array.isArray(d.roots)) {
          setRoots(d.roots);
        }
        if (d.waveformStatus) {
          setWaveformStatus(d.waveformStatus);
        }
        setAudioNeedsSetup(Boolean(d.needs_setup));
        audioLoadedOnceRef.current = true;
        if (!silent) {
          const cnt = Array.isArray(d.tracks) ? d.tracks.length : 0;
          showToastRef.current?.(`Music Vault synced · ${cnt} ${cnt === 1 ? "track" : "tracks"}`);
        }
      }
    } catch {
      if (!silent) showToastRef.current?.("Could not scan Music Vault");
    } finally {
      done = true;
      pollCtrl.abort();
      clearTimeout(delayTimer);
      if (pollTimer) clearInterval(pollTimer);
      setScanOverlayStatus(null);
      setAudioLoading(false);
      audioRefreshInFlightRef.current = false;
      if (pendingAudioRefreshRef.current) {
        pendingAudioRefreshRef.current = false;
        setTimeout(() => {
          refreshAudioLibrary({ silent: true });
        }, 40);
      }
    }
  }, []);

  const handleOpenMountMusicModal = useCallback(() => {
    setAddRootDefaultKind("music");
    setAddRootOpen(true);
  }, []);

  const handlePrioritizeWaveform = useCallback(async (track) => {
    if (!track?.filename || track.waveform_ready) return;
    try {
      const res = await fetch("/api/audio/waveform-priority", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root_id: track.root_id || "",
          subfolder: track.subfolder || "",
          filename: track.filename,
          immediate: true,
        }),
      });
      const data = res.ok ? await res.json() : null;
      if (data?.ok && Array.isArray(data.updated) && data.updated.length > 0) {
        const patchMap = new Map(data.updated.map((u) => [u.id, u.waveform_peaks]));
        setAudioTracks((prev) =>
          prev.map((t) =>
            patchMap.has(t.id)
              ? { ...t, waveform_peaks: patchMap.get(t.id), waveform_ready: true }
              : t
          )
        );
      }
    } catch {}
  }, []);

  const handleRevealAudioTrack = useCallback(async (track) => {
    if (!track?.filename) return;
    try {
      await fetch("/api/open-explorer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root_id: track.root_id || "",
          subfolder: track.subfolder || "",
          filename: track.filename || "",
        }),
      });
    } catch {}
  }, []);

  const handleClearStagedCover = useCallback(() => {
    setStagedStudioCover((prev) => {
      if (prev?.isObjectUrl && prev?.url) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {}
      }
      return null;
    });
  }, []);

  const handleStageLocalCover = useCallback((track, file) => {
    if (!track || !file) return;
    const objUrl = URL.createObjectURL(file);
    setStagedStudioCover((prev) => {
      if (prev?.isObjectUrl && prev?.url) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {}
      }
      return {
        trackId: track.id,
        url: objUrl,
        label: file.name,
        isObjectUrl: true,
        nonce: Date.now(),
      };
    });
  }, []);

  const handleOpenWatermarkStudio = useCallback(
    (item = null) => {
      const isWatermarkedOut = (it) => {
        const sub = String(it?.subfolder || "").replace(/\\/g, "/").toLowerCase();
        const fn = String(it?.filename || "").toLowerCase();
        return sub === "watermark" || sub.endsWith("/watermark") || /_wm\.[a-z0-9]+$/.test(fn);
      };
      const candidate =
        item && item.media_type !== "video"
          ? item
          : (rawItems || []).find((it) => it && it.media_type !== "video" && !isWatermarkedOut(it)) ||
            (rawItems || []).find((it) => it && it.media_type !== "video") ||
            null;
      if (!candidate) {
        curation?.showToast?.("No image available to preview in Watermark Studio");
        return;
      }
      setRadialMenu(null);
      setWatermarkTarget(candidate);
    },
    [rawItems, curation]
  );

  const handleOpenTrackStudio = useCallback(
    (track, explicitList = null) => {
      if (!track) return;
      const list =
        Array.isArray(explicitList) && explicitList.length > 0
          ? explicitList
          : filterAndSortAudioTracks(audioTracks, {
              folderFilter: musicFolderFilter,
              folderCombos,
              searchQuery: musicFilterState.search,
              searchFavOnly: musicFilterState.searchFavOnly,
              searchAllFolders: musicFilterState.searchAllFolders,
              advancedFilter: musicFilterState.advancedFilter,
              sortBy,
              favSet,
              pinSet,
              purgatorySet,
              notesMap,
              folderRules,
              bypassFolderRules,
            });
      const baseList = list.some((t) => t?.id === track.id) ? list : [track, ...list];
      handleClearStagedCover();
      setCoverPicker(null);
      setTrackStudioState({
        trackId: track.id,
        listIds: baseList.map((t) => t.id).filter(Boolean),
      });
    },
    [
      audioTracks,
      musicFolderFilter,
      folderCombos,
      musicFilterState,
      sortBy,
      favSet,
      pinSet,
      purgatorySet,
      notesMap,
      folderRules,
      bypassFolderRules,
      handleClearStagedCover,
    ]
  );

  const [bigPlayerTrackRevision, setBigPlayerTrackRevision] = useState({
    nonce: 0,
    trackId: "",
    oldId: "",
    detail: null,
  });

  const handleTrackStudioUpdated = useCallback(
    (updatedTrack, oldId = null, updatedDetail = null) => {
      if (!updatedTrack) return;
      const matchId = oldId || updatedTrack.id;
      setAudioTracks((prev) => {
        const exists = prev.some((t) => t?.id === matchId);
        if (!exists) return prev;
        return prev.map((t) => (t?.id === matchId ? { ...t, ...updatedTrack } : t));
      });
      audioController.updateTrackMeta(updatedTrack, oldId);
      setBigPlayerTrackRevision((prev) => ({
        nonce: (prev?.nonce || 0) + 1,
        trackId: updatedTrack.id || "",
        oldId: oldId || "",
        detail: updatedDetail || null,
      }));

      if (oldId && oldId !== updatedTrack.id) {
        curation?.migrateCurationKeys?.([
          {
            oldKey: oldId,
            newKey: updatedTrack.id,
            filename: updatedTrack.filename,
            subfolder: updatedTrack.subfolder || "",
            root_id: updatedTrack.root_id || "root_1",
          },
        ]);
        playlistStore.migrateTrackIds([[oldId, updatedTrack.id]]);
        setTrackStudioState((prev) =>
          prev
            ? {
                trackId: prev.trackId === oldId ? updatedTrack.id : prev.trackId,
                listIds: (prev.listIds || []).map((id) => (id === oldId ? updatedTrack.id : id)),
              }
            : prev
        );
      }
    },
    [curation]
  );

  const handleStartCoverPicker = useCallback(
    (track) => {
      if (!track) return;
      setCoverPicker({
        track,
        prevFolderFilter: folderFilter,
        pickedItem: null,
      });
    },
    [folderFilter]
  );

  const handleCancelCoverPicker = useCallback(() => {
    setCoverPicker((prev) => {
      if (prev && prev.prevFolderFilter !== undefined) {
        setFolderFilter(prev.prevFolderFilter);
      }
      return null;
    });
  }, []);

  const handleConfirmGalleryCover = useCallback(
    (pickedItem) => {
      if (!pickedItem) return;
      const cur = coverPicker;
      if (!cur) {
        setCoverPicker(null);
        return;
      }
      if (cur.prevFolderFilter !== undefined) {
        setFolderFilter(cur.prevFolderFilter);
      }
      const mediaUrl = getMediaUrl(pickedItem);
      setStagedStudioCover((old) => {
        if (old?.isObjectUrl && old?.url) {
          try {
            URL.revokeObjectURL(old.url);
          } catch {}
        }
        return {
          trackId: cur.track.id,
          url: mediaUrl,
          label: pickedItem.filename || "Gallery Image",
          isObjectUrl: false,
          nonce: Date.now(),
        };
      });
      setCoverPicker(null);
    },
    [coverPicker]
  );

  const handlePlayTracksNext = useCallback((itemsOrOne) => {
    const arr = (Array.isArray(itemsOrOne) ? itemsOrOne : [itemsOrOne]).filter((t) => t?.id);
    if (arr.length === 0) return;
    const res = audioController.enqueueNext(arr);
    const singleTitle = arr[0].title || arr[0].filename;
    if (res.alreadyCurrent && arr.length === 1) {
      showToastRef.current?.(`"${singleTitle}" is already playing`);
    } else if (arr.length === 1 && res.moved > 0) {
      showToastRef.current?.(`Moved "${singleTitle}" to play next`);
    } else if (arr.length === 1) {
      showToastRef.current?.(`Playing "${singleTitle}" next`);
    } else {
      const movedNote = res.moved > 0 ? ` (${res.moved} moved)` : "";
      showToastRef.current?.(`Queued ${res.added + res.moved} tracks to play next${movedNote}`);
    }
  }, []);

  const handleAddTracksToQueue = useCallback((itemsOrOne) => {
    const arr = (Array.isArray(itemsOrOne) ? itemsOrOne : [itemsOrOne]).filter((t) => t?.id);
    if (arr.length === 0) return;
    const res = audioController.enqueueEnd(arr);
    const singleTitle = arr[0].title || arr[0].filename;
    if (res.added === 0) {
      showToastRef.current?.(
        arr.length === 1
          ? `"${singleTitle}" is already in Queue`
          : "All selected tracks are already in Queue"
      );
    } else if (res.skipped > 0) {
      showToastRef.current?.(
        `Added ${res.added} track${res.added === 1 ? "" : "s"} to Queue (${res.skipped} already in Queue)`
      );
    } else {
      showToastRef.current?.(
        `Added ${res.added} track${res.added === 1 ? "" : "s"} to Queue`
      );
    }
  }, []);

  const handleToggleTracksInPlaylist = useCallback(
    async (playlist, itemsOrOne, playAfter = false) => {
      if (!playlist?.id) return;
      const arr = (Array.isArray(itemsOrOne) ? itemsOrOne : [itemsOrOne]).filter((t) => t?.id);
      if (arr.length === 0) return;
      const existing = new Set(playlist.track_ids || []);

      if (playAfter) {
        const missingIds = arr.map((t) => t.id).filter((id) => !existing.has(id));
        let updatedIds = Array.isArray(playlist.track_ids) ? [...playlist.track_ids] : [];
        if (missingIds.length > 0) {
          const res = await playlistStore.modifyTracks(playlist.id, { add: missingIds });
          if (res.ok && Array.isArray(res.playlist?.track_ids)) {
            updatedIds = res.playlist.track_ids;
          } else {
            updatedIds = [...updatedIds, ...missingIds];
          }
        }
        const byId = new Map(audioTracks.map((t) => [t.id, t]));
        const resolved = updatedIds.map((id) => byId.get(id)).filter(Boolean);
        if (resolved.length === 0) {
          showToastRef.current?.(`"${playlist.name}" has no playable tracks`);
          return;
        }
        const focusIdx = Math.max(
          0,
          resolved.findIndex((t) => t.id === arr[0].id)
        );
        audioController.setQueue(resolved, {
          startIndex: focusIdx,
          autoplay: true,
          lockQueue: true,
          sourceLabel: `Playlist: ${playlist.name}`,
        });
        showToastRef.current?.(
          missingIds.length > 0
            ? `Added to "${playlist.name}" & playing`
            : `Playing "${playlist.name}"`
        );
        return;
      }

      if (arr.length === 1 && existing.has(arr[0].id)) {
        const res = await playlistStore.modifyTracks(playlist.id, { remove: [arr[0].id] });
        if (res.ok) {
          showToastRef.current?.(`Removed from "${playlist.name}"`);
        }
        return;
      }
      const ids = arr.map((t) => t.id);
      const res = await playlistStore.modifyTracks(playlist.id, { add: ids });
      if (res.ok) {
        showToastRef.current?.(
          res.addedCount > 0
            ? `Added ${res.addedCount} track${res.addedCount === 1 ? "" : "s"} to "${playlist.name}"`
            : `Already in "${playlist.name}"`
        );
      }
    },
    [audioTracks]
  );

  const handlePlayPlaylistFromRadial = useCallback(
    (playlist, appendOnly = false) => {
      if (!playlist?.id) return;
      const byId = new Map(audioTracks.map((t) => [t.id, t]));
      const resolved = (playlist.track_ids || []).map((id) => byId.get(id)).filter(Boolean);
      if (resolved.length === 0) {
        showToastRef.current?.(`"${playlist.name}" has no playable tracks`);
        return;
      }
      if (appendOnly) {
        const res = audioController.enqueueEnd(resolved);
        showToastRef.current?.(
          res.added > 0
            ? `Added ${res.added} track${res.added === 1 ? "" : "s"} from "${playlist.name}" to Queue`
            : `All tracks from "${playlist.name}" are already in Queue`
        );
        return;
      }
      audioController.setQueue(resolved, {
        startIndex: 0,
        autoplay: true,
        lockQueue: true,
        sourceLabel: `Playlist: ${playlist.name}`,
      });
      showToastRef.current?.(`Playing "${playlist.name}" (${resolved.length} tracks)`);
    },
    [audioTracks]
  );

  const handleOpenCreatePlaylist = useCallback((itemsOrOne) => {
    const arr = (Array.isArray(itemsOrOne) ? itemsOrOne : [itemsOrOne]).filter((t) => t?.id);
    setNewPlaylistDraft({
      tracks: arr,
      name: "",
    });
  }, []);

  const handleSubmitNewPlaylistDraft = useCallback(
    async (e) => {
      e?.preventDefault?.();
      if (!newPlaylistDraft) return;
      const cleanName = String(newPlaylistDraft.name || "").trim();
      if (!cleanName) return;
      const ids = (newPlaylistDraft.tracks || []).map((t) => t.id).filter(Boolean);
      const res = await playlistStore.create(cleanName, ids);
      if (res.ok) {
        showToastRef.current?.(
          `Created playlist "${res.playlist.name}" (${ids.length} track${ids.length === 1 ? "" : "s"})`
        );
        setNewPlaylistDraft(null);
      } else {
        showToastRef.current?.(res.error || "Could not create playlist");
      }
    },
    [newPlaylistDraft]
  );

  const handleOpenPlaylistStudio = useCallback(() => {
    setBigPlayerOpen(true);
    setRequestedQueueTab({ tab: "playlists", nonce: Date.now() });
  }, []);

  const refreshLibrary = useCallback(async ({ silent = false } = {}) => {
    if (refreshInFlightRef.current) {
      pendingSseRefreshRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    if (!silent) setLibraryRefreshing(true);

    let done = false;
    let pollTimer = null;
    const pollCtrl = new AbortController();
    const delayTimer = setTimeout(() => {
      if (done) return;
      const poll = async () => {
        if (done) return;
        try {
          const sr = await fetch("/api/roots/scan-status", { cache: "no-store", signal: pollCtrl.signal });
          const sd = sr.ok ? await sr.json() : null;
          if (!done && sd?.active) {
            setScanOverlayStatus(sd);
          }
        } catch {}
      };
      poll();
      pollTimer = setInterval(poll, 180);
    }, 450);

    try {
      const r = await fetch("/api/images", { cache: "no-store" });
      const d = r.ok ? await r.json() : null;
      if (d) {
        if (Array.isArray(d.images)) {
          setRawItems(d.images);
        }
        if (Array.isArray(d.folders)) {
          setExtraFolders(d.folders);
        }
        if (d.folders_by_root && typeof d.folders_by_root === "object") {
          setExtraFoldersByRoot(d.folders_by_root);
        } else if (Array.isArray(d.folders)) {
          const rid = d.roots?.[0]?.id || "root_1";
          setExtraFoldersByRoot({ [rid]: d.folders });
        }
        if (Array.isArray(d.roots)) {
          setRoots(d.roots);
        }
        if (typeof d.active_root_path === "string") {
          setActiveRootPath(d.active_root_path);
        }
        setRootsLoaded(true);
        lastLibrarySyncRef.current = Date.now();
        if (!silent) {
          const folderCount = Array.isArray(d.scoped_folders)
            ? d.scoped_folders.length
            : Array.isArray(d.folders)
            ? d.folders.length
            : 0;
          const imgCount = Array.isArray(d.images) ? d.images.length : 0;
          showToastRef.current?.(`Synced · ${folderCount} folders · ${imgCount} files`);
        }
      }
    } catch {
      setRootsLoaded(true);
      if (!silent) showToastRef.current?.("Could not refresh folders");
    } finally {
      done = true;
      pollCtrl.abort();
      clearTimeout(delayTimer);
      if (pollTimer) clearInterval(pollTimer);
      setScanOverlayStatus(null);
      refreshInFlightRef.current = false;
      if (!silent) setLibraryRefreshing(false);
      if (pendingSseRefreshRef.current) {
        pendingSseRefreshRef.current = false;
        setTimeout(() => {
          refreshLibrary({ silent: true });
        }, 40);
      }
    }
  }, []);

  const handleRequestBatchWatermark = useCallback(
    (targets = []) => {
      const imgs = (targets || []).filter((it) => it && it.media_type !== "video");
      if (imgs.length === 0) {
        curation?.showToast?.("No watermarkable images in selection");
        return;
      }
      setRadialMenu(null);
      setWmBatchConfirm({
        mode: "items",
        items: imgs.map((it) => ({
          root_id: it.root_id || "",
          subfolder: it.subfolder || "",
          filename: it.filename || "",
        })),
        count: imgs.length,
      });
    },
    [curation]
  );

  const handleRequestFolderWatermark = useCallback(
    ({ rootId, subfolder = "", name = "Folder" }) => {
      const norm = (s) => {
        const v = String(s || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
        return v === "(Root)" ? "" : v;
      };
      const normSub = norm(subfolder);
      const count = (rawItems || []).filter((it) => {
        if (!it || it.media_type === "video") return false;
        if ((it.root_id || "") !== (rootId || "")) return false;
        return norm(it.subfolder) === normSub;
      }).length;
      if (count <= 0) {
        curation?.showToast?.(`No images directly inside "${name}"`);
        return;
      }
      setWmBatchConfirm({
        mode: "folder",
        rootId: rootId || "",
        subfolder: normSub,
        name,
        count,
      });
    },
    [rawItems, curation]
  );

  const handleConfirmWmBatch = useCallback(
    async (presetId) => {
      const req = wmBatchConfirm;
      if (!req) return;
      setWmBatchConfirm(null);
      try {
        const res = await fetch("/api/watermarks/batch/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            req.mode === "folder"
              ? { mode: "folder", root_id: req.rootId, subfolder: req.subfolder, preset_id: presetId }
              : { mode: "items", items: req.items, preset_id: presetId }
          ),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          curation?.showToast?.(data.error || "Could not start watermark batch");
          return;
        }
        setWmBatchStatus({
          active: true,
          done: 0,
          total: data.total || req.count,
          current: "",
          target_label: data.target_label || req.name || "Images",
        });
        if (wmPollTimerRef.current) {
          clearTimeout(wmPollTimerRef.current);
          wmPollTimerRef.current = null;
        }
        let wmPollAlive = true;
        const poll = async () => {
          if (!wmPollAlive) return;
          try {
            const sr = await fetch("/api/watermarks/batch/status", { cache: "no-store" });
            const st = await sr.json().catch(() => ({}));
            if (st.active) {
              setWmBatchStatus(st);
              wmPollTimerRef.current = setTimeout(poll, 240);
            } else {
              wmPollAlive = false;
              wmPollTimerRef.current = null;
              setWmBatchStatus(null);
              refreshLibrary({ silent: true });
              const saved = Number(st.saved) || 0;
              const failed = Number(st.failed) || 0;
              curation?.showToast?.(
                failed > 0
                  ? `Watermarked ${saved} image(s) into watermark/ (${failed} failed)`
                  : `Watermarked ${saved} image(s) into watermark/`
              );
            }
          } catch {
            wmPollAlive = false;
            wmPollTimerRef.current = null;
            setWmBatchStatus(null);
          }
        };
        wmPollTimerRef.current = setTimeout(poll, 240);
      } catch (err) {
        curation?.showToast?.(err?.message || "Watermark batch failed");
      }
    },
    [wmBatchConfirm, curation, refreshLibrary]
  );

  useEffect(() => {
    return () => {
      if (wmPollTimerRef.current) {
        clearTimeout(wmPollTimerRef.current);
        wmPollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    refreshLibrary({ silent: true });
    const onFocusSync = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLibrarySyncRef.current > 8000) {
        refreshLibrary({ silent: true });
      }
    };
    window.addEventListener("focus", onFocusSync);
    document.addEventListener("visibilitychange", onFocusSync);
    return () => {
      window.removeEventListener("focus", onFocusSync);
      document.removeEventListener("visibilitychange", onFocusSync);
    };
  }, [refreshLibrary]);

  const handleChangeRootKind = useCallback(
    async (rootId, nextKind) => {
      try {
        const res = await fetch("/api/roots/set-kind", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ rootId, kind: nextKind }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          showToastRef.current?.(data?.error || "Could not change Library Type");
          return data;
        }
        lastMutationAtRef.current = Date.now();
        if (Array.isArray(data.roots)) setRoots(data.roots);
        await refreshLibrary({ silent: true });
        if (nextKind === "music" || nextKind === "hybrid" || audioLoadedOnceRef.current) {
          await refreshAudioLibrary({ silent: true });
        }
        const label = data.root?.label || "Root";
        const tag = nextKind === "hybrid" ? "Hybrid" : nextKind === "music" ? "Music" : "Visual";
        showToastRef.current?.(`"${label}" is now a ${tag} Library`);
        return data;
      } catch {
        showToastRef.current?.("Could not change Library Type");
        return { ok: false };
      }
    },
    [refreshLibrary, refreshAudioLibrary]
  );

  const musicCapableRoots = useMemo(
    () => roots.filter((r) => rootSupportsWorld(r, "music")),
    [roots]
  );
  const musicCapableRootsCountRef = useRef(0);
  musicCapableRootsCountRef.current = musicCapableRoots.length;

  useEffect(() => {
    if (rootsLoaded && musicCapableRoots.length > 0 && !audioLoadedOnceRef.current) {
      refreshAudioLibrary({ silent: true });
    }
  }, [rootsLoaded, musicCapableRoots.length, refreshAudioLibrary]);

  // Live background folder watcher SSE + waveform warmup subscription
  useEffect(() => {
    if (typeof EventSource === "undefined") return undefined;
    const es = new EventSource("/api/events");
    const onLibraryChanged = (ev) => {
      if (Date.now() - lastMutationAtRef.current < 3500) return;
      if (refreshInFlightRef.current) {
        pendingSseRefreshRef.current = true;
        return;
      }
      let info = {};
      try {
        info = JSON.parse(ev.data || "{}");
      } catch {}
      refreshLibrary({ silent: true }).then(() => {
        if ((info.added || 0) > 0 && Date.now() - lastMutationAtRef.current > 3500) {
          showToastRef.current?.(
            `Synced ${info.added} new ${info.added === 1 ? "file" : "files"}`
          );
        }
      });
      if (audioLoadedOnceRef.current || musicCapableRootsCountRef.current > 0) {
        refreshAudioLibrary({ silent: true });
      }
    };
    const onWaveformProgress = (ev) => {
      let info = null;
      try {
        info = JSON.parse(ev.data || "{}");
      } catch {}
      if (!info) return;
      setWaveformStatus({
        done: Number(info.done) || 0,
        total: Number(info.total) || 0,
        active: Boolean(info.active),
      });
      if (Array.isArray(info.updated) && info.updated.length > 0) {
        const patchMap = new Map(info.updated.map((u) => [u.id, u.waveform_peaks]));
        setAudioTracks((prev) =>
          prev.map((t) =>
            patchMap.has(t.id)
              ? { ...t, waveform_peaks: patchMap.get(t.id), waveform_ready: true }
              : t
          )
        );
      }
    };
    es.addEventListener("library-changed", onLibraryChanged);
    es.addEventListener("audio-waveform-progress", onWaveformProgress);
    return () => {
      es.removeEventListener("library-changed", onLibraryChanged);
      es.removeEventListener("audio-waveform-progress", onWaveformProgress);
      es.close();
    };
  }, [refreshLibrary, refreshAudioLibrary]);

  const rawItemMap = useMemo(() => {
    const map = new Map();
    for (let i = 0; i < rawItems.length; i++) {
      map.set(itemKey(rawItems[i]), rawItems[i]);
    }
    return map;
  }, [rawItems]);

  const audioTrackMap = useMemo(() => {
    const map = new Map();
    for (let i = 0; i < audioTracks.length; i++) {
      map.set(itemKey(audioTracks[i]), audioTracks[i]);
    }
    return map;
  }, [audioTracks]);

  const liveDuplicateInfo = useMemo(() => {
    const countWorld = (groups, map) => {
      let n = 0;
      const itemToGroup = new Map();
      for (let i = 0; i < groups.length; i += 1) {
        const g = groups[i];
        const liveMembers = [];
        const keys = Array.isArray(g.keys) ? g.keys : [];
        for (let j = 0; j < keys.length; j += 1) {
          const k = keys[j];
          if (purgatorySet && purgatorySet.has(k)) continue;
          const it = map.get(k);
          if (it && !isItemMutedInView(it, "ALL", folderRules, { bypassFolderRules })) {
            liveMembers.push(it);
          }
        }
        if (liveMembers.length >= 2) {
          n += 1;
          for (let j = 0; j < liveMembers.length; j += 1) {
            itemToGroup.set(itemKey(liveMembers[j]), liveMembers);
          }
        }
      }
      return { count: n, itemToGroup };
    };
    const vis = countWorld(dupScanData.visualGroups || [], rawItemMap);
    const mus = countWorld(dupScanData.musicGroups || [], audioTrackMap);
    return {
      totalCount: vis.count + mus.count,
      visualCount: vis.count,
      musicCount: mus.count,
      visualItemToGroup: vis.itemToGroup,
      musicItemToGroup: mus.itemToGroup,
    };
  }, [
    dupScanData.visualGroups,
    dupScanData.musicGroups,
    rawItemMap,
    audioTrackMap,
    purgatorySet,
    folderRules,
    bypassFolderRules,
  ]);

  // Background incremental duplicate check so sidebar Duplicates badge stays live
  useEffect(() => {
    if (!rootsLoaded) return undefined;
    if (rawItems.length === 0 && audioTracks.length === 0) {
      setDupScanData((prev) => ({
        ...prev,
        loading: false,
        visualGroups: [],
        musicGroups: [],
      }));
      return undefined;
    }
    const delayMs = dupScanData.scanned ? 1200 : 350;
    const t = setTimeout(() => {
      refreshDuplicates({ force: false, bumpSeq: false });
    }, delayMs);
    return () => clearTimeout(t);
  }, [rootsLoaded, roots.length, rawItems.length, audioTracks.length, refreshDuplicates]);

  const folders = useMemo(
    () =>
      flattenQuickFolderEntries(
        rawItems,
        favSet,
        purgatorySet,
        roots.filter((r) => rootSupportsWorld(r, "visual")),
        extraFoldersByRoot
      ),
    [rawItems, favSet, purgatorySet, roots, extraFoldersByRoot]
  );

  const musicFolderEntries = useMemo(
    () =>
      flattenQuickFolderEntries(
        audioTracks,
        favSet,
        purgatorySet,
        musicCapableRoots,
        audioFoldersByRoot
      ),
    [audioTracks, favSet, purgatorySet, musicCapableRoots, audioFoldersByRoot]
  );

  // Prune stale Purgatory keys safely across BOTH Visual & Music worlds
  useEffect(() => {
    if (!rootsLoaded || !curation?.prunePurgatory) return;
    if (rawItems.length === 0 && audioTracks.length === 0) return;
    if (musicCapableRoots.length > 0 && !audioLoadedOnceRef.current) return;
    const valid = new Set([...rawItemMap.keys(), ...audioTrackMap.keys()]);
    curation.prunePurgatory(valid);
  }, [
    rootsLoaded,
    rawItems.length,
    audioTracks.length,
    musicCapableRoots.length,
    rawItemMap,
    audioTrackMap,
    curation?.prunePurgatory,
  ]);

  // Trigger top-bar Purgatory arrival flash pulse whenever staged prints beam in
  useEffect(() => {
    if (!curation?.purgatoryPulseNonce) return;
    setPurgatoryPulsing(true);
    const timer = setTimeout(() => setPurgatoryPulsing(false), 680);
    return () => clearTimeout(timer);
  }, [curation?.purgatoryPulseNonce]);

  const purgatoryVisualItems = useMemo(() => {
    if (!purgatorySet || purgatorySet.size === 0) return [];
    const list = rawItems.filter((it) => purgatorySet.has(itemKey(it)));
    list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    return list;
  }, [rawItems, purgatorySet]);

  const purgatoryAudioItems = useMemo(() => {
    if (!purgatorySet || purgatorySet.size === 0) return [];
    const list = audioTracks.filter((it) => purgatorySet.has(itemKey(it)));
    list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    return list;
  }, [audioTracks, purgatorySet]);

  const purgatoryItems = purgatoryVisualItems;

  const livePurgatoryCount = useMemo(() => {
    if (appMode === "music") return purgatoryAudioItems.length;
    if (appMode === "wall" || purgatoryOpen) {
      return purgatoryVisualItems.length + purgatoryAudioItems.length;
    }
    return purgatoryVisualItems.length;
  }, [appMode, purgatoryOpen, purgatoryVisualItems.length, purgatoryAudioItems.length]);

  const singleFilteredItems = useMemo(
    () =>
      filterAndSortItems(rawItems, folderFilter, search, activeSortBy, shuffleSeed, folderCombos, {
        favSet,
        pinSet,
        purgatorySet,
        notesMap,
        favoritesOnly: searchFavOnly,
        searchAllFolders,
        advancedFilter,
        folderRules,
        bypassFolderRules,
      }),
    [
      rawItems,
      folderFilter,
      search,
      activeSortBy,
      shuffleSeed,
      folderCombos,
      favSet,
      pinSet,
      purgatorySet,
      notesMap,
      searchFavOnly,
      searchAllFolders,
      advancedFilter,
      folderRules,
      bypassFolderRules,
    ]
  );

  const isDetailListActive = appMode === "classic" && singleCfgs.classic.layoutStyle === "detail_list";
  const isStackingActive =
    appMode === "classic"
      ? Boolean(stackBurstsByMode.classic) && !isDetailListActive
      : appMode === "conveyor"
      ? Boolean(stackBurstsByMode.conveyor)
      : false;

  const activeStackItems = useMemo(() => {
    if (!activeStackKey) return [];
    return singleFilteredItems.filter((it) => getBurstStackKey(it) === activeStackKey);
  }, [activeStackKey, singleFilteredItems]);

  const classicDisplayItems = useMemo(() => {
    if (!isStackingActive || purgatoryOpen || coverPicker) return singleFilteredItems;
    return collapseBurstStacks(singleFilteredItems, { pinSet, favSet, stackNames });
  }, [isStackingActive, purgatoryOpen, coverPicker, singleFilteredItems, pinSet, favSet, stackNames]);

  const displayStackMap = useMemo(() => {
    const map = new Map();
    if (!isStackingActive || activeStackKey || purgatoryOpen || coverPicker) return map;
    for (let i = 0; i < classicDisplayItems.length; i++) {
      const it = classicDisplayItems[i];
      if (Array.isArray(it?._stackItems) && it._stackItems.length > 1) {
        map.set(itemKey(it), it);
      }
    }
    return map;
  }, [classicDisplayItems, isStackingActive, activeStackKey, purgatoryOpen, coverPicker]);

  useEffect(() => {
    if (!activeStackKey) return;
    if (
      !isStackingActive ||
      purgatoryOpen ||
      duplicatesOpen ||
      coverPicker ||
      (appMode !== "classic" && appMode !== "conveyor") ||
      activeStackItems.length <= 1
    ) {
      setActiveStackKey(null);
      setStackRenaming(false);
      setSelectedKeys(new Set());
    }
  }, [
    activeStackKey,
    activeStackItems.length,
    isStackingActive,
    purgatoryOpen,
    duplicatesOpen,
    coverPicker,
    appMode,
  ]);

  const handleEnterBurstStack = useCallback(
    (stackItem) => {
      const sk = stackItem?._stackKey || getBurstStackKey(stackItem);
      if (!sk) return;
      setRadialMenu(null);
      setSelectedKeys(new Set());
      lastSelectedKeyRef.current = "";
      setStackRenaming(false);
      setStackNameDraft(stackNames?.[sk] || "");
      setActiveStackKey(sk);
    },
    [stackNames]
  );

  const handleExitBurstStack = useCallback(() => {
    setActiveStackKey(null);
    setStackRenaming(false);
    setSelectedKeys(new Set());
    lastSelectedKeyRef.current = "";
  }, []);

  const handleSaveStackName = useCallback(
    (nextRaw) => {
      if (!activeStackKey) return;
      const trimmed = String(nextRaw ?? stackNameDraft ?? "").trim();
      setStackNames((prev) => {
        const next = { ...prev };
        if (trimmed) next[activeStackKey] = trimmed;
        else delete next[activeStackKey];
        return next;
      });
      setStackRenaming(false);
      curation?.showToast?.(trimmed ? `Named stack "${trimmed}"` : "Cleared stack name");
    },
    [activeStackKey, stackNameDraft, curation]
  );

  const handleKeepAndPurgeRest = useCallback(
    async (keepersOrOne) => {
      if (!activeStackKey || !activeStackItems.length) return;
      const keepers = normalizeItemsArg(keepersOrOne);
      if (!keepers.length) return;
      const keepKeys = new Set(keepers.map(itemKey));
      const toPurge = activeStackItems.filter((it) => !keepKeys.has(itemKey(it)));
      if (!toPurge.length) return;
      setSelectedKeys(new Set());
      lastSelectedKeyRef.current = "";
      await handleSendToPurgatory(toPurge);
    },
    [activeStackKey, activeStackItems]
  );

  const screensaverItems = useMemo(() => {
    const livePool = rawItems.filter((it) => {
      if (purgatorySet && purgatorySet.size > 0 && purgatorySet.has(itemKey(it))) return false;
      return !isItemMutedInView(it, "ALL", folderRules, { bypassFolderRules });
    });
    if (screensaverSource === "favorites") {
      const favOnly = livePool.filter((it) => favSet?.has(itemKey(it)));
      return favOnly.length > 0 ? favOnly : livePool;
    }
    if (screensaverSource === "all") return livePool;
    return singleFilteredItems.length > 0 ? singleFilteredItems : livePool;
  }, [
    rawItems,
    purgatorySet,
    folderRules,
    bypassFolderRules,
    screensaverSource,
    favSet,
    singleFilteredItems,
  ]);

  const filterDrawerMatchCount = useMemo(() => {
    if (!presetMenuOpen) return 0;
    if (!purgatoryOpen && appMode === "music") {
      return filterAndSortAudioTracks(audioTracks, {
        folderFilter: musicFolderFilter,
        folderCombos,
        searchQuery: search,
        searchFavOnly,
        searchAllFolders,
        advancedFilter: musicFilterState.advancedFilter,
        favSet,
        pinSet,
        purgatorySet,
        notesMap,
        folderRules,
        bypassFolderRules,
      }).length;
    }
    if (purgatoryOpen) return livePurgatoryCount;
    return singleFilteredItems.length;
  }, [
    presetMenuOpen,
    purgatoryOpen,
    appMode,
    audioTracks,
    musicFolderFilter,
    folderCombos,
    search,
    searchFavOnly,
    searchAllFolders,
    musicFilterState.advancedFilter,
    favSet,
    pinSet,
    purgatorySet,
    notesMap,
    folderRules,
    bypassFolderRules,
    livePurgatoryCount,
    singleFilteredItems.length,
  ]);

  const itemOwnerLookupMap = useMemo(() => {
    const map = new Map();
    const fallbackRid = roots[0]?.id || "root_1";
    for (const it of rawItems) {
      const k = itemKey(it);
      if (k) map.set(k, { rootId: it.root_id || fallbackRid, subfolder: it.subfolder || "" });
    }
    for (const tr of audioTracks) {
      const k = itemKey(tr);
      if (k) map.set(k, { rootId: tr.root_id || fallbackRid, subfolder: tr.subfolder || "" });
    }
    return map;
  }, [rawItems, audioTracks, roots]);

  useEffect(() => {
    if (!hoverFolderGlow || inspectPayload || activeDrag) {
      if (hoverOwnerTimerRef.current) clearTimeout(hoverOwnerTimerRef.current);
      if (lastHoverOwnerKeyRef.current !== "") {
        lastHoverOwnerKeyRef.current = "";
        setHoverOwnerTargets([]);
      }
    }
  }, [hoverFolderGlow, inspectPayload, activeDrag]);

  const radialTileOpen = radialMenu?.kind === "tile" && Boolean(radialMenu?.item);

  const updateStageHoverKey = useCallback(
    (rawKey) => {
      if (!hoverFolderGlow || inspectPayload || activeDrag || radialTileOpen) return;
      const cleanKey = rawKey || "";
      if (cleanKey === lastHoverOwnerKeyRef.current) return;
      lastHoverOwnerKeyRef.current = cleanKey;
      if (hoverOwnerTimerRef.current) clearTimeout(hoverOwnerTimerRef.current);
      if (!cleanKey) {
        hoverOwnerTimerRef.current = setTimeout(() => {
          setHoverOwnerTargets([]);
        }, 65);
        return;
      }
      const owner = itemOwnerLookupMap.get(cleanKey);
      if (!owner) {
        setHoverOwnerTargets([]);
        return;
      }
      hoverOwnerTimerRef.current = setTimeout(() => {
        setHoverOwnerTargets([owner]);
      }, 45);
    },
    [hoverFolderGlow, inspectPayload, activeDrag, radialTileOpen, itemOwnerLookupMap]
  );

  const filterPresetOptions = useMemo(
    () => [
      { value: "", label: "None" },
      ...visibleSavedFilterPresets.map((p) => ({
        value: p.id,
        label: p.label,
      })),
    ],
    [visibleSavedFilterPresets]
  );

  // Clear multi-select when context shifts cleanly
  useEffect(() => {
    setSelectedKeys(new Set());
    setDockBurnArmed(false);
    lastSelectedKeyRef.current = "";
  }, [appMode, folderFilter, musicFolderFilter, purgatoryOpen, purgatoryTab]);

  useEffect(() => {
    if (selectedKeys.size === 0) {
      setDockBurnArmed(false);
      lastSelectedKeyRef.current = "";
    }
  }, [selectedKeys.size]);

  // Wall zones sync
  const zones = useMemo(() => listZones(wallTree), [wallTree]);
  const totalZones = countZones(wallTree);

  useEffect(() => {
    if (!zones.some((z) => z.id === activeZoneId) && zones[0]) {
      setActiveZoneId(zones[0].id);
    }
    if (drawerTab !== "wall" && !zones.some((z) => z.id === drawerTab)) {
      setDrawerTab("wall");
    }
    if (soloZoneId && !zones.some((z) => z.id === soloZoneId)) {
      setSoloZoneId(null);
    }
    if (swapSourceId && !zones.some((z) => z.id === swapSourceId)) {
      setSwapSourceId(null);
    }
  }, [zones, activeZoneId, drawerTab, soloZoneId, swapSourceId]);

  const activeZone = findZone(wallTree, activeZoneId) || zones[0];
  const activeZoneNumber = Math.max(1, zones.findIndex((z) => z.id === activeZone?.id) + 1);
  const allZonePresets = useMemo(() => [...BUILTIN_PRESETS, ...userPresets], [userPresets]);

  // Unified Drawer Open / Save / Cancel Snapshot Lifecycle
  const captureSnapshot = () => ({
    appMode,
    singleCfgs: JSON.parse(JSON.stringify(singleCfgs)),
    purgatoryCfg: { ...purgatoryCfg },
    duplicatesCfg: { ...duplicatesCfg },
    wallTree: JSON.parse(JSON.stringify(wallTree)),
    seamGap,
    folderFilter,
    sortBy,
    shuffleSeed,
    stageMode,
    accentId,
    buttonTheme,
    buttonCrispText,
    favIcon,
    deleteFx,
    folderSidebarMode,
    dockSide,
    dropActionMode,
    screensaverMin,
    screensaverSource,
    activeWallPresetId,
    lastUserWallPresetId,
  });

  const openDrawer = () => {
    if (!drawerOpen) {
      logBreadcrumb("drawer", `open:${appMode}`);
      draftSnapshotRef.current = captureSnapshot();
      setDraftRevision((r) => r + 1);
      if (appMode === "wall" && !purgatoryOpen && !duplicatesOpen) {
        setDrawerTab("wall");
      }
      setPendingDiscardIntent(null);
      setBlueprintMode(false);
      setSwapSourceId(null);
      setDrawerOpen(true);
    }
  };

  const handleSaveChanges = () => {
    draftSnapshotRef.current = null;
    setPendingDiscardIntent(null);
    setBlueprintMode(false);
    setSwapSourceId(null);
    setSoloZoneId(null);
    setDrawerOpen(false);
  };

  const handleCancelDrawer = () => {
    const snap = draftSnapshotRef.current;
    if (snap) {
      setAppMode(snap.appMode);
      setSingleCfgs(snap.singleCfgs);
      if (snap.purgatoryCfg) setPurgatoryCfg(snap.purgatoryCfg);
      if (snap.duplicatesCfg) setDuplicatesCfg(snap.duplicatesCfg);
      setWallTree(snap.wallTree);
      setSeamGap(snap.seamGap);
      setFolderFilter(snap.folderFilter);
      setSortBy(snap.sortBy);
      setShuffleSeed(snap.shuffleSeed);
      setStageMode(snap.stageMode);
      setAccentId(snap.accentId);
      if (snap.buttonTheme) setButtonTheme(snap.buttonTheme);
      if (typeof snap.buttonCrispText === "boolean") setButtonCrispText(snap.buttonCrispText);
      if (snap.favIcon) curation?.setFavIcon?.(snap.favIcon);
      if (snap.deleteFx) curation?.setDeleteFx?.(snap.deleteFx);
      if (snap.folderSidebarMode) setFolderSidebarMode(snap.folderSidebarMode);
      if (snap.dockSide) setDockSide(snap.dockSide);
      if (snap.dropActionMode) setDropActionMode(snap.dropActionMode);
      if (typeof snap.screensaverMin === "number") setScreensaverMin(snap.screensaverMin);
      if (snap.screensaverSource) setScreensaverSource(snap.screensaverSource);
      setActiveWallPresetId(snap.activeWallPresetId);
      setLastUserWallPresetId(snap.lastUserWallPresetId);
    }
    draftSnapshotRef.current = null;
    setPendingDiscardIntent(null);
    setBlueprintMode(false);
    setSwapSourceId(null);
    setSoloZoneId(null);
    setDrawerOpen(false);
  };

  const isDrawerDirty = useMemo(() => {
    if (!drawerOpen || !draftSnapshotRef.current) return false;
    const snap = draftSnapshotRef.current;
    const current = {
      appMode,
      singleCfgs,
      purgatoryCfg,
      duplicatesCfg,
      wallTree,
      seamGap,
      folderFilter,
      sortBy,
      shuffleSeed,
      stageMode,
      accentId,
      buttonTheme,
      buttonCrispText,
      favIcon,
      deleteFx,
      folderSidebarMode,
      dockSide,
      dropActionMode,
      screensaverMin,
      screensaverSource,
      activeWallPresetId,
      lastUserWallPresetId,
    };
    return JSON.stringify(snap) !== JSON.stringify(current);
  }, [
    drawerOpen,
    draftRevision,
    appMode,
    singleCfgs,
    purgatoryCfg,
    duplicatesCfg,
    wallTree,
    seamGap,
    folderFilter,
    sortBy,
    shuffleSeed,
    stageMode,
    accentId,
    buttonTheme,
    buttonCrispText,
    favIcon,
    deleteFx,
    folderSidebarMode,
    dockSide,
    dropActionMode,
    screensaverMin,
    screensaverSource,
    activeWallPresetId,
    lastUserWallPresetId,
  ]);

  const executePostGuardIntent = (intent) => {
    if (intent === "purgatory") openPurgatoryWithTab((v) => !v);
  };

  const requestGuardedCloseDrawer = (intent = "close") => {
    if (!drawerOpen) {
      executePostGuardIntent(intent);
      return;
    }
    if (isDrawerDirty) {
      setPendingDiscardIntent(intent);
      return;
    }
    handleCancelDrawer();
    executePostGuardIntent(intent);
  };

  const confirmDiscardChanges = () => {
    const intent = pendingDiscardIntent || "close";
    handleCancelDrawer();
    executePostGuardIntent(intent);
  };

  const confirmSaveBeforeIntent = () => {
    const intent = pendingDiscardIntent || "close";
    handleSaveChanges();
    executePostGuardIntent(intent);
  };

  // Hover shortcuts: F (Favorite), X/Del (Purgatory • Shift = Burn SSD), Esc (Clear select) & Hold V (Peek)
  const kbHandlersRef = useRef({});
  const drawerGuardRef = useRef(null);
  drawerGuardRef.current = requestGuardedCloseDrawer;

  useEffect(() => {
    if (anyModalOpen) {
      setPeekLabels(false);
      return;
    }
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      const H = kbHandlersRef.current;

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && k === "a") {
        if (
          !H.drawerOpen &&
          !coverPicker &&
          !H.modalBlocked &&
          (H.purgatoryOpen ||
            H.appMode === "classic" ||
            H.appMode === "conveyor" ||
            H.appMode === "wall" ||
            H.appMode === "music")
        ) {
          e.preventDefault();
          H.selectAllVisible?.();
        }
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.code === "Space" && !e.repeat) {
        if (
          !H.drawerOpen &&
          !H.modalBlocked &&
          H.appMode !== "slideshow" &&
          (H.appMode === "music" ||
            (H.purgatoryOpen && H.purgatoryTab === "music") ||
            H.hasAudioLoaded)
        ) {
          e.preventDefault();
          H.toggleAudioSpace?.();
        }
        return;
      }

      if (e.key === "Escape" && coverPicker) {
        e.preventDefault();
        if (coverPicker.pickedItem) {
          setCoverPicker((prev) => (prev ? { ...prev, pickedItem: null } : null));
        } else {
          handleCancelCoverPicker();
        }
        return;
      }

      if (e.key === "Escape" && H.selectedCount > 0 && !H.drawerOpen) {
        e.preventDefault();
        H.clearSelection?.();
        return;
      }

      if (
        e.key === "Escape" &&
        H.duplicatesOpen &&
        !H.drawerOpen &&
        !H.modalBlocked &&
        !H.radialOpen &&
        !e.defaultPrevented
      ) {
        e.preventDefault();
        H.closeDuplicates?.();
        return;
      }

      if (
        e.key === "Escape" &&
        H.purgatoryOpen &&
        !H.drawerOpen &&
        !H.modalBlocked &&
        !H.radialOpen &&
        !e.defaultPrevented
      ) {
        e.preventDefault();
        H.closePurgatory?.();
        return;
      }

      if (
        e.key === "Escape" &&
        H.activeStackKey &&
        !H.drawerOpen &&
        !H.modalBlocked &&
        !H.radialOpen &&
        !e.defaultPrevented
      ) {
        e.preventDefault();
        H.exitBurstStack?.();
        return;
      }

      if (H.drawerOpen || coverPicker) return;

      const resolveHoveredItem = () => {
        const hoveredTileFx =
          document.querySelector(".cb-tile.is-hovered .cb-tile-fx[data-lb-key]") ||
          document.querySelector(".cb-tile:hover .cb-tile-fx[data-lb-key]");
        if (hoveredTileFx && !hoveredTileFx.closest?.(".cb-slideshow-stage")) {
          const kHover = hoveredTileFx.getAttribute?.("data-lb-key");
          const stacked = !H.activeStackKey ? H.displayStackMap?.get(kHover) : null;
          if (stacked) return { key: kHover, item: stacked, isCollapsedStack: true };
          const found = kHover ? H.rawItemMap?.get(kHover) || H.audioTrackMap?.get(kHover) : null;
          if (found) return { key: kHover, item: found, isCollapsedStack: false };
        }
        const hoveredDataEl = document.querySelector("[data-item-key]:hover");
        if (hoveredDataEl && !hoveredDataEl.closest?.(".cb-slideshow-stage")) {
          const kHover = hoveredDataEl.getAttribute?.("data-item-key");
          const stacked = !H.activeStackKey ? H.displayStackMap?.get(kHover) : null;
          if (stacked) return { key: kHover, item: stacked, isCollapsedStack: true };
          const found = kHover ? H.rawItemMap?.get(kHover) || H.audioTrackMap?.get(kHover) : null;
          if (found) return { key: kHover, item: found, isCollapsedStack: false };
        }
        return null;
      };

      if (k === "f" && !e.shiftKey) {
        if (H.selectedCount > 0 && !H.purgatoryOpen && H.appMode !== "slideshow") {
          const chosen = H.getSelectedItems?.() || [];
          if (chosen.length > 0) {
            e.preventDefault();
            H.toggleBatchFavorite?.(chosen);
            return;
          }
        }
        const hovered = resolveHoveredItem();
        if (hovered?.isCollapsedStack) {
          e.preventDefault();
          curation?.showToast?.("Open stack to favorite individual shots");
          return;
        }
        if (hovered?.key) {
          e.preventDefault();
          curation?.toggleFavorite?.(hovered.key);
        }
      } else if (e.key === "Delete" || k === "x") {
        // Multi-selected tiles take precedence over single hovered tile across Gallery, Music & Purgatory
        if (H.selectedCount > 0 && H.appMode !== "slideshow") {
          const chosen = H.getSelectedItems?.() || [];
          if (chosen.length > 0) {
            e.preventDefault();
            if (e.shiftKey) H.handlePermanentBurn?.(chosen);
            else if (H.purgatoryOpen) H.handleRescueFromPurgatory?.(chosen);
            else H.handleSendToPurgatory?.(chosen);
            return;
          }
        }
        const hovered = resolveHoveredItem();
        if (hovered?.item) {
          e.preventDefault();
          const targetPayload =
            hovered.isCollapsedStack && Array.isArray(hovered.item._stackItems)
              ? hovered.item._stackItems
              : hovered.item;
          if (e.shiftKey) {
            H.handlePermanentBurn?.(targetPayload);
          } else if (H.purgatoryOpen) {
            H.handleRescueFromPurgatory?.(targetPayload);
          } else {
            H.handleSendToPurgatory?.(targetPayload);
          }
        }
      } else if (k === "v" && !e.repeat && !e.shiftKey) {
        e.preventDefault();
        setPeekLabels(true);
      }
    };
    const onKeyUp = (e) => {
      if (e.key === "v" || e.key === "V") {
        setPeekLabels(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    anyModalOpen,
    coverPicker,
    handleCancelCoverPicker,
    curation,
  ]);

  // Ensure Hold-to-Peek always releases cleanly on pointerup / cancel / window blur
  useEffect(() => {
    if (!peekLabels) return;
    const stopPeek = () => setPeekLabels(false);
    window.addEventListener("pointerup", stopPeek);
    window.addEventListener("pointercancel", stopPeek);
    window.addEventListener("blur", stopPeek);
    return () => {
      window.removeEventListener("pointerup", stopPeek);
      window.removeEventListener("pointercancel", stopPeek);
      window.removeEventListener("blur", stopPeek);
    };
  }, [peekLabels]);

  // Auto-snap topbar to dual right-locked 2-row whenever dynamic filter/preset pills need extra width
  useLayoutEffect(() => {
    const row = topbarRowRef.current;
    if (!row) return undefined;
    const measureFit = () => {
      const brand = row.querySelector(".hm-brand");
      const center = row.querySelector(".hm-topbar-center");
      const tools = row.querySelector(".hm-toolbar-group");
      if (!brand || !center || !tools) {
        setTopbarForceTwoRow(false);
        return;
      }
      const rowW = row.clientWidth;
      const neededW = brand.offsetWidth + center.scrollWidth + tools.scrollWidth + 36;
      setTopbarForceTwoRow((prev) => (prev ? rowW < neededW + 20 : rowW < neededW));
    };
    measureFit();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measureFit) : null;
    if (ro) {
      ro.observe(row);
      const center = row.querySelector(".hm-topbar-center");
      const tools = row.querySelector(".hm-toolbar-group");
      if (center) ro.observe(center);
      if (tools) ro.observe(tools);
    }
    window.addEventListener("resize", measureFit);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measureFit);
    };
  }, [
    appMode,
    purgatoryOpen,
    search,
    searchFavOnly,
    searchAllFolders,
    activeAdvCount,
    activeFilterPreset?.id,
    folderFilter,
    musicFolderFilter,
  ]);

  // Escape closes Drawer through Unsaved Changes Guard when no child overlay sits above it
  useEffect(() => {
    if (
      !drawerOpen ||
      inspectPayload ||
      filterModalOpen ||
      treeModalTarget ||
      addRootOpen ||
      welcomeOpen ||
      pendingRemoveRoot ||
      pendingDiscardIntent ||
      tourOpen ||
      rambushTeaserOpen ||
      wmBatchConfirm ||
      newPlaylistDraft
    ) {
      return;
    }
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        drawerGuardRef.current?.("close");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    drawerOpen,
    inspectPayload,
    filterModalOpen,
    treeModalTarget,
    addRootOpen,
    welcomeOpen,
    pendingRemoveRoot,
    pendingDiscardIntent,
    tourOpen,
    rambushTeaserOpen,
    wmBatchConfirm,
    newPlaylistDraft,
  ]);

  // Helpers routing edits either to active Single Mode OR active Wall Zone!
  const isWallMode = appMode === "wall";
  const drawerEngineMode = isWallMode ? activeZone.engineMode || "conveyor" : appMode;
  const drawerConveyorCfg = isWallMode ? activeZone.conveyorCfg : singleCfgs.conveyor;
  const drawerClassicCfg = isWallMode ? activeZone.classicCfg : singleCfgs.classic;
  const drawerSlideshowCfg = isWallMode ? activeZone.slideshowCfg : singleCfgs.slideshow;
  const drawerMusicCfg = isWallMode
    ? normalizeMusicCfg(activeZone.musicCfg)
    : normalizeMusicCfg(singleCfgs.music);

  // Lazy-load Music Vault tracks the first time user enters Music mode or assigns a Music zone
  const hasMusicZone = useMemo(
    () => appMode === "wall" && zones.some((z) => z.engineMode === "music"),
    [appMode, zones]
  );
  useEffect(() => {
    if ((appMode === "music" || hasMusicZone) && !audioLoadedOnceRef.current) {
      refreshAudioLibrary({ silent: true });
    }
  }, [appMode, hasMusicZone, refreshAudioLibrary]);
  const drawerActivePresetId = isWallMode
    ? activeZone.activePresetId
    : singleCfgs.presetIds[drawerEngineMode];
  const drawerLastUserPresetId = isWallMode
    ? activeZone.lastUserPresetId
    : singleCfgs.lastUserPresetIds[drawerEngineMode];

  const patchWallActiveZone = (updater) => {
    if (!activeZone) return;
    setActiveWallPresetId(null);
    setWallTree((prev) => updateZone(prev, activeZone.id, updater));
  };

  const patchConveyor = (patch) => {
    if (isWallMode) {
      patchWallActiveZone((z) => ({
        ...z,
        activePresetId: null,
        conveyorCfg: { ...DEFAULT_CONVEYOR, ...z.conveyorCfg, ...patch },
      }));
    } else {
      setSingleCfgs((prev) => ({
        ...prev,
        conveyor: { ...DEFAULT_CONVEYOR, ...prev.conveyor, ...patch },
        presetIds: { ...prev.presetIds, conveyor: null },
      }));
    }
  };

  const patchClassic = (patch) => {
    if (isWallMode) {
      patchWallActiveZone((z) => ({
        ...z,
        activePresetId: null,
        classicCfg: { ...DEFAULT_CLASSIC, ...z.classicCfg, ...patch },
      }));
    } else {
      setSingleCfgs((prev) => ({
        ...prev,
        classic: { ...DEFAULT_CLASSIC, ...prev.classic, ...patch },
        presetIds: { ...prev.presetIds, classic: null },
      }));
    }
  };

  const patchMusic = (patch) => {
    if (isWallMode) {
      patchWallActiveZone((z) => ({
        ...z,
        activePresetId: null,
        musicCfg: normalizeMusicCfg({ ...z.musicCfg, ...patch }),
      }));
    } else {
      setSingleCfgs((prev) => ({
        ...prev,
        music: normalizeMusicCfg({ ...prev.music, ...patch }),
        presetIds: { ...prev.presetIds, music: null },
      }));
    }
  };

  // Ctrl + MouseWheel gallery card zoom (controls Columns / Lanes live without browser page-zoom)
  const ctrlWheelRef = useRef({});
  ctrlWheelRef.current = {
    disabled: Boolean(duplicatesOpen || anyModalOpen),
    purgatoryOpen,
    purgatoryCols: purgatoryCfg.cols || 10,
    appMode,
    classicCols: singleCfgs.classic.cols || 7,
    conveyorLanes: singleCfgs.conveyor.lanes || 3,
    musicCols: singleCfgs.music?.cols || 5,
    zones,
    activeZoneId: activeZone?.id,
    updatePurgatoryCols: (next) =>
      setPurgatoryCfg((prev) => ({ ...DEFAULT_PURGATORY_CFG, ...prev, cols: next })),
    updateSingleClassicCols: (next) =>
      setSingleCfgs((prev) => ({
        ...prev,
        classic: { ...DEFAULT_CLASSIC, ...prev.classic, cols: next },
        presetIds: { ...prev.presetIds, classic: null },
      })),
    updateSingleConveyorLanes: (next) =>
      setSingleCfgs((prev) => ({
        ...prev,
        conveyor: { ...DEFAULT_CONVEYOR, ...prev.conveyor, lanes: next },
        presetIds: { ...prev.presetIds, conveyor: null },
      })),
    updateSingleMusicCols: (next) =>
      setSingleCfgs((prev) => ({
        ...prev,
        music: normalizeMusicCfg({ ...prev.music, cols: next }),
        presetIds: { ...prev.presetIds, music: null },
      })),
    updateZoneGridCount: (zoneId, engine, next) => {
      setActiveWallPresetId(null);
      setWallTree((prev) =>
        updateZone(prev, zoneId, (z) => ({
          ...z,
          activePresetId: null,
          ...(engine === "classic"
            ? { classicCfg: { ...DEFAULT_CLASSIC, ...z.classicCfg, cols: next } }
            : engine === "music"
            ? { musicCfg: normalizeMusicCfg({ ...z.musicCfg, cols: next }) }
            : { conveyorCfg: { ...DEFAULT_CONVEYOR, ...z.conveyorCfg, lanes: next } }),
        }))
      );
    },
    showToast: curation?.showToast,
  };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return undefined;
    let acc = 0;
    let lastTs = 0;
    let ctrlKeyDown = false;
    const THRESHOLD = 60;

    const onKeyDown = (e) => {
      if (e.key === "Control" || e.key === "Meta") ctrlKeyDown = true;
    };
    const onKeyUp = (e) => {
      if (e.key === "Control" || e.key === "Meta") ctrlKeyDown = false;
    };
    const onBlur = () => {
      ctrlKeyDown = false;
    };

    const onWheel = (e) => {
      const modHeld = Boolean(e.ctrlKey || e.metaKey || ctrlKeyDown);
      if (!modHeld) return;
      const S = ctrlWheelRef.current;
      if (S.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();

      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!rawDelta) return;
      const now = performance.now();
      if (now - lastTs > 350 || (acc !== 0 && acc * rawDelta < 0)) {
        acc = 0;
      }
      lastTs = now;
      acc += rawDelta;
      if (Math.abs(acc) < THRESHOLD) return;

      const step = acc > 0 ? 1 : -1;
      acc = 0;
      const clampInt = (val, min, max) => Math.max(min, Math.min(max, val));

      if (S.purgatoryOpen) {
        const next = clampInt(S.purgatoryCols + step, 2, 14);
        if (next !== S.purgatoryCols) S.updatePurgatoryCols(next);
        S.showToast?.(`Purgatory · ${next} Columns`);
        return;
      }

      if (S.appMode === "wall") {
        const hoveredZoneId = e.target?.closest?.("[data-zone-id]")?.getAttribute("data-zone-id");
        const targetId = hoveredZoneId || S.activeZoneId;
        const zIdx = S.zones.findIndex((z) => z.id === targetId);
        const zone = zIdx >= 0 ? S.zones[zIdx] : S.zones[0];
        if (!zone) return;
        const labelPrefix = `Z${(zIdx >= 0 ? zIdx : 0) + 1}`;
        if (zone.engineMode === "classic") {
          const cur = zone.classicCfg?.cols ?? 4;
          const next = clampInt(cur + step, 1, 14);
          if (next !== cur) S.updateZoneGridCount(zone.id, "classic", next);
          S.showToast?.(`${labelPrefix} · ${next} ${next === 1 ? "Column" : "Columns"}`);
        } else if (zone.engineMode === "music") {
          const cur = zone.musicCfg?.cols ?? 3;
          const next = clampInt(cur + step, 1, 8);
          if (next !== cur) S.updateZoneGridCount(zone.id, "music", next);
          S.showToast?.(`${labelPrefix} · ${next} ${next === 1 ? "Record" : "Records"}`);
        } else if (zone.engineMode === "conveyor") {
          const cur = zone.conveyorCfg?.lanes ?? 3;
          const next = clampInt(cur + step, 1, 14);
          if (next !== cur) S.updateZoneGridCount(zone.id, "conveyor", next);
          S.showToast?.(`${labelPrefix} · ${next} ${next === 1 ? "Lane" : "Lanes"}`);
        }
        return;
      }

      if (S.appMode === "classic") {
        const next = clampInt(S.classicCols + step, 1, 14);
        if (next !== S.classicCols) S.updateSingleClassicCols(next);
        S.showToast?.(`${next} ${next === 1 ? "Column" : "Columns"}`);
      } else if (S.appMode === "music") {
        const next = clampInt(S.musicCols + step, 1, 10);
        if (next !== S.musicCols) S.updateSingleMusicCols(next);
        S.showToast?.(`${next} ${next === 1 ? "Column" : "Columns"}`);
      } else if (S.appMode === "conveyor") {
        const next = clampInt(S.conveyorLanes + step, 1, 14);
        if (next !== S.conveyorLanes) S.updateSingleConveyorLanes(next);
        S.showToast?.(`${next} ${next === 1 ? "Lane" : "Lanes"}`);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    el.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      el.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, []);

  const patchSlideshow = (patch) => {
    if (isWallMode) {
      patchWallActiveZone((z) => ({
        ...z,
        activePresetId: null,
        slideshowCfg: normalizeSlideshowCfg({ ...z.slideshowCfg, ...patch }),
      }));
    } else {
      setSingleCfgs((prev) => ({
        ...prev,
        slideshow: normalizeSlideshowCfg({ ...prev.slideshow, ...patch }),
        presetIds: { ...prev.presetIds, slideshow: null },
      }));
    }
  };

  const patchZoneSlideshowCfg = (zoneId, patch) => {
    setActiveWallPresetId(null);
    setWallTree((prev) =>
      updateZone(prev, zoneId, (z) => ({
        ...z,
        activePresetId: null,
        slideshowCfg: normalizeSlideshowCfg({ ...z.slideshowCfg, ...patch }),
      }))
    );
  };

  const openZoneInDrawer = (zoneId) => {
    if (zoneId) setActiveZoneId(zoneId);
    openDrawer();
    if (zoneId) setDrawerTab(zoneId);
  };

  const handleResetEngineDefaults = () => {
    if (drawerEngineMode === "classic") patchClassic({ ...DEFAULT_CLASSIC });
    else if (drawerEngineMode === "slideshow") patchSlideshow({ ...DEFAULT_SLIDESHOW });
    else if (drawerEngineMode === "music") patchMusic({ ...DEFAULT_MUSIC });
    else patchConveyor({ ...DEFAULT_CONVEYOR });
  };

  const handleChangeZoneEngineMode = (nextEngine) => {
    if (!isWallMode) return;
    patchWallActiveZone((z) => ({
      ...z,
      engineMode: nextEngine,
      activePresetId: null,
      ...(nextEngine === "music" && (!z.musicCfg || z.musicCfg.cols === 5)
        ? { musicCfg: normalizeMusicCfg({ ...(z.musicCfg || {}), cols: 2 }) }
        : {}),
    }));
  };

  // Layer 1 Preset Handlers
  const applyPreset = (p) => {
    const isCustom = userPresets.some((u) => u.id === p.id);
    if (isWallMode) {
      if (!activeZone) return;
      setActiveWallPresetId(null);
      setWallTree((prev) =>
        updateZone(prev, activeZone.id, (z) => ({
          ...applyPresetObjectToZone(z, p),
          lastUserPresetId: isCustom ? p.id : null,
        }))
      );
    } else {
      const m = p.engineMode || appMode;
      const normalized =
        m === "classic"
          ? { ...DEFAULT_CLASSIC, ...p.cfg }
          : m === "slideshow"
          ? normalizeSlideshowCfg(p.cfg)
          : m === "music"
          ? normalizeMusicCfg(p.cfg)
          : { ...DEFAULT_CONVEYOR, ...p.cfg };
      setSingleCfgs((prev) => ({
        ...prev,
        [m]: normalized,
        presetIds: { ...prev.presetIds, [m]: p.id },
        lastUserPresetIds: { ...prev.lastUserPresetIds, [m]: isCustom ? p.id : null },
      }));
    }
  };

  const getActiveEngineCfgCopy = () => {
    if (drawerEngineMode === "classic") return { ...drawerClassicCfg };
    if (drawerEngineMode === "slideshow") return normalizeSlideshowCfg(drawerSlideshowCfg);
    if (drawerEngineMode === "music") return normalizeMusicCfg(drawerMusicCfg);
    return { ...drawerConveyorCfg };
  };

  const updateUserPreset = (id) => {
    const cfgCopy = getActiveEngineCfgCopy();
    setUserPresets((prev) =>
      prev.map((p) => (p.id === id ? { ...p, engineMode: drawerEngineMode, cfg: cfgCopy } : p))
    );
    if (isWallMode) {
      patchWallActiveZone((z) => ({ ...z, activePresetId: id, lastUserPresetId: id }));
    } else {
      setSingleCfgs((prev) => ({
        ...prev,
        presetIds: { ...prev.presetIds, [drawerEngineMode]: id },
        lastUserPresetIds: { ...prev.lastUserPresetIds, [drawerEngineMode]: id },
      }));
    }
  };

  const saveNewUserPreset = (cleanName) => {
    const id = `user_${Date.now()}`;
    const snap = {
      id,
      label: cleanName,
      engineMode: drawerEngineMode,
      cfg: getActiveEngineCfgCopy(),
    };
    setUserPresets((prev) => [...prev, snap]);
    if (isWallMode) {
      patchWallActiveZone((z) => ({ ...z, activePresetId: id, lastUserPresetId: id }));
    } else {
      setSingleCfgs((prev) => ({
        ...prev,
        presetIds: { ...prev.presetIds, [drawerEngineMode]: id },
        lastUserPresetIds: { ...prev.lastUserPresetIds, [drawerEngineMode]: id },
      }));
    }
  };

  const deleteUserPreset = (e, id) => {
    e.stopPropagation();
    setUserPresets((prev) => prev.filter((p) => p.id !== id));
    setWallTree((prev) => {
      let next = prev;
      listZones(prev).forEach((z) => {
        if (z.activePresetId === id || z.lastUserPresetId === id) {
          next = updateZone(next, z.id, (curr) => ({
            ...curr,
            activePresetId: curr.activePresetId === id ? null : curr.activePresetId,
            lastUserPresetId: curr.lastUserPresetId === id ? null : curr.lastUserPresetId,
          }));
        }
      });
      return next;
    });
    setSingleCfgs((prev) => {
      const nextP = { ...prev.presetIds };
      const nextL = { ...prev.lastUserPresetIds };
      ["classic", "conveyor", "slideshow", "music"].forEach((k) => {
        if (nextP[k] === id) nextP[k] = null;
        if (nextL[k] === id) nextL[k] = null;
      });
      return { ...prev, presetIds: nextP, lastUserPresetIds: nextL };
    });
  };

  const targetUserPreset = userPresets.find((p) => p.id === drawerLastUserPresetId) || null;
  const isPresetDirty = Boolean(
    targetUserPreset &&
      !isPresetMatched(
        targetUserPreset,
        drawerEngineMode,
        drawerConveyorCfg,
        drawerClassicCfg,
        drawerSlideshowCfg,
        drawerMusicCfg
      )
  );

  // Layer 2 Wall Layout Actions
  const handleSelectWallZone = (zoneId) => {
    setActiveZoneId(zoneId);
    if (drawerOpen && isWallMode && !blueprintMode) {
      setDrawerTab(zoneId);
    }
  };

  const handleSelectDrawerTab = (tabId) => {
    setDrawerTab(tabId);
    if (tabId !== "wall") {
      setActiveZoneId(tabId);
      setBlueprintMode(false);
    }
  };

  const handleSplitZone = (zoneId, edge) => {
    setActiveWallPresetId(null);
    setWallTree((prev) => {
      const { tree, newZoneId } = splitZone(prev, zoneId, edge, userPresets);
      if (newZoneId) setActiveZoneId(newZoneId);
      return tree;
    });
  };

  const handleRemoveZone = (zoneId) => {
    setActiveWallPresetId(null);
    setWallTree((prev) => removeZone(prev, zoneId));
  };

  const handleUpdateRatio = (splitId, nextRatio) => {
    setActiveWallPresetId(null);
    setWallTree((prev) => updateSplitRatio(prev, splitId, nextRatio));
  };

  const handleTriggerSwap = (zoneId) => {
    if (!swapSourceId) {
      setSwapSourceId(zoneId);
      return;
    }
    if (swapSourceId === zoneId) {
      setSwapSourceId(null);
      return;
    }
    setActiveWallPresetId(null);
    setWallTree((prev) => swapZones(prev, swapSourceId, zoneId));
    setSwapSourceId(null);
  };

  const applyFolderSpecToZoneObj = (z, fol) => {
    const curWorld = z.engineMode === "music" ? "music" : "visual";
    const resolvedFol =
      fol && typeof fol === "object" && fol.type === "combo"
        ? folderCombos.find((c) => c.id === fol.comboId) || fol
        : fol;
    const candidatePaths =
      typeof resolvedFol === "string"
        ? [resolvedFol]
        : Array.isArray(resolvedFol?.paths)
        ? resolvedFol.paths.map(String)
        : [];
    let hasMusOnly = false;
    let hasVisOnly = false;
    for (const ps of candidatePaths) {
      if (!ps.includes("::")) continue;
      const rid = ps.split("::")[0];
      const rootObj = roots.find((r) => r.id === rid);
      if (!rootObj) continue;
      const rk = normalizeRootKind(rootObj.kind);
      if (rk === "music") hasMusOnly = true;
      else if (rk === "visual") hasVisOnly = true;
    }
    let targetWorld = curWorld;
    if (hasMusOnly && !hasVisOnly) targetWorld = "music";
    else if (hasVisOnly && !hasMusOnly) targetWorld = "visual";

    if (targetWorld === "music" && curWorld !== "music") {
      return {
        ...z,
        lastVisualEngine: z.engineMode || "classic",
        engineMode: "music",
        folderFilter: fol,
        activePresetId: null,
        ...(!z.musicCfg || z.musicCfg.cols === 5
          ? { musicCfg: normalizeMusicCfg({ ...(z.musicCfg || {}), cols: 2 }) }
          : {}),
      };
    }
    if (targetWorld === "visual" && curWorld === "music") {
      return {
        ...z,
        engineMode: z.lastVisualEngine || "classic",
        folderFilter: fol,
        activePresetId: null,
      };
    }
    return { ...z, folderFilter: fol };
  };

  const handleSetZoneFolder = (zoneId, fol) => {
    setActiveWallPresetId(null);
    setWallTree((prev) => updateZone(prev, zoneId, (z) => applyFolderSpecToZoneObj(z, fol)));
  };

  // Saved Folder Combo CRUD + Master Folder Tree Modal handlers
  const handleSaveNewFolderCombo = (cleanName, paths, favoritesOnly = false) => {
    const base = cleanName.trim() || "Folder Combo";
    const existingLower = new Set(folderCombos.map((c) => c.label.trim().toLowerCase()));
    let uniqueLabel = base;
    let suffix = 2;
    while (existingLower.has(uniqueLabel.toLowerCase())) {
      uniqueLabel = `${base} (${suffix})`;
      suffix += 1;
    }
    const id = `combo_${Date.now()}`;
    setFolderCombos((prev) => [
      ...prev,
      { id, label: uniqueLabel, paths: [...paths], favoritesOnly: Boolean(favoritesOnly) },
    ]);
    return id;
  };

  const handleApplyWallZoneSpecs = (specsByZoneId) => {
    if (!specsByZoneId) return;
    setActiveWallPresetId(null);
    setWallTree((prev) => {
      let next = prev;
      for (const [zId, spec] of Object.entries(specsByZoneId)) {
        next = updateZone(next, zId, (z) => applyFolderSpecToZoneObj(z, spec));
      }
      return next;
    });
  };

  const handleUpdateFolderCombo = (comboId, paths, favoritesOnly = false) => {
    setFolderCombos((prev) =>
      prev.map((c) =>
        c.id === comboId
          ? { ...c, paths: [...paths], favoritesOnly: Boolean(favoritesOnly) }
          : c
      )
    );
  };

  const handleDeleteFolderCombo = (comboId) => {
    setFolderCombos((prev) => prev.filter((c) => c.id !== comboId));
    setFolderFilter((prev) =>
      prev?.type === "combo" && prev.comboId === comboId ? "ALL" : prev
    );
    setWallTree((prev) => {
      let next = prev;
      for (const z of listZones(prev)) {
        if (z.folderFilter?.type === "combo" && z.folderFilter.comboId === comboId) {
          next = updateZone(next, z.id, (zone) => ({ ...zone, folderFilter: "ALL" }));
        }
      }
      return next;
    });
  };

  const handleOpenTreeModal = (zoneIdOrNull = null) => {
    setHoveredBarZoneId(null);
    if (appMode === "wall") {
      const targetId = zoneIdOrNull || activeZone?.id || zones[0]?.id || null;
      if (targetId) setActiveZoneId(targetId);
      setTreeModalTarget({ isWall: true, zoneId: targetId });
    } else {
      setTreeModalTarget({ isWall: false, zoneId: null });
    }
  };

  const handleSetZoneSort = (zoneId, s) => {
    setActiveWallPresetId(null);
    setWallTree((prev) => updateZone(prev, zoneId, (z) => ({ ...z, sortBy: s })));
  };

  const handleApplyWallPreset = (wp) => {
    const nextTree = wp.buildTree ? wp.buildTree() : cloneTreeWithFreshIds(wp.tree);
    setWallTree(nextTree);
    setSeamGap(typeof wp.seamGap === "number" ? wp.seamGap : 8);
    setActiveWallPresetId(wp.id);
    const isCustom = userWallPresets.some((u) => u.id === wp.id);
    setLastUserWallPresetId(isCustom ? wp.id : null);
    const first = listZones(nextTree)[0];
    if (first) setActiveZoneId(first.id);
    setSwapSourceId(null);
    setSoloZoneId(null);
  };

  const targetUserWallPreset = userWallPresets.find((p) => p.id === lastUserWallPresetId) || null;
  const isWallDirty = useMemo(() => {
    if (!targetUserWallPreset) return false;
    return (
      seamGap !== targetUserWallPreset.seamGap ||
      !areTreesEquivalent(wallTree, targetUserWallPreset.tree)
    );
  }, [targetUserWallPreset, seamGap, wallTree]);

  const handleUpdateUserWallPreset = (id) => {
    const treeSnap = JSON.parse(JSON.stringify(wallTree));
    setUserWallPresets((prev) =>
      prev.map((wp) => (wp.id === id ? { ...wp, seamGap, tree: treeSnap } : wp))
    );
    setActiveWallPresetId(id);
    setLastUserWallPresetId(id);
  };

  const handleSaveNewUserWallPreset = (cleanName) => {
    const id = `wall_user_${Date.now()}`;
    const treeSnap = JSON.parse(JSON.stringify(wallTree));
    setUserWallPresets((prev) => [...prev, { id, label: cleanName, seamGap, tree: treeSnap }]);
    setActiveWallPresetId(id);
    setLastUserWallPresetId(id);
  };

  const handleDeleteUserWallPreset = (id) => {
    setUserWallPresets((prev) => prev.filter((wp) => wp.id !== id));
    if (activeWallPresetId === id) setActiveWallPresetId(null);
    if (lastUserWallPresetId === id) setLastUserWallPresetId(null);
  };

  // Switch between top-level modes smoothly
  const handleSwitchAppMode = (nextMode) => {
    logBreadcrumb("mode", nextMode);
    setPurgatoryOpen(false);
    setDuplicatesOpen(false);
    setCrossModePrompt(null);
    setActiveStackKey(null);
    setStackRenaming(false);
    setSelectedKeys(new Set());
    lastSelectedKeyRef.current = "";
    setAppMode(nextMode);
    setBlueprintMode(false);
    setSwapSourceId(null);
    setSoloZoneId(null);
    if (nextMode === "wall") {
      setDrawerTab("wall");
    }
  };

  const handlePushToTablePile = (itemsOrOne, { stageOnly = false } = {}) => {
    const incoming = normalizeItemsArg(itemsOrOne);
    if (!incoming.length) return;
    if (stageOnly) {
      setTablePileQueue((prev) => {
        const seen = new Set(prev.map(itemKey));
        const added = incoming.filter((it) => {
          const k = itemKey(it);
          if (!k || seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        const next = added.length > 0 ? [...prev, ...added] : prev;
        curation?.showToast?.(
          added.length > 0
            ? `Staged ${added.length} for Table Pile (${next.length} queued)`
            : `Already queued for Table Pile (${next.length} queued)`
        );
        return next;
      });
      return;
    }

    setTablePileQueue((prev) => {
      const seen = new Set(prev.map(itemKey));
      const merged = [...prev];
      incoming.forEach((it) => {
        const k = itemKey(it);
        if (k && !seen.has(k)) {
          seen.add(k);
          merged.push(it);
        }
      });
      return merged;
    });
    setTablePilePushNonce((n) => n + 1);
    setSelectedKeys(new Set());
    setSingleCfgs((prev) => ({
      ...prev,
      slideshow: normalizeSlideshowCfg({ ...prev.slideshow, styleId: "table_pile" }),
      presetIds: { ...prev.presetIds, slideshow: null },
    }));
    handleSwitchAppMode("slideshow");
  };

  const handleSelectFolderFilter = (nextSpec) => {
    setCrossModePrompt(null);
    if (nextSpec === "__PURGATORY__") {
      openPurgatoryWithTab(true);
      return;
    }
    if (nextSpec === "__DUPLICATES__") {
      openDuplicatesWithTab(true);
      return;
    }
    const wasPurgatory = purgatoryOpen;
    const prevPurgTab = purgatoryTab;
    const wasDuplicates = duplicatesOpen;
    const prevDupTab = duplicatesTab;
    setPurgatoryOpen(false);
    setDuplicatesOpen(false);
    setActiveStackKey(null);
    setStackRenaming(false);

    let targetWorld = null;
    if (typeof nextSpec === "string" && nextSpec.includes("::")) {
      const rid = nextSpec.split("::")[0];
      const rootObj = roots.find((r) => r.id === rid);
      if (rootObj) {
        const rk = normalizeRootKind(rootObj.kind);
        if (rk === "music") targetWorld = "music";
        else if (rk === "visual") targetWorld = "visual";
      }
    } else if (wasDuplicates) {
      targetWorld = prevDupTab === "music" ? "music" : "visual";
    } else if (wasPurgatory) {
      targetWorld = prevPurgTab === "music" ? "music" : "visual";
    }

    if (targetWorld === "music") {
      if (appMode !== "music") setAppMode("music");
      setMusicFolderFilter(nextSpec);
      return;
    }
    if (targetWorld === "visual") {
      if (appMode === "music") setAppMode(lastVisualModeRef.current || "classic");
      setFolderFilter(nextSpec);
      return;
    }

    if (appMode === "music") {
      setMusicFolderFilter(nextSpec);
    } else {
      setFolderFilter(nextSpec);
    }
  };

  const handleCrossModeSelect = (specOrPayload, maybeTargetWorld, maybeMeta = {}) => {
    const payload =
      specOrPayload && typeof specOrPayload === "object" && "targetWorld" in specOrPayload
        ? specOrPayload
        : {
            spec: specOrPayload,
            targetWorld: maybeTargetWorld,
            rootLabel: maybeMeta?.rootLabel || "",
            folderLabel: maybeMeta?.folderLabel || "",
            immediate: Boolean(maybeMeta?.immediate),
            x: maybeMeta?.x,
            y: maybeMeta?.y,
          };
    const { spec, targetWorld, rootLabel, folderLabel, immediate, x, y } = payload;
    if (immediate) {
      setCrossModePrompt(null);
      setPurgatoryOpen(false);
      setDuplicatesOpen(false);
      if (targetWorld === "music") {
        setAppMode("music");
        setMusicFolderFilter(spec || "ALL");
      } else {
        setAppMode(lastVisualModeRef.current || "classic");
        setFolderFilter(spec || "ALL");
      }
      return;
    }
    setCrossModePrompt({
      targetWorld: targetWorld === "music" ? "music" : "visual",
      spec: spec || "ALL",
      rootLabel: rootLabel || (targetWorld === "music" ? "Music Library" : "Visual Library"),
      folderLabel: folderLabel || "",
      x: typeof x === "number" && Number.isFinite(x) ? x : 260,
      y: typeof y === "number" && Number.isFinite(y) ? y : 180,
    });
  };

  useEffect(() => {
    if (!crossModePrompt) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setCrossModePrompt(null);
    };
    const onPointerDown = (e) => {
      if (e.target.closest?.(".hm-cross-mode-popover")) return;
      if (e.target.closest?.(".hm-sb-root-card")) return;
      setCrossModePrompt(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [crossModePrompt]);

  // Proportional true-aspect stage sizing when Drawer is open
  const previewFrameStyle = useMemo(() => {
    if (!drawerOpen) return { width: "100%", height: "100%" };
    const availW = Math.max(220, viewportBox.w - 40);
    const availH = Math.max(180, viewportBox.h - 56);
    let w = availW;
    let h = w / Math.max(0.4, fullStageAspect);
    if (h > availH) {
      h = availH;
      w = h * Math.max(0.4, fullStageAspect);
    }
    return {
      width: `${Math.round(w)}px`,
      height: `${Math.round(h)}px`,
    };
  }, [drawerOpen, viewportBox, fullStageAspect]);

  const activeAccentRgb = (ACCENT_SLOTS[accentId] || ACCENT_SLOTS.cyber_violet).rgb;

  const fmtQuickTime = (sec) => {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? "0" : ""}${r}`;
  };

  const quickMusicTooltip = useMemo(() => {
    const cur = audioPlayer.currentTrack;
    if (cur) {
      const label = cur.title || cur.filename || "Track";
      if (audioPlayer.isPlaying) {
        return `Pause Music · ${label}${cur.artist ? ` (${cur.artist})` : ""}`;
      }
      const liveTime = Number(audioController.getState()?.currentTime) || 0;
      return `Resume Music · ${label} (${fmtQuickTime(liveTime)})`;
    }
    const snap = audioController.getResumeSnapshot?.();
    if (snap?.trackId) {
      const match = audioTracks.find((t) => t?.id === snap.trackId);
      const label = match ? match.title || match.filename : "Last Session Track";
      const atStr = snap.currentTime > 1 ? ` · ${fmtQuickTime(snap.currentTime)}` : "";
      return `Quick Resume · ${label}${atStr}`;
    }
    return "Quick Play · Start Music Vault";
  }, [audioPlayer.currentTrack, audioPlayer.isPlaying, audioTracks]);

  const handleQuickMusicToggle = useCallback(async () => {
    if (audioPlayer.currentTrack) {
      audioController.togglePlayPause();
      return;
    }
    let list = audioTracks;
    if (!list || list.length === 0) {
      try {
        const r = await fetch("/api/audio/tracks", { cache: "no-store" });
        const d = r.ok ? await r.json() : null;
        if (d?.ok && Array.isArray(d.tracks)) {
          list = d.tracks;
          setAudioTracks(list);
          setAudioFolders(Array.isArray(d.folders) ? d.folders : []);
          if (d.folders_by_root && typeof d.folders_by_root === "object") {
            setAudioFoldersByRoot(d.folders_by_root);
          }
          setAudioNeedsSetup(Boolean(d.needs_setup));
          audioLoadedOnceRef.current = true;
        }
      } catch {}
    }
    const res = audioController.resumeLastOrFirst(list || []);
    if (!res?.ok) {
      showToastRef.current?.("No audio tracks loaded yet — mount a Music folder first");
    }
  }, [audioPlayer.currentTrack, audioTracks]);

  const normalizeItemsArg = (itemsOrOne) => {
    const arr = Array.isArray(itemsOrOne) ? itemsOrOne : [itemsOrOne];
    return arr.filter(Boolean);
  };

  const handleSendToPurgatory = async (itemsOrOne, explicitEl = null) => {
    const arr = normalizeItemsArg(itemsOrOne).filter((it) => !curation?.isInPurgatory?.(it));
    if (arr.length === 0) return false;
    audioController.detachTracks?.(arr);
    const keys = arr.map(itemKey).filter(Boolean);
    const targets = arr
      .map((it, idx) => captureTileFxTarget(itemKey(it), idx === 0 ? explicitEl : null))
      .filter(Boolean);

    setVanishingKeys((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => next.add(k));
      return next;
    });

    try {
      if (targets.length > 0 && fxOverlayRef.current) {
        await fxOverlayRef.current.playFx({
          mode: "zap",
          targets,
          accentRgb: activeAccentRgb,
          onArrivePulse: () => curation?.triggerPurgatoryPulse?.(),
        });
      } else {
        curation?.triggerPurgatoryPulse?.();
      }
      curation?.addToPurgatory?.(keys, { silent: true });
      setSelectedKeys((prev) => {
        if (!prev.size) return prev;
        const next = new Set(prev);
        keys.forEach((k) => next.delete(k));
        return next;
      });
      return true;
    } finally {
      setVanishingKeys((prev) => {
        if (!prev.size) return prev;
        const next = new Set(prev);
        keys.forEach((k) => next.delete(k));
        return next;
      });
    }
  };

  const handleRescueFromPurgatory = async (itemsOrOne, explicitEl = null) => {
    const arr = normalizeItemsArg(itemsOrOne);
    if (!arr.length) return false;
    const keys = arr.map(itemKey).filter(Boolean);
    const targets = arr
      .map((it, idx) => captureTileFxTarget(itemKey(it), idx === 0 ? explicitEl : null))
      .filter(Boolean);

    if (targets.length > 0) {
      setVanishingKeys((prev) => {
        const next = new Set(prev);
        keys.forEach((k) => next.add(k));
        return next;
      });
    }

    try {
      if (targets.length > 0 && fxOverlayRef.current) {
        await fxOverlayRef.current.playFx({
          mode: "poof",
          targets,
          accentRgb: activeAccentRgb,
        });
      }
      curation?.removeFromPurgatory?.(arr);
      setSelectedKeys((prev) => {
        if (!prev.size) return prev;
        const next = new Set(prev);
        keys.forEach((k) => next.delete(k));
        return next;
      });
      return true;
    } finally {
      if (targets.length > 0) {
        setVanishingKeys((prev) => {
          if (!prev.size) return prev;
          const next = new Set(prev);
          keys.forEach((k) => next.delete(k));
          return next;
        });
      }
    }
  };

  const handleCreateFolder = async (parentSubfolder, name, targetRootId = "") => {
    const fallbackRid = roots[0]?.id || "root_1";
    const rid = targetRootId || fallbackRid;
    const res = await createFolderRequest(parentSubfolder, name, rid);
    if (!res.ok || !res.subfolder) {
      curation?.showToast?.(res.error || "Could not create folder");
      return null;
    }
    lastMutationAtRef.current = Date.now();
    const createdRootId = res.rootId || rid;
    const rootObj = roots.find((r) => r.id === createdRootId);
    if (!rootObj || rootSupportsWorld(rootObj, "visual")) {
      setExtraFoldersByRoot((prev) => {
        const existing = prev[createdRootId] || [];
        if (existing.includes(res.subfolder)) return prev;
        return { ...prev, [createdRootId]: [...existing, res.subfolder] };
      });
      if (createdRootId === fallbackRid) {
        setExtraFolders((prev) =>
          prev.includes(res.subfolder) ? prev : [...prev, res.subfolder]
        );
      }
    }
    if (rootObj && rootSupportsWorld(rootObj, "music")) {
      setAudioFoldersByRoot((prev) => {
        const existing = prev[createdRootId] || [];
        if (existing.includes(res.subfolder)) return prev;
        return { ...prev, [createdRootId]: [...existing, res.subfolder] };
      });
    }
    curation?.showToast?.(`Created folder "${res.subfolder}"`);
    void refreshLibrary({ silent: true });
    if (audioLoadedOnceRef.current || rootSupportsWorld(rootObj, "music")) {
      void refreshAudioLibrary({ silent: true });
    }
    return res.scopedSubfolder || `${createdRootId}::${res.subfolder}`;
  };

  const removeFolderFromLocalState = (targetRid, cleanSub) => {
    const fallbackRid = roots[0]?.id || "root_1";
    const isRemovedItem = (it) => {
      const itemRid = it.root_id || fallbackRid;
      if (itemRid !== targetRid) return false;
      const curSub = normalizeSubfolder(it.subfolder);
      return curSub === cleanSub || curSub.startsWith(`${cleanSub}/`);
    };
    const removedKeys = new Set();
    for (const it of rawItems) {
      if (isRemovedItem(it)) removedKeys.add(itemKey(it));
    }
    for (const it of audioTracks) {
      if (isRemovedItem(it)) removedKeys.add(itemKey(it));
    }

    setRawItems((prev) => prev.filter((it) => !isRemovedItem(it)));
    setAudioTracks((prev) => prev.filter((it) => !isRemovedItem(it)));

    if (removedKeys.size > 0) {
      setSelectedKeys((prev) => {
        if (!prev.size) return prev;
        const next = new Set(prev);
        removedKeys.forEach((k) => next.delete(k));
        return next;
      });
    }

    applyTreeFolderStateChange(targetRid, cleanSub, null);
  };

  const applyTreeFolderStateChange = (rid, oldSub, nextSubOrNull) => {
    const fallbackRid = roots[0]?.id || "root_1";
    const isMatch = (sub) => {
      const clean = normalizeSubfolder(sub);
      return clean === oldSub || clean.startsWith(`${oldSub}/`);
    };

    const mapWallNode = (node) => {
      if (!node) return node;
      if (node.type === "split") {
        return { ...node, a: mapWallNode(node.a), b: mapWallNode(node.b) };
      }
      return {
        ...node,
        folderFilter: remapFolderSpecForTreeOp(
          node.folderFilter,
          rid,
          oldSub,
          nextSubOrNull,
          fallbackRid
        ),
      };
    };

    setExtraFoldersByRoot((prev) => {
      const list = prev[rid] || [];
      if (!list.length) return prev;
      const nextList = nextSubOrNull
        ? Array.from(new Set(list.map((f) => remapSubfolderPrefix(f, oldSub, nextSubOrNull))))
        : list.filter((f) => !isMatch(f));
      return { ...prev, [rid]: nextList };
    });

    setAudioFoldersByRoot((prev) => {
      const list = prev[rid] || [];
      if (!list.length) return prev;
      const nextList = nextSubOrNull
        ? Array.from(new Set(list.map((f) => remapSubfolderPrefix(f, oldSub, nextSubOrNull))))
        : list.filter((f) => !isMatch(f));
      return { ...prev, [rid]: nextList };
    });

    if (rid === fallbackRid) {
      setExtraFolders((prev) =>
        nextSubOrNull
          ? Array.from(new Set(prev.map((f) => remapSubfolderPrefix(f, oldSub, nextSubOrNull))))
          : prev.filter((f) => !isMatch(f))
      );
    }

    setFolderFilter((prev) =>
      remapFolderSpecForTreeOp(prev, rid, oldSub, nextSubOrNull, fallbackRid)
    );
    setMusicFolderFilter((prev) =>
      remapFolderSpecForTreeOp(prev, rid, oldSub, nextSubOrNull, fallbackRid)
    );
    setWallTree((prev) => mapWallNode(prev));
    setFolderCombos((prev) =>
      prev
        .map((c) => {
          if (!Array.isArray(c.paths)) return c;
          const nextPaths = [];
          for (const p of c.paths) {
            const parsed = parseScopedFolderPath(p, fallbackRid);
            if (parsed.rootId !== rid || parsed.isRootAll || parsed.subfolder === "(Root)") {
              nextPaths.push(p);
              continue;
            }
            if (!isMatch(parsed.subfolder)) {
              nextPaths.push(p);
              continue;
            }
            if (nextSubOrNull) {
              nextPaths.push(`${rid}::${nextSubOrNull}${parsed.subfolder.slice(oldSub.length)}`);
            }
          }
          return { ...c, paths: Array.from(new Set(nextPaths)) };
        })
        .filter((c) => !Array.isArray(c.paths) || c.paths.length > 0)
    );
    curation?.remapFolderRules?.(
      `${rid}::${oldSub}`,
      nextSubOrNull ? `${rid}::${nextSubOrNull}` : null
    );
  };

  const handleRenameFolder = async (subfolder, newName, targetRootId = "") => {
    const fallbackRid = roots[0]?.id || "root_1";
    const rid = targetRootId || fallbackRid;
    const res = await renameFolderRequest(subfolder, newName, rid);
    if (!res.ok || !res.newSubfolder) {
      if (res.notFound) {
        removeFolderFromLocalState(rid, normalizeSubfolder(subfolder));
        curation?.showToast?.("Folder already missing on disk — tree synced");
        void refreshLibrary({ silent: true });
        return res;
      }
      curation?.showToast?.(res.error || "Could not rename folder");
      return null;
    }

    const oldSub = res.oldSubfolder || normalizeSubfolder(subfolder);
    const newSub = res.newSubfolder;
    const targetRid = res.rootId || rid;
    lastMutationAtRef.current = Date.now();
    if (oldSub !== newSub) {
      const moves = [];
      const audioIdPairs = [];
      const collectMoves = (list, isAudio = false) => {
        for (const it of list) {
          const itemRid = it.root_id || fallbackRid;
          if (itemRid !== targetRid) continue;
          const curSub = normalizeSubfolder(it.subfolder);
          if (curSub !== oldSub && !curSub.startsWith(`${oldSub}/`)) continue;
          const nextSub = remapSubfolderPrefix(curSub, oldSub, newSub);
          const oldKey = itemKey(it);
          const nextItem = { ...it, subfolder: nextSub };
          const newKey = itemKey(nextItem);
          moves.push({
            oldKey,
            newKey,
            filename: it.filename,
            subfolder: nextSub,
            root_id: itemRid,
          });
          if (isAudio && oldKey && newKey && oldKey !== newKey) {
            audioIdPairs.push([oldKey, newKey]);
          }
        }
      };
      collectMoves(rawItems, false);
      collectMoves(audioTracks, true);

      const remapList = (prev) =>
        prev.map((it) => {
          const itemRid = it.root_id || fallbackRid;
          if (itemRid !== targetRid) return it;
          const curSub = normalizeSubfolder(it.subfolder);
          if (curSub !== oldSub && !curSub.startsWith(`${oldSub}/`)) return it;
          const nextSub = remapSubfolderPrefix(curSub, oldSub, newSub);
          const nextItem = { ...it, subfolder: nextSub };
          const newKey = itemKey(nextItem);
          return {
            ...nextItem,
            file_key: newKey,
            id: newKey,
            scoped_subfolder: `${itemRid}::${nextSub || "(Root)"}`,
          };
        });
      setRawItems(remapList);
      setAudioTracks(remapList);
      if (moves.length > 0) {
        curation?.migrateCurationKeys?.(moves);
        const moveSet = new Map(moves.map((m) => [m.oldKey, m.newKey]));
        setSelectedKeys((prev) => {
          if (!prev.size) return prev;
          const next = new Set();
          prev.forEach((k) => next.add(moveSet.get(k) || k));
          return next;
        });
      }
      if (audioIdPairs.length > 0) {
        playlistStore.migrateTrackIds(audioIdPairs);
      }
      applyTreeFolderStateChange(targetRid, oldSub, newSub);
      void refreshLibrary({ silent: true });
      if (audioLoadedOnceRef.current || musicCapableRoots.length > 0) {
        void refreshAudioLibrary({ silent: true });
      }
    }

    const oldLeaf = oldSub.split("/").pop();
    const newLeaf = newSub.split("/").pop();
    curation?.showToast?.(`Renamed "${oldLeaf}" → "${newLeaf}"`);
    return res;
  };

  const handleDeleteFolder = async (subfolder, targetRootId = "", confirmed = false) => {
    const fallbackRid = roots[0]?.id || "root_1";
    const rid = targetRootId || fallbackRid;
    const res = await deleteFolderRequest(subfolder, rid, confirmed);
    if (res.needsConfirm) return res;
    if (!res.ok) {
      if (res.notFound) {
        removeFolderFromLocalState(rid, normalizeSubfolder(subfolder));
        curation?.showToast?.("Folder already missing on disk — tree synced");
        void refreshLibrary({ silent: true });
        return res;
      }
      curation?.showToast?.(res.error || "Could not delete folder");
      return res;
    }

    const cleanSub = res.subfolder || normalizeSubfolder(subfolder);
    const targetRid = res.rootId || rid;
    lastMutationAtRef.current = Date.now();
    removeFolderFromLocalState(targetRid, cleanSub);
    void refreshLibrary({ silent: true });
    if (audioLoadedOnceRef.current || musicCapableRoots.length > 0) {
      void refreshAudioLibrary({ silent: true });
    }

    const leaf = cleanSub.split("/").pop();
    curation?.showToast?.(
      res.recycled
        ? `Sent "${leaf}" to Recycle Bin`
        : `Removed empty folder "${leaf}"`
    );
    return res;
  };

  const handleOpenFolderExplorer = async (subfolder, targetRootId = "") => {
    const fallbackRid = roots[0]?.id || "root_1";
    const rid = targetRootId || fallbackRid;
    const res = await openFolderExplorerRequest(subfolder, rid);
    if (!res.ok) {
      if (res.notFound && subfolder && subfolder !== "(Root)") {
        removeFolderFromLocalState(rid, normalizeSubfolder(subfolder));
        curation?.showToast?.("Folder already missing on disk — tree synced");
        void refreshLibrary({ silent: true });
        return res;
      }
      curation?.showToast?.(res.error || "Could not open Explorer");
    }
    return res;
  };

  const handleMoveItemsToFolder = async (itemsToMove, targetFolder) => {
    const arr = normalizeItemsArg(itemsToMove);
    if (!arr.length) return false;
    if (targetFolder === "__PURGATORY__") {
      return await handleSendToPurgatory(arr);
    }
    const fallbackRid = roots[0]?.id || "root_1";
    const parsedTarget = parseScopedFolderPath(String(targetFolder || ""), fallbackRid);
    const targetRootId = parsedTarget.rootId;
    const cleanDst =
      parsedTarget.subfolder === "(Root)" || parsedTarget.subfolder === "*"
        ? ""
        : String(parsedTarget.subfolder || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const targetScoped = `${targetRootId}::${cleanDst || "(Root)"}`;

    const isAudioItem = (it) =>
      Boolean(
        it &&
          (it.media_family === "audio" ||
            /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(it.filename || "")))
      );
    const targetKind = normalizeRootKind(roots.find((r) => r.id === targetRootId)?.kind || "visual");
    const hasAudio = arr.some(isAudioItem);
    const hasVisual = arr.some((it) => !isAudioItem(it));
    if (hasAudio && !hasVisual && targetKind === "visual") {
      curation?.showToast?.("Cannot move audio into a Visual-only library");
      return false;
    }
    if (hasVisual && !hasAudio && targetKind === "music") {
      curation?.showToast?.("Cannot move visual media into a Music-only library");
      return false;
    }

    const movable = arr.filter((it) => {
      const srcRid = it.root_id || fallbackRid;
      const srcSub = String(it.subfolder || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      return !(srcRid === targetRootId && srcSub === cleanDst);
    });
    if (movable.length === 0) {
      curation?.showToast?.("Already inside this folder");
      return false;
    }

    const activeViewFilter = appMode === "music" ? musicFolderFilter : folderFilter;
    const leavesActiveView =
      !purgatoryOpen &&
      appMode !== "wall" &&
      activeViewFilter !== "ALL" &&
      !searchAllFolders &&
      !matchesFolderSpec(cleanDst || "(Root)", activeViewFilter, folderCombos, true, false, targetRootId);

    const keys = movable.map(itemKey).filter(Boolean);
    const targets = leavesActiveView
      ? movable.map((it) => captureTileFxTarget(itemKey(it))).filter(Boolean)
      : [];

    if (leavesActiveView && targets.length > 0) {
      setVanishingKeys((prev) => {
        const next = new Set(prev);
        keys.forEach((k) => next.add(k));
        return next;
      });
    }

    try {
      const fxPromise =
        leavesActiveView && targets.length > 0 && fxOverlayRef.current
          ? fxOverlayRef.current.playFx({
              mode: "zap",
              targets,
              accentRgb: activeAccentRgb,
            })
          : Promise.resolve();

      const [, res] = await Promise.all([fxPromise, moveBatchItemsRequest(movable, targetScoped)]);
      lastMutationAtRef.current = Date.now();
      const movedList = Array.isArray(res?.moved) ? res.moved : [];
      if (movedList.length > 0) {
        const moveMap = new Map(movedList.map((m) => [m.oldKey, m]));
        const remapMoved = (prev) =>
          prev.map((it) => {
            const k = itemKey(it);
            const mv = moveMap.get(k);
            if (!mv) return it;
            const nextSub = mv.subfolder || "";
            return {
              ...it,
              filename: mv.filename,
              subfolder: nextSub,
              root_id: mv.root_id || targetRootId,
              file_key: mv.newKey,
              id: mv.newKey,
              scoped_subfolder: `${mv.root_id || targetRootId}::${nextSub || "(Root)"}`,
            };
          });
        setRawItems(remapMoved);
        setAudioTracks(remapMoved);
        curation?.migrateCurationKeys?.(movedList);
        setStackNames((prev) =>
          migrateMovedStackNames(prev, movable, targetRootId, cleanDst, rawItems)
        );
        setSelectedKeys((prev) => {
          if (!prev.size) return prev;
          const next = new Set(prev);
          movedList.forEach((m) => next.delete(m.oldKey));
          return next;
        });
        const dstRootLabel = roots.find((r) => r.id === targetRootId)?.label;
        const dstLabel =
          roots.length > 1 && dstRootLabel
            ? `${dstRootLabel} · ${cleanDst || "(Root)"}`
            : cleanDst || "Root";
        curation?.showToast?.(
          `Moved ${movedList.length} ${movedList.length === 1 ? "file" : "files"} to ${dstLabel}`
        );
      }
      if ((res?.failed?.length || 0) > 0 && movedList.length === 0) {
        curation?.showToast?.("Could not move files on drive");
      }
      return movedList.length > 0;
    } finally {
      if (leavesActiveView) {
        setVanishingKeys((prev) => {
          if (!prev.size) return prev;
          const next = new Set(prev);
          keys.forEach((k) => next.delete(k));
          return next;
        });
      }
    }
  };

  const handleCopyItemsToFolder = async (itemsToCopy, targetFolder = null) => {
    const arr = normalizeItemsArg(itemsToCopy);
    if (!arr.length) return false;
    const isDuplicateInPlace = targetFolder === null || targetFolder === undefined;
    const fallbackRid = roots[0]?.id || "root_1";
    let targetScoped = null;
    let dstLabel = "folder";
    if (!isDuplicateInPlace) {
      const parsed = parseScopedFolderPath(String(targetFolder), fallbackRid);
      const isAudioItem = (it) =>
        Boolean(
          it &&
            (it.media_family === "audio" ||
              /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(it.filename || "")))
        );
      const targetKind = normalizeRootKind(
        roots.find((r) => r.id === parsed.rootId)?.kind || "visual"
      );
      const hasAudio = arr.some(isAudioItem);
      const hasVisual = arr.some((it) => !isAudioItem(it));
      if (hasAudio && !hasVisual && targetKind === "visual") {
        curation?.showToast?.("Cannot copy audio into a Visual-only library");
        return false;
      }
      if (hasVisual && !hasAudio && targetKind === "music") {
        curation?.showToast?.("Cannot copy visual media into a Music-only library");
        return false;
      }
      const cleanDst =
        parsed.subfolder === "(Root)" || parsed.subfolder === "*"
          ? ""
          : String(parsed.subfolder || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      targetScoped = `${parsed.rootId}::${cleanDst || "(Root)"}`;
      const dstRootLabel = roots.find((r) => r.id === parsed.rootId)?.label;
      dstLabel =
        roots.length > 1 && dstRootLabel
          ? `${dstRootLabel} · ${cleanDst || "(Root)"}`
          : cleanDst || "Root";
    }

    const res = await copyBatchItemsRequest(arr, targetScoped, {
      preferCopySuffix: isDuplicateInPlace,
    });
    lastMutationAtRef.current = Date.now();
    const copiedList = Array.isArray(res?.copied) ? res.copied : [];
    if (copiedList.length > 0) {
      await refreshLibrary({ silent: true });
      if (
        audioLoadedOnceRef.current ||
        arr.some(
          (it) =>
            it?.media_family === "audio" ||
            /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(it?.filename || ""))
        )
      ) {
        await refreshAudioLibrary({ silent: true });
      }
      curation?.showToast?.(
        isDuplicateInPlace
          ? `Duplicated ${copiedList.length} clean ${copiedList.length === 1 ? "copy" : "copies"}`
          : `Copied ${copiedList.length} ${copiedList.length === 1 ? "file" : "files"} to ${dstLabel}`
      );
      return true;
    }
    curation?.showToast?.("Could not copy files on drive");
    return false;
  };

  const handleConfirmRemoveRoot = async (root, mixedPolicy = "strip") => {
    if (!root) return;
    try {
      const res = await fetch("/api/roots/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootId: root.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        curation?.showToast?.(data.error || "Could not remove root folder");
        return;
      }
      lastMutationAtRef.current = Date.now();

      const { nextCombos, nextWallPresets, nextWallTree, nextFolderFilter } =
        applyRootRemovalToState(
          root.id,
          { folderCombos, userWallPresets, wallTree, folderFilter },
          mixedPolicy
        );
      setFolderCombos(nextCombos);
      setUserWallPresets(nextWallPresets);
      if (nextWallTree) setWallTree(nextWallTree);
      setFolderFilter(nextFolderFilter);
      if (musicFolderFilter && String(musicFolderFilter).startsWith(`${root.id}::`)) {
        setMusicFolderFilter("ALL");
      }
      removeRootPermaPins(root.id);
      setTablePileQueue((prev) => prev.filter((it) => it?.root_id !== root.id));
      setPendingRemoveRoot(null);

      await refreshLibrary({ silent: true });
      if (audioLoadedOnceRef.current || rootSupportsWorld(root, "music")) {
        await refreshAudioLibrary({ silent: true });
      }
      curation?.showToast?.(`Removed "${root.label}" from gallery (files untouched on disk)`);
      if (!data.roots || data.roots.length === 0) {
        setWelcomeInitialTab("root");
        setWelcomeOpen(true);
      }
    } catch {
      curation?.showToast?.("Could not remove root folder");
    }
  };

  const handleReorderRoots = async (rootIds) => {
    try {
      const res = await fetch("/api/roots/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && Array.isArray(data.roots)) {
        setRoots(data.roots);
      }
    } catch {}
  };

  const dragCallbacksRef = useRef({});
  dragCallbacksRef.current = {
    handleMoveItemsToFolder,
    handleCopyItemsToFolder,
    dropActionMode,
  };

  const handleBeginTileDrag = (triggerItem, pt) => {
    if (!triggerItem || folderSidebarMode !== "static" || purgatoryOpen || drawerOpen) return;
    const isAudio =
      triggerItem.media_family === "audio" ||
      /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(triggerItem.filename || ""));
    const pool = isAudio ? audioTracks : rawItems;
    const k = itemKey(triggerItem);
    const inSel = selectedKeys.size > 0 && selectedKeys.has(k);
    const dragItems = inSel
      ? pool.filter((it) => selectedKeys.has(itemKey(it)) && !purgatorySet?.has?.(itemKey(it)))
      : !activeStackKey && Array.isArray(triggerItem._stackItems) && triggerItem._stackItems.length > 1
      ? triggerItem._stackItems.filter((it) => !purgatorySet?.has?.(itemKey(it)))
      : [triggerItem];
    if (!dragItems.length) return;
    document.body.classList.add("hm-dragging-cards");
    setActiveDrag({
      items: dragItems,
      mediaFamily: isAudio ? "audio" : "visual",
      x: pt.x,
      y: pt.y,
      hoverTarget: null,
    });
  };

  useEffect(() => {
    if (!activeDrag) return undefined;
    const onMove = (e) => {
      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest?.("[data-drop-folder]")
        ?.getAttribute?.("data-drop-folder");
      setActiveDrag((prev) =>
        prev ? { ...prev, x: e.clientX, y: e.clientY, hoverTarget: hit || null } : null
      );
    };
    const finishDrag = (e) => {
      document.body.classList.remove("hm-dragging-cards");
      const hit = e
        ? document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest?.("[data-drop-folder]")
            ?.getAttribute?.("data-drop-folder")
        : null;
      const itemsSnap = activeDrag.items;
      setActiveDrag(null);
      if (!hit || !itemsSnap?.length) return;

      if (hit === "__PURGATORY__") {
        dragCallbacksRef.current.handleMoveItemsToFolder?.(itemsSnap, hit);
        return;
      }

      const modePref = dragCallbacksRef.current.dropActionMode || "ask";
      const effectiveAction = e?.ctrlKey ? "copy" : e?.shiftKey ? "move" : modePref;
      if (effectiveAction === "copy") {
        dragCallbacksRef.current.handleCopyItemsToFolder?.(itemsSnap, hit);
      } else if (effectiveAction === "move") {
        dragCallbacksRef.current.handleMoveItemsToFolder?.(itemsSnap, hit);
      } else {
        setPendingDropChoice({
          x: e?.clientX ?? 200,
          y: e?.clientY ?? 200,
          items: itemsSnap,
          targetScoped: hit,
        });
      }
    };
    const cancelDrag = () => finishDrag(null);
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        document.body.classList.remove("hm-dragging-cards");
        setActiveDrag(null);
      }
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", finishDrag, true);
    window.addEventListener("pointercancel", cancelDrag, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.body.classList.remove("hm-dragging-cards");
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", finishDrag, true);
      window.removeEventListener("pointercancel", cancelDrag, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [Boolean(activeDrag)]);

  // Windows Explorer drag-and-drop copy/import handler
  const externalDropCtxRef = useRef({});
  externalDropCtxRef.current = {
    roots,
    folderFilter,
    purgatoryOpen,
    refreshLibrary,
    appMode,
    zones,
    blocked: Boolean(
      purgatoryOpen ||
        drawerOpen ||
        welcomeOpen ||
        anyModalOpen
    ),
  };

  useEffect(() => {
    let dragDepth = 0;
    const SUPPORTED_EXT_RE = /\.(png|jpe?g|webp|mp4|webm|mov)$/i;

    const isExternalFileDrag = (e) => {
      const types = e?.dataTransfer?.types;
      if (!types) return false;
      return Array.from(types).includes("Files");
    };

    const resolveExternalTarget = (clientX, clientY) => {
      const ctx = externalDropCtxRef.current;
      const mountedRoots = ctx.roots || [];
      if (!mountedRoots.length) return null;
      const fallbackRid = mountedRoots[0]?.id || "root_1";
      const elUnder =
        typeof clientX === "number" && typeof clientY === "number"
          ? document.elementFromPoint(clientX, clientY)
          : null;
      const hit = elUnder?.closest?.("[data-drop-folder]")?.getAttribute?.("data-drop-folder");

      let chosenSpec = hit && hit !== "__PURGATORY__" ? hit : null;
      const fromSidebar = Boolean(chosenSpec);
      if (!chosenSpec && ctx.appMode === "wall" && elUnder) {
        const zoneId = elUnder.closest?.("[data-zone-id]")?.getAttribute?.("data-zone-id");
        const hoveredZone = zoneId ? (ctx.zones || []).find((z) => z.id === zoneId) : null;
        const zf = hoveredZone?.folderFilter;
        if (typeof zf === "string" && zf !== "ALL") {
          chosenSpec = zf;
        } else if (zf && typeof zf === "object" && zf.type === "custom" && zf.paths?.length === 1) {
          chosenSpec = zf.paths[0];
        }
      }
      if (!chosenSpec) {
        const ff = ctx.folderFilter;
        if (typeof ff === "string" && ff !== "ALL") {
          chosenSpec = ff;
        } else if (ff && typeof ff === "object" && ff.type === "custom" && ff.paths?.length === 1) {
          chosenSpec = ff.paths[0];
        } else {
          chosenSpec = `${fallbackRid}::(Root)`;
        }
      }

      const parsed = parseScopedFolderPath(String(chosenSpec), fallbackRid);
      const sub =
        parsed.subfolder === "(Root)" || parsed.subfolder === "*"
          ? ""
          : String(parsed.subfolder || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      const rootEntry = mountedRoots.find((r) => r.id === parsed.rootId) || mountedRoots[0];
      const rid = rootEntry?.id || parsed.rootId;
      const rootLabel = rootEntry?.label || "Library";
      const label =
        mountedRoots.length > 1
          ? `${rootLabel} · ${sub || "(Root)"}`
          : sub || `${rootLabel} · (Root)`;
      return {
        rootId: rid,
        subfolder: sub,
        targetScoped: `${rid}::${sub || "(Root)"}`,
        label,
        fromSidebar,
      };
    };

    const clearHover = () => {
      dragDepth = 0;
      setExternalDragHover(null);
    };

    const onDragEnter = (e) => {
      if (!isExternalFileDrag(e)) return;
      const ctx = externalDropCtxRef.current;
      if (!ctx.roots?.length || ctx.blocked) return;
      e.preventDefault();
      dragDepth += 1;
      const target = resolveExternalTarget(e.clientX, e.clientY);
      if (target) setExternalDragHover(target);
    };

    const onDragOver = (e) => {
      if (!isExternalFileDrag(e)) return;
      const ctx = externalDropCtxRef.current;
      if (!ctx.roots?.length || ctx.blocked) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      const target = resolveExternalTarget(e.clientX, e.clientY);
      if (target) {
        setExternalDragHover((prev) =>
          prev &&
          prev.targetScoped === target.targetScoped &&
          prev.fromSidebar === target.fromSidebar
            ? prev
            : target
        );
      }
    };

    const onDragLeave = (e) => {
      if (!isExternalFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0 || e.relatedTarget === null) {
        clearHover();
      }
    };

    const onDrop = async (e) => {
      if (!isExternalFileDrag(e)) return;
      const ctx = externalDropCtxRef.current;
      if (!ctx.roots?.length || ctx.blocked) {
        clearHover();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const target = resolveExternalTarget(e.clientX, e.clientY);
      const dtItems = Array.from(e.dataTransfer?.items || []);
      const droppedFiles = [];
      let skippedLocalCount = 0;
      if (dtItems.length > 0) {
        for (const item of dtItems) {
          if (item.kind !== "file") continue;
          const entry = item.webkitGetAsEntry?.();
          if (entry?.isDirectory) {
            skippedLocalCount++;
            continue;
          }
          const f = item.getAsFile?.();
          if (!f) continue;
          if (!SUPPORTED_EXT_RE.test(f.name || "")) {
            skippedLocalCount++;
            continue;
          }
          droppedFiles.push(f);
        }
      } else {
        for (const f of Array.from(e.dataTransfer?.files || [])) {
          if (!SUPPORTED_EXT_RE.test(f.name || "")) {
            skippedLocalCount++;
            continue;
          }
          droppedFiles.push(f);
        }
      }
      clearHover();
      if (!target) return;
      if (droppedFiles.length === 0) {
        if (skippedLocalCount > 0) {
          showToastRef.current?.("Only supported image/video files can be imported (folders skipped)");
        }
        return;
      }
      if (importingFilesRef.current) {
        showToastRef.current?.("Import already in progress…");
        return;
      }

      const form = new FormData();
      form.append("targetRootId", target.rootId);
      form.append("targetSubfolder", target.subfolder);
      droppedFiles.forEach((f) => form.append("files", f, f.name));

      importingFilesRef.current = true;
      setImportingFiles(true);
      lastMutationAtRef.current = Date.now();
      try {
        const res = await fetch("/api/import-files", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        const impCount = Array.isArray(data?.imported) ? data.imported.length : 0;
        const skipCount =
          skippedLocalCount + (Array.isArray(data?.skipped) ? data.skipped.length : 0);
        if (impCount > 0) {
          lastMutationAtRef.current = Date.now();
          await ctx.refreshLibrary?.({ silent: true });
          const skipSuffix = skipCount > 0 ? ` (${skipCount} skipped)` : "";
          showToastRef.current?.(
            `Copied ${impCount} ${impCount === 1 ? "file" : "files"} into ${target.label}${skipSuffix}`
          );
        } else if (skipCount > 0) {
          showToastRef.current?.("No supported image or video files in drop");
        } else {
          showToastRef.current?.(data?.error || "Could not import dropped files");
        }
      } catch {
        showToastRef.current?.("Import upload failed");
      } finally {
        importingFilesRef.current = false;
        setImportingFiles(false);
      }
    };

    window.addEventListener("dragenter", onDragEnter, true);
    window.addEventListener("dragover", onDragOver, true);
    window.addEventListener("dragleave", onDragLeave, true);
    window.addEventListener("drop", onDrop, true);
    window.addEventListener("blur", clearHover);
    return () => {
      window.removeEventListener("dragenter", onDragEnter, true);
      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("dragleave", onDragLeave, true);
      window.removeEventListener("drop", onDrop, true);
      window.removeEventListener("blur", clearHover);
    };
  }, []);

  const handlePermanentBurn = async (itemsOrOne, explicitEl = null) => {
    const arr = normalizeItemsArg(itemsOrOne);
    if (arr.length === 0) return false;
    const keys = arr.map(itemKey).filter(Boolean);
    const fxMode = curation?.deleteFx || "ember";
    const targets = arr
      .map((it, idx) => captureTileFxTarget(itemKey(it), idx === 0 ? explicitEl : null))
      .filter(Boolean);

    setPurgatoryBusy(true);
    setVanishingKeys((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => next.add(k));
      return next;
    });

    try {
      const fxPromise =
        targets.length > 0 && fxOverlayRef.current
          ? fxOverlayRef.current.playFx({
              mode: fxMode,
              targets,
              accentRgb: activeAccentRgb,
            })
          : Promise.resolve();

      const apiPromise =
        arr.length === 1
          ? recycleItemRequest(arr[0], { permanent: true }).then((ok) => ({
              ok,
              deleted: ok ? [itemKey(arr[0])] : [],
              failed: ok ? [] : [{ key: itemKey(arr[0]) }],
            }))
          : batchDeleteItemsRequest(arr, { permanent: true });

      const [, res] = await Promise.all([fxPromise, apiPromise]);
      lastMutationAtRef.current = Date.now();
      const deletedList = Array.isArray(res?.deleted) ? res.deleted : [];
      if (deletedList.length > 0) {
        const delSet = new Set(deletedList);
        setRawItems((prev) => prev.filter((it) => !delSet.has(itemKey(it))));
        setAudioTracks((prev) => prev.filter((it) => !delSet.has(itemKey(it))));
        curation?.purgeCurationKeys?.(deletedList);
        setSelectedKeys((prev) => {
          if (!prev.size) return prev;
          const next = new Set(prev);
          deletedList.forEach((k) => next.delete(k));
          return next;
        });
      }
      if (!res?.ok || (res?.failed?.length || 0) > 0) {
        const failCount = res?.failed?.length || arr.length;
        curation?.showToast?.(
          deletedList.length > 0
            ? `Burned ${deletedList.length} from SSD (${failCount} failed)`
            : "Could not permanently erase file(s) from drive"
        );
      } else {
        curation?.showToast?.(
          deletedList.length === 1
            ? "Permanently erased from SSD"
            : `Purged ${deletedList.length} files from SSD`
        );
      }
      return deletedList.length > 0;
    } finally {
      setPurgatoryBusy(false);
      setVanishingKeys((prev) => {
        if (!prev.size) return prev;
        const next = new Set(prev);
        keys.forEach((k) => next.delete(k));
        return next;
      });
    }
  };

  kbHandlersRef.current = {
    selectedCount: selectedKeys.size,
    purgatoryOpen,
    purgatoryTab,
    duplicatesOpen,
    closeDuplicates: () => setDuplicatesOpen(false),
    closePurgatory: () => setPurgatoryOpen(false),
    drawerOpen,
    radialOpen: Boolean(radialMenu),
    appMode,
    rawItemMap,
    audioTrackMap,
    activeStackKey,
    displayStackMap,
    exitBurstStack: handleExitBurstStack,
    hasAudioLoaded: Boolean(audioPlayer.currentTrack),
    modalBlocked: anyModalOpen,
    clearSelection: () => setSelectedKeys(new Set()),
    getSelectedItems: () => {
      const pool = purgatoryOpen
        ? purgatoryTab === "music"
          ? purgatoryAudioItems
          : purgatoryVisualItems
        : appMode === "music"
        ? audioTracks
        : [...rawItems, ...audioTracks];
      return pool.filter((it) => {
        const k = itemKey(it);
        if (!selectedKeys.has(k)) return false;
        return purgatoryOpen ? purgatorySet?.has?.(k) : !purgatorySet?.has?.(k);
      });
    },
    selectAllVisible: () => {
      const targetItems = purgatoryOpen
        ? purgatoryTab === "music"
          ? purgatoryAudioItems
          : purgatoryVisualItems
        : appMode === "music"
        ? filterAndSortAudioTracks(audioTracks, {
            folderFilter: musicFolderFilter,
            folderCombos,
            searchQuery: search,
            searchFavOnly,
            searchAllFolders,
            advancedFilter: musicFilterState.advancedFilter,
            sortBy,
            favSet,
            pinSet,
            purgatorySet,
            notesMap,
            folderRules,
            bypassFolderRules,
          })
        : appMode === "wall" && activeZone
        ? filterAndSortItems(
            rawItems,
            activeZone.folderFilter || "ALL",
            search,
            activeZone.sortBy || sortBy,
            shuffleSeed,
            folderCombos,
            {
              favSet,
              pinSet,
              purgatorySet,
              notesMap,
              favoritesOnly: searchFavOnly,
              searchAllFolders,
              advancedFilter,
              folderRules,
              bypassFolderRules,
            }
          )
        : activeStackKey && activeStackItems.length > 0
        ? activeStackItems
        : singleFilteredItems;
      const next = new Set();
      targetItems.forEach((it) => {
        const k = itemKey(it);
        if (k) next.add(k);
      });
      setSelectedKeys(next);
      const scopeMsg = purgatoryOpen
        ? purgatoryTab === "music"
          ? " in Music Purgatory"
          : " in Visual Purgatory"
        : appMode === "wall"
        ? " in active zone"
        : appMode === "music"
        ? " tracks"
        : "";
      curation?.showToast?.(
        next.size > 0
          ? `Selected ${next.size}${scopeMsg} (Esc to clear)`
          : "No visible items to select"
      );
    },
    toggleAudioSpace: () => {
      if (audioPlayer.currentTrack) {
        audioController.toggleTrack(audioPlayer.currentTrack, audioTracks);
        return;
      }
      const hoveredKey = document
        .querySelector("[data-item-key]:hover")
        ?.getAttribute?.("data-item-key");
      const hoveredTrack = hoveredKey ? audioTrackMap.get(hoveredKey) : null;
      const candidate =
        hoveredTrack ||
        (purgatoryOpen && purgatoryTab === "music"
          ? purgatoryAudioItems[0]
          : appMode === "music"
          ? filterAndSortAudioTracks(audioTracks, {
              folderFilter: musicFolderFilter,
              folderCombos,
              searchQuery: search,
              searchFavOnly,
              searchAllFolders,
              advancedFilter: musicFilterState.advancedFilter,
              sortBy,
              favSet,
              pinSet,
              purgatorySet,
              notesMap,
              folderRules,
              bypassFolderRules,
            })[0]
          : null);
      if (candidate) {
        if (!candidate.waveform_ready) handlePrioritizeWaveform(candidate);
        audioController.toggleTrack(candidate, audioTracks);
      } else {
        curation?.showToast?.("No audio track loaded to play");
      }
    },
    toggleBatchFavorite: (items) => {
      const list = Array.isArray(items) ? items : [];
      if (!list.length) return;
      const anyUnfav = list.some((it) => !curation?.isFavorited?.(it));
      let changed = 0;
      list.forEach((it) => {
        const fav = Boolean(curation?.isFavorited?.(it));
        if (anyUnfav && !fav) {
          curation?.toggleFavorite?.(it, true);
          changed++;
        } else if (!anyUnfav && fav) {
          curation?.toggleFavorite?.(it, true);
          changed++;
        }
      });
      curation?.showToast?.(
        anyUnfav
          ? `Favorited ${changed} selected`
          : `Removed ${changed} from Favorites`
      );
    },
    handleSendToPurgatory,
    handleRescueFromPurgatory,
    handlePermanentBurn,
  };

  const handleClassicTileClick = (e, item, scopeItems) => {
    if (!item) return false;
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (!activeStackKey && Array.isArray(item._stackItems) && item._stackItems.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        handleEnterBurstStack(item);
        return true;
      }
      return false;
    }
    const k = itemKey(item);
    if (!k) return false;
    e.preventDefault();
    e.stopPropagation();

    const list = Array.isArray(scopeItems)
      ? scopeItems
      : activeStackKey && activeStackItems.length > 0
      ? activeStackItems
      : classicDisplayItems;
    const expandKeys = (it) => {
      if (!activeStackKey && Array.isArray(it?._stackItems) && it._stackItems.length > 1) {
        return it._stackItems.map(itemKey).filter(Boolean);
      }
      const ik = itemKey(it);
      return ik ? [ik] : [];
    };

    if (e.shiftKey && selectedKeys.size > 0 && lastSelectedKeyRef.current) {
      const idxA = list.findIndex((it) => expandKeys(it).includes(lastSelectedKeyRef.current));
      const idxB = list.findIndex((it) => itemKey(it) === k);
      if (idxA >= 0 && idxB >= 0) {
        const lo = Math.min(idxA, idxB);
        const hi = Math.max(idxA, idxB);
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          for (let i = lo; i <= hi; i++) {
            expandKeys(list[i]).forEach((ek) => next.add(ek));
          }
          return next;
        });
        lastSelectedKeyRef.current = k;
        return true;
      }
    }

    const clickedKeys = expandKeys(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      const allSel = clickedKeys.length > 0 && clickedKeys.every((ck) => next.has(ck));
      if (allSel) clickedKeys.forEach((ck) => next.delete(ck));
      else clickedKeys.forEach((ck) => next.add(ck));
      return next;
    });
    lastSelectedKeyRef.current = k;
    return true;
  };

  const activeStageEngineCfg =
    drawerEngineMode === "classic"
      ? drawerClassicCfg
      : drawerEngineMode === "slideshow"
      ? drawerSlideshowCfg
      : drawerConveyorCfg;

  const handleToggleStagePause = () => {
    const nextPaused = !activeStageEngineCfg.paused;
    if (drawerEngineMode === "slideshow") patchSlideshow({ paused: nextPaused });
    else if (drawerEngineMode === "conveyor") patchConveyor({ paused: nextPaused });
    else patchClassic({ paused: nextPaused });
  };

  const handleToggleStageLabels = () => {
    const nextShow = !(activeStageEngineCfg.showMetadata ?? true);
    if (drawerEngineMode === "classic") patchClassic({ showMetadata: nextShow });
    else if (drawerEngineMode === "conveyor") patchConveyor({ showMetadata: nextShow });
  };

  const resolvedRadialMenu = useMemo(() => {
    if (!radialMenu) return null;
    if (duplicatesOpen) {
      if (radialMenu.kind === "tile" && radialMenu.item) {
        const targetKey = itemKey(radialMenu.item);
        const itemIsAudio =
          radialMenu.item.media_family === "audio" ||
          /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(radialMenu.item.filename || ""));
        const grpMap = itemIsAudio
          ? liveDuplicateInfo.musicItemToGroup
          : liveDuplicateInfo.visualItemToGroup;
        const groupItems = grpMap.get(targetKey) || [radialMenu.item];
        const idx = Math.max(
          0,
          groupItems.findIndex((it) => itemKey(it) === targetKey)
        );
        const others = groupItems.filter((it) => itemKey(it) !== targetKey);
        return {
          ...radialMenu,
          title: radialMenu.item.title || radialMenu.item.filename,
          items: buildDuplicatesTileRadialItems({
            item: radialMenu.item,
            copyCount: groupItems.length,
            isMusic: itemIsAudio,
            isTrackPlaying: Boolean(
              audioPlayer.isPlaying && audioPlayer.currentTrack?.id === radialMenu.item.id
            ),
            curation,
            comfyState: { cfg: comfyCfg, status: comfyStatus, uiState: comfyUiState },
            onInspect: (it) =>
              safeInspectSingle?.({
                item: it,
                items: groupItems,
                index: idx,
                sourceLabel: "Duplicates",
              }),
            onToggleTrackPlay: (tr) => {
              if (!tr) return;
              if (!tr.waveform_ready) handlePrioritizeWaveform(tr);
              audioController.toggleTrack(tr, groupItems);
            },
            onKeepOnlyThis: (it, shiftBurn) => {
              if (!others.length) return;
              if (shiftBurn) {
                setRadialDupBurnRequest({
                  mode: "keep_only",
                  keptItem: it,
                  targets: others,
                });
              } else {
                handleSendToPurgatory(others);
              }
            },
            onSendToPurgatory: (it) => handleSendToPurgatory([it]),
            onBurnItem: (it) =>
              setRadialDupBurnRequest({
                mode: "single",
                targets: [it],
              }),
            onOpenNote: (it) => setNoteTarget({ item: it, x: radialMenu.x, y: radialMenu.y }),
            onOpenTrackStudio: handleOpenTrackStudio,
          }),
        };
      }
      return {
        ...radialMenu,
        title: "Duplicate Finder",
        items: buildDuplicatesStageRadialItems({
          activeTab: duplicatesTab,
          sortBy: duplicatesCfg?.sortBy || "wasted",
          curation,
          onChangeTab: setDuplicatesTab,
          onChangeSort: (v) => patchDuplicates({ sortBy: v }),
          onToggleCustomize: () => (drawerOpen ? handleSaveChanges() : openDrawer()),
          onRescan: () => {
            refreshLibrary?.({ silent: true });
            refreshDuplicates({ force: true, bumpSeq: true });
          },
          onExit: () => setDuplicatesOpen(false),
        }),
      };
    }
    if (radialMenu.kind === "tile" && radialMenu.item) {
      const targetKey = itemKey(radialMenu.item);
      const itemIsAudio =
        radialMenu.item.media_family === "audio" ||
        /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(radialMenu.item.filename || ""));
      const pool = itemIsAudio ? audioTracks : rawItems;
      const inMultiSelection =
        appMode !== "slideshow" &&
        selectedKeys.size > 1 &&
        selectedKeys.has(targetKey);
      const radialTargets = inMultiSelection
        ? pool.filter((it) => {
            const k = itemKey(it);
            if (!selectedKeys.has(k)) return false;
            return purgatoryOpen ? purgatorySet?.has?.(k) : !purgatorySet?.has?.(k);
          })
        : radialMenu.item;
      const batchCount = Array.isArray(radialTargets) ? radialTargets.length : 1;
      const isCollapsedStackTarget =
        !inMultiSelection &&
        !activeStackKey &&
        !itemIsAudio &&
        Array.isArray(radialMenu.item._stackItems) &&
        radialMenu.item._stackItems.length > 1;

      if (isCollapsedStackTarget) {
        const stackMembers = radialMenu.item._stackItems;
        return {
          ...radialMenu,
          title: radialMenu.item._stackName || `Burst Stack (×${stackMembers.length})`,
          items: buildBurstStackRadialItems({
            stackItem: radialMenu.item,
            onOpenStack: (it) => handleEnterBurstStack(it),
            onPurgeStack: (members) => handleSendToPurgatory(members),
            onBurnStack: (members) => handlePermanentBurn(members),
          }),
        };
      }

      const inActiveStackView = Boolean(activeStackKey && !itemIsAudio && activeStackItems.length > 1);
      const keepTargets = Array.isArray(radialTargets) ? radialTargets : [radialTargets];
      const keepKeysSet = new Set(keepTargets.map(itemKey));
      const purgeRestCount = inActiveStackView
        ? activeStackItems.filter((it) => !keepKeysSet.has(itemKey(it))).length
        : 0;

      return {
        ...radialMenu,
        title:
          batchCount > 1
            ? `${batchCount} selected ${itemIsAudio ? "tracks" : "renders"}`
            : radialMenu.item.title || radialMenu.item.filename,
        items: itemIsAudio
          ? buildMusicTileRadialItems({
              item: radialMenu.item,
              curation,
              comfyState: { cfg: comfyCfg, status: comfyStatus, uiState: comfyUiState },
              inPurgatoryView: purgatoryOpen,
              batchCount,
              isTrackPlaying: Boolean(
                audioPlayer.isPlaying && audioPlayer.currentTrack?.id === radialMenu.item.id
              ),
              onToggleTrackPlay: (tr) => {
                if (!tr) return;
                if (!tr.waveform_ready) handlePrioritizeWaveform(tr);
                audioController.toggleTrack(tr, audioTracks);
              },
              onOpenNote: (it) => setNoteTarget({ item: it, x: radialMenu.x, y: radialMenu.y }),
              playlists: audioPlaylists,
              onPlayNext: () => handlePlayTracksNext(radialTargets),
              onAddToQueue: () => handleAddTracksToQueue(radialTargets),
              onToggleTrackInPlaylist: (pl, playAfter) =>
                handleToggleTracksInPlaylist(pl, radialTargets, playAfter),
              onCreatePlaylistWithTracks: () => handleOpenCreatePlaylist(radialTargets),
              onOpenPlaylistStudio: handleOpenPlaylistStudio,
              onOpenTrackStudio: handleOpenTrackStudio,
              onSendToPurgatory: () => handleSendToPurgatory(radialTargets),
              onRescueFromPurgatory: () => handleRescueFromPurgatory(radialTargets),
              onBurnItem: () => handlePermanentBurn(radialTargets),
            })
          : buildTileRadialItems({
              item: radialMenu.item,
              curation,
              comfyState: { cfg: comfyCfg, status: comfyStatus, uiState: comfyUiState },
              inPurgatoryView: purgatoryOpen,
              batchCount,
              queuedTableCount: tablePileQueue.length,
              onOpenNote: (it) => setNoteTarget({ item: it, x: radialMenu.x, y: radialMenu.y }),
              onDuplicateItem: () => handleCopyItemsToFolder(radialTargets, null),
              onKeepAndPurgeRest:
                purgeRestCount > 0 ? () => handleKeepAndPurgeRest(keepTargets) : undefined,
              purgeRestCount,
              onPushToTablePile:
                !purgatoryOpen && appMode !== "slideshow"
                  ? (_, opts) => handlePushToTablePile(radialTargets, opts)
                  : undefined,
              onSendToPurgatory: () => handleSendToPurgatory(radialTargets),
              onRescueFromPurgatory: () => handleRescueFromPurgatory(radialTargets),
              onBurnItem: () => handlePermanentBurn(radialTargets),
              onOpenWatermarkStudio: handleOpenWatermarkStudio,
              onBatchWatermark: () => handleRequestBatchWatermark(radialTargets),
            }),
      };
    }
    const activeMusicCfg = normalizeMusicCfg(singleCfgs.music);
    return {
      ...radialMenu,
      title: purgatoryOpen
        ? "Purgatory Mode"
        : appMode === "music"
        ? "Music Vault"
        : appMode === "wall"
        ? "Wall Stage"
        : appMode === "slideshow"
        ? "Slideshow"
        : appMode === "conveyor"
        ? "Conveyor"
        : "Classic Grid",
      items: buildStageRadialItems({
        appMode,
        inPurgatoryView: purgatoryOpen,
        isPaused: Boolean(activeStageEngineCfg.paused),
        showMetadata: activeStageEngineCfg.showMetadata ?? true,
        musicCfg: activeMusicCfg,
        audioPlaying: Boolean(audioPlayer.isPlaying),
        hasCurrentTrack: Boolean(audioPlayer.currentTrack),
        sortBy: activeSortBy,
        searchFavOnly,
        curation,
        onToggleCustomize: () => (drawerOpen ? handleSaveChanges() : openDrawer()),
        onSwitchMode: handleSwitchAppMode,
        onTogglePause: handleToggleStagePause,
        onToggleLabels: handleToggleStageLabels,
        onToggleAudioPlayback: () => {
          const res = audioController.resumeLastOrFirst(audioTracks);
          if (!res.ok) {
            curation?.showToast?.("No audio tracks loaded");
            return;
          }
          if (res.track && !res.track.waveform_ready) {
            handlePrioritizeWaveform(res.track);
          }
          if (res.action === "restored" && res.track) {
            const name = res.track.title || res.track.filename;
            curation?.showToast?.(`Resumed "${name}"`);
          }
        },
        onNextAudioTrack: () => audioController.next(),
        playlists: audioPlaylists,
        hasAudioTracks: audioTracks.length > 0,
        hasResumeTrack: Boolean(audioController.getResumeSnapshot()?.trackId),
        onPlayPlaylist: handlePlayPlaylistFromRadial,
        onOpenBigPlayer: (openPlaylistsTab = false) => {
          setBigPlayerOpen(true);
          if (openPlaylistsTab) {
            setRequestedQueueTab({ tab: "playlists", nonce: Date.now() });
          }
        },
        onToggleCoverArt: () => {
          const nextShow = activeMusicCfg.showCoverArt === false;
          setSingleCfgs((prev) => ({
            ...prev,
            music: normalizeMusicCfg({ ...prev.music, showCoverArt: nextShow }),
          }));
          curation?.showToast?.(
            nextShow ? "Showing song Cover Art" : "Showing HammelArt Vinyl discs"
          );
        },
        onChangeMusicLayout: (styleId) => {
          setSingleCfgs((prev) => ({
            ...prev,
            music: normalizeMusicCfg({ ...prev.music, cardStyle: styleId }),
          }));
        },
        onChangeSort: (v) => {
          if (appMode === "classic" || appMode === "conveyor" || appMode === "slideshow" || appMode === "music") {
            setSingleCfgs((prev) => ({
              ...prev,
              [appMode]:
                appMode === "slideshow"
                  ? normalizeSlideshowCfg({ ...prev.slideshow, sortBy: v })
                  : appMode === "music"
                  ? normalizeMusicCfg({ ...prev.music, sortBy: v })
                  : { ...prev[appMode], sortBy: v },
            }));
          } else {
            setSortBy(v);
          }
        },
        onReshuffle: () => setShuffleSeed((s) => s + 1),
        onToggleSearchFav: () => setSearchFavOnly((v) => !v),
        onOpenFolderTree: () => handleOpenTreeModal(null),
      }),
    };
  }, [
    radialMenu,
    curation,
    appMode,
    purgatoryOpen,
    duplicatesOpen,
    duplicatesTab,
    duplicatesCfg,
    liveDuplicateInfo,
    refreshDuplicates,
    selectedKeys,
    rawItems,
    audioTracks,
    audioPlaylists,
    audioPlayer.isPlaying,
    audioPlayer.currentTrack?.id,
    purgatorySet,
    activeStageEngineCfg,
    singleCfgs.music,
    activeSortBy,
    searchFavOnly,
    drawerOpen,
    tablePileQueue.length,
    comfyCfg,
    comfyStatus,
    comfyUiState,
    handlePrioritizeWaveform,
    handleOpenTrackStudio,
    handlePlayTracksNext,
    handleAddTracksToQueue,
    handleToggleTracksInPlaylist,
    handlePlayPlaylistFromRadial,
    handleOpenCreatePlaylist,
    handleOpenPlaylistStudio,
    handleOpenWatermarkStudio,
    handleRequestBatchWatermark,
  ]);

  const openGalleryRadialAt = (clientX, clientY, targetEl, shiftHeld = false) => {
    const tag = targetEl?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") {
      setRadialMenu(null);
      return;
    }
    if (!targetEl?.closest?.(".cb-stage-viewport") || targetEl?.closest?.(".cb-slideshow-stage")) {
      setRadialMenu(null);
      return;
    }
    const tileFx = targetEl
      ?.closest?.(".cb-tile")
      ?.querySelector?.(".cb-tile-fx[data-lb-key]");
    const key =
      tileFx?.getAttribute?.("data-lb-key") ||
      targetEl?.closest?.("[data-item-key]")?.getAttribute?.("data-item-key");
    const stackedItem = key && !activeStackKey ? displayStackMap.get(key) : null;
    const item = stackedItem || (key ? rawItemMap.get(key) || audioTrackMap.get(key) : null);
    if (item && !audioTrackMap.has(key)) {
      refreshComfyStatus();
    }
    setRadialMenu({
      kind: item ? "tile" : "stage",
      item: item || null,
      x: clientX,
      y: clientY,
      openedAt: performance.now(),
      fromPointerDown: true,
      shiftHeld: Boolean(shiftHeld),
    });
  };

  const openLightboxPayload = (nextPayload) => {
    if (
      typeof window !== "undefined" &&
      performance.now() - (window.__hmRadialDismissedAt || 0) < 260
    ) {
      return;
    }
    setInspectPayload(nextPayload);
  };

  useEffect(() => {
    if (radialMenu?.kind === "tile" && radialMenu?.item) {
      curation?.setRadialLockedKey?.(itemKey(radialMenu.item));
      if (hoverFolderGlow) {
        if (hoverOwnerTimerRef.current) clearTimeout(hoverOwnerTimerRef.current);
        lastHoverOwnerKeyRef.current = itemKey(radialMenu.item);
        setHoverOwnerTargets([
          {
            rootId: radialMenu.item.root_id || "root_1",
            subfolder: radialMenu.item.subfolder || "",
          },
        ]);
      }
    } else {
      curation?.setRadialLockedKey?.("");
      if (lastHoverOwnerKeyRef.current && !hoverOwnerTimerRef.current) {
        lastHoverOwnerKeyRef.current = "";
        setHoverOwnerTargets([]);
      } else if (!radialMenu) {
        lastHoverOwnerKeyRef.current = "";
        setHoverOwnerTargets([]);
      }
    }
  }, [radialMenu, hoverFolderGlow, curation?.setRadialLockedKey]);

  // Lightbox clicks are intentionally paused while Drawer is open
  const handleInspectSingle = (payload) => {
    const modeLabel =
      appMode === "conveyor"
        ? "Conveyor Mode"
        : appMode === "slideshow"
        ? "Slideshow"
        : "Classic Mode";
    openLightboxPayload(
      payload && typeof payload === "object" && payload.item
        ? { ...payload, sourceLabel: payload.sourceLabel || modeLabel }
        : { item: payload, items: singleFilteredItems, sourceLabel: modeLabel }
    );
  };
  const safeInspectSingle = drawerOpen ? undefined : handleInspectSingle;

  const classicResetKey = `${typeof folderFilter === "string" ? folderFilter : JSON.stringify(folderFilter)}|${search}|${activeSortBy}|${shuffleSeed}|${searchFavOnly}|${searchAllFolders}|${isStackingActive ? 1 : 0}|${activeStackKey || ""}`;

  const renderMainStage = () => {
    if (coverPicker) {
      const pickerImages = singleFilteredItems.filter((it) => it && it.media_type !== "video");
      const pickVisualTile = (e, item) => {
        if (!item) return true;
        if ((e?.detail || 1) >= 2) {
          handleConfirmGalleryCover(item);
          return true;
        }
        const rect = e?.currentTarget?.getBoundingClientRect?.();
        const cx = Number.isFinite(e?.clientX)
          ? e.clientX
          : rect
          ? rect.left + rect.width / 2
          : Math.round(window.innerWidth / 2);
        const cy = Number.isFinite(e?.clientY)
          ? e.clientY
          : rect
          ? rect.top + rect.height / 2
          : Math.round(window.innerHeight / 2);
        setCoverPicker((prev) => (prev ? { ...prev, pickedItem: item, x: cx, y: cy } : null));
        return true;
      };
      if (lastVisualModeRef.current === "conveyor") {
        const cfg = singleCfgs.conveyor;
        return (
          <ConveyorBrick
            items={pickerImages}
            axis={cfg.axis}
            flowMode={cfg.flowMode}
            turnStyle={cfg.turnStyle}
            lanes={cfg.lanes}
            laneFill={cfg.laneFill}
            tileShape={cfg.tileShape}
            gap={cfg.gap}
            cornerRadius={cfg.cornerRadius ?? 12}
            bend={cfg.bend}
            autoSpeed={cfg.paused ? 0 : cfg.autoSpeed}
            cursorSteer={cfg.cursorSteer}
            hoverBrake={cfg.hoverBrake}
            edgeFade={cfg.edgeFade}
            showGuideWire={cfg.showGuideWire}
            showMetadata={cfg.showMetadata ?? true}
            hoverFX={cfg.hoverFX}
            uncropHover={cfg.uncropHover ?? false}
            isActiveZone={true}
            selectedKeys={selectedKeys}
            vanishingKeys={vanishingKeys}
            onTileClick={pickVisualTile}
            onClearSelection={() => {}}
            dragToMoveEnabled={false}
            isDraggingFiles={false}
            onInspect={(payload) => pickVisualTile(null, payload?.item || payload)}
          />
        );
      }
      const cfg = singleCfgs.classic;
      return (
        <ClassicGridEngine
          items={pickerImages}
          layoutStyle={cfg.layoutStyle}
          cols={cfg.cols}
          sizeFill={cfg.sizeFill}
          tileShape={cfg.tileShape}
          ratioTame={cfg.ratioTame ?? 0}
          wideSpan={cfg.wideSpan ?? false}
          gap={cfg.gap}
          cornerRadius={cfg.cornerRadius ?? 12}
          autoSpeed={cfg.paused ? 0 : cfg.autoSpeed}
          edgeFX={cfg.edgeFX}
          cursorSteer={cfg.cursorSteer}
          hoverBrake={cfg.hoverBrake}
          loopWrap={cfg.loopWrap}
          edgeFade={cfg.edgeFade}
          showMetadata={cfg.showMetadata ?? true}
          hoverFX={cfg.hoverFX}
          uncropHover={cfg.uncropHover ?? false}
          isActiveZone={!anyModalOpen}
          resetKey={classicResetKey}
          selectedKeys={new Set()}
          vanishingKeys={vanishingKeys}
          onTileClick={pickVisualTile}
          onClearSelection={() => {}}
          dragToMoveEnabled={false}
          isDraggingFiles={false}
          onInspect={(payload) => pickVisualTile(null, payload?.item || payload)}
        />
      );
    }
    if (purgatoryOpen) {
      return (
        <PurgatoryView
          visualItems={purgatoryVisualItems}
          audioItems={purgatoryAudioItems}
          activeTab={purgatoryTab}
          onChangeTab={setPurgatoryTab}
          cfg={purgatoryCfg}
          patchCfg={patchPurgatory}
          musicShowCoverArt={normalizeMusicCfg(singleCfgs.music).showCoverArt !== false}
          selectedKeys={selectedKeys}
          onTileClick={(e, it, scope) => handleClassicTileClick(e, it, scope)}
          onClearSelection={() => setSelectedKeys(new Set())}
          vanishingKeys={vanishingKeys}
          purging={purgatoryBusy}
          onExit={() => setPurgatoryOpen(false)}
          onRescueCategory={(list) => handleRescueFromPurgatory(list)}
          onRescueBoth={() => handleRescueFromPurgatory([...purgatoryVisualItems, ...purgatoryAudioItems])}
          onPurgeAll={(list) => handlePermanentBurn(list)}
          onOpenTrackStudio={handleOpenTrackStudio}
          onRevealTrack={handleRevealAudioTrack}
          onPrioritizeTrack={handlePrioritizeWaveform}
          onInspect={
            drawerOpen
              ? undefined
              : (payload) =>
                  openLightboxPayload(
                    payload && typeof payload === "object" && payload.item
                      ? { ...payload, sourceLabel: "Purgatory" }
                      : { item: payload, items: purgatoryVisualItems, sourceLabel: "Purgatory" }
                  )
          }
        />
      );
    }
    if (duplicatesOpen) {
      return (
        <DuplicatesView
          rawItems={rawItems}
          audioTracks={audioTracks}
          roots={roots}
          purgatorySet={purgatorySet}
          notesMap={notesMap}
          search={search}
          activeTab={duplicatesTab}
          onChangeTab={setDuplicatesTab}
          onExit={() => setDuplicatesOpen(false)}
          cfg={duplicatesCfg}
          patchCfg={patchDuplicates}
          scanData={dupScanData}
          onRescan={(force = true) => {
            refreshLibrary?.({ silent: true });
            refreshDuplicates({ force, bumpSeq: true });
          }}
          onSendToPurgatory={(items) => handleSendToPurgatory(items)}
          onBurnItems={(items) => handlePermanentBurn(items)}
          onInspect={safeInspectSingle}
          onPlayTrack={(tr, list) => {
            if (!tr) return;
            if (!tr.waveform_ready) handlePrioritizeWaveform(tr);
            audioController.toggleTrack(tr, list || audioTracks);
          }}
          audioPlayer={audioPlayer}
          musicShowCoverArt={normalizeMusicCfg(singleCfgs.music).showCoverArt !== false}
          hoverFolderGlow={hoverFolderGlow}
          onHoverFolderTargets={setHoverOwnerTargets}
          radialLocked={radialTileOpen}
          radialBurnRequest={radialDupBurnRequest}
          onClearRadialBurnRequest={() => setRadialDupBurnRequest(null)}
          vanishingKeys={vanishingKeys}
          busy={purgatoryBusy}
        />
      );
    }
    if ((appMode === "classic" || appMode === "conveyor") && activeStackKey && activeStackItems.length > 0) {
      const cfg = singleCfgs.classic;
      const stackLayoutStyle = cfg.layoutStyle === "detail_list" ? "masonry" : cfg.layoutStyle;
      const currentStackName = stackNames?.[activeStackKey] || "";
      const promptPeek = String(activeStackItems[0]?.raw_prompt || "").trim();
      const stackTitleLabel = currentStackName || `Burst Stack (×${activeStackItems.length})`;

      return (
        <div className="hm-stack-view-wrap">
          <div className="hm-stack-banner">
            <button
              type="button"
              className="hm-stack-back-btn"
              onClick={handleExitBurstStack}
              title={`Back to ${appMode === "conveyor" ? "Conveyor" : "Classic"} gallery (Esc)`}
            >
              <ArrowLeft size={13} />
              <span>Back to {appMode === "conveyor" ? "Conveyor" : "Classic"}</span>
            </button>

            <span className="hm-stack-banner-pill">
              <Layers size={11} />
              <span>{activeStackItems.length} variations</span>
            </span>

            {stackRenaming ? (
              <form
                className="hm-stack-rename-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveStackName(stackNameDraft);
                }}
              >
                <input
                  type="text"
                  className="hm-stack-rename-input"
                  value={stackNameDraft}
                  onChange={(e) => setStackNameDraft(e.target.value)}
                  placeholder="Name this stack..."
                  maxLength={32}
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setStackRenaming(false);
                    }
                  }}
                />
                <button type="submit" className="hm-stack-rename-save">
                  Save
                </button>
                {currentStackName && (
                  <button
                    type="button"
                    className="hm-stack-rename-clear"
                    onClick={() => handleSaveStackName("")}
                    title="Clear custom name"
                  >
                    <X size={11} />
                  </button>
                )}
              </form>
            ) : (
              <button
                type="button"
                className={`hm-stack-name-btn ${currentStackName ? "has-name" : ""}`}
                onClick={() => {
                  setStackNameDraft(currentStackName);
                  setStackRenaming(true);
                }}
                title={
                  currentStackName
                    ? `Stack name: "${currentStackName}" — click to rename or clear`
                    : "Give this stack a custom name (replaces folder pill when stacked)"
                }
              >
                <Tag size={11} />
                <span>{currentStackName || "Name Stack"}</span>
              </button>
            )}

            {promptPeek && (
              <span className="hm-stack-prompt-peek" title={promptPeek}>
                {promptPeek}
              </span>
            )}

            <button
              type="button"
              className="hm-stack-inspect-btn"
              onClick={() =>
                safeInspectSingle?.({
                  item: activeStackItems[0],
                  items: activeStackItems,
                  sourceLabel: stackTitleLabel,
                })
              }
              title="Open #1 in Lightbox (or click any card directly)"
            >
              Inspect #1
            </button>
          </div>

          <div className="hm-stack-view-stage">
            <ClassicGridEngine
              items={activeStackItems}
              layoutStyle={stackLayoutStyle}
              cols={cfg.cols}
              sizeFill={cfg.sizeFill}
              tileShape={cfg.tileShape}
              ratioTame={cfg.ratioTame ?? 0}
              wideSpan={cfg.wideSpan ?? false}
              gap={cfg.gap}
              cornerRadius={cfg.cornerRadius ?? 12}
              autoSpeed={cfg.paused ? 0 : cfg.autoSpeed}
              edgeFX={cfg.edgeFX}
              cursorSteer={cfg.cursorSteer}
              hoverBrake={cfg.hoverBrake}
              loopWrap={cfg.loopWrap}
              edgeFade={cfg.edgeFade}
              showMetadata={cfg.showMetadata ?? true}
              hoverFX={cfg.hoverFX}
              uncropHover={cfg.uncropHover ?? false}
              isActiveZone={!anyModalOpen}
              resetKey={classicResetKey}
              selectedKeys={selectedKeys}
              vanishingKeys={vanishingKeys}
              onTileClick={(e, it) => handleClassicTileClick(e, it, activeStackItems)}
              onClearSelection={() => setSelectedKeys(new Set())}
              dragToMoveEnabled={folderSidebarMode === "static" && !purgatoryOpen && !drawerOpen}
              isDraggingFiles={Boolean(activeDrag)}
              onBeginTileDrag={handleBeginTileDrag}
              onInspect={(payload) =>
                safeInspectSingle?.(
                  payload && typeof payload === "object" && payload.item
                    ? { ...payload, sourceLabel: stackTitleLabel }
                    : { item: payload, items: activeStackItems, sourceLabel: stackTitleLabel }
                )
              }
            />
          </div>
        </div>
      );
    }
    if (appMode === "classic") {
      const cfg = singleCfgs.classic;
      return (
        <ClassicGridEngine
          items={classicDisplayItems}
          layoutStyle={cfg.layoutStyle}
          cols={cfg.cols}
          sizeFill={cfg.sizeFill}
          tileShape={cfg.tileShape}
          ratioTame={cfg.ratioTame ?? 0}
          wideSpan={cfg.wideSpan ?? false}
          gap={cfg.gap}
          cornerRadius={cfg.cornerRadius ?? 12}
          autoSpeed={cfg.paused ? 0 : cfg.autoSpeed}
          edgeFX={cfg.edgeFX}
          cursorSteer={cfg.cursorSteer}
          hoverBrake={cfg.hoverBrake}
          loopWrap={cfg.loopWrap}
          edgeFade={cfg.edgeFade}
          showMetadata={cfg.showMetadata ?? true}
          hoverFX={cfg.hoverFX}
          uncropHover={cfg.uncropHover ?? false}
          isActiveZone={!anyModalOpen}
          resetKey={classicResetKey}
          selectedKeys={selectedKeys}
          vanishingKeys={vanishingKeys}
          onTileClick={(e, it) => handleClassicTileClick(e, it, classicDisplayItems)}
          onClearSelection={() => setSelectedKeys(new Set())}
          dragToMoveEnabled={folderSidebarMode === "static" && !purgatoryOpen && !drawerOpen}
          isDraggingFiles={Boolean(activeDrag)}
          onBeginTileDrag={handleBeginTileDrag}
          onInspect={safeInspectSingle}
        />
      );
    }
    if (appMode === "conveyor") {
      const cfg = singleCfgs.conveyor;
      return (
        <ConveyorBrick
          items={classicDisplayItems}
          axis={cfg.axis}
          flowMode={cfg.flowMode}
          turnStyle={cfg.turnStyle}
          lanes={cfg.lanes}
          laneFill={cfg.laneFill}
          tileShape={cfg.tileShape}
          gap={cfg.gap}
          cornerRadius={cfg.cornerRadius ?? 12}
          bend={cfg.bend}
          autoSpeed={cfg.paused ? 0 : cfg.autoSpeed}
          cursorSteer={cfg.cursorSteer}
          hoverBrake={cfg.hoverBrake}
          edgeFade={cfg.edgeFade}
          showGuideWire={cfg.showGuideWire}
          showMetadata={cfg.showMetadata ?? true}
          hoverFX={cfg.hoverFX}
          uncropHover={cfg.uncropHover ?? false}
          isActiveZone={!anyModalOpen}
          selectedKeys={selectedKeys}
          vanishingKeys={vanishingKeys}
          onTileClick={(e, it) => handleClassicTileClick(e, it, classicDisplayItems)}
          onClearSelection={() => setSelectedKeys(new Set())}
          dragToMoveEnabled={folderSidebarMode === "static" && !purgatoryOpen && !drawerOpen}
          isDraggingFiles={Boolean(activeDrag)}
          onBeginTileDrag={handleBeginTileDrag}
          onInspect={safeInspectSingle}
        />
      );
    }
    if (appMode === "slideshow") {
      const cfg = singleCfgs.slideshow;
      return (
        <SlideshowEngine
          items={singleFilteredItems}
          cfg={cfg}
          isActiveZone={true}
          lightboxOpen={anyModalOpen}
          editing={drawerOpen}
          queuedPushItems={tablePileQueue}
          queuedPushNonce={tablePilePushNonce}
          onConsumeQueuedPush={() => setTablePileQueue([])}
          onInspect={safeInspectSingle}
          onPatchCfg={patchSlideshow}
          onOpenDrawer={openDrawer}
        />
      );
    }

    if (appMode === "music") {
      return (
        <MusicEngine
          tracks={audioTracks}
          audioFolders={audioFolders}
          audioNeedsSetup={audioNeedsSetup}
          audioLoading={audioLoading}
          waveformStatus={waveformStatus}
          cfg={normalizeMusicCfg(singleCfgs.music)}
          compactZone={false}
          folderFilter={musicFolderFilter}
          folderCombos={folderCombos}
          searchQuery={search}
          searchFavOnly={searchFavOnly}
          searchAllFolders={searchAllFolders}
          advancedFilter={musicFilterState.advancedFilter}
          sortBy={activeSortBy}
          selectedKeys={selectedKeys}
          vanishingKeys={vanishingKeys}
          dragToMoveEnabled={folderSidebarMode === "static" && !purgatoryOpen && !drawerOpen}
          onClearSelection={() => setSelectedKeys(new Set())}
          onCardClick={(e, tr, list) => handleClassicTileClick(e, tr, list)}
          onBeginTileDrag={(tr, x, y) => handleBeginTileDrag(tr, { x, y })}
          onOpenMountMusicModal={handleOpenMountMusicModal}
          onRefreshAudio={() => refreshAudioLibrary({ silent: false })}
          onPatchCfg={patchMusic}
          onOpenCustomize={openDrawer}
          onRevealTrack={handleRevealAudioTrack}
          onPrioritizeTrack={handlePrioritizeWaveform}
          onOpenTrackStudio={handleOpenTrackStudio}
          onOpenBigPlayer={handleOpenBigPlayer}
        />
      );
    }

    return (
      <ZoneWallRenderer
        tree={wallTree}
        seamGap={seamGap}
        editing={drawerOpen}
        blueprintMode={blueprintMode}
        soloZoneId={soloZoneId}
        activeZoneId={activeZone.id}
        hoveredBarZoneId={hoveredBarZoneId}
        pulsingZoneId={pulseZoneId}
        rawItems={rawItems}
        globalFolder={folderFilter}
        globalSearch={search}
        globalSort={sortBy}
        shuffleSeed={shuffleSeed}
        roots={roots}
        folderCombos={folderCombos}
        searchFavOnly={searchFavOnly}
        searchAllFolders={searchAllFolders}
        advancedFilter={advancedFilter}
        allZonePresets={allZonePresets}
        swapSourceId={swapSourceId}
        lightboxOpen={anyModalOpen}
        selectedKeys={selectedKeys}
        vanishingKeys={vanishingKeys}
        dragToMoveEnabled={folderSidebarMode === "static" && !purgatoryOpen && !drawerOpen}
        isDraggingFiles={Boolean(activeDrag)}
        onTileClick={handleClassicTileClick}
        onClearSelection={() => setSelectedKeys(new Set())}
        onBeginTileDrag={handleBeginTileDrag}
        onSelectZone={handleSelectWallZone}
        onSplitZone={handleSplitZone}
        onToggleSolo={setSoloZoneId}
        onTriggerSwap={handleTriggerSwap}
        onRemoveZone={handleRemoveZone}
        onUpdateRatio={handleUpdateRatio}
        onInspect={openLightboxPayload}
        onPatchZoneSlideshowCfg={patchZoneSlideshowCfg}
        onOpenZoneDrawer={openZoneInDrawer}
        onOpenZoneTree={(zid) => handleOpenTreeModal(zid)}
        onResetZoneAll={(zid) => handleSetZoneFolder(zid, "ALL")}
        audioTracks={audioTracks}
        audioFolders={audioFolders}
        audioNeedsSetup={audioNeedsSetup}
        audioLoading={audioLoading}
        waveformStatus={waveformStatus}
        onOpenMountMusicModal={handleOpenMountMusicModal}
        onRefreshAudio={() => refreshAudioLibrary({ silent: false })}
        onRevealAudioTrack={handleRevealAudioTrack}
        onPrioritizeAudioTrack={handlePrioritizeWaveform}
        onOpenTrackStudio={handleOpenTrackStudio}
        onOpenBigPlayer={handleOpenBigPlayer}
      />
    );
  };

  return (
    <div className={`cb-app ${peekLabels ? "is-peeking-labels" : ""}`}>
      {/* Whisper-Quiet Top Bar: 4 Modes + Search + Customize */}
      <header className={`hm-topbar hm-topbar-quiet ${topbarForceTwoRow ? "is-two-row" : ""}`}>
        <div className="hm-topbar-row" ref={topbarRowRef}>
          <div className="hm-brand">
            <div className="hm-crest-seal">
              <svg viewBox="0 0 1024 960" width="18" height="18" fill="currentColor">
                <path d={HAMMELART_CREST_PATH} />
              </svg>
            </div>
            <div>
              <div className="hm-brand-title">
                HAMMELART <span className="hm-pill-tag">ATELIER</span>
              </div>
              <div className="hm-brand-sub">
                {!purgatoryOpen && !duplicatesOpen && appMode === "music" ? (
                  <>
                    {audioTracks.length} {audioTracks.length === 1 ? "track" : "tracks"} • Music
                  </>
                ) : (
                  <>
                    {rawItems.length} renders •{" "}
                    {duplicatesOpen
                      ? "Duplicates"
                      : purgatoryOpen
                      ? `Purgatory (${livePurgatoryCount})`
                      : appMode === "wall"
                      ? `Wall (${totalZones} ${totalZones === 1 ? "Zone" : "Zones"})`
                      : appMode === "slideshow"
                      ? "Slideshow"
                      : appMode === "conveyor"
                      ? "Conveyor"
                      : "Classic"}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="hm-topbar-center">
            <nav className="hm-mode-nav" aria-label="Gallery Modes">
              <button
                type="button"
                className={`hm-mode-pill ${!purgatoryOpen && !duplicatesOpen && appMode === "classic" ? "active" : ""}`}
                onClick={() => handleSwitchAppMode("classic")}
              >
                <LayoutGrid size={13} /> Classic
              </button>
              <button
                type="button"
                className={`hm-mode-pill ${!purgatoryOpen && !duplicatesOpen && appMode === "conveyor" ? "active" : ""}`}
                onClick={() => handleSwitchAppMode("conveyor")}
              >
                <GitCommitHorizontal size={13} /> Conveyor
              </button>
              <button
                type="button"
                className={`hm-mode-pill ${!purgatoryOpen && !duplicatesOpen && appMode === "slideshow" ? "active" : ""}`}
                onClick={() => handleSwitchAppMode("slideshow")}
              >
                <Presentation size={13} /> Slideshow
              </button>
              <button
                type="button"
                className={`hm-mode-pill ${!purgatoryOpen && !duplicatesOpen && appMode === "wall" ? "active" : ""}`}
                onClick={() => handleSwitchAppMode("wall")}
              >
                <Layers size={13} /> Wall
              </button>
              <button
                type="button"
                className={`hm-mode-pill ${!purgatoryOpen && !duplicatesOpen && appMode === "music" ? "active" : ""}`}
                onClick={() => handleSwitchAppMode("music")}
              >
                <Music size={13} /> Music
              </button>
              <span className="hm-mode-nav-sep" aria-hidden="true" />
              <button
                type="button"
                className={`hm-mode-pill hm-mode-play-btn ${
                  audioPlayer.isPlaying ? "is-playing active" : audioPlayer.currentTrack ? "is-paused" : ""
                }`}
                onClick={handleQuickMusicToggle}
                title={quickMusicTooltip}
                aria-label={audioPlayer.isPlaying ? "Pause music" : "Play or resume music"}
              >
                {audioPlayer.isPlaying ? (
                  <Pause size={12} fill="currentColor" />
                ) : (
                  <Play size={12} fill="currentColor" style={{ marginLeft: 1 }} />
                )}
              </button>
              <span className="hm-mode-nav-sep" aria-hidden="true" />
              <button
                type="button"
                className={`hm-mode-pill ${rambushOpen ? "active" : ""}`}
                onClick={handleOpenGameCorner}
                title="Rambush: The Siege of Hammelot"
              >
                <Gamepad2 size={13} /> Game
              </button>
            </nav>

            {!purgatoryOpen && !duplicatesOpen && (
              <FolderSourceBar
                appMode={appMode}
                purgatoryOpen={purgatoryOpen}
                folders={appMode === "music" ? musicFolderEntries : folders}
                audioFolders={musicFolderEntries}
                roots={
                  appMode === "wall"
                    ? roots
                    : roots.filter((r) =>
                        rootSupportsWorld(r, appMode === "music" ? "music" : "visual")
                      )
                }
                singleFolderSpec={appMode === "music" ? musicFolderFilter : folderFilter}
                onSetSingleFolder={handleSelectFolderFilter}
                zones={zones}
                activeZoneId={activeZone.id}
                onSelectZoneTarget={setActiveZoneId}
                onHoverWallZone={setHoveredBarZoneId}
                onSetZoneFolder={handleSetZoneFolder}
                folderCombos={folderCombos}
                onDeleteCombo={handleDeleteFolderCombo}
                onOpenTreeModal={handleOpenTreeModal}
                folderSidebarMode={folderSidebarMode}
                onChangeFolderSidebarMode={setFolderSidebarMode}
              />
            )}
          </div>

          <div className="hm-toolbar-group">
            <div className="hm-filter-bubble-wrap" ref={presetMenuRef}>
              <div
                className={`hm-search-box ${hasAnyTempFilter ? "has-active-filters" : ""} ${
                  filterGlowPulse ? `is-glow-${filterGlowPulse}` : ""
                } ${presetMenuOpen ? "is-drawer-open" : ""}`}
              >
                <Search size={13} style={{ color: "var(--stage-text-muted)", flexShrink: 0 }} />
                <div className="hm-search-input-wrap">
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={
                      appMode === "music"
                        ? "Search title, artist, style…"
                        : "Search prompt, model, seed…"
                    }
                  />
                  {search && (
                    <button
                      type="button"
                      className="hm-search-clear-inner"
                      onClick={() => setSearch("")}
                      title="Clear search text"
                      aria-label="Clear search text"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={`hm-search-chip ${searchFavOnly ? "active" : ""}`}
                  onClick={() => setSearchFavOnly((v) => !v)}
                  title={
                    searchFavOnly
                      ? "Showing Favorites Only (click to show all)"
                      : "Filter current view to Favorites only"
                  }
                  aria-label="Toggle Favorites only filter"
                >
                  <FavMark favIcon={favIcon} filled={searchFavOnly} size={12} />
                </button>

                <button
                  type="button"
                  className={`hm-search-chip ${searchAllFolders ? "active" : ""}`}
                  onClick={() => setSearchAllFolders((v) => !v)}
                  title={
                    searchAllFolders
                      ? "Searching across ALL folders (click to scope back to active folder)"
                      : "Expand search & Favorites filter across ALL folders"
                  }
                  aria-label="Toggle Global Search across all folders"
                >
                  <Globe size={11} />
                </button>

                {(appMode === "classic" || appMode === "conveyor") && !purgatoryOpen && !duplicatesOpen && (
                  <button
                    type="button"
                    className={`hm-search-chip ${isStackingActive ? "active" : ""}`}
                    disabled={isDetailListActive}
                    onClick={() => toggleStackBurstsForMode(appMode)}
                    title={
                      isDetailListActive
                        ? "Auto-Stack Bursts is paused in Detail List view (switch to Grid or Masonry)"
                        : isStackingActive
                        ? `Auto-Stack Bursts ON for ${
                            appMode === "conveyor" ? "Conveyor" : "Classic"
                          } (${Math.max(
                            0,
                            singleFilteredItems.length - classicDisplayItems.length
                          )} variations tucked into Bento ×N stacks — click to expand all)`
                        : `Auto-Stack Bursts (${
                            appMode === "conveyor" ? "Conveyor" : "Classic"
                          }): collapse identical-prompt seed runs into Bento ×N stack cards`
                    }
                    aria-label="Toggle Auto-Stack Bursts"
                  >
                    <Layers size={11} />
                  </button>
                )}

                <button
                  type="button"
                  className={`hm-search-chip hm-filter-open-btn ${activeAdvCount > 0 ? "active" : ""}`}
                  onClick={() => setFilterModalOpen(true)}
                  title={
                    activeAdvCount > 0
                      ? `Detailed Filters (${activeAdvCount} active — click to edit)`
                      : "Detailed Filters (file size, megapixels, aspect ratios, date, workflow…)"
                  }
                  aria-label="Open Detailed Filters"
                >
                  <SlidersHorizontal size={11} />
                </button>

                <button
                  type="button"
                  className={`hm-search-chip hm-filter-bookmark-btn ${activeFilterPreset ? "active" : ""} ${
                    presetMenuOpen ? "is-open" : ""
                  }`}
                  onClick={() => {
                    setPresetMenuOpen((v) => !v);
                    setPresetSaveOpen(false);
                  }}
                  title={
                    activeFilterPreset
                      ? `Preset "${activeFilterPreset.label}" active — click to open Filter Drawer`
                      : "Open Filter Drawer & Saved Presets"
                  }
                  aria-expanded={presetMenuOpen}
                  aria-haspopup="region"
                  aria-label="Saved Filter Presets"
                >
                  <Bookmark size={11} />
                </button>

                <button
                  type="button"
                  className={`hm-search-chip hm-filter-reset-chip ${hasAnyTempFilter ? "active" : ""}`}
                  disabled={!hasAnyTempFilter}
                  onClick={clearAllTempFilters}
                  title={
                    hasAnyTempFilter
                      ? "Reset Search, Favorites, All & Detailed Filters back to idle"
                      : "No active filters to reset"
                  }
                  aria-label="Reset all active filters"
                >
                  <RotateCcw size={11} />
                </button>
              </div>

              {!presetMenuOpen && (
                <button
                  type="button"
                  className={`hm-filter-pull-tab ${hasAnyTempFilter ? "is-active" : ""} ${
                    filterGlowPulse ? `is-glow-${filterGlowPulse}` : ""
                  }`}
                  onClick={() => {
                    setPresetMenuOpen(true);
                    setPresetSaveOpen(false);
                  }}
                  title={
                    hasAnyTempFilter
                      ? `${activeFilterPills.length} active filter${
                          activeFilterPills.length === 1 ? "" : "s"
                        } — open Filter Drawer`
                      : "Open Filter Drawer & Saved Presets"
                  }
                  aria-label="Open Filter Drawer"
                  aria-expanded={false}
                >
                  <ChevronDown size={11} />
                </button>
              )}

              {presetMenuOpen && (
                <div className="hm-filter-drawer" role="region" aria-label="Active Filters & Presets Drawer">
                  <div className="hm-filter-drawer-preset-row">
                    <span className="hm-filter-drawer-lbl">Preset</span>
                    <ThemedSelect
                      className="hm-filter-drawer-select"
                      value={activeFilterPreset?.id || ""}
                      onChange={handleSelectFilterPresetById}
                      options={filterPresetOptions}
                      placeholder="None"
                      leadingIcon={<Bookmark size={11} />}
                    />
                    {hasAnyTempFilter && !activeFilterPreset && (
                      <button
                        type="button"
                        className={`hm-icon-btn sm hm-filter-drawer-save-btn ${
                          presetSaveOpen ? "active" : ""
                        }`}
                        onClick={() => {
                          if (!presetSaveOpen) {
                            setPresetSaveName(
                              suggestFilterPresetName({
                                search,
                                searchFavOnly,
                                searchAllFolders,
                                advancedFilter,
                              })
                            );
                          }
                          setPresetSaveOpen((v) => !v);
                        }}
                        title="Save current criteria as a Preset"
                        aria-label="Save current filters as Preset"
                      >
                        <BookmarkPlus size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`hm-icon-btn sm ${activeAdvCount > 0 ? "active" : ""}`}
                      onClick={() => {
                        setPresetMenuOpen(false);
                        setFilterModalOpen(true);
                      }}
                      title="Open Detailed Filters window"
                      aria-label="Open Detailed Filters window"
                    >
                      <SlidersHorizontal size={12} />
                    </button>
                  </div>

                  {presetSaveOpen && hasAnyTempFilter && !activeFilterPreset && (
                    <div className="hm-filter-drawer-save-row">
                      <input
                        ref={presetSaveInputRef}
                        type="text"
                        value={presetSaveName}
                        onChange={(e) => setPresetSaveName(e.target.value)}
                        placeholder="Preset name…"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const nm = presetSaveName.trim();
                            if (nm) {
                              handleSaveFilterPreset({
                                label: nm,
                                search,
                                searchFavOnly,
                                searchAllFolders,
                                advancedFilter,
                              });
                              setPresetSaveOpen(false);
                            }
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="hm-btn hm-flt-preset-act is-update"
                        disabled={!presetSaveName.trim()}
                        onClick={() => {
                          const nm = presetSaveName.trim();
                          if (!nm) return;
                          handleSaveFilterPreset({
                            label: nm,
                            search,
                            searchFavOnly,
                            searchAllFolders,
                            advancedFilter,
                          });
                          setPresetSaveOpen(false);
                        }}
                        title="Save Preset"
                      >
                        <Check size={11} />
                      </button>
                    </div>
                  )}

                  <div className="hm-filter-drawer-body">
                    {activeFilterPills.length === 0 ? (
                      <div className="hm-filter-drawer-empty">No filters selected</div>
                    ) : (
                      <>
                        <div className="hm-filter-drawer-meta">
                          <span>
                            <strong>{filterDrawerMatchCount}</strong> matching
                          </span>
                          <span className="hm-filter-drawer-meta-sep">•</span>
                          <span>
                            {activeFilterPills.length}{" "}
                            {activeFilterPills.length === 1 ? "criterion" : "criteria"}
                          </span>
                        </div>
                        <div className="hm-filter-pills-grid">
                          {activeFilterPills.map((pill) => (
                            <span
                              key={pill.id}
                              className={`hm-filter-criterion-pill is-${pill.kind}`}
                            >
                              <span className="hm-filter-criterion-lbl">{pill.label}</span>
                              <button
                                type="button"
                                className="hm-filter-criterion-rm"
                                onClick={pill.onRemove}
                                title={`Remove ${pill.label}`}
                                aria-label={`Remove filter ${pill.label}`}
                              >
                                <X size={10} />
                              </button>
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="hm-filter-drawer-foot">
                    <button
                      type="button"
                      className="hm-comfy-hub-link"
                      onClick={() => {
                        setPresetMenuOpen(false);
                        setTourOpen(false);
                        setWelcomeInitialTab("search");
                        setWelcomeOpen(true);
                      }}
                    >
                      <HelpCircle size={12} />
                      <span>Open ? → 06 Search &amp; Filters Guide</span>
                    </button>
                    <button
                      type="button"
                      className="hm-comfy-hub-link hm-dup-drawer-trigger"
                      onClick={() => openDuplicatesWithTab(true)}
                      title="Scan all mounted libraries for exact SHA-256 duplicates"
                    >
                      <Copy size={12} />
                      <span>Find Duplicates</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    className="hm-filter-drawer-close-tab"
                    onClick={() => setPresetMenuOpen(false)}
                    title="Close Filter Drawer"
                    aria-label="Close Filter Drawer"
                  >
                    <ChevronUp size={11} />
                  </button>
                </div>
              )}
            </div>

            {appMode !== "slideshow" && (
              <button
                type="button"
                className={`hm-icon-btn hm-peek-btn ${peekLabels ? "active" : ""}`}
                onPointerDown={(e) => {
                  if (e.button === 0) {
                    e.preventDefault();
                    setPeekLabels(true);
                  }
                }}
                title="Peek — hold to reveal all card hover labels (or hold V)"
                aria-label="Peek card hover labels (hold V)"
              >
                <Eye size={14} />
              </button>
            )}

            <button
              type="button"
              className={`hm-btn hm-purgatory-pill ${
                livePurgatoryCount > 0 ? "has-items" : ""
              } ${purgatoryOpen ? "active" : ""} ${purgatoryPulsing ? "is-pulsing" : ""}`}
              onClick={() => {
                if (drawerOpen) requestGuardedCloseDrawer("purgatory");
                else openPurgatoryWithTab((v) => !v);
              }}
              title={
                livePurgatoryCount > 0
                  ? `Open Purgatory (${livePurgatoryCount} staged for review/purge)`
                  : "Open Purgatory staging tray"
              }
            >
              <Flame size={13} />
              <span>Purgatory</span>
              <span className="hm-purgatory-badge">{livePurgatoryCount}</span>
            </button>

            <button
              type="button"
              className={`hm-btn ${watermarkTarget ? "active" : ""}`}
              onClick={() => handleOpenWatermarkStudio()}
              title="Open Watermark Studio (manage presets, logos, captions & metadata)"
            >
              <Sparkles size={13} />
              <span>Watermarks</span>
            </button>

            <button
              type="button"
              className={`hm-btn hm-customize-btn ${drawerOpen ? "active" : ""}`}
              onClick={() => (drawerOpen ? handleSaveChanges() : openDrawer())}
              title={
                drawerOpen
                  ? "Save changes and return to 100% gallery"
                  : "Open mode settings drawer (scales gallery live beside menu)"
              }
            >
              <SlidersHorizontal size={13} />
              {drawerOpen ? "Editing…" : !purgatoryOpen && appMode === "wall" ? "Edit Wall" : "Customize"}
            </button>

            <div className="hm-comfy-pill-wrap" ref={comfyPopoverRef}>
              <button
                type="button"
                className={`hm-btn hm-comfy-pill is-${comfyUiState} ${
                  comfyStatus.restart_needed ? "is-restart" : ""
                } ${comfyPopoverOpen ? "active is-open" : ""}`}
                onClick={() => {
                  const nextOpen = !comfyPopoverOpen;
                  setComfyPopoverOpen(nextOpen);
                  if (nextOpen) refreshComfyStatus();
                }}
                title={
                  comfyUiState === "connected"
                    ? `ComfyUI Connected (${comfyStatus.url || "local"})`
                    : comfyUiState === "sleeping"
                    ? "ComfyUI is currently not running (Sleeping Mode). Wakes automatically when ComfyUI starts."
                    : comfyUiState === "detected"
                    ? `ComfyUI Bridge detected (${comfyStatus.url || "local"}) — Click to connect`
                    : comfyUiState === "needs_bridge"
                    ? comfyStatus.restart_needed
                      ? "Bridge Installed — Restart ComfyUI once to activate"
                      : "ComfyUI detected — Click to install ComfyUI-Atelier-Bridge"
                    : "ComfyUI Integration (Off — Click to link or open Setup)"
                }
                aria-expanded={comfyPopoverOpen}
              >
                <span className={`hm-comfy-dot is-${comfyUiState}`} aria-hidden="true" />
                <Workflow size={13} />
                <span>ComfyUI</span>
              </button>

              {comfyToast && !comfyPopoverOpen && (
                <div
                  key={comfyToast.key}
                  className={`hm-comfy-toast is-${comfyToast.tone}`}
                  style={{ animationDuration: `${comfyToast.durationMs || 3000}ms` }}
                  role="status"
                  aria-live="polite"
                >
                  <span className={`hm-comfy-toast-dot is-${comfyToast.tone}`} aria-hidden="true" />
                  <span>{comfyToast.text}</span>
                </div>
              )}

              {comfyPopoverOpen && (
                <div className="hm-comfy-popover" role="dialog" aria-label="ComfyUI Connection">
                  <div className="hm-comfy-pop-head">
                    <div>
                      <div className="hm-comfy-pop-title">
                        <span className={`hm-comfy-dot is-${comfyUiState}`} aria-hidden="true" />
                        <span>
                          {comfyUiState === "connected"
                            ? "ComfyUI Connected"
                            : comfyUiState === "sleeping"
                            ? "ComfyUI Sleeping"
                            : comfyUiState === "detected"
                            ? "ComfyUI Bridge Detected"
                            : comfyUiState === "needs_bridge"
                            ? comfyStatus.restart_needed
                              ? "Restart ComfyUI Once"
                              : "Needs Atelier Bridge"
                            : "ComfyUI Link Off"}
                        </span>
                      </div>
                      <div className="hm-comfy-pop-sub">
                        {comfyUiState === "connected"
                          ? `${comfyStatus.url || "127.0.0.1"} · ${comfyStatus.clients || 0} active tab${
                              (comfyStatus.clients || 0) === 1 ? "" : "s"
                            }`
                          : comfyUiState === "sleeping"
                          ? "ComfyUI is not running right now. Comfy actions stay visible in dim Sleeping mode and wake automatically when ComfyUI boots."
                          : comfyUiState === "detected"
                          ? `Ready at ${comfyStatus.url}. Connect once to unlock 1-click "Open in ComfyUI".`
                          : comfyUiState === "needs_bridge"
                          ? comfyStatus.restart_needed
                            ? "Bridge files installed in custom_nodes! Restart ComfyUI once to activate."
                            : "ComfyUI is running — drop the tiny zero-node bridge into custom_nodes in 1 click."
                          : "Keep clean for non-Comfy users, or enable link so Atelier wakes whenever ComfyUI starts."}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="hm-icon-btn sm"
                      onClick={() => refreshComfyStatus()}
                      title="Re-scan ComfyUI ports (8188 / 8000)"
                    >
                      <RefreshCw size={12} />
                    </button>
                  </div>

                  {comfyUiState === "needs_bridge" && (comfyStatus.customNodesPath || comfyStatus.rootPath) ? (
                    <button
                      type="button"
                      className="hm-comfy-pop-cta"
                      disabled={comfyBusy || comfyStatus.restart_needed}
                      onClick={async () => {
                        setComfyBusy(true);
                        setComfyPopMsg(null);
                        try {
                          const res = await installComfyBridgeRequest({
                            customNodesPath: comfyStatus.customNodesPath || comfyCfg.customNodesPath,
                            rootPath: comfyStatus.rootPath || comfyCfg.rootPath,
                          });
                          if (res?.ok) {
                            const next = saveComfyCfg({
                              enabled: true,
                              customNodesPath: res.customNodesPath || comfyCfg.customNodesPath,
                            });
                            setComfyCfg(next);
                            setComfyPopMsg({
                              ok: true,
                              text: "✓ Done! Bridge installed — restart ComfyUI once to connect.",
                            });
                            triggerComfyToast(
                              "ok",
                              "✓ Bridge Installed — Restart ComfyUI once!",
                              4200
                            );
                            await refreshComfyStatus(next);
                          } else {
                            setComfyPopMsg({
                              ok: false,
                              text: res?.error || "Install failed.",
                            });
                          }
                        } finally {
                          setComfyBusy(false);
                        }
                      }}
                    >
                      <Workflow size={13} />
                      <span>
                        {comfyBusy
                          ? "Installing…"
                          : comfyStatus.restart_needed
                          ? "✓ Installed — Restart ComfyUI Once"
                          : "1-Click Install Atelier Bridge"}
                      </span>
                    </button>
                  ) : null}

                  {comfyPopMsg?.text && (
                    <div
                      className={`hm-welcome-status ${comfyPopMsg.ok ? "is-ok" : "is-err"}`}
                      style={{ margin: 0, fontSize: 11.5, padding: "7px 10px" }}
                    >
                      {comfyPopMsg.text}
                    </div>
                  )}

                  <button
                    type="button"
                    className={`hm-comfy-pop-cta ${comfyCfg.enabled ? "is-secondary" : ""}`}
                    onClick={async () => {
                      const next = saveComfyCfg({ enabled: !comfyCfg.enabled });
                      setComfyCfg(next);
                      setComfyPopMsg(null);
                      await refreshComfyStatus(next);
                    }}
                  >
                    <Power size={13} />
                    <span>
                      {comfyCfg.enabled
                        ? "Disconnect ComfyUI Link"
                        : comfyUiState === "detected"
                        ? "Connect & Unlock ComfyUI Actions"
                        : "Enable ComfyUI Link"}
                    </span>
                  </button>

                  {(comfyStatus.rootPath || comfyCfg.rootPath) && (
                    <div className="hm-comfy-folders-wrap">
                      <div className="hm-comfy-folders-label">
                        <span>Quick-Open Comfy Folders</span>
                      </div>
                      <div
                        className="hm-comfy-folders-path"
                        title={comfyStatus.rootPath || comfyCfg.rootPath}
                      >
                        {comfyStatus.rootPath || comfyCfg.rootPath}
                      </div>
                      <div className="hm-comfy-folders-grid">
                        {[
                          { id: "workflows", label: "Workflows" },
                          { id: "output", label: "Output" },
                          { id: "input", label: "Input" },
                          { id: "custom_nodes", label: "Nodes" },
                          { id: "models", label: "Models" },
                        ].map((f) => {
                          const fInfo = comfyStatus.folders?.[f.id];
                          const canOpen = fInfo ? fInfo.openable : true;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              className="hm-comfy-folder-chip"
                              disabled={!canOpen}
                              onClick={async () => {
                                const r = await openComfyFolderRequest(f.id, {
                                  ...comfyCfg,
                                  rootPath: comfyStatus.rootPath || comfyCfg.rootPath,
                                  customNodesPath:
                                    comfyStatus.customNodesPath || comfyCfg.customNodesPath,
                                });
                                if (!r?.ok)
                                  setComfyPopMsg({
                                    ok: false,
                                    text: r?.error || `Could not open ${f.label}`,
                                  });
                              }}
                              title={fInfo?.path || `Open ${f.label} folder`}
                            >
                              <FolderOpen size={11} />
                              <span>{f.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="hm-comfy-pop-foot">
                    <button
                      type="button"
                      className="hm-comfy-hub-link"
                      onClick={() => {
                        setComfyPopoverOpen(false);
                        setTourOpen(false);
                        setWelcomeInitialTab("comfy");
                        setWelcomeOpen(true);
                      }}
                    >
                      <Workflow size={12} />
                      <span>Open ? → 05 ComfyUI Hub</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              className={`hm-btn hm-help-btn ${welcomeOpen || tourOpen ? "active" : ""} ${
                updateInfo?.updateAvailable ? "has-update" : ""
              }`}
              onClick={() => {
                setTourOpen(false);
                setWelcomeInitialTab(updateInfo?.updateAvailable ? "updates" : "welcome");
                setWelcomeOpen(true);
              }}
              title={
                updateInfo?.updateAvailable
                  ? `Update available (v${updateInfo.latestVersion}) — Click to view`
                  : "Welcome Guide, First Root Folder & Un-Blur UI Tour"
              }
              aria-label={
                updateInfo?.updateAvailable
                  ? `Update available (v${updateInfo.latestVersion})`
                  : "Open Welcome Guide & UI Tour"
              }
            >
              <HelpCircle size={14} />
              {updateInfo?.updateAvailable ? (
                <span className="hm-update-dot" aria-hidden="true" />
              ) : null}
            </button>

            <button
              type="button"
              className={`hm-btn hm-help-btn hm-fs-btn ${isNativeFs || desktopFsActive ? "active is-fs" : ""}`}
              onClick={toggleAppFullscreen}
              title={isNativeFs || desktopFsActive ? "Exit Fullscreen (F11)" : "Toggle Fullscreen (F11)"}
              aria-label={isNativeFs || desktopFsActive ? "Exit Fullscreen" : "Toggle Fullscreen"}
            >
              {isNativeFs || desktopFsActive ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace: Switchable Left/Right Drawer + Live Aspect-True Gallery Stage */}
      <main className={`cb-drawer-shell dock-${dockSide}`}>
        <CustomizeDrawer
          isOpen={drawerOpen}
          dockSide={dockSide}
          onSetDockSide={setDockSide}
          folderSidebarMode={folderSidebarMode}
          onSetFolderSidebarMode={setFolderSidebarMode}
          appMode={appMode}
          isDirty={isDrawerDirty}
          onSaveChanges={handleSaveChanges}
          onCancel={() => requestGuardedCloseDrawer("close")}
          activeTab={drawerTab}
          onSelectTab={handleSelectDrawerTab}
          blueprintMode={blueprintMode}
          onToggleBlueprintMode={(val) => {
            setBlueprintMode(val);
            if (!val) setSwapSourceId(null);
          }}
          zones={zones}
          totalZones={totalZones}
          activeZone={activeZone}
          activeZoneNumber={activeZoneNumber}
          seamGap={seamGap}
          onUpdateSeamGap={setSeamGap}
          builtinWallPresets={builtinWallPresets}
          userWallPresets={userWallPresets}
          activeWallPresetId={activeWallPresetId}
          targetUserWallPreset={targetUserWallPreset}
          isWallDirty={isWallDirty}
          onApplyWallPreset={handleApplyWallPreset}
          onUpdateUserWallPreset={handleUpdateUserWallPreset}
          onSaveNewUserWallPreset={handleSaveNewUserWallPreset}
          onDeleteUserWallPreset={handleDeleteUserWallPreset}
          onSplitZone={handleSplitZone}
          onRemoveZone={handleRemoveZone}
          onTriggerSwap={handleTriggerSwap}
          swapSourceId={swapSourceId}
          soloZoneId={soloZoneId}
          onToggleSolo={setSoloZoneId}
          onSetZoneFolder={handleSetZoneFolder}
          onSetZoneSort={handleSetZoneSort}
          engineMode={drawerEngineMode}
          onChangeZoneEngineMode={handleChangeZoneEngineMode}
          conveyorCfg={drawerConveyorCfg}
          classicCfg={drawerClassicCfg}
          slideshowCfg={drawerSlideshowCfg}
          musicCfg={drawerMusicCfg}
          patchConveyor={patchConveyor}
          patchClassic={patchClassic}
          patchSlideshow={patchSlideshow}
          patchMusic={patchMusic}
          onResetEngineDefaults={handleResetEngineDefaults}
          stackBursts={
            drawerEngineMode === "conveyor"
              ? stackBurstsByMode.conveyor
              : stackBurstsByMode.classic
          }
          onToggleStackBursts={() => toggleStackBurstsForMode(drawerEngineMode)}
          audioFolders={audioFolders}
          musicFolderFilter={musicFolderFilter}
          setMusicFolderFilter={setMusicFolderFilter}
          onRefreshAudio={() => refreshAudioLibrary({ silent: false })}
          allZonePresets={allZonePresets}
          userPresets={userPresets}
          activePresetId={drawerActivePresetId}
          targetUserPreset={targetUserPreset}
          isPresetDirty={isPresetDirty}
          onApplyPreset={applyPreset}
          onUpdateUserPreset={updateUserPreset}
          onSaveNewUserPreset={saveNewUserPreset}
          onDeleteUserPreset={deleteUserPreset}
          folders={appMode === "music" ? musicFolderEntries : folders}
          musicFolders={musicFolderEntries}
          folderFilter={appMode === "music" ? musicFolderFilter : folderFilter}
          setFolderFilter={handleSelectFolderFilter}
          folderCombos={folderCombos}
          onOpenTreeModal={handleOpenTreeModal}
          sortBy={activeSortBy}
          setSortBy={setSortBy}
          onReshuffle={() => setShuffleSeed((s) => s + 1)}
          stageMode={stageMode}
          setStageMode={setStageMode}
          accentId={accentId}
          setAccentId={setAccentId}
          buttonTheme={buttonTheme}
          setButtonTheme={setButtonTheme}
          buttonCrispText={buttonCrispText}
          setButtonCrispText={setButtonCrispText}
          screensaverMin={screensaverMin}
          setScreensaverMin={setScreensaverMin}
          screensaverSource={screensaverSource}
          setScreensaverSource={setScreensaverSource}
          activeRootPath={activeRootPath}
          roots={roots}
          onOpenAddRootModal={() => {
            setAddRootDefaultKind(appMode === "music" ? "music" : "visual");
            setAddRootOpen(true);
          }}
          onRequestRemoveRoot={(r) => setPendingRemoveRoot(r)}
          onReorderRoots={handleReorderRoots}
          onChangeRootKind={handleChangeRootKind}
          dropActionMode={dropActionMode}
          setDropActionMode={setDropActionMode}
          hoverFolderGlow={hoverFolderGlow}
          setHoverFolderGlow={setHoverFolderGlow}
          purgatoryOpen={purgatoryOpen}
          purgatoryTab={purgatoryTab}
          purgatoryCfg={purgatoryCfg}
          patchPurgatory={patchPurgatory}
          purgatoryCount={
            purgatoryOpen
              ? purgatoryTab === "music"
                ? purgatoryAudioItems.length
                : purgatoryVisualItems.length
              : livePurgatoryCount
          }
          onRescueAllPurgatory={() =>
            handleRescueFromPurgatory(
              purgatoryOpen
                ? purgatoryTab === "music"
                  ? purgatoryAudioItems
                  : purgatoryVisualItems
                : appMode === "music"
                ? purgatoryAudioItems
                : appMode === "wall"
                ? [...purgatoryVisualItems, ...purgatoryAudioItems]
                : purgatoryVisualItems
            )
          }
          duplicatesOpen={duplicatesOpen}
          duplicatesTab={duplicatesTab}
          duplicatesCfg={duplicatesCfg}
          patchDuplicates={patchDuplicates}
          duplicatesCount={
            duplicatesTab === "music" ? liveDuplicateInfo.musicCount : liveDuplicateInfo.visualCount
          }
          onRescanDuplicates={() => {
            refreshLibrary?.({ silent: true });
            refreshDuplicates({ force: true, bumpSeq: true });
          }}
        />

        <section
          ref={viewportRef}
          className={`cb-stage-viewport ${drawerOpen ? "is-preview-scaled" : ""}`}
          onPointerOver={(e) => {
            if (!hoverFolderGlow || inspectPayload || activeDrag || duplicatesOpen || radialTileOpen) return;
            const k = e.target?.closest?.("[data-item-key]")?.getAttribute?.("data-item-key") || "";
            updateStageHoverKey(k);
          }}
          onPointerLeave={() => {
            if (!duplicatesOpen && !radialTileOpen) updateStageHoverKey("");
          }}
          onContextMenu={(e) => {
            const tag = e.target?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA") return;
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            if (
              e.button !== 2 ||
              drawerOpen ||
              (inspectPayload && !lightboxExiting) ||
              treeModalTarget ||
              noteTarget ||
              coverPicker ||
              trackStudioState ||
              watermarkTarget ||
              bigPlayerOpen
            ) {
              return;
            }
            openGalleryRadialAt(e.clientX, e.clientY, e.target, e.shiftKey);
          }}
        >
          <VfxFpsPill />
          {coverPicker && (
            <div className="hm-cover-picker-banner" role="region" aria-label="Gallery Cover Art Picker">
              <div className="hm-cover-picker-banner-left">
                <ImageIcon size={15} />
                <span>
                  Select Cover Art for{" "}
                  <strong>{coverPicker.track?.title || coverPicker.track?.filename}</strong> — click
                  to preview or double-click to select
                </span>
              </div>
              <div className="hm-cover-picker-banner-actions">
                <input
                  ref={coverDiskInputRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f && coverPicker.track) {
                      handleStageLocalCover(coverPicker.track, f);
                      handleCancelCoverPicker();
                    }
                  }}
                />
                <button
                  type="button"
                  className="hm-btn"
                  onClick={() => coverDiskInputRef.current?.click()}
                >
                  <Upload size={13} />
                  <span>Browse Disk…</span>
                </button>
                <button
                  type="button"
                  className="hm-btn"
                  onClick={handleCancelCoverPicker}
                >
                  <X size={13} />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          )}

          {coverPicker?.pickedItem && (() => {
            const popW = 340;
            const popH = 92;
            const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
            const vh = typeof window !== "undefined" ? window.innerHeight : 800;
            const px = Number.isFinite(coverPicker.x) ? coverPicker.x : vw / 2;
            const py = Number.isFinite(coverPicker.y) ? coverPicker.y : vh / 2;
            const preferLeft = px > vw - popW - 36;
            const left = Math.max(
              12,
              Math.min(vw - popW - 12, preferLeft ? px - popW - 14 : px + 14)
            );
            const bottomGuard =
              audioPlayer?.currentTrack && playerDockMode === "bottom" ? 76 : 16;
            const top = Math.max(14, Math.min(vh - popH - bottomGuard, py - 24));
            return (
              <div
                className="hm-cover-picker-confirm"
                style={{ left: `${left}px`, top: `${top}px` }}
                role="dialog"
                aria-label="Confirm selected cover art"
              >
                <img
                  src={getThumbnailUrl(coverPicker.pickedItem)}
                  alt={coverPicker.pickedItem.filename}
                  className="hm-cover-picker-confirm-thumb"
                />
                <div className="hm-cover-picker-confirm-info">
                  <div className="hm-cover-picker-confirm-file" title={coverPicker.pickedItem.filename}>
                    {coverPicker.pickedItem.filename}
                  </div>
                  <div className="hm-cover-picker-confirm-actions">
                    <button
                      type="button"
                      className="hm-btn active"
                      onClick={() => handleConfirmGalleryCover(coverPicker.pickedItem)}
                    >
                      <Check size={13} />
                      <span>Use as Cover</span>
                    </button>
                    <button
                      type="button"
                      className="hm-btn"
                      onClick={() => setCoverPicker((prev) => (prev ? { ...prev, pickedItem: null } : null))}
                      title="Dismiss popup and pick another image"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
          {drawerOpen && (
            <div className="cb-preview-banner">
              <span>LIVE {formatAspectTag(fullStageAspect)} PREVIEW</span>
              <span>•</span>
              <span>
                {isWallMode
                  ? blueprintMode
                    ? "Hover Zone edges to + Split • Drag dividers to resize"
                    : "Click any Zone box to tune • Drag borders to resize • Lightbox paused"
                  : "Hover & scroll preview active • Lightbox paused until Save Changes"}
              </span>
            </div>
          )}

          <div
            className={`cb-stage-frame ${drawerOpen ? "is-framed" : ""}`}
            style={previewFrameStyle}
          >
            <div className="hm-vfx-aura-layer" aria-hidden="true">
              <canvas className="hm-vfx-stage-canvas" />
            </div>
            {renderMainStage()}
          </div>

          {crossModePrompt && (() => {
            const popW = 340;
            const popH = 136;
            const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
            const vh = typeof window !== "undefined" ? window.innerHeight : 800;
            const preferLeft = (crossModePrompt.x || 0) > vw - popW - 40;
            const left = Math.max(
              12,
              Math.min(
                vw - popW - 12,
                preferLeft ? (crossModePrompt.x || 0) - popW - 14 : (crossModePrompt.x || 0) + 14
              )
            );
            const top = Math.max(12, Math.min(vh - popH - 12, (crossModePrompt.y || 0) - 26));
            const isMusicTarget = crossModePrompt.targetWorld === "music";
            const targetName = isMusicTarget
              ? "Music Mode"
              : lastVisualModeRef.current === "conveyor"
              ? "Conveyor Mode"
              : lastVisualModeRef.current === "slideshow"
              ? "Slideshow"
              : "Classic Mode";
            return (
              <div
                className="hm-cross-mode-popover"
                role="dialog"
                aria-label="Switch Library Mode"
                style={{ left, top }}
              >
                <div className="hm-cross-mode-pop-head">
                  <span className="hm-cross-mode-ico">
                    {isMusicTarget ? <Music size={14} /> : <ImageIcon size={14} />}
                  </span>
                  <div className="hm-cross-mode-pop-titles">
                    <div className="hm-cross-mode-pop-title">Switch to {targetName}?</div>
                    <div className="hm-cross-mode-pop-sub">
                      <strong>{crossModePrompt.rootLabel}</strong> is a{" "}
                      {isMusicTarget ? "Music" : "Visual"} Library
                    </div>
                  </div>
                  <button
                    type="button"
                    className="hm-icon-btn sm"
                    onClick={() => setCrossModePrompt(null)}
                    aria-label="Dismiss"
                  >
                    <X size={12} />
                  </button>
                </div>
                {crossModePrompt.folderLabel &&
                  crossModePrompt.folderLabel !== crossModePrompt.rootLabel && (
                    <div className="hm-cross-mode-pop-path" title={crossModePrompt.folderLabel}>
                      <Folder size={11} />
                      <span>{crossModePrompt.folderLabel}</span>
                    </div>
                  )}
                <div className="hm-cross-mode-pop-actions">
                  <button
                    type="button"
                    className="hm-btn hm-cross-mode-stay"
                    onClick={() => setCrossModePrompt(null)}
                  >
                    Stay
                  </button>
                  <button
                    type="button"
                    className="hm-btn active hm-cross-mode-go"
                    onClick={() =>
                      handleCrossModeSelect(crossModePrompt.spec, crossModePrompt.targetWorld, {
                        immediate: true,
                      })
                    }
                  >
                    {isMusicTarget ? <Music size={12} /> : <ImageIcon size={12} />}
                    <span>Switch & Open</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {(externalDragHover || importingFiles) && (
            <div className="hm-ext-drop-pill" role="status" aria-live="polite">
              <Upload size={14} className="hm-ext-drop-ico" />
              <span>
                {importingFiles
                  ? "Copying files into gallery…"
                  : `Drop to Copy into ${externalDragHover.label}`}
              </span>
            </div>
          )}

          {!drawerOpen && appMode !== "slideshow" && selectedKeys.size > 0 && (() => {
            const dockPool = purgatoryOpen
              ? purgatoryTab === "music"
                ? purgatoryAudioItems
                : purgatoryVisualItems
              : appMode === "music"
              ? audioTracks
              : [...rawItems, ...audioTracks];
            const dockSelected = dockPool.filter((it) => {
              const k = itemKey(it);
              if (!selectedKeys.has(k)) return false;
              return purgatoryOpen ? purgatorySet?.has?.(k) : !purgatorySet?.has?.(k);
            });
            return (
              <div className="hm-select-dock" role="region" aria-label="Multi-selection actions">
                <span className="hm-select-count">
                  {selectedKeys.size} selected
                </span>
                {!purgatoryOpen && folderSidebarMode === "static" && (
                  <span className="hm-select-hint">Hold card to drag</span>
                )}
                {purgatoryOpen ? (
                  <button
                    type="button"
                    className="hm-btn hm-purg-rescue-btn"
                    onClick={() => handleRescueFromPurgatory(dockSelected)}
                  >
                    <RotateCcw size={13} /> Rescue
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hm-btn hm-select-purg-btn"
                    onClick={() => handleSendToPurgatory(dockSelected)}
                  >
                    <Flame size={13} /> Purgatory
                  </button>
                )}
                <button
                  type="button"
                  className={`hm-btn hm-select-burn-btn ${dockBurnArmed ? "is-armed" : ""}`}
                  onClick={(e) => {
                    if (!dockSelected.length) return;
                    if (e.shiftKey || dockBurnArmed) {
                      setDockBurnArmed(false);
                      handlePermanentBurn(dockSelected);
                    } else {
                      setDockBurnArmed(true);
                    }
                  }}
                  title="Permanently erase selected files from SSD (Shift = instant)"
                >
                  <Trash2 size={13} />
                  {dockBurnArmed ? `Confirm Burn (${dockSelected.length})` : "Burn SSD"}
                </button>
                {!purgatoryOpen && (
                  <button
                    type="button"
                    className="hm-btn"
                    onClick={() => kbHandlersRef.current.toggleBatchFavorite?.(dockSelected)}
                  >
                    <FavMark favIcon={favIcon} filled size={12} /> Favorite
                  </button>
                )}
                <button
                  type="button"
                  className="hm-btn"
                  onClick={() => setSelectedKeys(new Set())}
                  title="Clear selection (Esc)"
                >
                  <RotateCcw size={12} /> Clear
                </button>
              </div>
            );
          })()}
        </section>

        <FolderSidebar
          mode={folderSidebarMode}
          side={dockSide === "left" ? "right" : "left"}
          hidden={screensaverActive || rambushOpen}
          appMode={coverPicker ? "classic" : appMode}
          purgatoryOpen={coverPicker ? false : purgatoryOpen}
          purgatoryTab={purgatoryTab}
          duplicatesOpen={coverPicker ? false : duplicatesOpen}
          duplicatesTab={duplicatesTab}
          duplicateCount={dupScanData.scanned ? liveDuplicateInfo.totalCount : null}
          rawItems={rawItems}
          audioTracks={audioTracks}
          roots={roots}
          extraFoldersByRoot={extraFoldersByRoot}
          audioFoldersByRoot={audioFoldersByRoot}
          singleFolderSpec={
            coverPicker ? folderFilter : appMode === "music" ? musicFolderFilter : folderFilter
          }
          zones={zones}
          activeZoneId={activeZone.id}
          folderCombos={folderCombos}
          purgatoryCount={livePurgatoryCount}
          isDraggingFiles={Boolean(activeDrag) || Boolean(externalDragHover)}
          dragMediaFamily={activeDrag?.mediaFamily || "visual"}
          dragHoverTarget={
            activeDrag?.hoverTarget ||
            (externalDragHover?.fromSidebar ? externalDragHover.targetScoped : null)
          }
          hoverOwnerTargets={hoverFolderGlow ? hoverOwnerTargets : []}
          onSelectSpec={(nextSpec) => {
            if (coverPicker) {
              if (nextSpec === "__PURGATORY__" || nextSpec === "__DUPLICATES__") return;
              setFolderFilter(nextSpec);
              return;
            }
            if (nextSpec === "__PURGATORY__") {
              openPurgatoryWithTab(true);
            } else if (nextSpec === "__DUPLICATES__") {
              openDuplicatesWithTab(true);
            } else if (!purgatoryOpen && !duplicatesOpen && appMode === "wall" && activeZone) {
              handleSetZoneFolder(activeZone.id, nextSpec);
            } else {
              handleSelectFolderFilter(nextSpec);
            }
          }}
          onCrossModeSelect={(specOrPayload, maybeTargetWorld, maybeMeta) => {
            if (coverPicker) {
              const targetWorld =
                typeof specOrPayload === "object" ? specOrPayload?.targetWorld : maybeTargetWorld;
              const spec = typeof specOrPayload === "object" ? specOrPayload?.spec : specOrPayload;
              if (targetWorld === "visual" && spec) {
                setFolderFilter(spec);
              }
              return;
            }
            handleCrossModeSelect(specOrPayload, maybeTargetWorld, maybeMeta);
          }}
          onToggleMode={setFolderSidebarMode}
          onSelectZone={(zId) => {
            setActiveZoneId(zId);
            triggerZonePulse(zId);
          }}
          onHoverZone={setHoveredBarZoneId}
          onOpenTreeModal={() => handleOpenTreeModal(null)}
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
          onOpenFolderExplorer={handleOpenFolderExplorer}
          onWatermarkFolder={handleRequestFolderWatermark}
          onRefresh={() => {
            refreshLibrary({ silent: false });
            if (audioLoadedOnceRef.current || musicCapableRoots.length > 0) {
              refreshAudioLibrary({ silent: true });
            }
          }}
          refreshing={libraryRefreshing}
          activeRootPath={activeRootPath}
          onOpenAddRootModal={() => {
            setAddRootDefaultKind(appMode === "music" ? "music" : "visual");
            setAddRootOpen(true);
          }}
          onRequestRemoveRoot={(r) => setPendingRemoveRoot(r)}
          onChangeRootKind={handleChangeRootKind}
        />
      </main>

      <MiniAudioPlayerBar
        appMode={appMode}
        dockMode={playerDockMode}
        onChangeDockMode={handleChangePlayerDockMode}
        onExpandBigPlayer={handleOpenBigPlayer}
        hidden={Boolean(
          inspectPayload ||
            screensaverActive ||
            rambushOpen ||
            Boolean(watermarkTarget) ||
            (trackStudioState && !coverPicker) ||
            (bigPlayerOpen && !trackStudioState && !coverPicker)
        )}
        onOpenMusicMode={() => handleSwitchAppMode("music")}
      />

      {Boolean(treeModalTarget) && (
        <FolderTreeModal
          isOpen={true}
          onClose={() => setTreeModalTarget(null)}
          isWallMode={Boolean(treeModalTarget?.isWall)}
          zones={zones}
          initialZoneId={treeModalTarget?.zoneId}
          onSelectWallZone={setActiveZoneId}
          targetTitle={
            treeModalTarget?.isWall
              ? `Zone ${Math.max(
                  1,
                  zones.findIndex((z) => z.id === treeModalTarget.zoneId) + 1
                )}`
              : appMode === "music"
              ? "Music Vault"
              : appMode === "conveyor"
              ? "Conveyor Mode"
              : appMode === "slideshow"
              ? "Slideshow"
              : "Classic Mode"
          }
          rawItems={appMode === "music" ? audioTracks : rawItems}
          audioTracks={audioTracks}
          roots={
            treeModalTarget?.isWall
              ? roots
              : roots.filter((r) =>
                  rootSupportsWorld(r, appMode === "music" ? "music" : "visual")
                )
          }
          extraFoldersByRoot={appMode === "music" ? audioFoldersByRoot : extraFoldersByRoot}
          audioFoldersByRoot={audioFoldersByRoot}
          initialSpec={
            treeModalTarget?.isWall
              ? zones.find((z) => z.id === treeModalTarget.zoneId)?.folderFilter || "ALL"
              : appMode === "music"
              ? musicFolderFilter
              : folderFilter
          }
          folderCombos={folderCombos}
          onApplySpec={(nextSpec) => {
            handleSelectFolderFilter(nextSpec);
          }}
          onApplyWallZoneSpecs={handleApplyWallZoneSpecs}
          onSaveNewCombo={handleSaveNewFolderCombo}
          onUpdateCombo={handleUpdateFolderCombo}
          onDeleteCombo={handleDeleteFolderCombo}
        />
      )}

      <InspectModal
        payload={inspectPayload}
        onClose={() => {
          setLightboxExiting(false);
          setInspectPayload(null);
        }}
        onExitingChange={setLightboxExiting}
        onSendToPurgatory={handleSendToPurgatory}
        onRescueFromPurgatory={handleRescueFromPurgatory}
        onBurnItem={handlePermanentBurn}
        onOpenWatermarkStudio={handleOpenWatermarkStudio}
        onSearchTag={(tag) => {
          setSearch(tag);
          setLightboxExiting(false);
          setInspectPayload(null);
        }}
      />

      <RadialMenu
        menuState={resolvedRadialMenu}
        onClose={() => setRadialMenu(null)}
        onRightClickSwitch={(e, under) => {
          if (
            drawerOpen ||
            (inspectPayload && !lightboxExiting) ||
            treeModalTarget ||
            noteTarget ||
            coverPicker ||
            trackStudioState ||
            watermarkTarget ||
            bigPlayerOpen
          ) {
            setRadialMenu(null);
            return;
          }
          openGalleryRadialAt(e.clientX, e.clientY, under, e.shiftKey);
        }}
      />
      <NotePopover target={noteTarget} onClose={() => setNoteTarget(null)} />

      {rambushTeaserOpen && (
        <RambushTeaserModal
          onClose={() => setRambushTeaserOpen(false)}
          onUnlock={() => {
            setRambushUnlocked(true);
            setRambushTeaserOpen(false);
            setDrawerOpen(false);
            setRambushOpen(true);
          }}
        />
      )}

      {rambushOpen && (
        <RambushView
          onExit={() => setRambushOpen(false)}
          onLockPreview={() => {
            try {
              localStorage.removeItem(RAMBUSH_UNLOCK_KEY);
            } catch {}
            setRambushUnlocked(false);
            setRambushOpen(false);
            setRambushTeaserOpen(true);
          }}
        />
      )}

      {screensaverActive && (
        <div className="cb-screensaver-overlay" aria-label="Idle Gallery Screensaver">
          <div className="hm-vfx-aura-layer" aria-hidden="true">
            <canvas className="hm-vfx-stage-canvas" />
          </div>
          <SlideshowEngine
            items={screensaverItems}
            cfg={singleCfgs.slideshow}
            isActiveZone={true}
            screensaverMode={true}
          />
        </div>
      )}

      <DeletionFxOverlay ref={fxOverlayRef} />

      {activeDrag && (
        <div
          className="hm-drag-stack-ghost"
          style={{ left: activeDrag.x + 16, top: activeDrag.y + 16 }}
          aria-hidden="true"
        >
          <div className="hm-drag-stack-thumbs">
            {activeDrag.items.slice(0, 3).map((it, idx) => {
              const isAud =
                activeDrag.mediaFamily === "audio" ||
                it.media_family === "audio" ||
                /\.(mp3|wav|flac|ogg|m4a|aac|opus|wma)$/i.test(String(it.filename || ""));
              const thumbSrc = isAud ? getAudioCoverUrl(it) : getThumbnailUrl(it);
              const xform = {
                transform: `translate(${idx * 5}px, ${idx * -3}px) rotate(${(idx - 1) * 5}deg)`,
                zIndex: 3 - idx,
              };
              if (!thumbSrc) {
                return (
                  <div
                    key={itemKey(it)}
                    className="hm-drag-stack-thumb hm-drag-stack-audio-tile"
                    style={xform}
                  >
                    <Disc3 size={26} />
                  </div>
                );
              }
              return (
                <img
                  key={itemKey(it)}
                  src={thumbSrc}
                  alt=""
                  className="hm-drag-stack-thumb"
                  style={xform}
                />
              );
            })}
          </div>
          <div className="hm-drag-stack-pill">
            {activeDrag.hoverTarget === "__PURGATORY__" ? (
              <>
                <Flame size={13} style={{ color: "#fb923c" }} />
                <span>Send {activeDrag.items.length} → Purgatory</span>
              </>
            ) : activeDrag.hoverTarget ? (
              <>
                <Folder size={13} style={{ color: "var(--hm-accent-bright)" }} />
                <span>
                  {dropActionMode === "copy" ? "Copy" : dropActionMode === "move" ? "Move" : "Drop"}{" "}
                  {activeDrag.items.length} →{" "}
                  {(() => {
                    const parsed = parseScopedFolderPath(
                      activeDrag.hoverTarget,
                      roots[0]?.id || "root_1"
                    );
                    return parsed.subfolder === "(Root)"
                      ? "Root"
                      : parsed.subfolder.split("/").pop();
                  })()}
                </span>
              </>
            ) : (
              <span>
                {dropActionMode === "copy" ? "Copying" : "Dragging"} {activeDrag.items.length}
              </span>
            )}
          </div>
        </div>
      )}

      {pendingDiscardIntent && (
        <div
          className="hm-unsaved-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="hm-unsaved-title"
          onClick={() => setPendingDiscardIntent(null)}
        >
          <div className="hm-unsaved-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="hm-unsaved-head">
              <div className="hm-unsaved-icon">
                <AlertTriangle size={16} />
              </div>
              <div id="hm-unsaved-title" className="hm-unsaved-title">
                {pendingDiscardIntent === "purgatory"
                  ? "Save changes before opening Purgatory?"
                  : "Save changes before closing?"}
              </div>
            </div>
            <p className="hm-unsaved-desc">
              You have unsaved customization tweaks. Discarding will revert every change made since
              opening Customize.
            </p>
            <div className="hm-unsaved-actions">
              <button
                type="button"
                className="hm-btn"
                onClick={() => setPendingDiscardIntent(null)}
              >
                Keep Editing
              </button>
              <button
                type="button"
                className="hm-btn hm-btn-discard"
                onClick={confirmDiscardChanges}
              >
                Discard
              </button>
              <button
                type="button"
                className="hm-btn hm-save-cta is-dirty"
                onClick={confirmSaveBeforeIntent}
                autoFocus
              >
                <Check size={13} /> Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      <FilterOverlayModal
        isOpen={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        world={activeFilterWorld}
        activeFilter={advancedFilter}
        onApplyFilter={(nextAdv, nextScope) => {
          setAdvancedFilter(nextAdv);
          if (nextScope && typeof nextScope === "object") {
            setSearch(String(nextScope.search || ""));
            setSearchFavOnly(Boolean(nextScope.searchFavOnly));
            setSearchAllFolders(Boolean(nextScope.searchAllFolders));
          }
        }}
        onClearFilter={clearAllTempFilters}
        rawItems={activeFilterWorld === "music" ? audioTracks : rawItems}
        folderFilter={
          purgatoryOpen
            ? "__PURGATORY__"
            : activeFilterWorld === "music"
            ? musicFolderFilter
            : folderFilter
        }
        search={search}
        folderCombos={folderCombos}
        favSet={favSet}
        pinSet={pinSet}
        purgatorySet={purgatorySet}
        notesMap={notesMap}
        searchFavOnly={searchFavOnly}
        searchAllFolders={searchAllFolders}
        savedPresets={visibleSavedFilterPresets}
        onSavePreset={handleSaveFilterPreset}
        onDeletePreset={handleDeleteFilterPreset}
        favIcon={favIcon}
        scopeLabel={
          purgatoryOpen
            ? "Purgatory"
            : appMode === "wall"
            ? "Wall Zones"
            : getFolderSpecLabel(
                activeFilterWorld === "music" ? musicFolderFilter : folderFilter,
                folderCombos,
                roots
              )
        }
      />

      {welcomeOpen && (
        <WelcomeModal
          isOpen={true}
          initialTab={welcomeInitialTab}
          activeRootPath={activeRootPath}
          roots={roots}
          totalItems={rawItems.length}
          totalFolders={folders.length}
          welcomeDismissed={welcomeDismissed}
          onToggleDismissed={setWelcomeDismissed}
          updateInfo={updateInfo}
          checkingUpdates={checkingUpdates}
          applyingUpdate={applyingUpdate}
          updateActionResult={updateActionResult}
          onCheckUpdates={() => checkForUpdates(true)}
          onApplyUpdate={handleRunUpdate}
          onRestartApp={handleRestartApp}
          onRootApplied={async () => {
            setFolderFilter("ALL");
            await refreshLibrary({ silent: true });
          }}
          onClose={() => setWelcomeOpen(false)}
          onStartTour={() => {
            setWelcomeOpen(false);
            setTourOpen(true);
          }}
        />
      )}

      <SpotlightTour
        isOpen={tourOpen}
        onClose={() => setTourOpen(false)}
        onReopenWelcome={() => {
          setWelcomeInitialTab("welcome");
          setWelcomeOpen(true);
        }}
      />

      <AddRootModal
        isOpen={addRootOpen}
        defaultKind={addRootDefaultKind}
        onClose={() => setAddRootOpen(false)}
        onRootAdded={async (data) => {
          const addedKind = normalizeRootKind(data?.root?.kind || "visual");
          await refreshLibrary({ silent: true });
          if (addedKind === "music" || addedKind === "hybrid" || audioLoadedOnceRef.current) {
            await refreshAudioLibrary({ silent: true });
          }
          if (data?.root) {
            const countTxt =
              addedKind === "music"
                ? `${data.trackCount ?? data.imageCount ?? 0} tracks`
                : `${data.imageCount ?? 0} files`;
            curation?.showToast?.(`Mounted "${data.root.label}" · ${countTxt}`);
          }
        }}
      />

      <RemoveRootConfirmModal
        root={pendingRemoveRoot}
        folderCombos={folderCombos}
        userWallPresets={userWallPresets}
        onCancel={() => setPendingRemoveRoot(null)}
        onConfirm={handleConfirmRemoveRoot}
      />

      <DropActionPopover
        pendingDrop={pendingDropChoice}
        roots={roots}
        onCancel={() => setPendingDropChoice(null)}
        onMove={async (drop) => {
          setPendingDropChoice(null);
          await handleMoveItemsToFolder(drop.items, drop.targetScoped);
        }}
        onCopy={async (drop) => {
          setPendingDropChoice(null);
          await handleCopyItemsToFolder(drop.items, drop.targetScoped);
        }}
      />

      <ScanProgressOverlay scanStatus={addRootOpen ? null : scanOverlayStatus} />

      {Boolean(trackStudioState) && (
        <TrackStudioModal
          isOpen={true}
          hidden={Boolean(coverPicker)}
          track={trackStudioState?.trackId ? audioTrackMap.get(trackStudioState.trackId) || null : null}
          tracksList={(trackStudioState?.listIds || [])
            .map((id) => audioTrackMap.get(id))
            .filter(Boolean)}
          onSelectTrack={(nextTr) => {
            if (!nextTr) return;
            handleClearStagedCover();
            setTrackStudioState((prev) => (prev ? { ...prev, trackId: nextTr.id } : null));
          }}
          onClose={() => {
            handleClearStagedCover();
            setCoverPicker(null);
            setTrackStudioState(null);
          }}
          onTrackUpdated={handleTrackStudioUpdated}
          stagedCover={stagedStudioCover}
          onStageLocalCover={handleStageLocalCover}
          onClearStagedCover={handleClearStagedCover}
          onRequestGalleryCoverPicker={handleStartCoverPicker}
          curation={curation}
          onSendToPurgatory={handleSendToPurgatory}
          onRescueFromPurgatory={handleRescueFromPurgatory}
          onRevealTrack={handleRevealAudioTrack}
          onPrioritizeTrack={handlePrioritizeWaveform}
          onOpenSunoGuide={() => {
            setWelcomeInitialTab("suno");
            setWelcomeOpen(true);
          }}
          onOpenMonitorLyrics={(tr, explicitList) => {
            if (!tr) return;
            const queueList =
              Array.isArray(explicitList) && explicitList.length > 0 ? explicitList : audioTracks;
            const st = audioController.getState();
            if (st.currentTrack?.id !== tr.id) {
              audioController.playTrack(tr, queueList);
            } else if (!st.isPlaying) {
              audioController.toggleTrack(tr, queueList);
            }
            handleClearStagedCover();
            setCoverPicker(null);
            setTrackStudioState(null);
            setRequestedMonitorTab({ mode: "lyrics", nonce: Date.now() });
            setBigPlayerOpen(true);
          }}
          onOpenBigPlayer={() => {
            handleClearStagedCover();
            setCoverPicker(null);
            setTrackStudioState(null);
            setBigPlayerOpen(true);
          }}
        />
      )}

      <WatermarkStudioModal
        isOpen={Boolean(watermarkTarget)}
        item={watermarkTarget}
        onClose={() => setWatermarkTarget(null)}
        curation={curation}
        onSavedImage={() => refreshLibrary({ silent: true })}
      />

      <WatermarkBatchConfirmModal
        request={wmBatchConfirm}
        onCancel={() => setWmBatchConfirm(null)}
        onConfirm={handleConfirmWmBatch}
      />

      <WatermarkBatchProgressOverlay status={wmBatchStatus} />

      {bigPlayerOpen && (
        <BigAudioPlayerModal
          isOpen={Boolean(bigPlayerOpen && !trackStudioState && !coverPicker && !newPlaylistDraft)}
          onClose={() => setBigPlayerOpen(false)}
          onOpenTrackStudio={(tr) => {
            setBigPlayerOpen(false);
            handleOpenTrackStudio(tr);
          }}
          onTrackUpdated={handleTrackStudioUpdated}
          onPrioritizeTrack={handlePrioritizeWaveform}
          curation={curation}
          allTracks={audioTracks}
          playlists={audioPlaylists}
          requestedQueueTab={requestedQueueTab}
          requestedMonitorTab={requestedMonitorTab}
          trackRevision={bigPlayerTrackRevision}
        />
      )}

      {newPlaylistDraft && (
        <div
          className="hm-pl-modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setNewPlaylistDraft(null);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Create Playlist"
        >
          <form className="hm-pl-modal" onSubmit={handleSubmitNewPlaylistDraft}>
            <div className="hm-pl-modal-head">
              <div className="hm-pl-modal-title">
                <ListMusic size={15} />
                <span>New Playlist</span>
              </div>
              <button
                type="button"
                className="hm-pl-modal-close"
                onClick={() => setNewPlaylistDraft(null)}
                aria-label="Close"
              >
                <X size={14} />
              </button>
            </div>

            <div className="hm-pl-modal-sub">
              Adding {newPlaylistDraft.tracks.length} selected track
              {newPlaylistDraft.tracks.length === 1 ? "" : "s"}
            </div>

            <input
              type="text"
              data-testid="pl-modal-name-input"
              className="hm-pl-modal-input"
              placeholder="Playlist name..."
              autoFocus
              value={newPlaylistDraft.name}
              onChange={(e) =>
                setNewPlaylistDraft((prev) => (prev ? { ...prev, name: e.target.value } : prev))
              }
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  setNewPlaylistDraft(null);
                }
              }}
            />

            <div className="hm-pl-modal-actions">
              <button
                type="button"
                className="hm-pq-mini-btn"
                onClick={() => setNewPlaylistDraft(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="pl-modal-submit-btn"
                className="hm-pq-primary-btn"
                disabled={!String(newPlaylistDraft.name || "").trim()}
              >
                Create Playlist
              </button>
            </div>
          </form>
        </div>
      )}

      {viewportBarOpen && (
        <div className="hm-viewport-bar" role="region" aria-label="Viewport Emulator">
          <span className="hm-viewport-readout">
            {viewportInfo.w}×{viewportInfo.h}
            {viewportInfo.dpr !== 1 ? ` @${viewportInfo.dpr.toFixed(2).replace(/\.00$/, "")}×` : ""}
          </span>
          {[
            { id: "1080_125", label: "1080p 125%", w: 1536, h: 864 },
            { id: "1080_150", label: "1080p 150%", w: 1280, h: 720 },
            { id: "1080_100", label: "1080p", w: 1920, h: 1080 },
            { id: "laptop", label: "1366×768", w: 1366, h: 768 },
            { id: "1440p", label: "1440p", w: 2560, h: 1440 },
          ].map((p) => {
            const active = Math.abs(viewportInfo.w - p.w) <= 2 && Math.abs(viewportInfo.h - p.h) <= 2;
            return (
              <button
                key={p.id}
                type="button"
                className={`hm-viewport-btn ${active ? "is-active" : ""}`}
                onClick={() => applyViewportPreset(p)}
                title={`${p.w} × ${p.h} CSS px`}
              >
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            className="hm-viewport-btn"
            onClick={() => applyViewportPreset({ restore: true })}
            title="Restore original window size"
          >
            Restore
          </button>
          {viewportInfo.note && <span className="hm-viewport-note">{viewportInfo.note}</span>}
          <button
            type="button"
            className="hm-viewport-close"
            onClick={() => setViewportBarOpen(false)}
            title="Close (Ctrl+Shift+V)"
            aria-label="Close Viewport Emulator"
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}
