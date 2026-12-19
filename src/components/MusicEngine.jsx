import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  Disc3,
  Flame,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Maximize2,
  Music2,
  Pause,
  Pin,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  StickyNote,
  Workflow,
  X,
} from "lucide-react";
import { HAMMELART_CREST_PATH } from "../theme";
import {
  audioController,
  formatAudioTime,
  getAudioCoverUrl,
  useAudioPlaybackStatus,
  useAudioPlaybackTime,
} from "../utils/audioPlayer";
import { FavMark, useCuration } from "../utils/curation";
import { matchesFolderSpec } from "../utils/folderTree";
import { itemKey } from "../utils/lightboxFlight";
import { filterAndSortAudioTracks } from "../utils/presets";
import { rhythmBrain } from "../utils/rhythmBrain";

const EMPTY_LIST = [];
const EMPTY_OBJ = {};
const persistedMusicScroll = new Map();
import HoldDragRing, {
  HOLD_DRAG_DELAY_MS,
  HOLD_DRAG_FILL_MS,
  HOLD_DRAG_MOVE_PX,
} from "./HoldDragRing";

/**
 * HammelArt Records Crest + Concentric Vinyl Silhouette SVG Placeholder
 * Uses CSS variables (--hm-accent*, --stage-*) so it automatically shifts across
 * every theme accent (Cyber Violet, Emerald, Sunset Amber, Light/Dark Stage).
 */
export const HammelArtVinylPlaceholder = React.memo(function HammelArtVinylPlaceholder({
  track,
  isPlaying = false,
}) {
  const fmt = (track?.format_label || "AUDIO").toUpperCase();
  const uid = useId().replace(/:/g, "");
  const grooveId = `hmVinylGroove_${uid}`;
  const crestId = `hmCrestGrad_${uid}`;
  const midTextPathId = `hmVinylMidPath_${uid}`;
  const outerTextPathId = `hmVinylOuterPath_${uid}`;

  return (
    <div className={`hm-vinyl-placeholder ${isPlaying ? "is-playing" : ""}`} aria-hidden="true">
      <svg
        viewBox="0 0 240 240"
        className="hm-vinyl-placeholder-svg"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={grooveId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--hm-accent)" stopOpacity="0.45" />
            <stop offset="34%" stopColor="var(--stage-bg)" stopOpacity="0.96" />
            <stop offset="72%" stopColor="var(--stage-card-bg)" stopOpacity="0.98" />
            <stop offset="100%" stopColor="var(--hm-accent)" stopOpacity="0.28" />
          </radialGradient>
          <linearGradient id={crestId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--hm-accent-bright)" />
            <stop offset="100%" stopColor="var(--hm-accent)" />
          </linearGradient>
          {/* CCW circular paths from 12:00 so bottom 6:00 curved text reads upright left-to-right */}
          <path
            id={midTextPathId}
            d="M 120 66 A 54 54 0 1 0 120 174 A 54 54 0 1 0 120 66"
          />
          <path
            id={outerTextPathId}
            d="M 120 21 A 99 99 0 1 0 120 219 A 99 99 0 1 0 120 21"
          />
        </defs>

        {/* Base radial vinyl disc backdrop */}
        <circle
          cx="120"
          cy="120"
          r="106"
          fill={`url(#${grooveId})`}
          stroke="var(--hm-accent-border)"
          strokeWidth="2"
        />

        {/* Layer 3 (Far Outer Ring): HAMMELART + dashed outer rim — spins Clockwise */}
        <g className="hm-vinyl-layer-outer">
          <circle
            cx="120"
            cy="120"
            r="92"
            fill="none"
            stroke="var(--stage-border)"
            strokeWidth="1"
            strokeDasharray="6 4"
            opacity="0.72"
          />
          <text
            fontSize="7.2"
            fontWeight="800"
            letterSpacing="2.4"
            className="hm-vinyl-placeholder-brand"
            fill="var(--stage-text)"
            style={{ fontFamily: "system-ui, sans-serif" }}
          >
            <textPath href={`#${outerTextPathId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
              HAMMELART
            </textPath>
          </text>
        </g>

        {/* Layer 2 (Second Ring): File Format + middle grooves — spins Counter-Clockwise */}
        <g className="hm-vinyl-layer-mid">
          <circle
            cx="120"
            cy="120"
            r="76"
            fill="none"
            stroke="var(--hm-accent)"
            strokeWidth="0.9"
            strokeDasharray="16 7 3 7"
            opacity="0.38"
          />
          <circle
            cx="120"
            cy="120"
            r="61"
            fill="none"
            stroke="var(--stage-border)"
            strokeWidth="0.9"
            strokeDasharray="10 5"
            opacity="0.58"
          />
          <text
            fontSize="7"
            fontWeight="800"
            letterSpacing="1.8"
            className="hm-vinyl-placeholder-fmt"
            fill="var(--hm-accent-bright)"
            style={{ fontFamily: "ui-monospace, monospace" }}
          >
            <textPath href={`#${midTextPathId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
              {fmt}
            </textPath>
          </text>
        </g>

        {/* Layer 1 (Center Core Disc): Centered Crest + spindle hole — spins Clockwise */}
        <g className="hm-vinyl-layer-core">
          <circle
            cx="120"
            cy="120"
            r="46"
            fill="var(--hm-accent-soft-bg)"
            stroke="var(--hm-accent-bright)"
            strokeWidth="2"
          />
          <circle
            cx="120"
            cy="120"
            r="41"
            fill="none"
            stroke="var(--hm-accent)"
            strokeWidth="0.8"
            strokeDasharray="2 3"
            opacity="0.75"
          />
          <g transform="translate(91.3, 97) scale(0.056)">
            <path d={HAMMELART_CREST_PATH} fill={`url(#${crestId})`} />
          </g>
          <circle
            cx="120"
            cy="120"
            r="4.5"
            fill="var(--stage-bg)"
            stroke="var(--hm-accent-border)"
            strokeWidth="1.5"
          />
        </g>
      </svg>
    </div>
  );
});

/**
 * Single-node lightweight centered-pill SVG waveform renderer matching Big Player's bars,
 * plus zero-rerender live beat pulse on the currently playing card.
 */
const SvgWaveform = React.memo(function SvgWaveform({
  peaks,
  progressRatio = 0,
  isCurrent = false,
  isPlaying = false,
  onSeekRatio,
}) {
  const uid = useId().replace(/:/g, "");
  const clipId = `hmWaveClip_${uid}`;
  const gradId = `hmWaveGrad_${uid}`;
  const playedGroupRef = useRef(null);
  const draggingRef = useRef(false);

  const pathData = useMemo(() => {
    const src =
      Array.isArray(peaks) && peaks.length > 0
        ? peaks
        : Array.from({ length: 40 }, (_, i) => 0.25 + 0.45 * Math.abs(Math.sin(i * 0.55)));
    const count = Math.min(40, Math.max(24, src.length));
    const step = src.length / count;
    const vbW = 160;
    const vbH = 22;
    const slotW = vbW / count;
    const barW = Math.max(2.0, slotW - 1.5);
    const r = +(barW / 2).toFixed(2);
    let d = "";
    for (let i = 0; i < count; i++) {
      const pk = src[Math.min(src.length - 1, Math.floor(i * step))] || 0.22;
      const h = Math.max(barW + 1.5, Math.min(vbH - 2, pk * (vbH - 2)));
      const innerH = +(Math.max(0.2, h - 2 * r)).toFixed(2);
      const x = +(i * slotW).toFixed(2);
      const y = +((vbH - h) / 2).toFixed(2);
      d += `M${x},${+(y + r).toFixed(2)}a${r},${r} 0 0 1 ${barW.toFixed(2)},0v${innerH}a${r},${r} 0 0 1 -${barW.toFixed(2)},0z`;
    }
    return d;
  }, [peaks]);

  useEffect(() => {
    const el = playedGroupRef.current;
    if (!el) return undefined;
    if (!isCurrent || !isPlaying) {
      el.style.transform = "";
      el.style.filter = "";
      return undefined;
    }
    let rafId = 0;
    let lastDrawAt = 0;
    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== "undefined" && document.hidden) return;
      if (lastDrawAt > 0 && now - lastDrawAt < 32) return;
      lastDrawAt = now;
      const livePipes = rhythmBrain.getPipes();
      const e = livePipes?.active ? livePipes : rhythmBrain.step(now);
      const boost = e?.active ? (e.bass || 0) * 0.14 + (e.energy || 0) * 0.08 : 0;
      const sy = 1 + boost;
      el.style.transform = `scaleY(${sy.toFixed(3)})`;
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (playedGroupRef.current) {
        playedGroupRef.current.style.transform = "";
        playedGroupRef.current.style.filter = "";
      }
    };
  }, [isCurrent, isPlaying]);

  const seekAtClientX = (el, clientX) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    onSeekRatio?.(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)));
  };

  const handlePointerDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    seekAtClientX(e.currentTarget, e.clientX);
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    seekAtClientX(e.currentTarget, e.clientX);
  };

  const handlePointerUp = (e) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
  };

  const stopBubble = (e) => {
    e.stopPropagation();
  };

  return (
    <svg
      viewBox="0 0 160 22"
      preserveAspectRatio="none"
      className={`hm-music-wave-svg ${isCurrent ? "is-current" : ""} ${isCurrent && isPlaying ? "is-playing" : ""}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={stopBubble}
      onDoubleClick={stopBubble}
      style={{ touchAction: "none" }}
      title="Click or drag waveform to scrub"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--hm-accent-bright)" />
          <stop offset="100%" stopColor="var(--hm-accent)" />
        </linearGradient>
        {isCurrent && (
          <clipPath id={clipId}>
            <rect x="0" y="0" width={Math.max(0, Math.min(160, progressRatio * 160))} height="22" />
          </clipPath>
        )}
      </defs>
      <path d={pathData} className="hm-music-wave-base hm-music-wave-bg" />
      {!isCurrent && (
        <>
          <path
            d={pathData}
            fill={`url(#${gradId})`}
            className="hm-music-wave-vfx hm-music-wave-vfx-a"
          />
          <path
            d={pathData}
            fill={`url(#${gradId})`}
            className="hm-music-wave-vfx hm-music-wave-vfx-b"
          />
        </>
      )}
      {isCurrent && (
        <g clipPath={`url(#${clipId})`}>
          <path
            ref={playedGroupRef}
            d={pathData}
            fill={`url(#${gradId})`}
            className="hm-music-wave-played hm-music-wave-fill"
            style={{ transformOrigin: "50% 50%" }}
          />
        </g>
      )}
    </svg>
  );
});

const MusicTrackCard = React.memo(function MusicTrackCard({
  track,
  cfg,
  queue,
  isCurrent = false,
  isPlaying = false,
  activeDuration = 0,
  compactZone = false,
  isSelected = false,
  isPurgatoryView = false,
  isVanishing = false,
  isFav = false,
  isPinned = false,
  isPurg = false,
  isRadialLocked = false,
  favIcon = "star",
  noteText = "",
  onCardClick,
  onOpenTrackStudio,
  onOpenBigPlayer,
  onPrioritizeTrack,
  onRevealTrack,
  onPointerHoldStart,
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const coverUrl = useMemo(() => getAudioCoverUrl(track), [track]);
  const showCoverImg = cfg.showCoverArt !== false && Boolean(coverUrl) && !imgFailed;
  const clickTimerRef = useRef(null);
  const cardRef = useRef(null);

  const styleMode = cfg.cardStyle || "record_2_3";
  const wantsTilt = (cfg.hoverFX === "tilt" || cfg.hoverFX === "pop_tilt") && styleMode !== "detail_list";

  useEffect(() => {
    setImgFailed(false);
  }, [coverUrl]);

  useEffect(() => {
    if (!wantsTilt && cardRef.current) {
      cardRef.current.style.transform = "";
    }
  }, [wantsTilt]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, []);

  const handleCardMouseMove = (e) => {
    const el = cardRef.current;
    if (!el || !wantsTilt) return;
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
    const rx = (-ny * 13).toFixed(2);
    const ry = (nx * 13).toFixed(2);
    const lift = cfg.hoverFX === "pop_tilt" ? 1.04 : 1.012;
    const liftY = cfg.hoverFX === "pop_tilt" ? -4 : -1;
    el.style.transform = `perspective(720px) translateY(${liftY}px) scale(${lift}) rotateX(${rx}deg) rotateY(${ry}deg)`;
    el.style.setProperty("--mx", `${((nx + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${((ny + 0.5) * 100).toFixed(1)}%`);
  };

  const handleCardMouseLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.transform = "";
    }
  };

  // Subscribe to `currentTime` ticks ONLY on the single active card (`isCurrent === true`).
  const liveCurrentTime = useAudioPlaybackTime(isCurrent);
  const duration = isCurrent && activeDuration > 0 ? activeDuration : track.duration_sec || 0;
  const progressRatio = isCurrent && duration > 0 ? Math.max(0, Math.min(1, liveCurrentTime / duration)) : 0;

  useEffect(() => {
    if (isRadialLocked && cardRef.current) {
      cardRef.current.style.transform = "";
    }
  }, [isRadialLocked]);

  const showVinyl = cfg.vinylPeek !== false && !compactZone && styleMode !== "detail_list";

  const triggerPlayOrToggle = (e) => {
    e?.stopPropagation?.();
    if (!track.waveform_ready) onPrioritizeTrack?.(track);
    audioController.toggleTrack(track, queue);
  };

  const handleCardBodyClick = (e) => {
    if (onCardClick?.(e, track, queue)) return;
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    if (e.detail >= 2) return;
    clickTimerRef.current = setTimeout(() => {
      clickTimerRef.current = null;
      if (!track.waveform_ready) onPrioritizeTrack?.(track);
      audioController.toggleTrack(track, queue);
    }, 190);
  };

  const dblAction = cfg.doubleClickAction === "editor" ? "editor" : "player";

  const openPlayerForTrack = () => {
    if (!track.waveform_ready) onPrioritizeTrack?.(track);
    if (!isCurrent) {
      audioController.playTrack(track, queue);
    } else if (!isPlaying) {
      audioController.togglePlayPause();
    }
    onOpenBigPlayer?.();
  };

  const handleCardDoubleClick = (e) => {
    e?.stopPropagation?.();
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    if (dblAction === "player" && onOpenBigPlayer) {
      openPlayerForTrack();
      return;
    }
    onOpenTrackStudio?.(track);
  };

  const cornerIsPlayer = dblAction === "editor" && Boolean(onOpenBigPlayer);
  const canRenderCornerAction =
    !compactZone && (cornerIsPlayer ? Boolean(onOpenBigPlayer) : Boolean(onOpenTrackStudio));

  const handleCornerActionClick = (e) => {
    e.stopPropagation();
    if (cornerIsPlayer) {
      openPlayerForTrack();
    } else {
      onOpenTrackStudio?.(track);
    }
  };

  const handleSeek = useCallback(
    (ratio) => {
      if (!track.waveform_ready) onPrioritizeTrack?.(track);
      audioController.playTrackAtRatio(track, ratio, queue);
    },
    [track, queue, onPrioritizeTrack]
  );

  const titleText = track.title || track.filename?.replace(/\.[^/.]+$/, "") || "Untitled";
  const artistText = track.artist || "Unknown Artist";
  const folderName = track.subfolder && track.subfolder !== "(Root)" ? track.subfolder : "Root";
  const subLabel = track.bpm ? `${track.bpm} BPM` : track.genre || folderName;
  const filePathLabel =
    track.subfolder && track.subfolder !== "(Root)"
      ? `${track.subfolder}/${track.filename}`
      : track.filename;
  const labelsVisible =
    styleMode === "detail_list" || (cfg.showTitle !== false && cfg.showArtist !== false);
  const cardTooltip = labelsVisible
    ? filePathLabel
    : `${titleText} — ${artistText}\n${filePathLabel}`;

  if (styleMode === "detail_list") {
    return (
      <article
        className={`hm-music-detail-row ${isCurrent ? "is-current" : ""} ${
          isPlaying ? "is-playing" : ""
        } ${isSelected ? "is-selected" : ""} ${isRadialLocked ? "is-radial-locked" : ""} ${
          isPurg ? "is-purg" : ""
        } ${isVanishing ? "is-purg-vanishing" : ""}`}
        style={{ "--hm-music-radius": `${Math.min(12, Math.max(6, cfg.cornerRadius ?? 10))}px` }}
        data-item-key={itemKey(track)}
        onPointerDown={(e) => onPointerHoldStart?.(e, track)}
        onClick={handleCardBodyClick}
        onDoubleClick={handleCardDoubleClick}
        title={cardTooltip}
      >
        <div className="hm-music-detail-cover">
          {showCoverImg ? (
            <img
              src={coverUrl}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <Disc3 size={18} />
          )}
          {isRadialLocked && <div className="cb-radial-lock-wash" />}
          {isSelected && (
            <span className="cb-select-check is-detail" title="Selected">
              <Check size={10} strokeWidth={3} />
            </span>
          )}
          <button
            type="button"
            className={`hm-music-detail-play ${isPlaying ? "is-playing" : ""}`}
            onClick={triggerPlayOrToggle}
            aria-label={isPlaying ? `Pause ${titleText}` : `Play ${titleText}`}
          >
            {isPlaying ? <Pause size={12} fill="currentColor" /> : <Play size={12} fill="currentColor" />}
          </button>
        </div>

        <div className="hm-music-detail-main">
          <div className="hm-music-detail-title">{titleText}</div>
          <div className="hm-music-detail-sub">
            <span>{artistText}</span>
            {track.style_prompt && <span className="hm-music-detail-prompt">{track.style_prompt}</span>}
          </div>
        </div>

        <div className="hm-music-detail-folder" title={folderName}>
          <Folder size={10} />
          <span>{folderName}</span>
        </div>

        <div className="hm-music-detail-meta">
          {track.format_label && <span className="hm-music-fmt-inline">{track.format_label}</span>}
          {track.bpm && <span className="hm-music-bpm-tag">{track.bpm} BPM</span>}
        </div>

        <div className="hm-music-detail-wave">
          <SvgWaveform
            peaks={track.waveform_peaks}
            progressRatio={progressRatio}
            isCurrent={isCurrent}
            isPlaying={isPlaying}
            onSeekRatio={handleSeek}
          />
        </div>

        <div className="hm-music-detail-right">
          <span className="hm-music-dur">
            {isCurrent ? `${formatAudioTime(liveCurrentTime)} / ` : ""}
            {formatAudioTime(duration)}
          </span>
          {isPurg && (
            <span className="cb-detail-purg" title="Staged in Purgatory">
              <Flame size={11} />
            </span>
          )}
          {noteText && (
            <span className="hm-detail-ico" title={noteText}>
              <StickyNote size={11} />
            </span>
          )}
          {isFav && (
            <span className="hm-detail-fav">
              <FavMark favIcon={favIcon} filled size={12} />
            </span>
          )}
          {canRenderCornerAction && (
            <button
              type="button"
              className="hm-icon-btn sm"
              onClick={handleCornerActionClick}
              title={
                cornerIsPlayer
                  ? "Open Studio Player (Double-click opens Track Studio)"
                  : "Open Track Studio (Double-click opens Studio Player)"
              }
            >
              {cornerIsPlayer ? <Maximize2 size={11} /> : <SlidersHorizontal size={11} />}
            </button>
          )}
        </div>
      </article>
    );
  }

  return (
    <article
      ref={cardRef}
      className={`hm-music-card style-${styleMode} fx-${cfg.hoverFX || "pop"} ${
        isCurrent ? "is-current" : ""
      } ${isPlaying ? "is-playing" : ""} ${isSelected ? "is-selected" : ""} ${
        isRadialLocked ? "is-radial-locked" : ""
      } ${isPurg ? "is-purg" : ""} ${isVanishing ? "is-purg-vanishing" : ""} ${
        showVinyl ? "has-vinyl-peek" : ""
      }`}
      style={{ "--hm-music-radius": `${cfg.cornerRadius ?? 14}px` }}
      data-item-key={itemKey(track)}
      onPointerDown={(e) => onPointerHoldStart?.(e, track)}
      onMouseMove={wantsTilt && !isRadialLocked ? handleCardMouseMove : undefined}
      onMouseLeave={wantsTilt ? handleCardMouseLeave : undefined}
      onClick={handleCardBodyClick}
      onDoubleClick={handleCardDoubleClick}
      title={cardTooltip}
    >
      <div className="hm-music-sleeve-wrap">
        {showVinyl && (
          <div className={`hm-music-vinyl-disc ${isPlaying ? "is-spinning" : ""}`} aria-hidden="true">
            <div className="hm-music-vinyl-center" />
          </div>
        )}

        <div className="hm-music-cover-box">
          {showCoverImg ? (
            <img
              src={coverUrl}
              alt={titleText}
              className="hm-music-cover-img"
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <HammelArtVinylPlaceholder track={track} isPlaying={isPlaying} />
          )}
          {isRadialLocked && <div className="cb-radial-lock-wash" />}
        </div>

        {isSelected && (
          <span className="cb-select-check" title="Selected">
            <Check size={11} strokeWidth={3} />
          </span>
        )}

        {(cfg.showFormatBadge !== false || track.has_workflow || isFav || isPinned || isPurg) && (
          <div className="hm-music-badges">
            {cfg.showFormatBadge !== false && track.format_label && (
              <span className="hm-music-fmt-badge">{track.format_label}</span>
            )}
            {track.has_workflow && (
              <span className="hm-music-comfy-badge" title="Contains embedded ComfyUI Audio Workflow">
                <Workflow size={10} />
              </span>
            )}
            {isPurg && (
              <span className="hm-music-purg-badge" title="Staged in Purgatory">
                <Flame size={10} />
              </span>
            )}
            {isPinned && (
              <span className="hm-music-pin-badge" title="Pinned to top">
                <Pin size={10} />
              </span>
            )}
            {isFav && (
              <span className="hm-music-fav-badge">
                <FavMark favIcon={favIcon} filled size={10} />
              </span>
            )}
          </div>
        )}

        {canRenderCornerAction && (
          <button
            type="button"
            className="hm-music-explorer-btn"
            onClick={handleCornerActionClick}
            title={
              cornerIsPlayer
                ? "Open Studio Player (Double-click opens Track Studio)"
                : "Open Track Studio (Double-click opens Studio Player)"
            }
            aria-label={
              cornerIsPlayer
                ? `Open Studio Player for ${titleText}`
                : `Open Track Studio for ${titleText}`
            }
          >
            {cornerIsPlayer ? <Maximize2 size={12} /> : <SlidersHorizontal size={12} />}
          </button>
        )}

        {cfg.showPlayBtn !== false && (
          <button
            type="button"
            className={`hm-music-play-btn ${isPlaying ? "is-playing" : ""}`}
            onClick={triggerPlayOrToggle}
            aria-label={isPlaying ? `Pause ${titleText}` : `Play ${titleText}`}
          >
            {isPlaying ? (
              <Pause size={16} fill="currentColor" />
            ) : (
              <Play size={16} fill="currentColor" style={{ marginLeft: 1 }} />
            )}
          </button>
        )}

        {styleMode !== "record_2_3" &&
          (cfg.showTitle !== false || cfg.showArtist !== false || cfg.showDuration !== false) && (
            <div className="hm-music-cover-overlay">
              {cfg.showTitle !== false && <div className="hm-music-title">{titleText}</div>}
              {(cfg.showArtist !== false || cfg.showDuration !== false) && (
                <div className="hm-music-meta-row">
                  <span className="hm-music-artist">{cfg.showArtist !== false ? artistText : ""}</span>
                  {cfg.showDuration !== false && (
                    <span className="hm-music-dur">{formatAudioTime(duration)}</span>
                  )}
                </div>
              )}
            </div>
          )}
      </div>

      {styleMode === "record_2_3" && (
        <div className="hm-music-info-deck">
          <div className="hm-music-deck-top">
            {cfg.showTitle !== false && (
              <div className="hm-music-title" title={titleText}>
                {titleText}
              </div>
            )}
            {(cfg.showArtist !== false || cfg.showDuration !== false) && (
              <div className="hm-music-meta-row">
                <span className="hm-music-artist" title={artistText}>
                  {cfg.showArtist !== false ? artistText : subLabel}
                </span>
                {cfg.showDuration !== false && (
                  <span className="hm-music-dur">
                    {isCurrent ? `${formatAudioTime(liveCurrentTime)} / ` : ""}
                    {formatAudioTime(duration)}
                  </span>
                )}
              </div>
            )}
          </div>

          {cfg.showWaveform !== false ? (
            <SvgWaveform
              peaks={track.waveform_peaks}
              progressRatio={progressRatio}
              isCurrent={isCurrent}
              isPlaying={isPlaying}
              onSeekRatio={handleSeek}
            />
          ) : (
            <div className="hm-music-deck-sub">{subLabel}</div>
          )}
        </div>
      )}
      {wantsTilt && <div className="cb-tile-sheen hm-music-sheen" aria-hidden="true" />}
    </article>
  );
});

export function MusicEngine({
  tracks = EMPTY_LIST,
  audioFolders = EMPTY_LIST,
  audioNeedsSetup = false,
  audioLoading = false,
  waveformStatus = null,
  cfg = EMPTY_OBJ,
  compactZone = false,
  isPurgatoryView = false,
  folderFilter = "ALL",
  folderCombos = EMPTY_LIST,
  searchQuery = "",
  searchFavOnly = false,
  searchAllFolders = false,
  advancedFilter = null,
  sortBy = "newest",
  selectedKeys = null,
  vanishingKeys = null,
  dragToMoveEnabled = false,
  onClearSelection,
  onCardClick,
  onBeginTileDrag,
  onOpenMountMusicModal,
  onRefreshAudio,
  onPatchCfg,
  onOpenCustomize,
  onRevealTrack,
  onPrioritizeTrack,
  onOpenTrackStudio,
  onOpenBigPlayer,
}) {
  const playback = useAudioPlaybackStatus();
  const curation = useCuration();
  const favSet = curation?.favSet;
  const pinSet = curation?.pinSet;
  const purgatorySet = curation?.purgatorySet;
  const notesMap = curation?.notesMap;
  const folderRules = curation?.folderRules;
  const bypassFolderRules = curation?.bypassFolderRules;
  const [formatFilter, setFormatFilter] = useState("ALL");

  const scrollerRef = useRef(null);
  const [box, setBox] = useState({ w: 1100, h: 640 });
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRafRef = useRef(null);
  const holdDragRef = useRef(null);
  const [dragRing, setDragRing] = useState(null);
  const onBeginTileDragRef = useRef(onBeginTileDrag);
  onBeginTileDragRef.current = onBeginTileDrag;

  const folderSpecKey = typeof folderFilter === "string" ? folderFilter : JSON.stringify(folderFilter || "");
  const scrollScopeKey = `${compactZone ? "zone" : "main"}|${isPurgatoryView ? "purg" : "vault"}|${folderSpecKey}|${formatFilter}|${cfg.cardStyle || "record_2_3"}`;
  const scrollScopeKeyRef = useRef(scrollScopeKey);
  scrollScopeKeyRef.current = scrollScopeKey;
  const prevScrollScopeRef = useRef(null);
  const pendingRestoreTopRef = useRef(0);
  const prevMusicGridRef = useRef(null);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const measure = () => {
      setBox({
        w: Math.max(180, el.clientWidth || 1100),
        h: Math.max(120, el.clientHeight || 640),
      });
      if (pendingRestoreTopRef.current > 0 && el.scrollHeight > el.clientHeight) {
        const target = pendingRestoreTopRef.current;
        el.scrollTop = target;
        if (Math.abs(el.scrollTop - target) <= 2 || el.scrollTop >= el.scrollHeight - el.clientHeight - 2) {
          pendingRestoreTopRef.current = 0;
        }
        setScrollTop(el.scrollTop);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [audioNeedsSetup]);

  const handleScroll = useCallback(() => {
    if (scrollerRef.current) {
      persistedMusicScroll.set(scrollScopeKeyRef.current, scrollerRef.current.scrollTop);
    }
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (scrollerRef.current) {
        const nextTop = scrollerRef.current.scrollTop;
        persistedMusicScroll.set(scrollScopeKeyRef.current, nextTop);
        setScrollTop(nextTop);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Hold-to-Drag into FolderSidebar loop (on-demand only while pointer is held down)
  const holdDragRafRef = useRef(0);
  const stopHoldDrag = useCallback(() => {
    if (holdDragRafRef.current) {
      cancelAnimationFrame(holdDragRafRef.current);
      holdDragRafRef.current = 0;
    }
    holdDragRef.current = null;
    setDragRing(null);
  }, []);

  useEffect(() => {
    if (!dragToMoveEnabled) stopHoldDrag();
  }, [dragToMoveEnabled, stopHoldDrag]);

  useEffect(() => {
    const onMove = (e) => {
      const hd = holdDragRef.current;
      if (!hd) return;
      hd.curX = e.clientX;
      hd.curY = e.clientY;
      if (
        performance.now() - hd.startTime < HOLD_DRAG_DELAY_MS &&
        Math.hypot(e.clientX - hd.startX, e.clientY - hd.startY) > HOLD_DRAG_MOVE_PX
      ) {
        stopHoldDrag();
      }
    };
    const onUp = () => {
      if (holdDragRef.current) {
        stopHoldDrag();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("blur", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("blur", onUp);
      stopHoldDrag();
    };
  }, [stopHoldDrag]);

  const handlePointerHoldStart = useCallback(
    (e, track) => {
      if (!dragToMoveEnabled || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
      stopHoldDrag();
      holdDragRef.current = {
        item: track,
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        startTime: performance.now(),
        triggered: false,
      };
      const tickHold = () => {
        const hd = holdDragRef.current;
        if (!hd || hd.triggered) {
          holdDragRafRef.current = 0;
          return;
        }
        const elapsed = performance.now() - hd.startTime;
        if (elapsed >= HOLD_DRAG_DELAY_MS) {
          const pct = Math.min(1, (elapsed - HOLD_DRAG_DELAY_MS) / HOLD_DRAG_FILL_MS);
          setDragRing({ x: hd.curX, y: hd.curY, progress: pct });
          if (pct >= 1) {
            hd.triggered = true;
            holdDragRafRef.current = 0;
            holdDragRef.current = null;
            setDragRing(null);
            onBeginTileDragRef.current?.(hd.item, hd.curX, hd.curY);
            return;
          }
        }
        holdDragRafRef.current = requestAnimationFrame(tickHold);
      };
      holdDragRafRef.current = requestAnimationFrame(tickHold);
    },
    [dragToMoveEnabled, stopHoldDrag]
  );

  const availableFormats = useMemo(() => {
    const s = new Set();
    for (const t of tracks) {
      if (t?.format_label) s.add(t.format_label.toUpperCase());
    }
    return ["ALL", ...Array.from(s).sort()];
  }, [tracks]);

  const filteredTracks = useMemo(
    () =>
      filterAndSortAudioTracks(tracks, {
        folderFilter,
        folderCombos,
        formatFilter,
        searchQuery,
        searchFavOnly,
        searchAllFolders,
        sortBy,
        favSet,
        pinSet,
        purgatorySet,
        notesMap,
        isPurgatoryView,
        advancedFilter,
        folderRules,
        bypassFolderRules,
      }),
    [
      tracks,
      folderFilter,
      folderCombos,
      formatFilter,
      searchQuery,
      searchFavOnly,
      searchAllFolders,
      sortBy,
      favSet,
      pinSet,
      purgatorySet,
      notesMap,
      isPurgatoryView,
      advancedFilter,
      folderRules,
      bypassFolderRules,
    ]
  );

  useEffect(() => {
    if (playback.currentTrack && filteredTracks.length > 0) {
      if (filteredTracks.some((t) => t.id === playback.currentTrack.id)) {
        audioController.syncQueue(filteredTracks);
      }
    }
  }, [filteredTracks, playback.currentTrack]);

  // Restore scroll when remounting (e.g. after Gallery Cover Picker) or reset on explicit folder/layout switch
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const prevKey = prevScrollScopeRef.current;
    prevScrollScopeRef.current = scrollScopeKey;

    let targetTop = 0;
    if (prevKey === null) {
      targetTop = persistedMusicScroll.get(scrollScopeKey) || 0;
    } else if (prevKey !== scrollScopeKey) {
      persistedMusicScroll.set(scrollScopeKey, 0);
      targetTop = 0;
    } else {
      return;
    }
    pendingRestoreTopRef.current = targetTop;
    el.scrollTop = targetTop;
    setScrollTop(targetTop);
  }, [scrollScopeKey]);

  const styleMode = cfg.cardStyle || "record_2_3";
  const isDetailList = styleMode === "detail_list";
  const maxCols = isDetailList
    ? 1
    : compactZone
    ? Math.max(1, Math.min(6, cfg.cols ?? 2))
    : Math.max(1, Math.min(10, cfg.cols ?? 5));
  const gap = isDetailList
    ? Math.max(4, Math.min(12, Math.round((cfg.gap ?? 16) * 0.45)))
    : Math.max(4, Math.min(36, cfg.gap ?? 16));
  const sizeFill = compactZone ? 100 : Math.max(30, Math.min(100, cfg.sizeFill ?? 92));

  const padX = compactZone ? 20 : 36;
  const availW = Math.max(180, (box.w - padX) * (sizeFill / 100));
  const minCardW = compactZone ? 96 : 122;
  const cols = isDetailList
    ? 1
    : Math.max(1, Math.min(maxCols, Math.floor((availW + gap) / (minCardW + gap))));

  // Deterministic Spatial Row Virtualization (exact 120 FPS performance even at 5,000+ songs!)
  const virtualSlice = useMemo(() => {
    const cardW = isDetailList ? availW : Math.max(64, (availW - gap * (cols - 1)) / cols);
    const cardH = isDetailList
      ? 56
      : styleMode === "record_2_3"
      ? Math.round(cardW * 1.5)
      : Math.round(cardW);
    const rowStride = cardH + gap;
    const totalRows = Math.ceil(filteredTracks.length / cols);
    const totalH = Math.max(0, totalRows * rowStride - (totalRows > 0 ? gap : 0));

    const startRow = Math.max(0, Math.floor((scrollTop - 60) / Math.max(1, rowStride)) - 2);
    const endRow = Math.min(totalRows - 1, Math.ceil((scrollTop + box.h + 60) / Math.max(1, rowStride)) + 2);

    const visibleItems =
      totalRows > 0 && endRow >= startRow
        ? filteredTracks.slice(startRow * cols, (endRow + 1) * cols)
        : [];
    const offsetY = startRow * rowStride;
    const densityTier = isDetailList
      ? "normal"
      : cardW < 108
      ? "micro"
      : cardW < 148
      ? "compact"
      : "normal";

    return { availW, cardW, rowStride, densityTier, totalH, offsetY, visibleItems };
  }, [filteredTracks, availW, box.h, scrollTop, cols, gap, styleMode, isDetailList]);

  // Keep viewport anchored to the same track row when resizing columns (`Ctrl+Wheel`) or card size
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const prev = prevMusicGridRef.current;
    prevMusicGridRef.current = {
      scrollScopeKey,
      cols,
      rowStride: virtualSlice.rowStride,
    };
    if (
      !el ||
      !prev ||
      prev.scrollScopeKey !== scrollScopeKey ||
      (prev.cols === cols && Math.abs(prev.rowStride - virtualSlice.rowStride) <= 1)
    ) {
      return;
    }
    const curTop = el.scrollTop;
    if (curTop <= 12 || !filteredTracks.length) return;
    const anchorRow = Math.floor(curTop / Math.max(1, prev.rowStride));
    const rowFrac = (curTop - anchorRow * prev.rowStride) / Math.max(1, prev.rowStride);
    const anchorIdx = Math.min(filteredTracks.length - 1, anchorRow * prev.cols);
    const newRow = Math.floor(anchorIdx / Math.max(1, cols));
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    const nextTop = Math.max(
      0,
      Math.min(maxScroll, Math.round((newRow + rowFrac) * virtualSlice.rowStride))
    );
    el.scrollTop = nextTop;
    persistedMusicScroll.set(scrollScopeKey, nextTop);
    setScrollTop(nextTop);
  }, [scrollScopeKey, cols, virtualSlice.rowStride, filteredTracks.length]);

  // Empty Music Vault Onboarding Card -> links straight into unified AddRootModal
  if (audioNeedsSetup && tracks.length === 0) {
    return (
      <div ref={scrollerRef} className={`hm-music-stage ${compactZone ? "is-zone" : ""}`}>
        <div className="hm-music-empty-card">
          <div className="hm-music-empty-badge">
            <Disc3 size={28} />
          </div>
          <h3>No Music Folders Mounted Yet</h3>
          <p>
            Mount a dedicated Music folder (or set an existing folder to Hybrid) in the shared{" "}
            <strong>Folders</strong> tree. Supports MP3, WAV, FLAC, OGG &amp; M4A with automatic
            cover art, tags &amp; background waveforms.
          </p>
          <div className="hm-music-empty-actions">
            {onOpenMountMusicModal && (
              <button
                type="button"
                className="hm-btn hm-btn-primary"
                onClick={onOpenMountMusicModal}
              >
                <FolderPlus size={14} /> Mount Music Folder…
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={scrollerRef}
      onScroll={handleScroll}
      onClick={(e) => {
        if (selectedKeys?.size > 0 && !e.target?.closest?.("[data-item-key]")) {
          onClearSelection?.();
        }
      }}
      className={`hm-music-stage ${compactZone ? "is-zone" : ""}`}
    >
      {!compactZone && !isPurgatoryView && (
        <div className="hm-music-toolbar">
          <div className="hm-music-toolbar-left">
            <span className="hm-music-count-pill">
              <Music2 size={12} />
              <span>
                {filteredTracks.length} {filteredTracks.length === 1 ? "Track" : "Tracks"}
              </span>
            </span>

            {waveformStatus?.active && waveformStatus?.total > 0 && (
              <span
                className="hm-music-wave-progress-pill"
                title="Analyzing real audio waveforms in background (cached across restarts)"
              >
                <AudioLines size={12} className="hm-pulse" />
                <span>
                  Waveforms {waveformStatus.done}/{waveformStatus.total}
                </span>
              </span>
            )}

            <div className="hm-music-fmt-pills">
              {availableFormats.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  className={`hm-music-fmt-chip ${formatFilter === fmt ? "active" : ""}`}
                  onClick={() => setFormatFilter(fmt)}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <div className="hm-music-toolbar-right">
            {onPatchCfg && (
              <div className="hm-music-view-switch" role="group" aria-label="Music View Style">
                <button
                  type="button"
                  className={`hm-music-fmt-chip ${!isDetailList ? "active" : ""}`}
                  onClick={() => onPatchCfg({ cardStyle: styleMode === "detail_list" ? "record_2_3" : styleMode })}
                  title="Record Card Grid"
                >
                  <LayoutGrid size={11} />
                </button>
                <button
                  type="button"
                  className={`hm-music-fmt-chip ${isDetailList ? "active" : ""}`}
                  onClick={() => onPatchCfg({ cardStyle: "detail_list" })}
                  title="Explorer Detail List"
                >
                  <List size={11} />
                </button>
              </div>
            )}

            {onOpenBigPlayer && (
              <button
                type="button"
                className="hm-btn"
                onClick={onOpenBigPlayer}
                title="Open Atelier Big Studio Player"
              >
                <Disc3 size={12} />
                <span>Studio Player</span>
              </button>
            )}

            <button
              type="button"
              className="hm-btn"
              onClick={onRefreshAudio}
              title="Rescan mounted music folders"
            >
              <RefreshCw size={12} className={audioLoading ? "hm-spin" : ""} />
              <span>Rescan</span>
            </button>
            {onOpenMountMusicModal && (
              <button
                type="button"
                className="hm-btn"
                onClick={onOpenMountMusicModal}
                title="Mount a Music or Hybrid root folder"
              >
                <FolderPlus size={12} />
                <span>+ Music Root</span>
              </button>
            )}
          </div>
        </div>
      )}

      {filteredTracks.length === 0 ? (
        <div className="hm-music-no-results">
          <Search size={22} style={{ opacity: 0.65 }} />
          <div>No audio tracks match the current filter.</div>
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            {formatFilter !== "ALL" && (
              <button type="button" className="hm-btn" onClick={() => setFormatFilter("ALL")}>
                <X size={12} /> Clear Format
              </button>
            )}
            {onOpenCustomize && (
              <button type="button" className="hm-btn" onClick={onOpenCustomize}>
                Music Settings
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          className="hm-music-virtual-spacer"
          style={{ width: `${sizeFill}%`, height: `${virtualSlice.totalH}px` }}
        >
          <div
            className={`hm-music-grid ${isDetailList ? "is-detail-list" : ""} density-${virtualSlice.densityTier}`}
            style={{
              width: "100%",
              gap: `${gap}px`,
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              transform: `translate3d(0, ${virtualSlice.offsetY}px, 0)`,
            }}
          >
            {virtualSlice.visibleItems.map((track) => {
              const tk = itemKey(track);
              const isCur = playback.currentTrack?.id === track.id;
              return (
                <MusicTrackCard
                  key={track.id}
                  track={track}
                  cfg={cfg}
                  queue={filteredTracks}
                  isCurrent={isCur}
                  isPlaying={Boolean(isCur && playback.isPlaying)}
                  activeDuration={isCur ? playback.duration : 0}
                  compactZone={compactZone}
                  isSelected={Boolean(selectedKeys?.has(tk))}
                  isPurgatoryView={isPurgatoryView}
                  isVanishing={Boolean(vanishingKeys?.has(tk))}
                  isFav={curation?.isFavorited?.(track) || false}
                  isPinned={curation?.isPinned?.(track) || false}
                  isPurg={isPurgatoryView || curation?.isInPurgatory?.(track) || false}
                  isRadialLocked={Boolean(curation?.radialLockedKey && curation.radialLockedKey === tk)}
                  favIcon={curation?.favIcon || "star"}
                  noteText={curation?.getNote?.(track) || ""}
                  onCardClick={onCardClick}
                  onOpenTrackStudio={onOpenTrackStudio}
                  onOpenBigPlayer={onOpenBigPlayer}
                  onPrioritizeTrack={onPrioritizeTrack}
                  onRevealTrack={onRevealTrack}
                  onPointerHoldStart={handlePointerHoldStart}
                />
              );
            })}
          </div>
        </div>
      )}

      <HoldDragRing ring={dragRing} />
    </div>
  );
}
