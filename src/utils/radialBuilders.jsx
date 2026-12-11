import React from "react";
import {
  Pin,
  PinOff,
  StickyNote,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  Cpu,
  Trash2,
  SlidersHorizontal,
  Layers,
  Play,
  Pause,
  Tag,
  ArrowUpDown,
  Shuffle,
  Clock,
  FolderTree,
  FileText,
  Maximize2,
  EyeOff,
  LayoutGrid,
  GitCommitHorizontal,
  Presentation,
  Sparkles,
  Image,
  Sun,
  Compass,
  Square,
  Palette,
  SkipForward,
  RotateCcw,
  Sticker,
  Wind,
  Flame,
  CopyPlus,
  Workflow,
  Music2,
  Disc3,
  ListMusic,
  ListPlus,
  Plus,
  Check,
  List,
  Info,
  ShieldCheck,
  RefreshCw,
  ArrowLeft,
  ZoomIn,
} from "lucide-react";
import { FavMark } from "./curation";
import { getMediaUrl, itemKey } from "./lightboxFlight";
import { loadComfyCfg, openWorkflowInComfyRequest } from "./comfyBridge";

const SUNO_UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const SUNO_PATH_URL_RE = /^(?:https?:\/\/)?(?:[\w.-]+\.)?suno\.(?:com|ai)(\/[^\s?#]+)/i;

export function resolveSunoBrowserUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const m = s.match(SUNO_UUID_RE);
  if (m) return `https://suno.com/song/${m[1].toLowerCase()}`;
  const pm = s.match(SUNO_PATH_URL_RE);
  if (pm && pm[1] && pm[1] !== "/") {
    return /^https?:\/\//i.test(s) ? s : `https://${s}`;
  }
  return "";
}

export function isValidSunoSongUrl(raw) {
  return Boolean(resolveSunoBrowserUrl(raw));
}

export async function openExternalUrlRequest(url) {
  const clean = String(url || "").trim();
  if (!/^https?:\/\//i.test(clean)) return false;
  try {
    const res = await fetch("/api/open-external-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: clean }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.ok) return true;
  } catch {}
  try {
    window.open(clean, "_blank", "noopener,noreferrer");
    return true;
  } catch {
    return false;
  }
}

export async function openInExplorerRequest(item) {
  if (!item) return { ok: false, error: "No item" };
  try {
    const res = await fetch("/api/open-explorer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: item.filename,
        subfolder: item.subfolder || "",
        root_id: item.root_id || "",
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data?.ok ?? true), error: data?.error };
  } catch {
    return { ok: false, error: "Request failed" };
  }
}

export async function recycleItemRequest(item, { permanent = false } = {}) {
  if (!item) return false;
  try {
    const res = await fetch("/api/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: item.filename,
        subfolder: item.subfolder || "",
        root_id: item.root_id || "",
        permanent: Boolean(permanent),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function batchDeleteItemsRequest(items = [], { permanent = true } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: true, deleted: [], failed: [] };
  }
  try {
    const res = await fetch("/api/delete-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: items.map((it) => ({
          filename: it.filename,
          subfolder: it.subfolder || "",
          root_id: it.root_id || "",
          key: itemKey(it),
        })),
        permanent: Boolean(permanent),
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok ?? true),
      deleted: Array.isArray(data?.deleted) ? data.deleted : [],
      failed: Array.isArray(data?.failed) ? data.failed : [],
    };
  } catch {
    return { ok: false, deleted: [], failed: [] };
  }
}

export async function createFolderRequest(parentSubfolder = "", name = "", rootId = "") {
  try {
    let targetRootId = rootId || "";
    let cleanParent = parentSubfolder || "";
    if (typeof cleanParent === "string" && cleanParent.includes("::")) {
      const idx = cleanParent.indexOf("::");
      targetRootId = targetRootId || cleanParent.slice(0, idx);
      cleanParent = cleanParent.slice(idx + 2);
    }
    const res = await fetch("/api/create-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rootId: targetRootId,
        parentSubfolder: cleanParent === "(Root)" || cleanParent === "*" ? "" : cleanParent,
        name: String(name || "").trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok),
      rootId: data?.rootId || targetRootId,
      subfolder: data?.subfolder || "",
      scopedSubfolder: data?.scopedSubfolder || "",
      error: data?.error || "",
    };
  } catch {
    return { ok: false, rootId: "", subfolder: "", scopedSubfolder: "", error: "Request failed" };
  }
}

export async function renameFolderRequest(subfolder = "", newName = "", rootId = "") {
  try {
    const res = await fetch("/api/rename-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rootId: rootId || "",
        subfolder: subfolder || "",
        newName: String(newName || "").trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok),
      notFound: res.status === 404 || Boolean(data?.notFound),
      rootId: data?.rootId || rootId || "",
      oldSubfolder: data?.oldSubfolder || subfolder,
      newSubfolder: data?.newSubfolder || "",
      oldScoped: data?.oldScoped || "",
      newScoped: data?.newScoped || "",
      error: data?.error || "",
    };
  } catch {
    return { ok: false, notFound: false, error: "Rename request failed" };
  }
}

export async function deleteFolderRequest(subfolder = "", rootId = "", confirmed = false) {
  try {
    const res = await fetch("/api/delete-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rootId: rootId || "",
        subfolder: subfolder || "",
        confirmed: Boolean(confirmed),
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok),
      notFound: res.status === 404 || Boolean(data?.notFound),
      needsConfirm: Boolean(data?.needsConfirm),
      entryCount: data?.entryCount ?? 0,
      dirCount: data?.dirCount ?? 0,
      fileCount: data?.fileCount ?? 0,
      sampleEntries: Array.isArray(data?.sampleEntries) ? data.sampleEntries : [],
      empty: Boolean(data?.empty),
      recycled: Boolean(data?.recycled),
      rootId: data?.rootId || rootId || "",
      subfolder: data?.subfolder || subfolder,
      error: data?.error || "",
    };
  } catch {
    return { ok: false, notFound: false, error: "Delete request failed" };
  }
}

export async function openFolderExplorerRequest(subfolder = "", rootId = "") {
  try {
    const res = await fetch("/api/open-explorer-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rootId: rootId || "",
        subfolder: subfolder || "",
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok),
      notFound: res.status === 404 || Boolean(data?.notFound),
      error: data?.error || "",
    };
  } catch {
    return { ok: false, notFound: false, error: "Could not open Explorer" };
  }
}

function splitTargetFolderSpec(targetFolder) {
  if (targetFolder && typeof targetFolder === "object") {
    const sub = targetFolder.subfolder === "(Root)" ? "" : targetFolder.subfolder || "";
    return { targetRootId: targetFolder.rootId || "", targetSubfolder: sub };
  }
  const s = String(targetFolder || "");
  if (s.includes("::")) {
    const idx = s.indexOf("::");
    const sub = s.slice(idx + 2);
    return { targetRootId: s.slice(0, idx), targetSubfolder: sub === "(Root)" || sub === "*" ? "" : sub };
  }
  return { targetRootId: "", targetSubfolder: s === "(Root)" ? "" : s };
}

export async function moveBatchItemsRequest(items = [], targetFolder = "") {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: true, targetRootId: "", targetSubfolder: "", moved: [], failed: [] };
  }
  const { targetRootId, targetSubfolder } = splitTargetFolderSpec(targetFolder);
  try {
    const res = await fetch("/api/move-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: items.map((it) => ({
          filename: it.filename,
          subfolder: it.subfolder || "",
          root_id: it.root_id || "",
          key: itemKey(it),
        })),
        targetRootId,
        targetSubfolder,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok),
      targetRootId: data?.targetRootId || targetRootId,
      targetSubfolder: data?.targetSubfolder ?? "",
      moved: Array.isArray(data?.moved) ? data.moved : [],
      failed: Array.isArray(data?.failed) ? data.failed : [],
    };
  } catch {
    return { ok: false, targetRootId: "", targetSubfolder: "", moved: [], failed: [] };
  }
}

export async function copyBatchItemsRequest(items = [], targetFolder = null, { preferCopySuffix = true } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: true, copied: [], failed: [] };
  }
  const payload = {
    items: items.map((it) => ({
      filename: it.filename,
      subfolder: it.subfolder || "",
      root_id: it.root_id || "",
      key: itemKey(it),
    })),
    preferCopySuffix: Boolean(preferCopySuffix),
  };
  if (targetFolder !== null && targetFolder !== undefined) {
    const { targetRootId, targetSubfolder } = splitTargetFolderSpec(targetFolder);
    payload.targetRootId = targetRootId;
    payload.targetSubfolder = targetSubfolder;
  }
  try {
    const res = await fetch("/api/copy-batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    return {
      ok: res.ok && Boolean(data?.ok),
      copied: Array.isArray(data?.copied) ? data.copied : [],
      failed: Array.isArray(data?.failed) ? data.failed : [],
    };
  } catch {
    return { ok: false, copied: [], failed: [] };
  }
}

export async function checkComfyStatus() {
  try {
    const res = await fetch("/api/comfy-status", { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.state === "ready");
  } catch {
    return false;
  }
}

function resolveComfyInfo(comfyStateOrBool) {
  if (comfyStateOrBool && typeof comfyStateOrBool === "object") {
    const cfg = comfyStateOrBool.cfg || loadComfyCfg();
    const uiState = comfyStateOrBool.uiState || "off";
    return {
      cfg,
      uiState,
      enabled: Boolean(cfg.enabled),
      ready: uiState === "connected",
    };
  }
  const cfg = loadComfyCfg();
  const ready = Boolean(comfyStateOrBool);
  return {
    cfg,
    uiState: ready && cfg.enabled ? "connected" : cfg.enabled ? "sleeping" : "off",
    enabled: Boolean(cfg.enabled) || ready,
    ready,
  };
}

function makeOpenSubmenu(item, comfyStateOrBool, curation, onOpenWatermarkStudio) {
  const mediaUrl = getMediaUrl(item);
  const comfy = resolveComfyInfo(comfyStateOrBool);
  const hasWf = Boolean(item?.has_workflow);

  const subs = [
    {
      id: "open-explorer",
      label: "Explorer",
      hint: "Reveal & select file in Windows Explorer",
      icon: <FolderOpen size={15} />,
      onSelect: async () => {
        const res = await openInExplorerRequest(item);
        if (res.ok) curation?.showToast?.("Opened in Windows Explorer");
        else curation?.showToast?.(res.error || "Could not open Windows Explorer");
      },
    },
    {
      id: "open-browser",
      label: "Browser",
      hint: "Open media in a new browser tab",
      icon: <Globe size={15} />,
      onSelect: () => {
        window.open(mediaUrl, "_blank", "noopener");
      },
    },
  ];

  if (comfy.enabled) {
    const canSend = comfy.ready && hasWf;
    let hint = "Open workflow in a new ComfyUI tab";
    if (comfy.uiState === "sleeping") {
      hint = "ComfyUI is currently sleeping (not running)";
    } else if (comfy.uiState === "needs_bridge") {
      hint = "Install ComfyUI-Atelier-Bridge in ? → 05 ComfyUI";
    } else if (!hasWf) {
      hint = "No embedded ComfyUI workflow on this file";
    }

    subs.push({
      id: "open-comfyui",
      label: "ComfyUI",
      hint,
      disabled: !canSend,
      icon: <Workflow size={15} />,
      onSelect: async () => {
        if (!canSend) return;
        const res = await openWorkflowInComfyRequest(item, comfy.cfg);
        if (res?.ok) {
          curation?.showToast?.(
            res.queued_for_open
              ? "Opening ComfyUI & loading workflow…"
              : "Opened workflow in a new ComfyUI tab"
          );
        } else {
          curation?.showToast?.(res?.error || "Could not open workflow in ComfyUI");
        }
      },
    });
  }

  if (item?.media_type !== "video" && typeof onOpenWatermarkStudio === "function") {
    subs.push({
      id: "open-wm-studio",
      label: "WM Studio",
      hint: "Open Watermark Studio with this image",
      icon: <Sparkles size={15} />,
      onSelect: () => onOpenWatermarkStudio(item),
    });
  }

  return subs;
}

function makeMusicOpenSubmenu(item, comfyStateOrBool, curation, onOpenTrackStudio) {
  const comfy = resolveComfyInfo(comfyStateOrBool);
  const hasWf = Boolean(item?.has_workflow);
  const sunoUrl = resolveSunoBrowserUrl(item?.source_url);
  const isSuno = item?.audio_origin === "suno" || Boolean(sunoUrl);

  const subs = [
    {
      id: "music-open-studio",
      label: "Track Info",
      hint: "Open Track Studio viewer, tags & cover editor",
      icon: <Info size={15} />,
      onSelect: () => onOpenTrackStudio?.(item),
    },
    {
      id: "open-explorer",
      label: "Explorer",
      hint: "Reveal & select audio file in Windows Explorer",
      icon: <FolderOpen size={15} />,
      onSelect: async () => {
        const res = await openInExplorerRequest(item);
        if (res.ok) curation?.showToast?.("Opened in Windows Explorer");
        else curation?.showToast?.(res.error || "Could not open Windows Explorer");
      },
    },
  ];

  if (isSuno) {
    subs.push({
      id: "open-suno",
      label: "Suno",
      hint: sunoUrl
        ? "Open song page on suno.com in external browser"
        : "No Suno song URL stored on this track",
      disabled: !sunoUrl,
      icon: <Globe size={15} />,
      onSelect: async () => {
        if (!sunoUrl) return;
        const ok = await openExternalUrlRequest(sunoUrl);
        curation?.showToast?.(
          ok ? "Opened Suno song in external browser" : "Could not open external browser"
        );
      },
    });
  }

  if (hasWf && comfy.enabled) {
    const canSend = comfy.ready;
    let hint = "Open audio workflow in ComfyUI";
    if (comfy.uiState === "sleeping") {
      hint = "ComfyUI is currently sleeping (not running)";
    } else if (comfy.uiState === "needs_bridge") {
      hint = "Install ComfyUI-Atelier-Bridge in ? → 05 ComfyUI";
    }
    subs.push({
      id: "open-comfyui",
      label: "ComfyUI",
      hint,
      disabled: !canSend,
      icon: <Workflow size={15} />,
      onSelect: async () => {
        if (!canSend) return;
        const res = await openWorkflowInComfyRequest(item, comfy.cfg);
        if (res?.ok) {
          curation?.showToast?.(
            res.queued_for_open
              ? "Opening ComfyUI & loading workflow…"
              : "Opened workflow in a new ComfyUI tab"
          );
        } else {
          curation?.showToast?.(res?.error || "Could not open workflow in ComfyUI");
        }
      },
    });
  }

  return subs;
}

/**
 * Menu 1B — Music Track Right-Click (8-slot compass: Fav, Play, Playlist▸, Open▸, Purgatory/Rescue/Del, Pin Top, Note)
 */
export function buildMusicTileRadialItems({
  item,
  curation,
  comfyOnline,
  comfyState,
  inPurgatoryView = false,
  batchCount = 1,
  isTrackPlaying = false,
  onToggleTrackPlay,
  onOpenNote,
  playlists = [],
  onPlayNext,
  onAddToQueue,
  onToggleTrackInPlaylist,
  onCreatePlaylistWithTracks,
  onOpenPlaylistStudio,
  onOpenTrackStudio,
  onSendToPurgatory,
  onRescueFromPurgatory,
  onBurnItem,
}) {
  const isFav = curation?.isFavorited?.(item);
  const isPin = curation?.isPinned?.(item);
  const isPurg = inPurgatoryView || curation?.isInPurgatory?.(item);
  const hasNote = Boolean(curation?.getNote?.(item));
  const favIcon = curation?.favIcon || "star";

  const hasSunoLink = item?.audio_origin === "suno" || Boolean(resolveSunoBrowserUrl(item?.source_url));
  const openOpts = ["Track Info", "Explorer"];
  if (hasSunoLink) openOpts.push("Suno");
  if (item?.has_workflow) openOpts.push("ComfyUI");

  return [
    {
      id: "tile-fav",
      slot: 0,
      label: isFav ? "Unfav" : "Favorite",
      hint: isFav ? "Remove track from Music Favorites" : "Add track to Music Favorites",
      active: isFav,
      icon: <FavMark favIcon={favIcon} filled={isFav} size={17} />,
      onSelect: () => curation?.toggleFavorite?.(item),
    },
    {
      id: "music-tile-play",
      slot: 1,
      label: isTrackPlaying ? "Pause" : "Play",
      hint: isTrackPlaying ? "Pause this track" : "Play this track now",
      active: isTrackPlaying,
      icon: isTrackPlaying ? <Pause size={16} /> : <Play size={16} />,
      onSelect: () => onToggleTrackPlay?.(item),
    },
    {
      id: "music-tile-playlist",
      slot: 2,
      label: "Playlist",
      hint: batchCount > 1 ? `Queue or add ${batchCount} tracks to playlist` : "Queue & Playlists",
      icon: <ListMusic size={16} />,
      children: [
        {
          id: "playlist-play-next",
          label: "Play Next",
          hint: batchCount > 1 ? `Move ${batchCount} tracks next in queue` : "Play right after current track",
          icon: <SkipForward size={15} />,
          onSelect: () => onPlayNext?.(item),
        },
        {
          id: "playlist-add-queue",
          label: "Add Queue",
          hint: batchCount > 1 ? `Append ${batchCount} tracks to queue` : "Append track to end of queue",
          icon: <ListPlus size={15} />,
          onSelect: () => onAddToQueue?.(item),
        },
        {
          id: "playlist-create-new",
          label: "+ Playlist",
          hint: batchCount > 1 ? `Create new playlist with ${batchCount} tracks` : "Create new playlist with this track",
          icon: <Plus size={15} />,
          onSelect: () => onCreatePlaylistWithTracks?.(item),
        },
        {
          id: "playlist-browse-lists",
          label: "My Lists",
          disabled: !Array.isArray(playlists) || playlists.length === 0,
          hint:
            !Array.isArray(playlists) || playlists.length === 0
              ? "No playlists yet — click + Playlist"
              : `Browse ${playlists.length} playlist${playlists.length === 1 ? "" : "s"} (scroll wheel to spin)`,
          carouselTitle: "Playlist",
          icon: <ListMusic size={15} />,
          carouselChildren: (Array.isArray(playlists) ? playlists : []).map((pl) => {
            const inPl =
              batchCount === 1 && Array.isArray(pl.track_ids) && pl.track_ids.includes(item.id);
            const shortLabel = pl.name.length > 13 ? `${pl.name.slice(0, 12)}…` : pl.name;
            return {
              id: `playlist-target-${pl.id}`,
              label: shortLabel,
              hint: inPl
                ? `Remove from "${pl.name}" • Shift = Play now`
                : `Add to "${pl.name}" • Shift = Add & Play`,
              active: inPl,
              icon: inPl ? <Check size={14} /> : <ListMusic size={14} />,
              shiftLabel: `▶ ${shortLabel}`,
              shiftHint: inPl
                ? `Shift: Play "${pl.name}" now!`
                : `Shift: Add to "${pl.name}" & Play now!`,
              shiftIcon: <Play size={14} />,
              shiftActive: true,
              onSelect: (ev) => onToggleTrackInPlaylist?.(pl, Boolean(ev?.shiftKey)),
            };
          }),
        },
        {
          id: "playlist-open-studio",
          label: "Open Lists",
          hint: "Open Studio Player on Playlists tab",
          icon: <Disc3 size={15} />,
          onSelect: () => onOpenPlaylistStudio?.(),
        },
      ],
    },
    {
      id: "tile-open",
      slot: 3,
      label: "Open",
      hint: openOpts.join(", "),
      icon: <ExternalLink size={16} />,
      children: makeMusicOpenSubmenu(item, comfyState ?? comfyOnline, curation, onOpenTrackStudio),
    },
    ...(isPurg
      ? [
          {
            id: "tile-burn",
            slot: 4,
            label: batchCount > 1 ? `Del ×${batchCount}` : "Delete",
            hint:
              batchCount > 1
                ? `Permanently delete ${batchCount} selected tracks from disk (Hold Shift = instant)`
                : "Permanently delete track from disk (Hold Shift = instant)",
            shiftLabel: batchCount > 1 ? `Del ×${batchCount}!` : "Del Now!",
            shiftDanger: true,
            danger: true,
            requiresConfirm: true,
            confirmCaption:
              batchCount > 1
                ? `Click again to Delete ${batchCount} tracks • Shift = instant`
                : "Click again to Delete track • Shift = instant",
            icon: <Trash2 size={16} />,
            onSelect: () => onBurnItem?.(item),
          },
          {
            id: "tile-rescue",
            slot: 5,
            label: batchCount > 1 ? `Rescue ×${batchCount}` : "Rescue",
            hint:
              batchCount > 1
                ? `Return ${batchCount} selected tracks to Music Vault`
                : "Return track to Music Vault",
            icon: <RotateCcw size={16} />,
            onSelect: () => onRescueFromPurgatory?.(item),
          },
        ]
      : [
          {
            id: "tile-purgatory",
            slot: 4,
            label: batchCount > 1 ? `Purg ×${batchCount}` : "Purgatory",
            hint:
              batchCount > 1
                ? `Move ${batchCount} selected tracks to Purgatory (Hold Shift = Delete)`
                : "Move track to Purgatory (Hold Shift = Delete)",
            shiftLabel: batchCount > 1 ? `Del ×${batchCount}!` : "Del Now!",
            shiftHint:
              batchCount > 1
                ? `Release to permanently Delete ${batchCount} tracks from disk!`
                : "Release to permanently Delete track from disk!",
            shiftIcon: <Trash2 size={16} />,
            shiftDanger: true,
            icon: <Flame size={16} />,
            onSelect: (ev) => (ev?.shiftKey ? onBurnItem?.(item) : onSendToPurgatory?.(item)),
          },
        ]),
    {
      id: "tile-pin",
      slot: 6,
      label: isPin ? "Unpin" : "Pin Top",
      hint: isPin
        ? "Unpin track from top of folder"
        : "Pin track to top of folders containing it regardless of sort",
      active: isPin,
      icon: isPin ? <PinOff size={16} /> : <Pin size={16} />,
      onSelect: () => curation?.togglePin?.(item),
    },
    {
      id: "tile-note",
      slot: 7,
      label: hasNote ? "Edit Note" : "Add Note",
      hint: "Jot personal note on this track",
      active: hasNote,
      icon: <StickyNote size={16} />,
      onSelect: () => onOpenNote?.(item),
    },
  ];
}

/**
 * Menu 1 — Thumbnail Right-Click (8-slot compass + Open▸ sub-bubbles)
 */
export function buildTileRadialItems({
  item,
  curation,
  comfyOnline,
  comfyState,
  inPurgatoryView = false,
  batchCount = 1,
  queuedTableCount = 0,
  onOpenNote,
  onDuplicateItem,
  onKeepAndPurgeRest,
  purgeRestCount = 0,
  onPushToTablePile,
  onSendToPurgatory,
  onRescueFromPurgatory,
  onBurnItem,
  onOpenWatermarkStudio,
  onBatchWatermark,
}) {
  const isFav = curation?.isFavorited?.(item);
  const isPin = curation?.isPinned?.(item);
  const isPurg = inPurgatoryView || curation?.isInPurgatory?.(item);
  const hasNote = Boolean(curation?.getNote?.(item));
  const favIcon = curation?.favIcon || "star";
  const isVideo = item.media_type === "video";

  const hasSunoLink = item?.audio_origin === "suno" || Boolean(resolveSunoBrowserUrl(item?.source_url));
  const openOpts = ["Track Info", "Explorer"];
  if (hasSunoLink) openOpts.push("Suno");
  if (item?.has_workflow) openOpts.push("ComfyUI");

  return [
    {
      id: "tile-fav",
      slot: 0,
      label: isFav ? "Unfav" : "Favorite",
      hint: isFav ? "Remove from Favorites (F)" : "Add to Favorites (F)",
      active: isFav,
      icon: <FavMark favIcon={favIcon} filled={isFav} size={17} />,
      onSelect: () => curation?.toggleFavorite?.(item),
    },
    {
      id: "tile-copy-png",
      slot: 1,
      label: "Clean PNG",
      hint: isVideo
        ? "Images only"
        : "Copy 1:1 original PNG (no metadata) • Hold Shift = Mark PNG",
      shiftLabel: batchCount > 1 && onBatchWatermark ? "Batch Mark" : "Mark PNG",
      shiftHint: isVideo
        ? "Images only"
        : batchCount > 1 && onBatchWatermark
        ? `Release to batch watermark ${batchCount} selected images into a 'watermark' subfolder`
        : "Release to copy PNG stamped with active Watermark preset",
      shiftIcon: <Sparkles size={16} />,
      shiftActive: true,
      disabled: isVideo,
      icon: <Copy size={16} />,
      onSelect: (ev) =>
        ev?.shiftKey
          ? batchCount > 1 && onBatchWatermark
            ? onBatchWatermark()
            : curation?.copyWatermarkedImage?.(item)
          : curation?.copyCleanImage?.(item),
    },
    ...(onKeepAndPurgeRest && purgeRestCount > 0
      ? [
          {
            id: "tile-keep-purge",
            slot: 2,
            label: batchCount > 1 ? `Keep ×${batchCount}` : "Keep Only",
            hint: `Keep ${
              batchCount > 1 ? `${batchCount} selected` : "this render"
            } & send ${purgeRestCount} others in stack to Purgatory • Hold Shift = Duplicate`,
            active: true,
            icon: <ShieldCheck size={16} />,
            shiftLabel: batchCount > 1 ? `Dup ×${batchCount}` : "Duplicate",
            shiftHint:
              batchCount > 1
                ? `Create clean file copies of ${batchCount} selected items in their folders`
                : "Create an exact clean file copy in the same folder (keeps workflow metadata)",
            shiftIcon: <CopyPlus size={16} />,
            shiftActive: false,
            onSelect: (ev) =>
              ev?.shiftKey ? onDuplicateItem?.(item) : onKeepAndPurgeRest?.(item),
          },
        ]
      : onDuplicateItem
      ? [
          {
            id: "tile-duplicate",
            slot: 2,
            label: batchCount > 1 ? `Dup ×${batchCount}` : "Duplicate",
            hint:
              batchCount > 1
                ? `Create clean file copies of ${batchCount} selected items in their folders`
                : "Create an exact clean file copy in the same folder (keeps workflow metadata; skips Fav/Pin/Note)",
            icon: <CopyPlus size={16} />,
            onSelect: () => onDuplicateItem?.(item),
          },
        ]
      : []),
    {
      id: "tile-open",
      slot: 3,
      label: "Open",
      hint:
        resolveComfyInfo(comfyState ?? comfyOnline).enabled
          ? "Open in Explorer, Browser or ComfyUI"
          : "Open in Explorer or Browser",
      icon: <ExternalLink size={16} />,
      children: makeOpenSubmenu(item, comfyState ?? comfyOnline, curation, onOpenWatermarkStudio),
    },
    ...(isPurg
      ? [
          {
            id: "tile-burn",
            slot: 4,
            label: batchCount > 1 ? `Del ×${batchCount}` : "Delete",
            hint:
              batchCount > 1
                ? `Permanently delete ${batchCount} selected files from disk (Hold Shift = instant)`
                : "Permanently delete file from disk (Hold Shift = instant)",
            shiftLabel: batchCount > 1 ? `Del ×${batchCount}!` : "Del Now!",
            shiftHint:
              batchCount > 1
                ? `Shift held: permanently Delete ${batchCount} files from disk immediately!`
                : "Shift held: permanently Delete file from disk immediately!",
            danger: true,
            requiresConfirm: true,
            confirmCaption:
              batchCount > 1
                ? `Click again to Delete ${batchCount} files • Shift = instant`
                : "Click again to Delete file • Shift = instant",
            icon: <Trash2 size={16} />,
            onSelect: () => onBurnItem?.(item),
          },
          {
            id: "tile-rescue",
            slot: 5,
            label: batchCount > 1 ? `Rescue ×${batchCount}` : "Rescue",
            hint:
              batchCount > 1
                ? `Return ${batchCount} selected prints safely to gallery`
                : "Return print safely to gallery",
            icon: <RotateCcw size={16} />,
            onSelect: () => onRescueFromPurgatory?.(item),
          },
        ]
      : [
          {
            id: "tile-purgatory",
            slot: 4,
            label: batchCount > 1 ? `Purg ×${batchCount}` : "Purgatory",
            hint:
              batchCount > 1
                ? `Move ${batchCount} selected prints to Purgatory (Hold Shift = Delete)`
                : "Move to Purgatory (Hold Shift = Delete)",
            shiftLabel: batchCount > 1 ? `Del ×${batchCount}!` : "Del Now!",
            shiftHint:
              batchCount > 1
                ? `Release to permanently Delete ${batchCount} selected files from disk!`
                : "Release to permanently Delete file from disk!",
            shiftIcon: <Trash2 size={16} />,
            shiftDanger: true,
            icon: <Flame size={16} />,
            onSelect: (ev) =>
              ev?.shiftKey ? onBurnItem?.(item) : onSendToPurgatory?.(item),
          },
        ]),
    ...(!isPurg && onPushToTablePile
      ? [
          {
            id: "tile-table-pile",
            slot: 5,
            label: batchCount > 1 ? `Pile ×${batchCount}` : "Pile & Go",
            hint:
              queuedTableCount > 0
                ? `Throw to Table Pile (+ ${queuedTableCount} queued) & switch now • Hold Shift = stage only`
                : batchCount > 1
                ? `Push ${batchCount} prints to Table Pile & switch now • Hold Shift = stage only`
                : "Push to Table Pile & switch now • Hold Shift = stage only",
            shiftLabel: batchCount > 1 ? `+ Pile ×${batchCount}` : "+ To Pile",
            shiftHint:
              batchCount > 1
                ? `Stage ${batchCount} prints for Table Pile without leaving this view`
                : queuedTableCount > 0
                ? `Stage for Table Pile (${queuedTableCount} queued) without leaving this view`
                : "Stage for Table Pile without leaving this view",
            active: queuedTableCount > 0,
            shiftActive: true,
            icon: <Layers size={16} />,
            onSelect: (ev) => onPushToTablePile?.(item, { stageOnly: Boolean(ev?.shiftKey) }),
          },
        ]
      : []),
    {
      id: "tile-pin",
      slot: 6,
      label: isPin ? "Unpin" : "Pin Top",
      hint: isPin ? "Unpin from top of list" : "Pin to top regardless of sort",
      active: isPin,
      icon: <Pin size={16} />,
      onSelect: () => curation?.togglePin?.(item),
    },
    {
      id: "tile-note",
      slot: 7,
      label: hasNote ? "Edit Note" : "Add Note",
      hint: "Jot personal note on this render",
      active: hasNote,
      icon: <StickyNote size={16} />,
      onSelect: () => onOpenNote?.(item),
    },
  ];
}

/**
 * Menu 1D — Collapsed Burst Stack Right-Click (Clean 12:00 Open / 6:00 Purge)
 */
export function buildBurstStackRadialItems({
  stackItem,
  onOpenStack,
  onPurgeStack,
  onBurnStack,
}) {
  const members = Array.isArray(stackItem?._stackItems) ? stackItem._stackItems : [];
  const count = members.length;
  return [
    {
      id: "stack-open",
      slot: 0,
      label: `Open ×${count}`,
      hint: `Step inside stack of ${count} matching-prompt variations`,
      active: true,
      icon: <Layers size={17} />,
      onSelect: () => onOpenStack?.(stackItem),
    },
    {
      id: "stack-purge",
      slot: 4,
      label: `Purge ×${count}`,
      hint: `Move all ${count} renders in stack to Purgatory (Hold Shift = Delete from SSD)`,
      shiftLabel: `Burn ×${count}!`,
      shiftHint: `Release to permanently Delete all ${count} files from disk!`,
      shiftIcon: <Trash2 size={16} />,
      shiftDanger: true,
      danger: true,
      icon: <Flame size={16} />,
      onSelect: (ev) => (ev?.shiftKey ? onBurnStack?.(members) : onPurgeStack?.(members)),
    },
  ];
}

/**
 * Menu 1C — Duplicate Finder Copy Card Right-Click (8-slot compass; 3:00 & 9:00 open)
 */
export function buildDuplicatesTileRadialItems({
  item,
  copyCount = 2,
  isMusic = false,
  isTrackPlaying = false,
  curation,
  comfyOnline,
  comfyState,
  onInspect,
  onToggleTrackPlay,
  onKeepOnlyThis,
  onSendToPurgatory,
  onBurnItem,
  onOpenNote,
  onOpenTrackStudio,
}) {
  const isFav = curation?.isFavorited?.(item);
  const hasNote = Boolean(curation?.getNote?.(item));
  const favIcon = curation?.favIcon || "star";
  const othersCount = Math.max(1, copyCount - 1);

  const hasSunoLink = item?.audio_origin === "suno" || Boolean(resolveSunoBrowserUrl(item?.source_url));
  const openOpts = ["Track Info", "Explorer"];
  if (hasSunoLink) openOpts.push("Suno");
  if (item?.has_workflow) openOpts.push("ComfyUI");

  return [
    {
      id: "tile-fav",
      slot: 0,
      label: isFav ? "Unfav" : "Favorite",
      hint: isFav ? "Remove from Favorites (F)" : "Add to Favorites (F)",
      active: isFav,
      icon: <FavMark favIcon={favIcon} filled={isFav} size={17} />,
      onSelect: () => curation?.toggleFavorite?.(item),
    },
    isMusic
      ? {
          id: "dup-play",
          slot: 1,
          label: isTrackPlaying ? "Pause" : "Play",
          hint: isTrackPlaying ? "Pause this copy" : "Play this copy now",
          active: isTrackPlaying,
          icon: isTrackPlaying ? <Pause size={16} /> : <Play size={16} />,
          onSelect: () => onToggleTrackPlay?.(item),
        }
      : {
          id: "dup-inspect",
          slot: 1,
          label: "Inspect",
          hint: "Open full-resolution Lightbox for this duplicate group",
          icon: <ZoomIn size={16} />,
          onSelect: () => onInspect?.(item),
        },
    {
      id: "tile-open",
      slot: 3,
      label: "Open",
      hint: isMusic
        ? "Track Info, Explorer" + (item?.has_workflow ? " or ComfyUI" : "")
        : resolveComfyInfo(comfyState ?? comfyOnline).enabled
        ? "Open in Explorer, Browser or ComfyUI"
        : "Open in Explorer or Browser",
      icon: <ExternalLink size={16} />,
      children: isMusic
        ? makeMusicOpenSubmenu(item, comfyState ?? comfyOnline, curation, onOpenTrackStudio)
        : makeOpenSubmenu(item, comfyState ?? comfyOnline, curation),
    },
    {
      id: "dup-purgatory",
      slot: 4,
      label: "Purgatory",
      hint: "Move this copy to Purgatory (Hold Shift = Delete)",
      shiftLabel: "Del Now!",
      shiftHint: "Release to permanently delete this copy (2-step confirm)",
      shiftIcon: <Trash2 size={16} />,
      shiftDanger: true,
      icon: <Flame size={16} />,
      onSelect: (ev) =>
        ev?.shiftKey ? onBurnItem?.(item) : onSendToPurgatory?.(item),
    },
    {
      id: "dup-keep-only",
      slot: 5,
      label: "Keep Only",
      hint: `Keep this file & send the other ${othersCount} duplicate(s) to Purgatory (Hold Shift = Burn)`,
      shiftLabel: "Keep · Burn!",
      shiftHint: `Release to PERMANENTLY ERASE the other ${othersCount} duplicate(s) (2-step confirm)`,
      shiftIcon: <Trash2 size={16} />,
      shiftDanger: true,
      icon: <ShieldCheck size={16} />,
      onSelect: (ev) => onKeepOnlyThis?.(item, Boolean(ev?.shiftKey)),
    },
    {
      id: "tile-note",
      slot: 7,
      label: hasNote ? "Edit Note" : "Add Note",
      hint: "Jot personal note on this file",
      active: hasNote,
      icon: <StickyNote size={16} />,
      onSelect: () => onOpenNote?.(item),
    },
  ];
}

/**
 * Menu 2B — Duplicate Finder Empty Stage Right-Click (8-slot compass, cardinals 12/3/6/9 + 10:30)
 */
export function buildDuplicatesStageRadialItems({
  activeTab = "visual",
  sortBy = "wasted",
  onChangeTab,
  onChangeSort,
  onToggleCustomize,
  onRescan,
  onExit,
}) {
  const isMusic = activeTab === "music";
  return [
    {
      id: "dup-stage-customize",
      slot: 0,
      label: "Customize",
      hint: "Open Duplicate Finder display & filename settings",
      icon: <SlidersHorizontal size={16} />,
      onSelect: () => onToggleCustomize?.(),
    },
    {
      id: "dup-stage-tab",
      slot: 2,
      label: isMusic ? "Visual" : "Music",
      hint: isMusic ? "Switch to Visual duplicates tab" : "Switch to Music duplicates tab",
      icon: isMusic ? <Image size={16} /> : <Music2 size={16} />,
      onSelect: () => onChangeTab?.(isMusic ? "visual" : "music"),
    },
    {
      id: "dup-stage-sort",
      slot: 4,
      label: "Sort",
      hint: "Change duplicate group sort order",
      icon: <ArrowUpDown size={16} />,
      children: [
        {
          id: "dup-sort-wasted",
          label: "Wasted",
          active: sortBy === "wasted",
          icon: <Layers size={15} />,
          onSelect: () => onChangeSort?.("wasted"),
        },
        {
          id: "dup-sort-size",
          label: "File Size",
          active: sortBy === "size",
          icon: <ArrowUpDown size={15} />,
          onSelect: () => onChangeSort?.("size"),
        },
        {
          id: "dup-sort-copies",
          label: "Copies ×N",
          active: sortBy === "copies",
          icon: <Copy size={15} />,
          onSelect: () => onChangeSort?.("copies"),
        },
      ],
    },
    {
      id: "dup-stage-rescan",
      slot: 6,
      label: "Rescan",
      hint: "Force fresh SHA-256 scan across all roots",
      icon: <RefreshCw size={16} />,
      onSelect: () => onRescan?.(),
    },
    {
      id: "dup-stage-exit",
      slot: 7,
      label: "Exit",
      hint: "Exit Duplicate Finder back to gallery (Esc)",
      icon: <ArrowLeft size={16} />,
      onSelect: () => onExit?.(),
    },
  ];
}

/**
 * Menu 2 — Empty Stage / Background Right-Click (8-slot compass: Cardinals 12/3/6/9 + 10:30)
 */
export function buildStageRadialItems({
  appMode,
  isPaused,
  showMetadata,
  musicCfg,
  audioPlaying = false,
  hasCurrentTrack = false,
  sortBy,
  searchFavOnly,
  curation,
  onToggleCustomize,
  onSwitchMode,
  onTogglePause,
  onToggleLabels,
  onToggleAudioPlayback,
  onNextAudioTrack,
  playlists = [],
  hasAudioTracks = false,
  hasResumeTrack = false,
  onPlayPlaylist,
  onOpenBigPlayer,
  onToggleCoverArt,
  onChangeMusicLayout,
  onChangeSort,
  onReshuffle,
  onToggleSearchFav,
  onOpenFolderTree,
}) {
  const favIcon = curation?.favIcon || "star";
  const isClassic = appMode === "classic";
  const isMusic = appMode === "music";

  const modeChildren = [
    {
      id: "mode-classic",
      label: "Classic",
      active: appMode === "classic",
      icon: <LayoutGrid size={15} />,
      onSelect: () => onSwitchMode("classic"),
    },
    {
      id: "mode-conveyor",
      label: "Conveyor",
      active: appMode === "conveyor",
      icon: <GitCommitHorizontal size={15} />,
      onSelect: () => onSwitchMode("conveyor"),
    },
    {
      id: "mode-slideshow",
      label: "Slideshow",
      active: appMode === "slideshow",
      icon: <Presentation size={15} />,
      onSelect: () => onSwitchMode("slideshow"),
    },
    {
      id: "mode-wall",
      label: "Wall",
      active: appMode === "wall",
      icon: <Layers size={15} />,
      onSelect: () => onSwitchMode("wall"),
    },
    {
      id: "mode-music",
      label: "Music",
      active: appMode === "music",
      icon: <Music2 size={15} />,
      onSelect: () => onSwitchMode("music"),
    },
  ];

  const sortChildren = isMusic
    ? [
        {
          id: "sort-newest",
          label: "Newest",
          active: sortBy === "newest" || !sortBy,
          icon: <Clock size={15} />,
          onSelect: () => onChangeSort("newest"),
        },
        {
          id: "sort-oldest",
          label: "Oldest",
          active: sortBy === "oldest",
          icon: <Clock size={15} />,
          onSelect: () => onChangeSort("oldest"),
        },
        {
          id: "sort-az",
          label: "Title A–Z",
          active: sortBy === "az" || sortBy === "name",
          icon: <FileText size={15} />,
          onSelect: () => onChangeSort("az"),
        },
        {
          id: "sort-za",
          label: "Title Z–A",
          active: sortBy === "za",
          icon: <FileText size={15} />,
          onSelect: () => onChangeSort("za"),
        },
        {
          id: "sort-duration",
          label: "Longest",
          active: sortBy === "duration",
          icon: <Music2 size={15} />,
          onSelect: () => onChangeSort("duration"),
        },
      ]
    : [
        {
          id: "sort-shuffle",
          label: "Shuffle",
          active: sortBy === "shuffle",
          icon: <Shuffle size={15} />,
          onSelect: () => {
            onChangeSort("shuffle");
            onReshuffle?.();
          },
        },
        {
          id: "sort-newest",
          label: "Newest",
          active: sortBy === "newest",
          icon: <Clock size={15} />,
          onSelect: () => onChangeSort("newest"),
        },
        {
          id: "sort-oldest",
          label: "Oldest",
          active: sortBy === "oldest",
          icon: <Clock size={15} />,
          onSelect: () => onChangeSort("oldest"),
        },
        {
          id: "sort-name",
          label: "Name",
          active: sortBy === "name",
          icon: <FileText size={15} />,
          onSelect: () => onChangeSort("name"),
        },
      ];

  const playerSubmenuChildren = [
    {
      id: "stage-player-toggle",
      label: audioPlaying ? "Pause" : "Play",
      hint: audioPlaying
        ? "Pause current track"
        : hasCurrentTrack
        ? "Resume active track"
        : hasResumeTrack
        ? "Resume where you stopped last session"
        : "Start playing Music Vault",
      active: audioPlaying,
      icon: audioPlaying ? <Pause size={15} /> : <Play size={15} />,
      onSelect: () => onToggleAudioPlayback?.(),
    },
    {
      id: "stage-player-next",
      label: "Next",
      hint: "Skip to next track in queue",
      disabled: !hasCurrentTrack,
      icon: <SkipForward size={15} />,
      onSelect: () => onNextAudioTrack?.(),
    },
    {
      id: "stage-player-playlists",
      label: "Playlists",
      disabled: !Array.isArray(playlists) || playlists.length === 0,
      hint:
        !Array.isArray(playlists) || playlists.length === 0
          ? "No playlists yet — create one in Music Vault"
          : `Spin ${playlists.length} playlist${playlists.length === 1 ? "" : "s"} (Click: Play · Shift: +Queue)`,
      carouselTitle: "Player",
      icon: <ListMusic size={15} />,
      carouselChildren: (Array.isArray(playlists) ? playlists : []).map((pl) => {
        const shortLabel = pl.name.length > 13 ? `${pl.name.slice(0, 12)}…` : pl.name;
        const count = Array.isArray(pl.track_ids) ? pl.track_ids.length : 0;
        return {
          id: `stage-pl-${pl.id}`,
          label: shortLabel,
          hint: `Play "${pl.name}" (${count} track${count === 1 ? "" : "s"}) • Shift = +Queue`,
          icon: <Play size={14} />,
          shiftLabel: `+ ${shortLabel}`,
          shiftHint: `Shift: Append "${pl.name}" to Queue`,
          shiftIcon: <ListPlus size={14} />,
          shiftActive: true,
          onSelect: (ev) => onPlayPlaylist?.(pl, Boolean(ev?.shiftKey)),
        };
      }),
    },
    {
      id: "stage-player-deck",
      label: "Deck",
      hint: "Open Studio Player • Hold Shift = Playlists tab",
      icon: <Disc3 size={15} />,
      shiftLabel: "Open Lists",
      shiftHint: "Open Studio Player directly on Playlists tab",
      shiftIcon: <ListMusic size={15} />,
      shiftActive: true,
      onSelect: (ev) => onOpenBigPlayer?.(Boolean(ev?.shiftKey)),
    },
  ];

  if (isMusic) {
    const showCovers = musicCfg?.showCoverArt !== false;
    const cardStyle = musicCfg?.cardStyle || "record_2_3";
    return [
      {
        id: "stage-customize",
        slot: 0,
        label: "Customize",
        hint: "Open Music layout & card settings",
        icon: <SlidersHorizontal size={16} />,
        onSelect: onToggleCustomize,
      },
      {
        id: "stage-mode",
        slot: 1,
        label: "Mode",
        hint: "Switch gallery or Music mode",
        icon: <Layers size={16} />,
        children: modeChildren,
      },
      {
        id: "stage-player",
        slot: 2,
        label: "Player",
        hint: audioPlaying
          ? "Music Player (Playing) · Play/Pause, Next, Playlists, Deck"
          : "Music Player · Resume, Playlists & Studio Deck",
        active: audioPlaying,
        icon: audioPlaying ? <Pause size={16} /> : <Play size={16} />,
        children: playerSubmenuChildren,
      },
      {
        id: "stage-covers",
        slot: 3,
        label: showCovers ? "Covers" : "Vinyl",
        hint: showCovers
          ? "Show HammelArt Vinyl discs instead of cover art"
          : "Show embedded song cover art",
        active: showCovers,
        icon: <Disc3 size={16} />,
        onSelect: onToggleCoverArt,
      },
      {
        id: "stage-sort",
        slot: 4,
        label: "Sort",
        hint: "Change track sort order",
        icon: <ArrowUpDown size={16} />,
        children: sortChildren,
      },
      {
        id: "stage-music-layout",
        slot: 5,
        label: "Layout",
        hint: "Switch 2:3 Record, 1:1 Sleeve, Pure Cover or Detail List",
        icon: <LayoutGrid size={16} />,
        children: [
          {
            id: "ml-record",
            label: "2:3 Card",
            active: cardStyle === "record_2_3",
            icon: <Square size={15} />,
            onSelect: () => onChangeMusicLayout?.("record_2_3"),
          },
          {
            id: "ml-sleeve",
            label: "1:1 Sleeve",
            active: cardStyle === "sleeve_1_1",
            icon: <LayoutGrid size={15} />,
            onSelect: () => onChangeMusicLayout?.("sleeve_1_1"),
          },
          {
            id: "ml-pure",
            label: "Pure Art",
            active: cardStyle === "pure_cover",
            icon: <Image size={15} />,
            onSelect: () => onChangeMusicLayout?.("pure_cover"),
          },
          {
            id: "ml-detail",
            label: "Detail List",
            active: cardStyle === "detail_list",
            icon: <List size={15} />,
            onSelect: () => onChangeMusicLayout?.("detail_list"),
          },
        ],
      },
      {
        id: "stage-fav",
        slot: 6,
        label: "Favorites",
        hint: searchFavOnly ? "Show all tracks" : "Filter view to Music Favorites",
        active: searchFavOnly,
        icon: <FavMark favIcon={favIcon} filled={searchFavOnly} size={17} />,
        onSelect: onToggleSearchFav,
      },
      {
        id: "stage-tree",
        slot: 7,
        label: "Folders",
        hint: "Open Master Folder Tree & Combos",
        icon: <FolderTree size={16} />,
        onSelect: onOpenFolderTree,
      },
    ];
  }

  return [
    {
      id: "stage-customize",
      slot: 0,
      label: "Customize",
      hint: "Open settings & FX drawer",
      icon: <SlidersHorizontal size={16} />,
      onSelect: onToggleCustomize,
    },
    {
      id: "stage-mode",
      slot: 1,
      label: "Mode",
      hint: "Switch gallery engine",
      icon: <Layers size={16} />,
      children: modeChildren,
    },
    ...(hasAudioTracks || hasCurrentTrack
      ? [
          {
            id: "stage-player",
            slot: 2,
            label: "Player",
            hint: audioPlaying
              ? "Music Player (Playing) · Play/Pause, Next, Playlists, Deck"
              : "Music Player · Resume, Playlists & Studio Deck",
            active: audioPlaying,
            icon: audioPlaying ? <Pause size={16} /> : <Music2 size={16} />,
            children: playerSubmenuChildren,
          },
        ]
      : []),
    isClassic
      ? {
          id: "stage-labels",
          slot: 3,
          label: "Labels",
          hint: showMetadata ? "Hide card badges & metadata" : "Show card badges & metadata",
          active: showMetadata,
          icon: <Tag size={16} />,
          onSelect: onToggleLabels,
        }
      : {
          id: "stage-pause",
          slot: 3,
          label: isPaused ? "Play" : "Pause",
          hint: isPaused ? "Resume motion" : "Pause motion",
          active: isPaused,
          icon: isPaused ? <Play size={16} /> : <Pause size={16} />,
          onSelect: onTogglePause,
        },
    {
      id: "stage-sort",
      slot: 4,
      label: "Sort",
      hint: "Shuffle or change sort order",
      icon: <ArrowUpDown size={16} />,
      children: sortChildren,
    },
    {
      id: "stage-fav",
      slot: 6,
      label: "Favorites",
      hint: searchFavOnly ? "Show all renders" : "Filter active view to Favorites",
      active: searchFavOnly,
      icon: <FavMark favIcon={favIcon} filled={searchFavOnly} size={17} />,
      onSelect: onToggleSearchFav,
    },
    {
      id: "stage-tree",
      slot: 7,
      label: "Folders",
      hint: "Open Master Folder Tree & Combos",
      icon: <FolderTree size={16} />,
      onSelect: onOpenFolderTree,
    },
  ];
}

/**
 * Menu 3 — Lightbox Right-Click (8-slot compass: Detailed viewer + curation actions)
 */
export function buildLightboxRadialItems({
  item,
  curation,
  comfyOnline,
  comfyState,
  isZoomed,
  pureView,
  batchCount = 1,
  onResetFit,
  onZoom1to1,
  onToggleInspector,
  onTogglePureView,
  onSendToPurgatory,
  onRescueFromPurgatory,
  onBurnItem,
  onOpenWatermarkStudio,
  onBatchWatermark,
}) {
  const isFav = curation?.isFavorited?.(item);
  const isPin = curation?.isPinned?.(item);
  const isPurg = Boolean(curation?.isInPurgatory?.(item));
  const favIcon = curation?.favIcon || "star";
  const isVideo = item.media_type === "video";

  const copySubs = [
    ...(item.raw_prompt
      ? [
          {
            id: "lb-copy-pos",
            label: "Prompt",
            icon: <FileText size={15} />,
            onSelect: () => {
              navigator.clipboard?.writeText(item.raw_prompt);
              curation?.showToast?.("Copied positive prompt");
            },
          },
        ]
      : []),
    ...(item.seed
      ? [
          {
            id: "lb-copy-seed",
            label: "Seed",
            icon: <Sparkles size={15} />,
            onSelect: () => {
              navigator.clipboard?.writeText(String(item.seed));
              curation?.showToast?.(`Copied seed ${item.seed}`);
            },
          },
        ]
      : []),
    ...(item.model_short || item.model
      ? [
          {
            id: "lb-copy-model",
            label: "Model",
            icon: <Cpu size={15} />,
            onSelect: () => {
              navigator.clipboard?.writeText(String(item.model_short || item.model));
              curation?.showToast?.("Copied model name");
            },
          },
        ]
      : []),
  ];

  return [
    {
      id: "lb-fav",
      slot: 0,
      label: isFav ? "Unfav" : "Favorite",
      hint: "Toggle Favorite (F)",
      active: isFav,
      icon: <FavMark favIcon={favIcon} filled={isFav} size={17} />,
      onSelect: () => curation?.toggleFavorite?.(item),
    },
    {
      id: "lb-clean-png",
      slot: 1,
      label: "Clean PNG",
      hint: isVideo ? "Images only" : "Copy 1:1 PNG (no metadata) • Hold Shift = Mark PNG",
      shiftLabel: batchCount > 1 && onBatchWatermark ? "Batch Mark" : "Mark PNG",
      shiftHint: isVideo
        ? "Images only"
        : batchCount > 1 && onBatchWatermark
        ? `Release to batch watermark ${batchCount} selected images into a 'watermark' subfolder`
        : "Release to copy PNG stamped with active Watermark preset",
      shiftIcon: <Sparkles size={16} />,
      shiftActive: true,
      disabled: isVideo,
      icon: <Copy size={16} />,
      onSelect: (ev) =>
        ev?.shiftKey
          ? batchCount > 1 && onBatchWatermark
            ? onBatchWatermark()
            : curation?.copyWatermarkedImage?.(item)
          : curation?.copyCleanImage?.(item),
    },
    {
      id: "lb-copy-meta",
      slot: 2,
      label: "Copy Info",
      hint: copySubs.length ? "Prompt, Seed or Model" : "No metadata on file",
      disabled: copySubs.length === 0,
      icon: <FileText size={16} />,
      children: copySubs,
    },
    {
      id: "lb-open",
      slot: 3,
      label: "Open",
      hint:
        resolveComfyInfo(comfyState ?? comfyOnline).enabled
          ? "Explorer, Browser or ComfyUI"
          : "Explorer or Browser",
      icon: <ExternalLink size={16} />,
      children: makeOpenSubmenu(item, comfyState ?? comfyOnline, curation, onOpenWatermarkStudio),
    },
    ...(isPurg
      ? [
          {
            id: "lb-burn",
            slot: 4,
            label: "Delete",
            hint: "Permanently delete file from disk (Hold Shift = instant)",
            shiftLabel: "Del Now!",
            shiftHint: "Shift held: permanently Delete file from disk immediately!",
            danger: true,
            requiresConfirm: true,
            confirmCaption: "Click again to Delete file • Shift = instant",
            icon: <Trash2 size={16} />,
            onSelect: () => onBurnItem?.(item),
          },
          {
            id: "lb-rescue",
            slot: 5,
            label: "Rescue",
            hint: "Return print safely to gallery",
            icon: <RotateCcw size={16} />,
            onSelect: () => onRescueFromPurgatory?.(item),
          },
        ]
      : [
          {
            id: "lb-purgatory",
            slot: 4,
            label: "Purgatory",
            hint: "Move to Purgatory (Hold Shift = Delete)",
            shiftLabel: "Del Now!",
            shiftHint: "Release to permanently Delete file from disk!",
            shiftIcon: <Trash2 size={16} />,
            shiftDanger: true,
            icon: <Flame size={16} />,
            onSelect: (ev) =>
              ev?.shiftKey ? onBurnItem?.(item) : onSendToPurgatory?.(item),
          },
        ]),
    {
      id: "lb-pin",
      slot: 6,
      label: isPin ? "Unpin" : "Pin Top",
      hint: isPin ? "Unpin from top" : "Pin to top of gallery",
      active: isPin,
      icon: <Pin size={16} />,
      onSelect: () => curation?.togglePin?.(item),
    },
    {
      id: "lb-view",
      slot: 7,
      label: "View",
      hint: "Notes, 1:1 Zoom or Pure View",
      icon: <SlidersHorizontal size={16} />,
      children: [
        {
          id: "lb-view-info",
          label: "Notes & FX",
          icon: <StickyNote size={15} />,
          onSelect: onToggleInspector,
        },
        ...(!isVideo
          ? [
              {
                id: "lb-view-zoom",
                label: isZoomed ? "Fit View" : "1:1 Zoom",
                icon: <Maximize2 size={15} />,
                onSelect: isZoomed ? onResetFit : onZoom1to1,
              },
            ]
          : []),
        {
          id: "lb-view-pure",
          label: pureView ? "Show HUD" : "Pure View",
          icon: <EyeOff size={15} />,
          onSelect: onTogglePureView,
        },
      ],
    },
  ];
}

export function buildTablePileDeskRadialItems({
  deskSurface = "warm_studio_oak_hammelart",
  deskVignette = 42,
  throwFrom = "random",
  messiness = 62,
  pinnedCount = 0,
  looseCount = 0,
  effectivePaused = false,
  isFullscreen = false,
  onPatchParams,
  onTogglePause,
  onNext,
  onWipeDesk,
  onUnpinAll,
  onOpenDrawer,
}) {
  const isWood = deskSurface !== "ambient_halo";
  return [
    {
      id: "pile-surface",
      label: "Surface",
      hint: "Tabletop material or Ambient Halo",
      icon: <Image size={16} />,
      children: [
        {
          id: "pile-surf-branded",
          label: "Branded Oak",
          active: deskSurface === "warm_studio_oak_hammelart",
          icon: <Image size={15} />,
          onSelect: () => onPatchParams?.({ deskSurface: "warm_studio_oak_hammelart" }),
        },
        {
          id: "pile-surf-oak",
          label: "Clean Oak",
          active: deskSurface === "warm_studio_oak",
          icon: <Image size={15} />,
          onSelect: () => onPatchParams?.({ deskSurface: "warm_studio_oak" }),
        },
        {
          id: "pile-surf-halo",
          label: "Ambient Halo",
          active: deskSurface === "ambient_halo",
          icon: <Sparkles size={15} />,
          onSelect: () => onPatchParams?.({ deskSurface: "ambient_halo" }),
        },
      ],
    },
    {
      id: "pile-spot",
      label: "Spot Light",
      hint: isWood ? "Overhead studio lamp vignette" : "Switch to Wood surface first",
      disabled: !isWood,
      icon: <Sun size={16} />,
      children: [
        {
          id: "pile-spot-0",
          label: "Bright 0%",
          active: deskVignette < 10,
          icon: <Sun size={14} />,
          onSelect: () => onPatchParams?.({ deskVignette: 0 }),
        },
        {
          id: "pile-spot-25",
          label: "Soft 25%",
          active: deskVignette >= 10 && deskVignette < 35,
          icon: <Sun size={14} />,
          onSelect: () => onPatchParams?.({ deskVignette: 25 }),
        },
        {
          id: "pile-spot-42",
          label: "Studio 42%",
          active: deskVignette >= 35 && deskVignette < 60,
          icon: <Sun size={14} />,
          onSelect: () => onPatchParams?.({ deskVignette: 42 }),
        },
        {
          id: "pile-spot-70",
          label: "Moody 70%",
          active: deskVignette >= 60,
          icon: <Sun size={14} />,
          onSelect: () => onPatchParams?.({ deskVignette: 70 }),
        },
      ],
    },
    {
      id: "pile-throw",
      label: "Throw",
      hint: "Which table edge sheets fly in from",
      icon: <Compass size={16} />,
      children: [
        {
          id: "pile-th-random",
          label: "8-Way",
          active: throwFrom === "random",
          icon: <Compass size={14} />,
          onSelect: () => onPatchParams?.({ throwFrom: "random" }),
        },
        {
          id: "pile-th-bottom",
          label: "Bottom",
          active: throwFrom === "bottom",
          icon: <Compass size={14} />,
          onSelect: () => onPatchParams?.({ throwFrom: "bottom" }),
        },
        {
          id: "pile-th-sides",
          label: "Sides",
          active: throwFrom === "sides",
          icon: <Compass size={14} />,
          onSelect: () => onPatchParams?.({ throwFrom: "sides" }),
        },
        {
          id: "pile-th-top",
          label: "Top",
          active: throwFrom === "top",
          icon: <Compass size={14} />,
          onSelect: () => onPatchParams?.({ throwFrom: "top" }),
        },
      ],
    },
    {
      id: "pile-mess",
      label: "Scatter",
      hint: "Spread & landing angle randomness",
      icon: <Shuffle size={16} />,
      children: [
        {
          id: "pile-mess-25",
          label: "Neat 25%",
          active: messiness <= 35,
          icon: <Layers size={14} />,
          onSelect: () => onPatchParams?.({ messiness: 25 }),
        },
        {
          id: "pile-mess-62",
          label: "Natural 62%",
          active: messiness > 35 && messiness < 80,
          icon: <Shuffle size={14} />,
          onSelect: () => onPatchParams?.({ messiness: 62 }),
        },
        {
          id: "pile-mess-95",
          label: "Wild 95%",
          active: messiness >= 80,
          icon: <Sparkles size={14} />,
          onSelect: () => onPatchParams?.({ messiness: 95 }),
        },
      ],
    },
    {
      id: "pile-pause",
      label: effectivePaused ? "Resume" : "Pause",
      hint: effectivePaused ? "Resume auto-throwing" : "Pause throws cleanly",
      active: effectivePaused,
      icon: effectivePaused ? <Play size={16} /> : <Pause size={16} />,
      onSelect: onTogglePause,
    },
    {
      id: "pile-next",
      label: "Toss Next",
      hint: "Throw next print onto desk now",
      icon: <SkipForward size={16} />,
      onSelect: onNext,
    },
    {
      id: "pile-wipe",
      label: "Wipe",
      hint:
        looseCount > 0
          ? "Blow away all untaped sheets (keeps taped prints)"
          : "No loose untaped prints on desk",
      disabled: looseCount === 0,
      icon: <Wind size={16} />,
      onSelect: onWipeDesk,
    },
    ...(pinnedCount > 0
      ? [
          {
            id: "pile-unpin-all",
            label: `Unpin (${pinnedCount})`,
            hint: "Release all pinned prints back into rotation",
            icon: <PinOff size={16} />,
            onSelect: onUnpinAll,
          },
        ]
      : !isFullscreen && onOpenDrawer
      ? [
          {
            id: "pile-drawer",
            label: "Full Setup",
            hint: "Open Customize Drawer sliders",
            icon: <SlidersHorizontal size={16} />,
            onSelect: onOpenDrawer,
          },
        ]
      : []),
  ];
}

export function buildTablePileCardRadialItems({
  sizeKey = "M",
  sizeScale = 1.0,
  permaPinned = false,
  paperBorder = true,
  borderThickness = 14,
  paperTone = "cotton",
  allowInspect = false,
  onSetCardSize,
  onSetCardSizeScale,
  onWipeCard,
  onTogglePermaPin,
  onPopTop,
  onStraighten,
  onInspectCard,
  onPatchParams,
}) {
  const pct = Math.round(Number(sizeScale || 1.0) * 100);
  return [
    {
      id: "pilec-size",
      label: `Size ${pct}%`,
      hint: "Drag the curved slider • Scroll or dbl-click for 100%",
      icon: <Maximize2 size={16} />,
      arcSlider: {
        min: 0.32,
        max: 1.56,
        step: 0.01,
        defaultValue: 1.0,
        value: Number(sizeScale || 1.0),
        ticks: [0.4, 0.72, 1.0, 1.28, 1.56],
        minLabel: "32%",
        maxLabel: "156%",
        bubbleLabel: (v) => `Size ${Math.round(Number(v) * 100)}%`,
        formatValue: (v) => `Print Size: ${Math.round(Number(v) * 100)}%`,
        onChange: (v, isFinal) => {
          if (onSetCardSizeScale) {
            onSetCardSizeScale(v, isFinal);
          } else if (onSetCardSize) {
            const key = v < 0.86 ? "S" : v < 1.14 ? "M" : v < 1.42 ? "L" : "XL";
            onSetCardSize(key);
          }
        },
        onCommit: (v) => onSetCardSizeScale?.(v, true),
      },
    },
    {
      id: "pilec-wipe",
      label: "Wipe",
      hint: permaPinned
        ? "Untape & blow this print off the desk"
        : "Blow this print off the desk",
      icon: <Wind size={16} />,
      onSelect: onWipeCard,
    },
    {
      id: "pilec-perma",
      label: permaPinned ? "Taped" : "Tape",
      hint: permaPinned
        ? "Scotch-taped permanently across reloads (click to remove tape)"
        : "Scotch-tape permanently at this exact spot & size",
      active: permaPinned,
      icon: <Sticker size={16} />,
      onSelect: onTogglePermaPin,
    },
    {
      id: "pilec-matte",
      label: paperBorder ? "Matte On" : "Matte Off",
      hint: "Toggle archival paper passepartout border",
      active: paperBorder,
      icon: <Square size={16} />,
      onSelect: () => onPatchParams?.({ paperBorder: !paperBorder }),
    },
    {
      id: "pilec-tone",
      label: "Paper",
      hint: paperBorder ? "Lithography paper stock color" : "Enable Matte border first",
      disabled: !paperBorder,
      icon: <Palette size={16} />,
      children: [
        {
          id: "pilec-tone-cotton",
          label: "Cotton",
          active: paperTone === "cotton",
          icon: <Palette size={14} />,
          onSelect: () => onPatchParams?.({ paperTone: "cotton" }),
        },
        {
          id: "pilec-tone-white",
          label: "Pure White",
          active: paperTone === "white",
          icon: <Palette size={14} />,
          onSelect: () => onPatchParams?.({ paperTone: "white" }),
        },
        {
          id: "pilec-tone-charcoal",
          label: "Charcoal",
          active: paperTone === "charcoal",
          icon: <Palette size={14} />,
          onSelect: () => onPatchParams?.({ paperTone: "charcoal" }),
        },
      ],
    },
    {
      id: "pilec-width",
      label: "Thickness",
      hint: paperBorder ? "Adjust passepartout matte thickness" : "Enable Matte border first",
      disabled: !paperBorder,
      icon: <SlidersHorizontal size={16} />,
      children: [
        {
          id: "pilec-w-6",
          label: "Slim 6px",
          active: borderThickness <= 9,
          icon: <Square size={13} />,
          onSelect: () => onPatchParams?.({ borderThickness: 6 }),
        },
        {
          id: "pilec-w-14",
          label: "Classic 14px",
          active: borderThickness > 9 && borderThickness <= 19,
          icon: <Square size={14} />,
          onSelect: () => onPatchParams?.({ borderThickness: 14 }),
        },
        {
          id: "pilec-w-24",
          label: "Gallery 24px",
          active: borderThickness > 19 && borderThickness <= 29,
          icon: <Square size={15} />,
          onSelect: () => onPatchParams?.({ borderThickness: 24 }),
        },
        {
          id: "pilec-w-34",
          label: "Bold 34px",
          active: borderThickness > 29,
          icon: <Square size={16} />,
          onSelect: () => onPatchParams?.({ borderThickness: 34 }),
        },
      ],
    },
    {
      id: "pilec-arrange",
      label: "Arrange",
      hint: "Pop top, straighten tilt, or inspect",
      icon: <Layers size={16} />,
      children: [
        ...(!permaPinned
          ? [
              {
                id: "pilec-arr-top",
                label: "Bring Top",
                icon: <Layers size={14} />,
                onSelect: onPopTop,
              },
            ]
          : []),
        {
          id: "pilec-arr-level",
          label: "Level 0°",
          icon: <RotateCcw size={14} />,
          onSelect: onStraighten,
        },
        ...(allowInspect
          ? [
              {
                id: "pilec-arr-lb",
                label: "Lightbox",
                icon: <Maximize2 size={14} />,
                onSelect: onInspectCard,
              },
            ]
          : []),
      ],
    },
  ];
}
