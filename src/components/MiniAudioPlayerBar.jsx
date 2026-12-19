import React, { useEffect, useRef, useState } from "react";
import {
  Disc3,
  GripHorizontal,
  Maximize2,
  Music2,
  PanelBottom,
  PanelRight,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  audioController,
  formatAudioTime,
  getAudioCoverUrl,
  useAudioPlayer,
} from "../utils/audioPlayer";
import { rhythmBrain, useRhythmBrainConfig } from "../utils/rhythmBrain";

const FLOAT_POS_KEY = "hm_audio_float_pos_v1";
const FLOAT_W = 244;
const FLOAT_H = 228;

function clampFloatPos(x, y) {
  if (typeof window === "undefined") return { x: 24, y: 24 };
  const maxX = Math.max(12, window.innerWidth - FLOAT_W - 12);
  const maxY = Math.max(12, window.innerHeight - FLOAT_H - 12);
  return {
    x: Math.round(Math.max(12, Math.min(maxX, x))),
    y: Math.round(Math.max(12, Math.min(maxY, y))),
  };
}

function loadFloatPos() {
  if (typeof window === "undefined") return { x: 24, y: 24 };
  try {
    const raw = window.localStorage.getItem(FLOAT_POS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) {
        return clampFloatPos(p.x, p.y);
      }
    }
  } catch {}
  return clampFloatPos(window.innerWidth - FLOAT_W - 18, window.innerHeight - FLOAT_H - 22);
}

function saveFloatPos(pos) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FLOAT_POS_KEY, JSON.stringify(pos));
  } catch {}
}

function nextDockMode(cur) {
  return cur === "bottom" ? "float" : "bottom";
}

function DockCycleIcon({ dockMode }) {
  return dockMode === "bottom" ? <PanelRight size={13} /> : <PanelBottom size={13} />;
}

/**
 * Slim persistent Now-Playing Bar / Edge Sideplayer across ALL Atelier modes.
 * Shares one Web Audio DSP state with BigAudioPlayerModal.
 */
export function MiniAudioPlayerBar({
  onOpenMusicMode,
  onExpandBigPlayer,
  dockMode = "bottom",
  onChangeDockMode,
  appMode,
  hidden = false,
}) {
  const player = useAudioPlayer();
  const track = player.currentTrack;
  const [imgErr, setImgErr] = useState(false);
  const { patch: vfxPatch } = useRhythmBrainConfig();
  const [floatPos, setFloatPos] = useState(loadFloatPos);
  const [draggingFloat, setDraggingFloat] = useState(false);
  const floatDragRef = useRef(null);
  const floatDragMovedRef = useRef(false);
  const floatPosRef = useRef(floatPos);
  floatPosRef.current = floatPos;
  const scrubDraggingRef = useRef(false);

  useEffect(() => {
    rhythmBrain.loadPresetsFromServer();
  }, []);

  useEffect(() => {
    const onResize = () => {
      setFloatPos((prev) => clampFloatPos(prev.x, prev.y));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleFloatDragStart = (e) => {
    if (e.button !== 0 || e.target?.closest?.(".hm-side-player-win-btns")) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    floatDragMovedRef.current = false;
    floatDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: floatPosRef.current.x,
      origY: floatPosRef.current.y,
    };
    setDraggingFloat(true);
  };

  const handleFloatDragMove = (e) => {
    const d = floatDragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!floatDragMovedRef.current && Math.hypot(dx, dy) > 4) {
      floatDragMovedRef.current = true;
    }
    const next = clampFloatPos(d.origX + dx, d.origY + dy);
    setFloatPos(next);
  };

  const handleFloatDragEnd = (e) => {
    if (!floatDragRef.current) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    floatDragRef.current = null;
    setDraggingFloat(false);
    saveFloatPos(floatPosRef.current);
  };

  const coverUrl = getAudioCoverUrl(track);
  useEffect(() => {
    setImgErr(false);
  }, [coverUrl]);

  if (!track || hidden) return null;

  const isFloating = dockMode !== "bottom";
  const duration = player.duration > 0 ? player.duration : track.duration_sec || 0;
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (player.currentTime / duration) * 100)) : 0;
  const titleText = track.title || track.filename?.replace(/\.[^/.]+$/, "") || "Untitled";
  const artistText = track.artist || track.format_label || "Audio Track";

  const scrubTrackAtClientX = (el, clientX) => {
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    audioController.seekRatio((clientX - rect.left) / rect.width);
  };

  const handleScrubPointerDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    scrubDraggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrubTrackAtClientX(e.currentTarget, e.clientX);
  };

  const handleScrubPointerMove = (e) => {
    if (!scrubDraggingRef.current) return;
    e.stopPropagation();
    scrubTrackAtClientX(e.currentTarget, e.clientX);
  };

  const handleScrubPointerUp = (e) => {
    if (!scrubDraggingRef.current) return;
    e.stopPropagation();
    scrubDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
  };

  const loopTitle =
    player.loopMode === "one"
      ? "Repeat One"
      : player.loopMode === "all"
      ? "Repeat Queue"
      : "Repeat Off";

  if (isFloating) {
    return (
      <div
        className={`hm-mini-audio-bar is-side is-floating ${draggingFloat ? "is-dragging" : ""} ${
          player.isPlaying ? "is-playing" : ""
        }`}
        style={{ left: `${floatPos.x}px`, top: `${floatPos.y}px` }}
        role="region"
        aria-label="Atelier Sideplayer"
      >
        <div
          className="hm-side-player-top"
          onPointerDown={handleFloatDragStart}
          onPointerMove={handleFloatDragMove}
          onPointerUp={handleFloatDragEnd}
          onPointerCancel={handleFloatDragEnd}
          title="Drag to move Sideplayer anywhere"
        >
          <button
            type="button"
            className="hm-side-player-chip"
            onClick={() => {
              if (floatDragMovedRef.current) {
                floatDragMovedRef.current = false;
                return;
              }
              if (appMode !== "music" && onOpenMusicMode) onOpenMusicMode();
              else onExpandBigPlayer?.();
            }}
            title={appMode !== "music" ? "Drag to move · Click for Music Vault" : "Drag to move · Click for Big Player"}
          >
            <GripHorizontal size={11} />
            <span>Sideplayer</span>
          </button>

          <div className="hm-side-player-win-btns">
            <button
              type="button"
              className={`hm-mini-audio-ico-btn sm ${vfxPatch?.enabled ? "is-on" : ""}`}
              onClick={() => rhythmBrain.setMasterEnabled(!vfxPatch?.enabled)}
              title={vfxPatch?.enabled ? "Mute Music-Reactive Visuals (Customize → Music-Reactive Visuals)" : "Enable Music-Reactive Visuals"}
              aria-label="Toggle Music-Reactive Visuals"
            >
              <Sparkles size={12} />
            </button>
            <button
              type="button"
              className="hm-mini-audio-ico-btn sm"
              onClick={() => onChangeDockMode?.("bottom")}
              title="Dock to Bottom Studio Strip"
              aria-label="Dock to Bottom Studio Strip"
            >
              <DockCycleIcon dockMode={dockMode} />
            </button>
            <button
              type="button"
              className="hm-mini-audio-ico-btn sm"
              onClick={() => onExpandBigPlayer?.()}
              title="Expand to Atelier Big Player"
              aria-label="Expand to Atelier Big Player"
            >
              <Maximize2 size={12} />
            </button>
            <button
              type="button"
              className="hm-mini-audio-ico-btn sm"
              onClick={() => audioController.stop()}
              title="Stop & Hide Player"
              aria-label="Stop & Hide Player"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        <button
          type="button"
          className="hm-side-player-identity"
          onClick={() => onExpandBigPlayer?.()}
          title="Expand to Atelier Big Player"
        >
          <div className={`hm-mini-audio-thumb is-side-thumb ${player.isPlaying ? "is-spinning" : ""}`}>
            {coverUrl && !imgErr ? (
              <img src={coverUrl} alt="" onError={() => setImgErr(true)} />
            ) : (
              <Disc3 size={20} />
            )}
          </div>
          <div className="hm-mini-audio-meta">
            <div className="hm-mini-audio-title">{titleText}</div>
            <div className="hm-mini-audio-sub">
              <span>{artistText}</span>
              {track.format_label && <span className="hm-mini-audio-fmt">{track.format_label}</span>}
            </div>
          </div>
        </button>

        <div className="hm-side-player-progress-wrap">
          <div
            className="hm-mini-audio-progress-track is-rounded"
            onPointerDown={handleScrubPointerDown}
            onPointerMove={handleScrubPointerMove}
            onPointerUp={handleScrubPointerUp}
            onPointerCancel={handleScrubPointerUp}
            style={{ touchAction: "none" }}
            title="Click or drag to scrub"
          >
            <div
              className="hm-mini-audio-progress-fill"
              style={{ width: `${progressPct.toFixed(2)}%` }}
            />
          </div>
          <div className="hm-side-player-times">
            <span>{formatAudioTime(player.currentTime)}</span>
            <span>{formatAudioTime(duration)}</span>
          </div>
        </div>

        <div className="hm-side-player-controls">
          <button
            type="button"
            className={`hm-mini-audio-ico-btn ${player.shuffle ? "is-on" : ""}`}
            onClick={() => audioController.toggleShuffle()}
            title="Shuffle Queue"
          >
            <Shuffle size={13} />
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => audioController.prev()}
            title="Previous Track"
          >
            <SkipBack size={14} />
          </button>

          <button
            type="button"
            className={`hm-mini-audio-play-cta ${player.isPlaying ? "is-playing" : ""}`}
            onClick={() => audioController.togglePlayPause()}
            aria-label={player.isPlaying ? "Pause" : "Play"}
            title={player.isPlaying ? "Pause" : "Play"}
          >
            {player.isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
            )}
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => audioController.next()}
            title="Next Track"
          >
            <SkipForward size={14} />
          </button>

          <button
            type="button"
            className={`hm-mini-audio-ico-btn ${player.loopMode !== "off" ? "is-on" : ""}`}
            onClick={() => audioController.cycleLoop()}
            title={loopTitle}
          >
            {player.loopMode === "one" ? <Repeat1 size={13} /> : <Repeat size={13} />}
          </button>
        </div>

        <div className="hm-side-player-vol-row">
          <button
            type="button"
            className="hm-mini-audio-ico-btn sm"
            onClick={() => audioController.toggleMute()}
            title={player.muted ? "Unmute" : "Mute"}
          >
            {player.muted || player.volume === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={player.muted ? 0 : player.volume}
            onChange={(e) => audioController.setVolume(parseFloat(e.target.value))}
            className="hm-mini-audio-vol-slider is-full"
            aria-label="Volume"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`hm-mini-audio-bar is-docked ${player.isPlaying ? "is-playing" : ""}`}
      role="region"
      aria-label="Audio Now Playing Bar"
    >
      {/* Top hairline clickable progress rail */}
      <div
        className="hm-mini-audio-progress-track"
        onPointerDown={handleScrubPointerDown}
        onPointerMove={handleScrubPointerMove}
        onPointerUp={handleScrubPointerUp}
        onPointerCancel={handleScrubPointerUp}
        style={{ touchAction: "none" }}
        title="Click or drag to scrub"
      >
        <div
          className="hm-mini-audio-progress-fill"
          style={{ width: `${progressPct.toFixed(2)}%` }}
        />
      </div>

      <div className="hm-mini-audio-inner">
        {/* Track Identity (click thumb/title to expand into Atelier Big Player) */}
        <button
          type="button"
          className="hm-mini-audio-identity"
          onClick={() => onExpandBigPlayer?.()}
          title="Expand to Atelier Big Player"
        >
          <div className={`hm-mini-audio-thumb ${player.isPlaying ? "is-spinning" : ""}`}>
            {coverUrl && !imgErr ? (
              <img src={coverUrl} alt="" onError={() => setImgErr(true)} />
            ) : (
              <Disc3 size={18} />
            )}
          </div>
          <div className="hm-mini-audio-meta">
            <div className="hm-mini-audio-title">{titleText}</div>
            <div className="hm-mini-audio-sub">
              <span>{artistText}</span>
              {track.format_label && <span className="hm-mini-audio-fmt">{track.format_label}</span>}
            </div>
          </div>
        </button>

        {/* Transport Controls */}
        <div className="hm-mini-audio-controls">
          <button
            type="button"
            className={`hm-mini-audio-ico-btn ${player.shuffle ? "is-on" : ""}`}
            onClick={() => audioController.toggleShuffle()}
            title="Shuffle Queue"
          >
            <Shuffle size={13} />
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => audioController.prev()}
            title="Previous Track"
          >
            <SkipBack size={14} />
          </button>

          <button
            type="button"
            className={`hm-mini-audio-play-cta ${player.isPlaying ? "is-playing" : ""}`}
            onClick={() => audioController.togglePlayPause()}
            aria-label={player.isPlaying ? "Pause" : "Play"}
            title={player.isPlaying ? "Pause" : "Play"}
          >
            {player.isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" style={{ marginLeft: 1 }} />
            )}
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => audioController.next()}
            title="Next Track"
          >
            <SkipForward size={14} />
          </button>

          <button
            type="button"
            className={`hm-mini-audio-ico-btn ${player.loopMode !== "off" ? "is-on" : ""}`}
            onClick={() => audioController.cycleLoop()}
            title={loopTitle}
          >
            {player.loopMode === "one" ? <Repeat1 size={13} /> : <Repeat size={13} />}
          </button>
        </div>

        {/* Time + Volume + Sideplayer / Expand / Dismiss */}
        <div className="hm-mini-audio-right">
          <span className="hm-mini-audio-time">
            {formatAudioTime(player.currentTime)} / {formatAudioTime(duration)}
          </span>

          <div className="hm-mini-audio-vol">
            <button
              type="button"
              className="hm-mini-audio-ico-btn"
              onClick={() => audioController.toggleMute()}
              title={player.muted ? "Unmute" : "Mute"}
            >
              {player.muted || player.volume === 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={player.muted ? 0 : player.volume}
              onChange={(e) => audioController.setVolume(parseFloat(e.target.value))}
              className="hm-mini-audio-vol-slider"
              aria-label="Volume"
            />
          </div>

          {appMode !== "music" && onOpenMusicMode && (
            <button
              type="button"
              className="hm-mini-audio-ico-btn"
              onClick={onOpenMusicMode}
              title="Jump to Music Mode"
            >
              <Music2 size={13} />
            </button>
          )}

          <button
            type="button"
            className={`hm-mini-audio-ico-btn ${vfxPatch?.enabled ? "is-on" : ""}`}
            onClick={() => rhythmBrain.setMasterEnabled(!vfxPatch?.enabled)}
            title={vfxPatch?.enabled ? "Mute Music-Reactive Visuals (Configure in Customize)" : "Enable Music-Reactive Visuals"}
            aria-label="Toggle Music-Reactive Visuals"
          >
            <Sparkles size={13} />
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => onChangeDockMode?.("float")}
            title="Switch to Draggable Floating Sideplayer"
            aria-label="Switch to Draggable Floating Sideplayer"
          >
            <PanelRight size={13} />
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => onExpandBigPlayer?.()}
            title="Expand to Atelier Big Player"
            aria-label="Expand to Atelier Big Player"
          >
            <Maximize2 size={13} />
          </button>

          <button
            type="button"
            className="hm-mini-audio-ico-btn"
            onClick={() => audioController.stop()}
            title="Stop & Hide Player Bar"
            aria-label="Stop & Hide Player Bar"
          >
            <X size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
