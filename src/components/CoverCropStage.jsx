import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Disc3, Download, FolderOpen, ImagePlus, RotateCcw, Trash2, Upload, X } from "lucide-react";

const CROP_BOX_SIZE = 164;
const EXPORT_SIZE = 1024;

function computeMinScale(natW, natH, angleDeg) {
  if (!natW || !natH) return 1;
  const rad = (angleDeg * Math.PI) / 180;
  const span = Math.abs(Math.cos(rad)) + Math.abs(Math.sin(rad));
  return Math.max((CROP_BOX_SIZE * span) / natW, (CROP_BOX_SIZE * span) / natH);
}

function clampCropPan(panX, panY, scale, angleDeg, natW, natH) {
  if (!natW || !natH) return { x: 0, y: 0 };
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const span = Math.abs(cos) + Math.abs(sin);

  const maxU = Math.max(0, (natW * scale - CROP_BOX_SIZE * span) / 2);
  const maxV = Math.max(0, (natH * scale - CROP_BOX_SIZE * span) / 2);

  // Express viewport pan in rotated image-local coordinates, clamp so no corner ever exposes empty space
  const u = panX * cos + panY * sin;
  const v = -panX * sin + panY * cos;
  const cu = Math.max(-maxU, Math.min(maxU, u));
  const cv = Math.max(-maxV, Math.min(maxV, v));

  return {
    x: cu * cos - cv * sin,
    y: cu * sin + cv * cos,
  };
}

class CoverCropErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="hm-crop-wrap">
          <div className="hm-crop-stage">
            <button
              type="button"
              className="hm-crop-placeholder"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onRecover?.();
              }}
            >
              <span className="hm-crop-placeholder-txt">Cover preview reset · Click to retry</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function CoverCropStage(props) {
  const resetKey = `${props.stagedImage?.url || ""}|${props.stagedImage?.nonce || ""}|${props.coverUrl || ""}`;
  return (
    <CoverCropErrorBoundary resetKey={resetKey} onRecover={props.onCancelCrop}>
      <CoverCropStageInner {...props} />
    </CoverCropErrorBoundary>
  );
}

function CoverCropStageInner({
  coverUrl,
  coverMeta,
  stagedImage,
  pendingCover = null,
  busy = false,
  editableSupported = true,
  onOpenGalleryPicker,
  onPickDiskFile,
  onConfirmCrop,
  onCancelCrop,
  onRemoveCover,
  onExtractCover,
}) {
  const frameRef = useRef(null);
  const diskInputRef = useRef(null);
  const imgElRef = useRef(null);
  const dragRef = useRef(null);

  const [imgSize, setImgSize] = useState({ w: 0, h: 0 });
  const [transform, setTransform] = useState({ panX: 0, panY: 0, scale: 1, angle: 0 });
  const [dragging, setDragging] = useState(false);
  const [fileDropHover, setFileDropHover] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const isFraming = Boolean(stagedImage?.url);

  // Reset framing geometry whenever a new image is staged
  useEffect(() => {
    dragRef.current = null;
    setDragging(false);
    setLoadFailed(false);
    if (!stagedImage?.url) {
      imgElRef.current = null;
      setImgSize({ w: 0, h: 0 });
      setTransform({ panX: 0, panY: 0, scale: 1, angle: 0 });
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled) return;
      const w = Math.max(1, img.naturalWidth || 1);
      const h = Math.max(1, img.naturalHeight || 1);
      imgElRef.current = img;
      setImgSize({ w, h });
      const baseScale = computeMinScale(w, h, 0);
      setTransform({ panX: 0, panY: 0, scale: baseScale, angle: 0 });
    };
    img.onerror = () => {
      if (cancelled) return;
      imgElRef.current = null;
      setImgSize({ w: 0, h: 0 });
      setLoadFailed(true);
    };
    img.src = stagedImage.url;
    return () => {
      cancelled = true;
    };
  }, [stagedImage?.url, stagedImage?.nonce]);

  // Attach native non-passive wheel listener so zoom / Shift+rotate never scroll parent panels
  useEffect(() => {
    const el = frameRef.current;
    if (!el || !isFraming || !imgSize.w || !imgSize.h) return;

    const onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY || e.deltaX || 0;
      if (!delta) return;

      setTransform((prev) => {
        if (e.shiftKey) {
          const step = delta > 0 ? 3 : -3;
          const nextAngle = Math.max(-180, Math.min(180, prev.angle + step));
          const minS = computeMinScale(imgSize.w, imgSize.h, nextAngle);
          const nextScale = Math.max(prev.scale, minS);
          const clamped = clampCropPan(prev.panX, prev.panY, nextScale, nextAngle, imgSize.w, imgSize.h);
          return { panX: clamped.x, panY: clamped.y, scale: nextScale, angle: nextAngle };
        }
        const factor = delta < 0 ? 1.09 : 1 / 1.09;
        const minS = computeMinScale(imgSize.w, imgSize.h, prev.angle);
        const maxS = Math.max(minS * 5, computeMinScale(imgSize.w, imgSize.h, 0) * 5);
        const nextScale = Math.max(minS, Math.min(maxS, prev.scale * factor));
        const clamped = clampCropPan(prev.panX, prev.panY, nextScale, prev.angle, imgSize.w, imgSize.h);
        return { panX: clamped.x, panY: clamped.y, scale: nextScale, angle: prev.angle };
      });
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [isFraming, imgSize.w, imgSize.h]);

  const handlePointerDown = (e) => {
    if (!isFraming || busy || !imgSize.w || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: transform.panX,
      origPanY: transform.panY,
    };
    setDragging(true);
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    const natW = imgSize.w;
    const natH = imgSize.h;
    if (!drag || !natW || !natH) return;
    // Snapshot target coordinates eagerly; React 18 may invoke the state updater after pointerup clears dragRef.current
    const targetPanX = drag.origPanX + (e.clientX - drag.startX);
    const targetPanY = drag.origPanY + (e.clientY - drag.startY);
    setTransform((prev) => {
      const clamped = clampCropPan(targetPanX, targetPanY, prev.scale, prev.angle, natW, natH);
      return { ...prev, panX: clamped.x, panY: clamped.y };
    });
  };

  const handlePointerUp = (e) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
    dragRef.current = null;
    setDragging(false);
  };

  const handleResetFraming = useCallback(() => {
    if (!imgSize.w || !imgSize.h) return;
    setTransform({
      panX: 0,
      panY: 0,
      scale: computeMinScale(imgSize.w, imgSize.h, 0),
      angle: 0,
    });
  }, [imgSize.w, imgSize.h]);

  const handleCommit = useCallback(() => {
    const img = imgElRef.current;
    if (!img || !imgSize.w || !imgSize.h || busy) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = EXPORT_SIZE;
      canvas.height = EXPORT_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const ratio = EXPORT_SIZE / CROP_BOX_SIZE;
      const rad = (transform.angle * Math.PI) / 180;
      ctx.fillStyle = "#0b0812";
      ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
      ctx.save();
      ctx.translate(EXPORT_SIZE / 2 + transform.panX * ratio, EXPORT_SIZE / 2 + transform.panY * ratio);
      ctx.rotate(rad);
      ctx.scale(transform.scale * ratio, transform.scale * ratio);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, -imgSize.w / 2, -imgSize.h / 2);
      ctx.restore();

      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
      onConfirmCrop?.(dataUrl);
    } catch {
      onCancelCrop?.();
    }
  }, [imgSize.w, imgSize.h, transform, busy, onConfirmCrop, onCancelCrop]);

  const handleDropFile = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setFileDropHover(false);
    if (!editableSupported || busy) return;
    const f = e.dataTransfer?.files?.[0];
    if (f && f.type.startsWith("image/")) {
      onPickDiskFile?.(f);
    }
  };

  const minZeroScale = imgSize.w && imgSize.h ? computeMinScale(imgSize.w, imgSize.h, 0) : 1;
  const zoomPct = Math.round((transform.scale / Math.max(0.0001, minZeroScale)) * 100);

  return (
    <div className="hm-crop-wrap">
      <input
        ref={diskInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPickDiskFile?.(f);
        }}
      />

      <div
        ref={frameRef}
        className={`hm-crop-stage ${isFraming ? "is-framing" : ""} ${dragging ? "is-dragging" : ""} ${
          fileDropHover ? "is-drop-hover" : ""
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => {
          if (isFraming) handleResetFraming();
        }}
        onDragOver={(e) => {
          if (!editableSupported) return;
          e.preventDefault();
          setFileDropHover(true);
        }}
        onDragLeave={() => setFileDropHover(false)}
        onDrop={handleDropFile}
        title={
          isFraming
            ? "Drag to move · Mousewheel zoom · Shift+Wheel rotate · Double-click reset"
            : editableSupported
            ? "Click to pick cover art from your Visual Gallery (or drop an image)"
            : "Cover art preview"
        }
      >
        {isFraming ? (
          <>
            {imgSize.w > 0 ? (
              <img
                src={stagedImage.url}
                alt="Frame cover art"
                className="hm-crop-live-img"
                draggable={false}
                style={{
                  width: imgSize.w,
                  height: imgSize.h,
                  transform: `translate(-50%, -50%) translate(${transform.panX}px, ${transform.panY}px) rotate(${transform.angle}deg) scale(${transform.scale})`,
                }}
              />
            ) : loadFailed ? (
              <div className="hm-crop-placeholder">
                <span className="hm-crop-placeholder-txt">Could not load image</span>
              </div>
            ) : null}
            <div className="hm-crop-framing-hud">
              <span>{zoomPct}%</span>
              {transform.angle !== 0 && <span>{transform.angle > 0 ? `+${transform.angle}` : transform.angle}°</span>}
            </div>
          </>
        ) : coverUrl ? (
          <>
            <img src={coverUrl} alt="Track cover art" className="hm-crop-saved-img" draggable={false} />
            {editableSupported && (
              <div className="hm-crop-idle-overlay">
                <button
                  type="button"
                  className="hm-crop-pick-cta"
                  onClick={() => onOpenGalleryPicker?.()}
                  disabled={busy}
                >
                  <ImagePlus size={14} />
                  <span>Change Cover</span>
                </button>
                <div className="hm-crop-mini-actions">
                  <button
                    type="button"
                    className="hm-crop-mini-btn"
                    title="Browse image file from disk"
                    onClick={() => diskInputRef.current?.click()}
                    disabled={busy}
                  >
                    <Upload size={12} />
                  </button>
                  {coverMeta?.source !== "none" && !pendingCover && (
                    <button
                      type="button"
                      className="hm-crop-mini-btn"
                      title="Extract cover image to disk"
                      onClick={() => onExtractCover?.()}
                      disabled={busy}
                    >
                      <Download size={12} />
                    </button>
                  )}
                  {(pendingCover?.action === "set" || coverMeta?.source === "embedded") && (
                    <button
                      type="button"
                      className="hm-crop-mini-btn is-danger"
                      title="Remove cover art (staged until Save Track)"
                      onClick={() => onRemoveCover?.()}
                      disabled={busy}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <button
            type="button"
            className="hm-crop-placeholder"
            onClick={() => editableSupported && onOpenGalleryPicker?.()}
            disabled={!editableSupported || busy}
          >
            <div className="hm-crop-vinyl-badge">
              <Disc3 size={34} strokeWidth={1.6} />
            </div>
            <span className="hm-crop-placeholder-txt">
              {pendingCover?.action === "remove"
                ? "Cover removed (pending Save)"
                : editableSupported
                ? "Click here to add cover art"
                : "No cover art"}
            </span>
            {editableSupported && (
              <span
                className="hm-crop-disk-chip"
                onClick={(e) => {
                  e.stopPropagation();
                  diskInputRef.current?.click();
                }}
                role="button"
                tabIndex={-1}
                title="Or load image from disk"
              >
                <FolderOpen size={10} /> Disk
              </span>
            )}
          </button>
        )}
      </div>

      {isFraming ? (
        <div className="hm-crop-confirm-bar">
          <button
            type="button"
            className="hm-crop-action-btn is-confirm"
            onClick={handleCommit}
            disabled={busy || !imgSize.w}
            title="Lock framed 1:1 preview (click Save Track to commit)"
          >
            <Check size={12} />
            <span>Lock</span>
          </button>
          <button
            type="button"
            className="hm-crop-action-btn is-icon"
            onClick={handleResetFraming}
            disabled={busy}
            title="Reset zoom & rotation"
            aria-label="Reset zoom and rotation"
          >
            <RotateCcw size={12} />
          </button>
          <button
            type="button"
            className="hm-crop-action-btn is-icon is-cancel"
            onClick={() => onCancelCrop?.()}
            disabled={busy}
            title="Cancel framing and restore previous cover"
            aria-label="Cancel framing"
          >
            <X size={12} />
          </button>
        </div>
      ) : null}

      {isFraming ? (
        <div className="hm-crop-hint">Drag · Scroll zoom · Shift+Scroll rotate</div>
      ) : pendingCover ? (
        <div className="hm-crop-hint hm-crop-pending-hint">
          {pendingCover.action === "set" ? "New cover staged · Save Track" : "Removal staged · Save Track"}
        </div>
      ) : coverUrl && coverMeta?.width > 0 ? (
        <div className="hm-crop-hint">
          {coverMeta.source === "sidecar" ? "Sidecar" : "Embedded"} · {coverMeta.width}×{coverMeta.height}
          {coverMeta.format ? ` ${coverMeta.format}` : ""}
        </div>
      ) : null}
    </div>
  );
}
