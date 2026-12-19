import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  CheckCircle2,
  Copy,
  Disc3,
  Film,
  Flame,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  ZoomIn,
} from "lucide-react";
import { matchesSearchQuery } from "../utils/presets";
import { useCuration } from "../utils/curation";
import { isItemMutedInView } from "../utils/folderRules";
import { formatAudioTime, getAudioCoverUrl } from "../utils/audioPlayer";
import { getThumbnailUrl, itemKey } from "../utils/lightboxFlight";

export const DEFAULT_DUPLICATES_CFG = {
  filenameMode: "middle", // "middle" | "wrap" | "scroll"
  cardSize: "normal", // "compact" | "normal" | "large"
  sortBy: "wasted", // "wasted" | "size" | "copies"
  hoverFX: "pop_tilt", // "glow" | "pop" | "tilt" | "pop_tilt" | "bounce"
  freezeOrder: true,
  showShiftHint: true,
};

function formatBytesPrecise(bytes) {
  const b = Number(bytes) || 0;
  if (b <= 0) return "0 B";
  if (b < 1024) return `${b} B`;
  const kb = b / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function middleTruncateFilename(name, maxChars = 24) {
  const s = String(name || "");
  if (s.length <= maxChars) return s;
  const dot = s.lastIndexOf(".");
  const tailLen = dot > 0 ? Math.max(10, Math.min(14, s.length - dot + 6)) : 10;
  const headLen = Math.max(6, maxChars - tailLen - 1);
  if (headLen + tailLen + 1 >= s.length) return s;
  return `${s.slice(0, headLen)}…${s.slice(s.length - tailLen)}`;
}

function buildSearchBlob(it, world, notesMap) {
  const key = itemKey(it);
  const note = notesMap?.[key] || "";
  if (world === "music") {
    return `${it.filename || ""} ${it.title || ""} ${it.artist || ""} ${it.album || ""} ${
      it.genre || ""
    } ${it.subfolder || ""} ${it.root_label || ""} ${note}`;
  }
  return `${it.filename || ""} ${it.search_blob || ""} ${it.raw_prompt || ""} ${
    it.model || ""
  } ${it.model_short || ""} ${it.seed || ""} ${it.subfolder || ""} ${it.root_label || ""} ${note}`;
}

function formatFolderPath(it, showRootLabel) {
  const sub = it?.subfolder && it.subfolder !== "(Root)" ? it.subfolder : "(Root)";
  if (showRootLabel && it?.root_label) {
    return `${it.root_label} / ${sub}`;
  }
  return sub;
}

export default function DuplicatesView({
  rawItems = [],
  audioTracks = [],
  roots = [],
  purgatorySet = null,
  notesMap = null,
  search = "",
  activeTab = "visual",
  onChangeTab,
  onExit,
  cfg = DEFAULT_DUPLICATES_CFG,
  patchCfg,
  scanData = null,
  onRescan,
  onSendToPurgatory,
  onBurnItems,
  onInspect,
  onPlayTrack,
  audioPlayer = null,
  musicShowCoverArt = true,
  onHoverFolderTargets,
  hoverFolderGlow = true,
  radialLocked = false,
  radialBurnRequest = null,
  onClearRadialBurnRequest,
  vanishingKeys = null,
  busy = false,
}) {
  const curation = useCuration();
  const folderRules = curation?.folderRules;
  const bypassFolderRules = curation?.bypassFolderRules;
  const [shiftHeld, setShiftHeld] = useState(false);

  // Two-stage permanent deletion confirmation payload:
  // { mode: "keep_only" | "single", keptItem?: object, targets: object[], stage: 1 | 2 }
  const [burnConfirm, setBurnConfirm] = useState(null);

  const tab = activeTab === "music" ? "music" : "visual";
  const multiRoot = roots.length > 1;
  const filenameMode = cfg?.filenameMode || "middle";
  const cardSize = cfg?.cardSize || "normal";
  const sortBy = cfg?.sortBy || "wasted";
  const hoverFX = cfg?.hoverFX || "pop_tilt";
  const wantsTilt = hoverFX === "tilt" || hoverFX === "pop_tilt";
  const freezeOrder = cfg?.freezeOrder !== false;
  const showShiftHint = cfg?.showShiftHint !== false;

  const loading = Boolean(scanData?.loading);
  const error = scanData?.error || "";
  const rawVisualGroups = scanData?.visualGroups || [];
  const rawMusicGroups = scanData?.musicGroups || [];
  const scanned = scanData?.scanned || null;

  // Accept radial menu triggered burn requests that still require the 2-step confirmation modal
  useEffect(() => {
    if (!radialBurnRequest?.targets?.length) return;
    setBurnConfirm({
      mode: radialBurnRequest.mode || "single",
      keptItem: radialBurnRequest.keptItem || null,
      targets: radialBurnRequest.targets,
      stage: 1,
    });
    onClearRadialBurnRequest?.();
  }, [radialBurnRequest, onClearRadialBurnRequest]);

  // Track Shift key globally while Duplicates view is active for immediate visual danger cues
  useEffect(() => {
    const syncShift = (e) => {
      if (e.key === "Shift") {
        setShiftHeld(e.type === "keydown");
      } else if (typeof e.shiftKey === "boolean") {
        setShiftHeld(e.shiftKey);
      }
    };
    const onEsc = (e) => {
      if (e.key === "Escape" && burnConfirm) {
        e.preventDefault();
        e.stopPropagation();
        setBurnConfirm(null);
      }
    };
    const onBlur = () => setShiftHeld(false);
    window.addEventListener("keydown", syncShift, true);
    window.addEventListener("keyup", syncShift, true);
    window.addEventListener("pointermove", syncShift, { passive: true });
    window.addEventListener("keydown", onEsc, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", syncShift, true);
      window.removeEventListener("keyup", syncShift, true);
      window.removeEventListener("pointermove", syncShift);
      window.removeEventListener("keydown", onEsc, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [burnConfirm]);

  // Clear folder glow when leaving Duplicates view or switching tabs (unless radial locked)
  useEffect(() => {
    return () => {
      onHoverFolderTargets?.([]);
    };
  }, [onHoverFolderTargets]);

  useEffect(() => {
    if (!radialLocked) onHoverFolderTargets?.([]);
  }, [tab, radialLocked, onHoverFolderTargets]);

  // Build fast live lookup maps excluding anything staged in Purgatory or muted out of feed
  const visualLiveMap = useMemo(() => {
    const m = new Map();
    for (let i = 0; i < rawItems.length; i += 1) {
      const it = rawItems[i];
      const k = itemKey(it);
      if (
        k &&
        !(purgatorySet && purgatorySet.has(k)) &&
        !isItemMutedInView(it, "ALL", folderRules, { bypassFolderRules })
      ) {
        m.set(k, it);
      }
    }
    return m;
  }, [rawItems, purgatorySet, folderRules, bypassFolderRules]);

  const audioLiveMap = useMemo(() => {
    const m = new Map();
    for (let i = 0; i < audioTracks.length; i += 1) {
      const it = audioTracks[i];
      const k = itemKey(it);
      if (
        k &&
        !(purgatorySet && purgatorySet.has(k)) &&
        !isItemMutedInView(it, "ALL", folderRules, { bypassFolderRules })
      ) {
        m.set(k, it);
      }
    }
    return m;
  }, [audioTracks, purgatorySet, folderRules, bypassFolderRules]);

  const resolveGroupsForWorld = useCallback(
    (rawGroups, itemMap, world, searchStr) => {
      const q = (searchStr || "").trim();
      const allResolved = [];
      for (let i = 0; i < rawGroups.length; i += 1) {
        const g = rawGroups[i];
        const items = [];
        const keys = Array.isArray(g.keys) ? g.keys : [];
        for (let j = 0; j < keys.length; j += 1) {
          const it = itemMap.get(keys[j]);
          if (it) items.push(it);
        }
        // Auto-resolve any group whose remaining un-purged copies dropped below 2
        if (items.length < 2) continue;

        const sizeBytes = Number(g.sizeBytes) || Number(items[0]?.file_size_bytes) || 0;
        const wastedBytes = Math.max(0, (items.length - 1) * sizeBytes);
        const ownerSet = new Set(
          items.map((it) => `${it.root_id || "root_1"}::${it.subfolder || ""}`)
        );
        const entry = {
          id: g.id,
          hash: g.hash,
          world,
          sizeBytes,
          wastedBytes,
          folderCount: ownerSet.size,
          items,
        };

        if (q) {
          const anyMatches = items.some((it) =>
            matchesSearchQuery(buildSearchBlob(it, world, notesMap), q)
          );
          if (!anyMatches) {
            allResolved.push({ ...entry, _searchFiltered: true });
            continue;
          }
        }
        allResolved.push({ ...entry, _searchFiltered: false });
      }
      return allResolved;
    },
    [notesMap]
  );

  const visualAllGroups = useMemo(
    () => resolveGroupsForWorld(rawVisualGroups, visualLiveMap, "visual", search),
    [resolveGroupsForWorld, rawVisualGroups, visualLiveMap, search]
  );
  const musicAllGroups = useMemo(
    () => resolveGroupsForWorld(rawMusicGroups, audioLiveMap, "music", search),
    [resolveGroupsForWorld, rawMusicGroups, audioLiveMap, search]
  );

  // Sticky rank table keeps active group rows anchored while resolving individual copies
  const orderRankRef = useRef({ signature: "", ranks: new Map() });
  const orderResetSig = `${tab}|${sortBy}|${freezeOrder}|${scanData?.scanSeq || 0}`;

  const sortGroupsForDisplay = useCallback(
    (list, useFreeze = false) => {
      const visible = list.filter((g) => !g._searchFiltered);
      const cmp = (a, b) => {
        if (sortBy === "size") {
          return b.sizeBytes - a.sizeBytes || b.wastedBytes - a.wastedBytes;
        }
        if (sortBy === "copies") {
          return b.items.length - a.items.length || b.wastedBytes - a.wastedBytes;
        }
        return b.wastedBytes - a.wastedBytes || b.sizeBytes - a.sizeBytes;
      };
      const copy = [...visible];
      if (!useFreeze || !freezeOrder) {
        copy.sort(cmp);
        return copy;
      }

      if (orderRankRef.current.signature !== orderResetSig) {
        copy.sort(cmp);
        const nextMap = new Map();
        copy.forEach((g, idx) => nextMap.set(g.id, idx));
        orderRankRef.current = { signature: orderResetSig, ranks: nextMap };
        return copy;
      }

      const ranks = orderRankRef.current.ranks;
      copy.sort((a, b) => {
        const ra = ranks.has(a.id) ? ranks.get(a.id) : Number.MAX_SAFE_INTEGER;
        const rb = ranks.has(b.id) ? ranks.get(b.id) : Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return cmp(a, b);
      });
      copy.forEach((g) => {
        if (!ranks.has(g.id)) ranks.set(g.id, ranks.size);
      });
      return copy;
    },
    [sortBy, freezeOrder, orderResetSig]
  );

  const visualGroups = useMemo(
    () => sortGroupsForDisplay(visualAllGroups, tab === "visual"),
    [sortGroupsForDisplay, visualAllGroups, tab]
  );
  const musicGroups = useMemo(
    () => sortGroupsForDisplay(musicAllGroups, tab === "music"),
    [sortGroupsForDisplay, musicAllGroups, tab]
  );

  const activeGroups = tab === "music" ? musicGroups : visualGroups;
  const unfilteredActiveCount =
    tab === "music" ? musicAllGroups.length : visualAllGroups.length;

  const activeWastedBytes = useMemo(
    () => activeGroups.reduce((acc, g) => acc + g.wastedBytes, 0),
    [activeGroups]
  );

  const scannedSummaryLabel = useMemo(() => {
    const labels = scanned?.root_labels;
    if (!Array.isArray(labels) || labels.length === 0) {
      return roots.map((r) => r.label || r.path).filter(Boolean).join(", ") || "your mounted library";
    }
    if (labels.length === 1) return labels[0];
    if (labels.length <= 3) return labels.join(", ");
    return `${labels.slice(0, 2).join(", ")} + ${labels.length - 2} more libraries`;
  }, [scanned, roots]);

  const emitStackHover = (items) => {
    if (!hoverFolderGlow || radialLocked || !onHoverFolderTargets) return;
    const seen = new Set();
    const targets = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const rid = it?.root_id || "root_1";
      const sub = it?.subfolder || "";
      const tok = `${rid}::${sub}`;
      if (!seen.has(tok)) {
        seen.add(tok);
        targets.push({ rootId: rid, subfolder: sub });
      }
    }
    onHoverFolderTargets(targets);
  };

  const emitSingleHover = (item) => {
    if (!hoverFolderGlow || radialLocked || !onHoverFolderTargets || !item) return;
    onHoverFolderTargets([
      {
        rootId: item.root_id || "root_1",
        subfolder: item.subfolder || "",
      },
    ]);
  };

  const clearHover = () => {
    if (radialLocked) return;
    onHoverFolderTargets?.([]);
  };

  const handleKeepOnlyThis = (e, group, keepItem) => {
    e?.stopPropagation?.();
    const keepKey = itemKey(keepItem);
    const others = group.items.filter((it) => itemKey(it) !== keepKey);
    if (others.length === 0) return;
    const wantBurn = Boolean(e?.shiftKey || shiftHeld);
    if (wantBurn) {
      setBurnConfirm({
        mode: "keep_only",
        keptItem: keepItem,
        targets: others,
        stage: 1,
      });
    } else {
      clearHover();
      onSendToPurgatory?.(others);
    }
  };

  const handleRemoveSingle = (e, targetItem) => {
    e?.stopPropagation?.();
    if (!targetItem) return;
    const wantBurn = Boolean(e?.shiftKey || shiftHeld);
    if (wantBurn) {
      setBurnConfirm({
        mode: "single",
        keptItem: null,
        targets: [targetItem],
        stage: 1,
      });
    } else {
      clearHover();
      onSendToPurgatory?.([targetItem]);
    }
  };

  const handleConfirmBurnFinal = async () => {
    if (!burnConfirm?.targets?.length) return;
    const batch = burnConfirm.targets;
    setBurnConfirm(null);
    onHoverFolderTargets?.([]);
    await onBurnItems?.(batch);
  };

  const nameMaxChars = cardSize === "compact" ? 18 : cardSize === "large" ? 30 : 24;

  return (
    <div
      className={`hm-dup-view ${shiftHeld ? "is-shift-danger" : ""}`}
      data-card-size={cardSize}
      data-fn-mode={filenameMode}
      data-hover-fx={hoverFX}
    >
      {/* Header Control Bar */}
      <div className="hm-purg-bar hm-dup-bar">
        <div className="hm-purg-bar-left">
          <div className="hm-purg-title-group">
            <div className="hm-dup-icon-seal" aria-hidden="true">
              <Copy size={15} />
            </div>
            <div>
              <div className="hm-purg-title">Duplicate Finder</div>
              <div className="hm-purg-sub">
                {loading && !scanned
                  ? "Verifying byte sizes & SHA-256 checksums across all folders…"
                  : `${visualGroups.length} visual · ${musicGroups.length} music exact SHA-256 groups (${
                      scanned
                        ? `${scanned.visual_files + scanned.music_files} files scanned in ${Math.round(
                            scanned.elapsed_ms || 0
                          )} ms`
                        : "verified"
                    })`}
              </div>
            </div>
          </div>

          <div className="hm-purg-tabs" role="tablist" aria-label="Duplicate Category">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "visual"}
              className={`hm-purg-tab-btn ${tab === "visual" ? "active" : ""}`}
              onClick={() => onChangeTab?.("visual")}
            >
              <ImageIcon size={12} />
              <span>Visual</span>
              <span className="hm-purg-tab-count">{visualGroups.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "music"}
              className={`hm-purg-tab-btn ${tab === "music" ? "active" : ""}`}
              onClick={() => onChangeTab?.("music")}
            >
              <Music2 size={12} />
              <span>Music</span>
              <span className="hm-purg-tab-count">{musicGroups.length}</span>
            </button>
          </div>
        </div>

        <div className="hm-purg-bar-controls">
          {activeGroups.length > 0 && (
            <div
              className="hm-dup-waste-pill"
              title="Storage you can reclaim in this tab by keeping 1 copy per duplicate group"
            >
              <Layers size={12} />
              <span>Reclaimable: {formatBytesPrecise(activeWastedBytes)}</span>
            </div>
          )}

          <label className="hm-purg-sort-pill" title="Sort duplicate groups">
            <ArrowUpDown size={11} />
            <select
              className="hm-purg-sort-select"
              value={sortBy}
              onChange={(e) => patchCfg?.({ sortBy: e.target.value })}
              aria-label="Sort Duplicate Groups"
            >
              <option value="wasted">Most Wasted Space</option>
              <option value="size">Largest File First</option>
              <option value="copies">Most Copies First</option>
            </select>
          </label>

          <button
            type="button"
            className="hm-btn"
            disabled={loading || busy}
            onClick={() => onRescan?.(true)}
            title="Force fresh SHA-256 scan across all mounted folders"
          >
            <RefreshCw size={13} className={loading ? "hm-spin" : ""} />
            <span>{loading ? "Scanning…" : "Rescan"}</span>
          </button>

          <span className="hm-purg-bar-sep" aria-hidden="true" />

          <button
            type="button"
            className="hm-btn"
            onClick={() => {
              onHoverFolderTargets?.([]);
              onExit?.();
            }}
            title="Exit Duplicate Finder (Esc)"
          >
            <ArrowLeft size={13} />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Scrollable Duplicate Groups Stage */}
      <div className="hm-dup-stage">
        {loading && !scanned ? (
          <div className="hm-dup-empty">
            <div className="hm-dup-empty-orb is-scanning">
              <Loader2 size={28} className="hm-spin" />
            </div>
            <h3>Scanning for Exact Duplicates…</h3>
            <p>
              Grouping matching byte sizes across all roots and computing SHA-256 hashes to guarantee
              zero false positives.
            </p>
          </div>
        ) : error ? (
          <div className="hm-dup-empty">
            <div className="hm-dup-empty-orb is-error">
              <AlertTriangle size={28} />
            </div>
            <h3>Duplicate Scan Hit a Snag</h3>
            <p>{error}</p>
            <button type="button" className="hm-btn hm-customize-btn" onClick={() => onRescan?.(true)}>
              <RefreshCw size={13} /> Try Again
            </button>
          </div>
        ) : activeGroups.length === 0 ? (
          <div className="hm-dup-empty">
            <div className="hm-dup-empty-orb">
              <CheckCircle2 size={30} />
            </div>
            <h3>
              {unfilteredActiveCount === 0
                ? `Congratulations — no duplicates found in ${scannedSummaryLabel}`
                : "No duplicate groups match your current search"}
            </h3>
            <p>
              {unfilteredActiveCount === 0
                ? `Every ${tab === "music" ? "audio track" : "visual render"} in your ${
                    tab === "music" ? "Music" : "Visual"
                  } library has a unique SHA-256 byte fingerprint (files in Purgatory are excluded).`
                : `Try clearing or broadening the search bar above to inspect all ${unfilteredActiveCount} ${tab} duplicate groups.`}
            </p>
            <div className="hm-dup-empty-actions">
              <button type="button" className="hm-btn" onClick={() => onRescan?.(true)}>
                <RefreshCw size={13} /> Rescan Library
              </button>
              <button
                type="button"
                className="hm-btn hm-customize-btn"
                onClick={() => {
                  onHoverFolderTargets?.([]);
                  onExit?.();
                }}
              >
                <ArrowLeft size={13} /> Return to Gallery
              </button>
            </div>
          </div>
        ) : (
          <div className="hm-dup-list" role="list" aria-label="Exact Duplicate Groups">
            {activeGroups.map((group) => {
              const lead = group.items[0];
              const isMusic = group.world === "music";
              const leadCoverUrl = isMusic && musicShowCoverArt ? getAudioCoverUrl(lead) : null;
              const leadThumbUrl = !isMusic ? getThumbnailUrl(lead, { maxEdge: 420 }) : leadCoverUrl;
              const leadPlaying = Boolean(
                isMusic &&
                  audioPlayer?.isPlaying &&
                  audioPlayer?.currentTrack?.id === lead?.id
              );

              return (
                <div key={group.id} className="hm-dup-row" role="listitem">
                  {/* Left Summary Stack Card — Hover lights ALL owning folders */}
                  <div
                    className="hm-dup-stack-card"
                    onMouseEnter={() => emitStackHover(group.items)}
                    onMouseLeave={clearHover}
                    onClick={() => {
                      if (isMusic) {
                        onPlayTrack?.(lead, group.items);
                      } else {
                        onInspect?.({
                          item: lead,
                          items: group.items,
                          index: 0,
                          sourceLabel: "Duplicates",
                        });
                      }
                    }}
                    title="Hover to glow ALL owning folders in sidebar · Click to inspect lead copy"
                  >
                    <div className="hm-dup-stack-media">
                      {leadThumbUrl ? (
                        <img src={leadThumbUrl} alt={lead.filename} loading="lazy" decoding="async" />
                      ) : (
                        <div className="hm-dup-stack-fallback">
                          {isMusic ? (
                            <Disc3 size={28} className={leadPlaying ? "hm-spin" : ""} />
                          ) : (
                            <ImageIcon size={26} />
                          )}
                        </div>
                      )}
                      <span className="hm-dup-count-badge">×{group.items.length}</span>
                      {!isMusic && lead?.media_type === "video" && (
                        <span className="hm-dup-type-pill">
                          <Film size={10} /> Video
                        </span>
                      )}
                    </div>

                    <div className="hm-dup-stack-meta">
                      <div className="hm-dup-stack-size">
                        <span>{formatBytesPrecise(group.sizeBytes)}</span>
                        <span className="hm-dup-waste-tag">
                          +{formatBytesPrecise(group.wastedBytes)} wasted
                        </span>
                      </div>
                      <div className="hm-dup-stack-folders">
                        <FolderOpen size={11} />
                        <span>
                          {group.folderCount}{" "}
                          {group.folderCount === 1 ? "folder (copies inside)" : "folders"}
                        </span>
                      </div>
                      <div className="hm-dup-hash-chip" title={`SHA-256: ${group.hash}`}>
                        SHA {group.hash.slice(0, 10)}
                      </div>
                    </div>
                  </div>

                  {/* Right Copy Strip — Each copy shows owning folder, opens Lightbox/Play on click */}
                  <div className="hm-dup-copies-strip">
                    {group.items.map((item, idx) => {
                      const k = itemKey(item);
                      const isVanishing = Boolean(vanishingKeys && vanishingKeys.has(k));
                      const coverUrl =
                        isMusic && musicShowCoverArt ? getAudioCoverUrl(item) : null;
                      const thumbUrl = !isMusic
                        ? getThumbnailUrl(item, { maxEdge: 420 })
                        : coverUrl;
                      const isCurrentTrack = Boolean(
                        isMusic && audioPlayer?.currentTrack?.id === item.id
                      );
                      const isPlayingThis = Boolean(isCurrentTrack && audioPlayer?.isPlaying);
                      const isRadialLocked = Boolean(
                        curation?.radialLockedKey && curation.radialLockedKey === k
                      );
                      const folderLabel = formatFolderPath(item, multiRoot);
                      const displayFilename =
                        filenameMode === "middle"
                          ? middleTruncateFilename(item.filename, nameMaxChars)
                          : item.filename;

                      return (
                        <div
                          key={k}
                          data-item-key={k}
                          className={`hm-dup-copy-card ${
                            isCurrentTrack ? "is-playing" : ""
                          } ${isRadialLocked ? "is-radial-locked" : ""} ${
                            isVanishing ? "is-vanishing" : ""
                          }`}
                          onMouseEnter={() => emitSingleHover(item)}
                          onMouseMove={
                            wantsTilt && !isRadialLocked
                              ? (e) => {
                                  const el = e.currentTarget;
                                  const rect = el.getBoundingClientRect();
                                  const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
                                  const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
                                  const rx = (-ny * 10).toFixed(2);
                                  const ry = (nx * 10).toFixed(2);
                                  const sc = hoverFX === "pop_tilt" ? 1.03 : 1.01;
                                  const ty = hoverFX === "pop_tilt" ? -3 : -1;
                                  el.style.transform = `perspective(720px) translateY(${ty}px) scale(${sc}) rotateX(${rx}deg) rotateY(${ry}deg)`;
                                }
                              : undefined
                          }
                          onMouseLeave={(e) => {
                            e.currentTarget.style.transform = "";
                            clearHover();
                          }}
                        >
                          <button
                            type="button"
                            className="hm-dup-copy-media"
                            onClick={() => {
                              if (isMusic) {
                                onPlayTrack?.(item, group.items);
                              } else {
                                onInspect?.({
                                  item,
                                  items: group.items,
                                  index: idx,
                                  sourceLabel: "Duplicates",
                                });
                              }
                            }}
                            title={
                              isMusic
                                ? `${isPlayingThis ? "Pause" : "Play"} ${item.title || item.filename}`
                                : `Open Lightbox (${item.filename})`
                            }
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={item.filename}
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <div className="hm-dup-copy-fallback">
                                {isMusic ? (
                                  <Disc3 size={24} className={isPlayingThis ? "hm-spin" : ""} />
                                ) : (
                                  <ImageIcon size={22} />
                                )}
                              </div>
                            )}
                            {isRadialLocked && <div className="cb-radial-lock-wash" />}

                            <span className="hm-dup-copy-hover-pill">
                              {isMusic ? (
                                isPlayingThis ? (
                                  <>
                                    <Pause size={11} /> Playing
                                  </>
                                ) : (
                                  <>
                                    <Play size={11} /> Play
                                  </>
                                )
                              ) : (
                                <>
                                  <ZoomIn size={11} /> Inspect
                                </>
                              )}
                            </span>

                            {!isMusic && item.width > 0 && item.height > 0 && (
                              <span className="hm-dup-dim-badge">
                                {item.width}×{item.height}
                              </span>
                            )}
                            {isMusic && item.duration_sec > 0 && (
                              <span className="hm-dup-dim-badge">
                                {formatAudioTime(item.duration_sec)}
                              </span>
                            )}
                          </button>

                          <div className="hm-dup-copy-meta">
                            <div className="hm-dup-copy-folder" title={folderLabel}>
                              <FolderOpen size={11} />
                              <span>{folderLabel}</span>
                            </div>
                            <div
                              className={`hm-dup-copy-name is-mode-${filenameMode}`}
                              title={item.filename}
                            >
                              <span className="hm-dup-copy-name-inner">{displayFilename}</span>
                            </div>
                          </div>

                          <div className="hm-dup-copy-actions-wrap">
                            <div className="hm-dup-copy-actions">
                              <button
                                type="button"
                                className={`hm-btn hm-dup-act-keep ${
                                  shiftHeld ? "is-shift-burn" : ""
                                }`}
                                disabled={busy || isVanishing}
                                onClick={(e) => handleKeepOnlyThis(e, group, item)}
                                title={
                                  shiftHeld
                                    ? `PERMANENTLY ERASE the other ${
                                        group.items.length - 1
                                      } duplicate(s) from SSD (2-step confirm)`
                                    : `Keep "${item.filename}" and send the other ${
                                        group.items.length - 1
                                      } duplicate(s) to Purgatory`
                                }
                              >
                                {shiftHeld ? (
                                  <Flame size={12} />
                                ) : (
                                  <ShieldCheck size={12} />
                                )}
                                <span>{shiftHeld ? "Keep · Burn Others" : "Keep Only This"}</span>
                              </button>

                              <button
                                type="button"
                                className={`hm-btn hm-dup-act-del ${
                                  shiftHeld ? "is-shift-burn" : ""
                                }`}
                                disabled={busy || isVanishing}
                                onClick={(e) => handleRemoveSingle(e, item)}
                                title={
                                  shiftHeld
                                    ? `PERMANENTLY ERASE "${item.filename}" from SSD (2-step confirm)`
                                    : `Send "${item.filename}" to Purgatory`
                                }
                                aria-label={
                                  shiftHeld ? "Permanently delete copy" : "Send copy to Purgatory"
                                }
                              >
                                {shiftHeld ? <Trash2 size={12} /> : <Flame size={12} />}
                              </button>
                            </div>
                            {showShiftHint && (
                              <div
                                className={`hm-dup-shift-hint ${shiftHeld ? "is-active" : ""}`}
                              >
                                Hold Shift for permanent deletion
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2-Stage Permanent Drive Deletion Confirmation Modal */}
      {burnConfirm && (
        <div className="hm-purg-confirm-backdrop" onClick={() => !busy && setBurnConfirm(null)}>
          <div
            className="hm-purg-confirm-modal hm-dup-confirm-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dup-burn-confirm-title"
          >
            <div className="hm-purg-confirm-icon">
              <AlertTriangle size={24} />
            </div>
            <div className="hm-dup-confirm-step">
              Step {burnConfirm.stage} of 2 · Permanent SSD Erase
            </div>
            <h3 id="dup-burn-confirm-title">
              {burnConfirm.stage === 1
                ? "Confirm Permanent Duplicate Deletion"
                : "Final Warning — Erase Forever?"}
            </h3>
            <p>
              {burnConfirm.stage === 1 ? (
                <>
                  {burnConfirm.mode === "keep_only" && burnConfirm.keptItem ? (
                    <>
                      Keeping <strong>{burnConfirm.keptItem.filename}</strong> (in{" "}
                      <strong>{formatFolderPath(burnConfirm.keptItem, multiRoot)}</strong>) and{" "}
                    </>
                  ) : null}
                  <strong>
                    permanently deleting {burnConfirm.targets.length} file
                    {burnConfirm.targets.length === 1 ? "" : "s"}
                  </strong>{" "}
                  directly from your drive (bypassing Purgatory &amp; Windows Recycle Bin):
                </>
              ) : (
                <>
                  You are about to{" "}
                  <strong>permanently erase {burnConfirm.targets.length} file(s)</strong> from SSD.
                  This action <strong>cannot be undone</strong>.
                </>
              )}
            </p>

            <ul className="hm-dup-confirm-list">
              {burnConfirm.targets.slice(0, 6).map((t) => (
                <li key={itemKey(t)}>
                  <span className="hm-dup-confirm-fn" title={t.filename}>
                    {t.filename}
                  </span>
                  <span className="hm-dup-confirm-dir">
                    {formatFolderPath(t, multiRoot)}
                  </span>
                </li>
              ))}
              {burnConfirm.targets.length > 6 && (
                <li className="hm-dup-confirm-more">
                  …and {burnConfirm.targets.length - 6} more file(s)
                </li>
              )}
            </ul>

            <div className="hm-purg-confirm-actions">
              <button type="button" className="hm-btn" disabled={busy} onClick={() => setBurnConfirm(null)}>
                Cancel
              </button>
              {burnConfirm.stage === 1 ? (
                <button
                  type="button"
                  className="hm-btn hm-dup-confirm-step1"
                  onClick={() =>
                    setBurnConfirm((prev) => (prev ? { ...prev, stage: 2 } : null))
                  }
                >
                  <AlertTriangle size={14} />
                  <span>Continue to Final Confirm →</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="hm-btn hm-purg-confirm-fire"
                  disabled={busy}
                  onClick={handleConfirmBurnFinal}
                >
                  <Trash2 size={14} />
                  <span>Yes, Erase Forever ({burnConfirm.targets.length})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
