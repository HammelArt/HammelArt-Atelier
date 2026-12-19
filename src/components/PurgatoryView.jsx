import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpDown,
  FastForward,
  Flame,
  Image as ImageIcon,
  Music2,
  RotateCcw,
  AlertTriangle,
  Trash2,
  Sparkles,
  Zap,
} from "lucide-react";
import ClassicGridEngine from "./ClassicGridEngine";
import { MusicEngine } from "./MusicEngine";
import { useCuration } from "../utils/curation";
import { DELETE_FX_OPTIONS } from "../utils/deletionFx";
import { DEFAULT_MUSIC, sortAudioTracksList } from "../utils/presets";

export const DEFAULT_PURGATORY_CFG = {
  layoutStyle: "masonry", // "masonry" | "detail_list"
  sortBy: "newest", // "newest" | "size" | "oldest" | "name" | "duration"
  cols: 7,
  hoverFX: "pop_tilt", // "glow" | "pop" | "tilt" | "pop_tilt" | "bounce"
};

const FX_ICON_MAP = {
  ember: Flame,
  lightning: Zap,
  poof: Sparkles,
  instant: FastForward,
};

function sortVisualPurgatoryItems(items = [], sortBy = "newest") {
  const list = [...items];
  if (sortBy === "oldest") {
    list.sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
  } else if (sortBy === "size") {
    list.sort((a, b) => (b.file_size_bytes || 0) - (a.file_size_bytes || 0));
  } else if (sortBy === "name" || sortBy === "az") {
    list.sort((a, b) => (a.filename || "").localeCompare(b.filename || ""));
  } else {
    list.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  }
  return list;
}

export default function PurgatoryView({
  visualItems = [],
  audioItems = [],
  activeTab = "visual",
  onChangeTab,
  cfg = DEFAULT_PURGATORY_CFG,
  patchCfg,
  musicShowCoverArt = true,
  selectedKeys = null,
  vanishingKeys = null,
  purging = false,
  onTileClick,
  onClearSelection,
  onExit,
  onRescueCategory,
  onRescueBoth,
  onPurgeAll,
  onInspect,
  onOpenTrackStudio,
  onRevealTrack,
  onPrioritizeTrack,
}) {
  const curation = useCuration();
  const deleteFx = curation?.deleteFx || "ember";
  const fxIndex = Math.max(
    0,
    DELETE_FX_OPTIONS.findIndex((opt) => opt.id === deleteFx)
  );
  const activeFxOption = DELETE_FX_OPTIONS[fxIndex] || DELETE_FX_OPTIONS[0];
  const nextFxOption = DELETE_FX_OPTIONS[(fxIndex + 1) % DELETE_FX_OPTIONS.length];
  const FxIcon = FX_ICON_MAP[activeFxOption.id] || Sparkles;

  const [confirmTarget, setConfirmTarget] = useState(null); // null | "category" | "both"

  const tab = activeTab === "music" ? "music" : "visual";
  const effectiveLayout = cfg.layoutStyle === "detail_list" ? "detail_list" : "masonry";
  const effectiveSort = cfg.sortBy || "newest";
  const effectiveHoverFx = cfg.hoverFX || "pop_tilt";
  const safeCols = Math.max(2, Math.min(14, cfg.cols || 7));

  const sortedVisualItems = useMemo(
    () => sortVisualPurgatoryItems(visualItems, effectiveSort),
    [visualItems, effectiveSort]
  );

  const sortedAudioItems = useMemo(
    () => sortAudioTracksList(audioItems, effectiveSort, null),
    [audioItems, effectiveSort]
  );

  const activeItems = tab === "music" ? sortedAudioItems : sortedVisualItems;
  const bothHaveItems = sortedVisualItems.length > 0 && sortedAudioItems.length > 0;
  const totalCount = sortedVisualItems.length + sortedAudioItems.length;

  useEffect(() => {
    if (totalCount === 0) setConfirmTarget(null);
  }, [totalCount]);

  useEffect(() => {
    if (!confirmTarget) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setConfirmTarget(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirmTarget]);

  const confirmItems =
    confirmTarget === "both" ? [...sortedVisualItems, ...sortedAudioItems] : activeItems;

  useEffect(() => {
    if (confirmTarget && confirmItems.length === 0) {
      setConfirmTarget(null);
    }
  }, [confirmTarget, confirmItems.length]);
  const confirmLabel =
    confirmTarget === "both"
      ? `${sortedVisualItems.length} visual + ${sortedAudioItems.length} audio files`
      : tab === "music"
      ? `${sortedAudioItems.length} ${sortedAudioItems.length === 1 ? "track" : "tracks"}`
      : `${sortedVisualItems.length} ${sortedVisualItems.length === 1 ? "image" : "images"}`;

  const musicCfgForPurg = useMemo(
    () => ({
      ...DEFAULT_MUSIC,
      cardStyle: effectiveLayout === "detail_list" ? "detail_list" : "record_2_3",
      cols: Math.max(1, Math.min(10, safeCols)),
      sizeFill: 96,
      gap: 14,
      cornerRadius: 12,
      showCoverArt: musicShowCoverArt,
      hoverFX: effectiveHoverFx,
    }),
    [effectiveLayout, safeCols, musicShowCoverArt, effectiveHoverFx]
  );

  return (
    <div className="hm-purg-view">
      <div className="hm-purg-bar">
        <div className="hm-purg-bar-left">
          <div className="hm-purg-title-group">
            <span className="hm-purg-icon-seal">
              <Flame size={15} />
            </span>
            <div>
              <div className="hm-purg-title">Purgatory Mode</div>
              <div className="hm-purg-sub">
                {sortedVisualItems.length} visual · {sortedAudioItems.length} music staged for drive erase
              </div>
            </div>
          </div>

          <div className="hm-purg-tabs" role="tablist" aria-label="Purgatory Category">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "visual"}
              className={`hm-purg-tab-btn ${tab === "visual" ? "active" : ""}`}
              onClick={() => onChangeTab?.("visual")}
            >
              <ImageIcon size={12} />
              <span>Visual</span>
              <span className="hm-purg-tab-count">{sortedVisualItems.length}</span>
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
              <span className="hm-purg-tab-count">{sortedAudioItems.length}</span>
            </button>
          </div>
        </div>

        <div className="hm-purg-bar-controls">
          {patchCfg && (
            <label className="hm-purg-sort-pill" title="Sort staged items">
              <ArrowUpDown size={11} />
              <select
                className="hm-purg-sort-select"
                value={effectiveSort}
                onChange={(e) => patchCfg({ sortBy: e.target.value })}
                aria-label="Sort Purgatory Items"
              >
                <option value="newest">Newest Staged</option>
                <option value="size">Largest First</option>
                <option value="oldest">Oldest First</option>
                <option value="name">Name A–Z</option>
                {tab === "music" && <option value="duration">Longest Track</option>}
              </select>
            </label>
          )}

          <button
            type="button"
            className="hm-btn hm-purg-fx-btn"
            data-fx={activeFxOption.id}
            onClick={() => curation?.setDeleteFx?.(nextFxOption.id)}
            title={`Burn FX: ${activeFxOption.label} — ${activeFxOption.hint}. Click to switch to ${nextFxOption.label}.`}
          >
            <span className="hm-purg-fx-icon" aria-hidden="true">
              <FxIcon size={12} />
            </span>
            <span className="hm-purg-fx-kicker">Burn FX</span>
            <span className="hm-purg-fx-val">{activeFxOption.label}</span>
          </button>

          <button
            type="button"
            className="hm-btn"
            disabled={activeItems.length === 0 || purging}
            onClick={() => onRescueCategory?.(activeItems)}
            title={`Restore all ${tab === "music" ? "music tracks" : "visuals"} back to library`}
          >
            <RotateCcw size={13} />
            <span>Rescue {tab === "music" ? "Music" : "Visuals"}</span>
          </button>

          {bothHaveItems && (
            <button
              type="button"
              className="hm-btn"
              disabled={purging}
              onClick={() => onRescueBoth?.()}
              title="Restore both Visual and Music staged files"
            >
              <RotateCcw size={13} />
              <span>Rescue Both</span>
            </button>
          )}

          <span className="hm-purg-bar-sep" aria-hidden="true" />

          <button
            type="button"
            className="hm-purg-btn"
            disabled={activeItems.length === 0 || purging}
            onClick={() => setConfirmTarget("category")}
            title={`Permanently delete ${activeItems.length} ${
              tab === "music" ? "music tracks" : "visuals"
            } from drive`}
          >
            <Flame size={13} />
            <span>
              {purging
                ? "Burning…"
                : `Purge ${tab === "music" ? "Music" : "Visuals"} (${activeItems.length})`}
            </span>
          </button>

          {bothHaveItems && (
            <button
              type="button"
              className="hm-purg-btn is-both"
              disabled={purging}
              onClick={() => setConfirmTarget("both")}
              title={`Permanently delete all ${totalCount} staged visual and music files from drive`}
            >
              <Flame size={13} />
              <span>Burn Both ({totalCount})</span>
            </button>
          )}

          <span className="hm-purg-bar-sep" aria-hidden="true" />

          <button
            type="button"
            className="hm-btn"
            onClick={onExit}
            title="Exit Purgatory back to gallery (Esc)"
          >
            <ArrowLeft size={13} />
            <span>Exit</span>
          </button>
        </div>
      </div>

      <div className="hm-purg-stage">
        {activeItems.length === 0 ? (
          <div className="hm-purg-empty">
            <div className="hm-purg-empty-orb">
              <Flame size={28} />
            </div>
            <h3>{tab === "music" ? "Music Purgatory is Clear" : "Visual Purgatory is Clear"}</h3>
            <p>
              Press <kbd>Delete</kbd> or <kbd>X</kbd> while hovering any{" "}
              {tab === "music" ? "audio track" : "render"} (or right-click &rarr;{" "}
              <strong>Purgatory</strong>) to stage it here without touching your drive.
            </p>
            <button type="button" className="hm-btn hm-customize-btn" onClick={onExit}>
              <ArrowLeft size={13} /> Return to Gallery
            </button>
          </div>
        ) : tab === "music" ? (
          <MusicEngine
            tracks={sortedAudioItems}
            cfg={musicCfgForPurg}
            compactZone={false}
            isPurgatoryView={true}
            sortBy={effectiveSort}
            selectedKeys={selectedKeys}
            vanishingKeys={vanishingKeys}
            dragToMoveEnabled={false}
            onClearSelection={onClearSelection}
            onCardClick={onTileClick}
            onOpenTrackStudio={onOpenTrackStudio}
            onRevealTrack={onRevealTrack}
            onPrioritizeTrack={onPrioritizeTrack}
          />
        ) : (
          <ClassicGridEngine
            items={sortedVisualItems}
            layoutStyle={effectiveLayout}
            cols={safeCols}
            sizeFill={98}
            gap={14}
            cornerRadius={12}
            autoSpeed={0}
            cursorSteer={false}
            hoverBrake={false}
            loopWrap={false}
            edgeFade={true}
            hoverFX={effectiveHoverFx}
            showMetadata={true}
            isActiveZone={true}
            isPurgatoryView={true}
            selectedKeys={selectedKeys}
            vanishingKeys={vanishingKeys}
            onTileClick={(e, it, thirdArg) =>
              onTileClick?.(e, it, Array.isArray(thirdArg) ? thirdArg : sortedVisualItems)
            }
            onClearSelection={onClearSelection}
            onInspect={onInspect}
            resetKey={`purgatory|${effectiveLayout}|${effectiveSort}`}
          />
        )}
      </div>

      {confirmTarget && (
        <div className="hm-purg-confirm-backdrop" onClick={() => !purging && setConfirmTarget(null)}>
          <div
            className="hm-purg-confirm-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="purg-confirm-title"
          >
            <div className="hm-purg-confirm-icon">
              <AlertTriangle size={24} />
            </div>
            <h3 id="purg-confirm-title">Permanent Drive Deletion</h3>
            <p>
              <strong>{confirmLabel}</strong> in Purgatory will be{" "}
              <strong>permanently deleted on your drive</strong> (bypassing the Windows Recycle
              Bin). This cannot be undone — are you really sure?
            </p>
            <div className="hm-purg-confirm-actions">
              <button type="button" className="hm-btn" disabled={purging} onClick={() => setConfirmTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="hm-btn hm-purg-confirm-fire"
                disabled={purging || confirmItems.length === 0}
                onClick={() => {
                  const batch = confirmItems;
                  setConfirmTarget(null);
                  onPurgeAll?.(batch);
                }}
              >
                <Trash2 size={14} />
                <span>Yes, Burn Forever ({confirmItems.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
