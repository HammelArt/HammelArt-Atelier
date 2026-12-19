import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import ThemedSelect from "./ThemedSelect";

const JSON_HEADERS = { "Content-Type": "application/json" };

const ANCHORS = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
];

const SIZE_BASIS_OPTIONS = [
  { id: "area", label: "Image area (recommended)", hint: "Same stamp size on every aspect ratio" },
  { id: "short", label: "Short side", hint: "Scales with the shorter image edge" },
  { id: "width", label: "Width", hint: "Scales with image width only" },
];

const clone = (obj) => JSON.parse(JSON.stringify(obj));

async function apiJson(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

function Slider({ label, value, min, max, step = 0.1, unit = "%", onChange, disabled = false, hint }) {
  const shown = Number.isFinite(Number(value)) ? Number(value) : 0;
  return (
    <label className={`hm-wm-slider ${disabled ? "is-disabled" : ""}`} title={hint}>
      <span className="hm-wm-slider-top">
        <span>{label}</span>
        <span className="hm-wm-slider-val">
          {step < 1 ? shown.toFixed(1) : Math.round(shown)}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onDoubleClick={() => {}}
      />
    </label>
  );
}

function AnchorGrid({ value, onChange }) {
  return (
    <div className="hm-wm-anchor" role="radiogroup" aria-label="Position">
      {ANCHORS.map((a) => (
        <button
          key={a}
          type="button"
          role="radio"
          aria-checked={value === a}
          className={`hm-wm-anchor-cell ${value === a ? "is-on" : ""}`}
          onClick={() => onChange(a)}
          title={a.replace("-", " ")}
        />
      ))}
    </div>
  );
}

function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`hm-wm-switch ${checked ? "is-on" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span />
    </button>
  );
}

const QUICK_SWATCHES = [
  "#FFFFFF",
  "#F5E6C8",
  "#D4AF37",
  "#F59E0B",
  "#EF4444",
  "#38BDF8",
  "#A855F7",
  "#14141A",
];

function hexToHsl(hex) {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#FFFFFF";
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: Math.round(h * 60), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex(h, s, l) {
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = ln - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function FontSelect({ value, fonts, onChange }) {
  const list = fonts.length ? fonts : [{ id: "segoeui", label: "Segoe UI Bold", available: true }];
  return (
    <ThemedSelect
      className="hm-wm-select"
      value={value}
      onChange={onChange}
      options={list.map((f) => ({ value: f.id, label: f.label }))}
    />
  );
}

function ColorField({ value, onChange }) {
  const safe = /^#[0-9a-fA-F]{6}$/.test(String(value || "")) ? String(value).toUpperCase() : "#FFFFFF";
  const [open, setOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState(safe);
  const wrapRef = useRef(null);

  useEffect(() => {
    setHexDraft(safe);
  }, [safe]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  const hsl = useMemo(() => hexToHsl(safe), [safe]);

  return (
    <div className="hm-wm-color-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`hm-wm-color-btn ${open ? "is-open" : ""}`}
        onClick={() => setOpen((v) => !v)}
        title="Choose color"
      >
        <span className="hm-wm-swatch-dot" style={{ background: safe }} />
        <code>{safe}</code>
      </button>
      {open ? (
        <div className="hm-wm-color-pop" onPointerDown={(e) => e.stopPropagation()}>
          <div className="hm-wm-swatches">
            {QUICK_SWATCHES.map((sw) => (
              <button
                key={sw}
                type="button"
                className={`hm-wm-swatch ${safe === sw ? "is-on" : ""}`}
                style={{ background: sw }}
                onClick={() => onChange(sw)}
                title={sw}
              />
            ))}
          </div>
          <label className="hm-wm-cslider">
            <span>Hue</span>
            <input
              type="range"
              min={0}
              max={359}
              value={hsl.h}
              className="hm-wm-hue-range"
              onChange={(e) => onChange(hslToHex(Number(e.target.value), hsl.s || 80, hsl.l === 0 || hsl.l === 100 ? 55 : hsl.l))}
            />
          </label>
          <label className="hm-wm-cslider">
            <span>Sat</span>
            <input
              type="range"
              min={0}
              max={100}
              value={hsl.s}
              onChange={(e) => onChange(hslToHex(hsl.h, Number(e.target.value), hsl.l))}
            />
          </label>
          <label className="hm-wm-cslider">
            <span>Light</span>
            <input
              type="range"
              min={0}
              max={100}
              value={hsl.l}
              onChange={(e) => onChange(hslToHex(hsl.h, hsl.s, Number(e.target.value)))}
            />
          </label>
          <div className="hm-wm-hex-row">
            <span>Hex</span>
            <input
              className="hm-wm-input hm-wm-hex-in"
              value={hexDraft}
              maxLength={7}
              onChange={(e) => {
                const v = e.target.value;
                setHexDraft(v);
                if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v.toUpperCase());
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function WatermarkStudioModal({ isOpen, item, onClose, curation, onSavedImage }) {
  const [store, setStore] = useState(null);
  const [fonts, setFonts] = useState([]);
  const [assets, setAssets] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState(null);
  const [saveState, setSaveState] = useState("saved");
  const [previewBg, setPreviewBg] = useState("photo");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewErr, setPreviewErr] = useState("");
  const [openSection, setOpenSection] = useState("logo");
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const dirtyRef = useRef(false);
  const saveTimerRef = useRef(null);
  const draftRef = useRef(null);
  const storeRef = useRef(null);
  const fileInputRef = useRef(null);
  const editSeqRef = useRef(0);
  const previewUrlRef = useRef("");
  const confirmDeleteTimerRef = useRef(null);
  draftRef.current = draft;
  storeRef.current = store;
  previewUrlRef.current = previewUrl;

  const showToastRef = useRef(curation?.showToast);
  showToastRef.current = curation?.showToast;
  const toast = useCallback((msg) => showToastRef.current?.(msg), []);

  // Load presets, fonts & logo assets whenever the modal opens
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson("/api/watermarks", { cache: "no-store" });
        if (cancelled) return;
        const presets = data.store?.presets || [];
        const startId = data.store?.active_id || presets[0]?.id || "";
        setStore(data.store);
        setFonts(data.fonts || []);
        setAssets(data.assets || []);
        setSelectedId(startId);
        const startPreset = presets.find((p) => p.id === startId) || presets[0];
        setDraft(startPreset ? clone(startPreset) : null);
        dirtyRef.current = false;
        setSaveState("saved");
        setOpenSection("logo");
        setRenaming(false);
        setConfirmDelete(false);
      } catch (err) {
        if (!cancelled) toast(err?.message || "Could not load watermark presets");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, toast]);

  useEffect(() => {
    if (isOpen) return;
    dragRef.current = null;
    setDragging(false);
    setConfirmDelete(false);
    clearTimeout(confirmDeleteTimerRef.current);
    confirmDeleteTimerRef.current = null;
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      previewUrlRef.current = "";
      return "";
    });
  }, [isOpen]);

  useEffect(() => {
    return () => {
      clearTimeout(confirmDeleteTimerRef.current);
      confirmDeleteTimerRef.current = null;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = "";
      }
    };
  }, []);

  const flushSave = useCallback(async () => {
    const d = draftRef.current;
    if (!d) return false;
    const seqAtStart = editSeqRef.current;
    setSaveState("saving");
    try {
      const data = await apiJson(`/api/watermarks/presets/${encodeURIComponent(d.id)}`, {
        method: "PUT",
        headers: JSON_HEADERS,
        body: JSON.stringify(d),
      });
      setStore(data.store);
      if (editSeqRef.current === seqAtStart) {
        dirtyRef.current = false;
        setSaveState("saved");
      } else {
        dirtyRef.current = true;
        setSaveState("dirty");
      }
      toast(`Saved "${d.name}"`);
      return true;
    } catch (err) {
      dirtyRef.current = true;
      setSaveState("error");
      toast(err?.message || "Save failed");
      return false;
    }
  }, [toast]);

  const revertDraft = useCallback(() => {
    const saved = storeRef.current?.presets?.find((p) => p.id === selectedId);
    if (!saved) return;
    editSeqRef.current += 1;
    setDraft(clone(saved));
    dirtyRef.current = false;
    setSaveState("saved");
    setRenaming(false);
    toast("Reverted unsaved changes");
  }, [selectedId, toast]);

  const updateDraft = useCallback((mutator) => {
    editSeqRef.current += 1;
    setDraft((prev) => {
      if (!prev) return prev;
      const next = clone(prev);
      mutator(next);
      return next;
    });
    dirtyRef.current = true;
    setSaveState("dirty");
  }, []);

  // Preview zoom & drag-pan
  const stageRef = useRef(null);
  const dragRef = useRef(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const resetView = useCallback(() => setView({ scale: 1, x: 0, y: 0 }), []);

  useEffect(() => {
    resetView();
  }, [isOpen, item?.root_id, item?.subfolder, item?.filename, resetView]);

  const handleStageWheel = useCallback((e) => {
    e.preventDefault();
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = e.clientX - (rect.left + rect.width / 2);
    const cy = e.clientY - (rect.top + rect.height / 2);
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setView((prev) => {
      const nextScale = Math.min(8, Math.max(1, prev.scale * factor));
      if (nextScale <= 1.01) return { scale: 1, x: 0, y: 0 };
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        x: cx - (cx - prev.x) * ratio,
        y: cy - (cy - prev.y) * ratio,
      };
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const el = stageRef.current;
    if (!el) return undefined;
    el.addEventListener("wheel", handleStageWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleStageWheel);
  }, [isOpen, handleStageWheel]);

  const handleStagePointerDown = useCallback(
    (e) => {
      if (e.button !== 0 || view.scale <= 1.01) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragRef.current = { startX: e.clientX, startY: e.clientY, origX: view.x, origY: view.y };
      setDragging(true);
    },
    [view.scale, view.x, view.y]
  );

  const handleStagePointerMove = useCallback((e) => {
    const drag = dragRef.current;
    if (!drag) return;
    const nextX = drag.origX + (e.clientX - drag.startX);
    const nextY = drag.origY + (e.clientY - drag.startY);
    setView((prev) => ({
      ...prev,
      x: nextX,
      y: nextY,
    }));
  }, []);

  const handleStagePointerUp = useCallback((e) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
    dragRef.current = null;
    setDragging(false);
  }, []);

  // Live preview rendered by the exact same Pillow engine that stamps the real export
  const previewKey = useMemo(() => {
    if (!draft) return "";
    const { name: _n, updated_at: _u, ...rest } = draft;
    return JSON.stringify(rest);
  }, [draft]);

  const lastRenderAtRef = useRef(0);
  const activeCtrlRef = useRef(null);

  useEffect(() => {
    if (!isOpen || !draft || !item || item.media_type === "video") return undefined;
    const now = Date.now();
    const wait = Math.max(0, 65 - (now - lastRenderAtRef.current));
    const timer = setTimeout(async () => {
      lastRenderAtRef.current = Date.now();
      activeCtrlRef.current?.abort();
      const ctrl = new AbortController();
      activeCtrlRef.current = ctrl;
      setPreviewBusy(true);
      setPreviewErr("");
      try {
        const res = await fetch("/api/watermarks/render", {
          method: "POST",
          headers: JSON_HEADERS,
          signal: ctrl.signal,
          body: JSON.stringify({
            root_id: item.root_id || "",
            subfolder: item.subfolder || "",
            filename: item.filename || "",
            preset: draftRef.current,
            max_dim: 1000,
            format: "jpg",
            background: previewBg === "photo" ? "" : previewBg,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.error || `HTTP ${res.status}`);
        }
        const blob = await res.blob();
        if (ctrl.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      } catch (err) {
        if (err?.name !== "AbortError") setPreviewErr(err?.message || "Preview failed");
      } finally {
        if (!ctrl.signal.aborted) setPreviewBusy(false);
      }
    }, wait);
    return () => {
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, previewKey, previewBg, item?.id, item?.root_id, item?.subfolder, item?.filename]);

  useEffect(() => {
    if (!isOpen) activeCtrlRef.current?.abort();
    return () => activeCtrlRef.current?.abort();
  }, [isOpen]);

  const handleClose = useCallback(() => {
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (document.querySelector(".hm-themed-menu")) return;
        e.preventDefault();
        e.stopPropagation();
        if (renaming) {
          setRenaming(false);
          return;
        }
        handleClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, renaming, handleClose]);

  const selectPreset = useCallback(
    (id) => {
      if (!id || id === selectedId) return;
      const hit = storeRef.current?.presets?.find((p) => p.id === id);
      if (!hit) return;
      setSelectedId(id);
      setDraft(clone(hit));
      dirtyRef.current = false;
      setSaveState("saved");
      setRenaming(false);
      setConfirmDelete(false);
      clearTimeout(confirmDeleteTimerRef.current);
      confirmDeleteTimerRef.current = null;
    },
    [selectedId]
  );

  const createPreset = useCallback(
    async (seed = null) => {
      setBusy(true);
      try {
        const payload = seed
          ? { ...clone(seed), id: "", name: `${seed.name} copy` }
          : { name: "New Watermark" };
        const data = await apiJson("/api/watermarks/presets", {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify(payload),
        });
        setStore(data.store);
        setSelectedId(data.preset.id);
        setDraft(clone(data.preset));
        dirtyRef.current = false;
        setSaveState("saved");
        setOpenSection("logo");
        toast(seed ? "Saved as new preset" : "New preset created");
      } catch (err) {
        toast(err?.message || "Could not create preset");
      } finally {
        setBusy(false);
      }
    },
    [toast]
  );

  const deletePreset = useCallback(async () => {
    if (!draft) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      clearTimeout(confirmDeleteTimerRef.current);
      confirmDeleteTimerRef.current = setTimeout(() => {
        confirmDeleteTimerRef.current = null;
        setConfirmDelete(false);
      }, 3200);
      return;
    }
    clearTimeout(confirmDeleteTimerRef.current);
    confirmDeleteTimerRef.current = null;
    setConfirmDelete(false);
    setBusy(true);
    try {
      dirtyRef.current = false;
      const data = await apiJson(`/api/watermarks/presets/${encodeURIComponent(draft.id)}`, { method: "DELETE" });
      setStore(data.store);
      const nextId = data.store.active_id || data.store.presets[0]?.id;
      const next = data.store.presets.find((p) => p.id === nextId) || data.store.presets[0];
      setSelectedId(next?.id || "");
      setDraft(next ? clone(next) : null);
      setSaveState("saved");
      toast(`Deleted "${draft.name}"`);
    } catch (err) {
      toast(err?.message || "Could not delete preset");
    } finally {
      setBusy(false);
    }
  }, [confirmDelete, draft, toast]);

  const setDefaultPreset = useCallback(async () => {
    if (!draft) return;
    try {
      if (dirtyRef.current) {
        const ok = await flushSave();
        if (!ok) return;
      }
      const data = await apiJson("/api/watermarks/active", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ id: draft.id }),
      });
      setStore(data.store);
      toast(`"${draft.name}" is now the default stamp`);
    } catch (err) {
      toast(err?.message || "Could not set default");
    }
  }, [draft, flushSave, toast]);

  const handleLogoFile = useCallback(
    async (file) => {
      if (!file) return;
      setBusy(true);
      try {
        const res = await fetch(`/api/watermarks/logo?name=${encodeURIComponent(file.name)}`, {
          method: "POST",
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setAssets(data.assets || []);
        updateDraft((d) => {
          d.logo.source = "file";
          d.logo.filename = data.filename;
        });
        toast("Logo uploaded");
      } catch (err) {
        toast(err?.message || "Logo upload failed");
      } finally {
        setBusy(false);
      }
    },
    [toast, updateDraft]
  );

  const deleteAsset = useCallback(
    async (filename) => {
      try {
        const data = await apiJson(`/api/watermarks/logo/${encodeURIComponent(filename)}`, { method: "DELETE" });
        setAssets(data.assets || []);
        if (draftRef.current?.logo?.filename === filename) {
          updateDraft((d) => {
            d.logo.source = "crest";
            d.logo.filename = "";
          });
        }
      } catch (err) {
        toast(err?.message || "Could not delete logo");
      }
    },
    [toast, updateDraft]
  );

  const testCopy = useCallback(async () => {
    if (!draft || !item) return;
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        await curation?.copyWatermarkedImage?.(item, draft.id);
        return;
      }
      const blobPromise = fetch("/api/watermarks/render", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          root_id: item.root_id || "",
          subfolder: item.subfolder || "",
          filename: item.filename || "",
          preset: draft,
          format: "png",
        }),
      }).then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
      toast("Watermarked PNG copied to clipspace");
    } catch (err) {
      toast(err?.message || "Could not copy watermarked PNG");
    }
  }, [curation, draft, item, toast]);

  const [exportingImage, setExportingImage] = useState(false);

  const saveWatermarkedImage = useCallback(async () => {
    if (!draft || !item || exportingImage) return;
    setExportingImage(true);
    try {
      const data = await apiJson("/api/watermarks/export", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({
          root_id: item.root_id || "",
          subfolder: item.subfolder || "",
          filename: item.filename || "",
          preset: draft,
        }),
      });
      toast(`Saved to watermark/${data.saved_name}`);
      onSavedImage?.(data);
    } catch (err) {
      toast(err?.message || "Could not save watermarked image");
    } finally {
      setExportingImage(false);
    }
  }, [draft, exportingImage, item, onSavedImage, toast]);

  if (!isOpen) return null;

  const presets = store?.presets || [];
  const activeId = store?.active_id || "";
  const isVideo = item?.media_type === "video";
  const logo = draft?.logo;
  const caption = logo?.caption;
  const isDirty = saveState === "dirty" || saveState === "error";
  const saveLabel =
    saveState === "saving" ? "Saving…" : saveState === "dirty" ? "Unsaved changes" : saveState === "error" ? "Save failed" : "Saved";

  return (
    <div
      className="hm-wm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Watermark Studio"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="hm-wm-shell" onKeyDown={(e) => e.stopPropagation()}>
        <header className="hm-wm-head">
          <div className="hm-wm-title">
            <Sparkles size={15} />
            <span>Watermark Studio</span>
            {item?.filename ? <span className="hm-wm-file">{item.filename}</span> : null}
          </div>
          <div className="hm-wm-head-right">
            <span className={`hm-wm-save is-${saveState}`}>{saveLabel}</span>
            <button type="button" className="hm-wm-icon-btn" onClick={handleClose} aria-label="Close">
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="hm-wm-presetbar">
          {renaming && draft ? (
            <input
              className="hm-wm-input hm-wm-rename"
              autoFocus
              value={draft.name}
              maxLength={80}
              onChange={(e) => updateDraft((d) => (d.name = e.target.value))}
              onBlur={() => setRenaming(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setRenaming(false);
                }
              }}
            />
          ) : (
            <ThemedSelect
              className="hm-wm-preset-select"
              value={selectedId}
              onChange={selectPreset}
              options={presets.map((p) => ({
                value: p.id,
                label: `${p.id === activeId ? "★ " : ""}${p.id === selectedId && draft ? draft.name : p.name}`,
              }))}
            />
          )}
          <button type="button" className="hm-wm-btn" onClick={() => setRenaming(true)} disabled={!draft} title="Rename preset">
            <Pencil size={12} />
            <span>Rename</span>
          </button>
          <button
            type="button"
            className={`hm-wm-btn ${draft && draft.id === activeId ? "is-on" : ""}`}
            onClick={setDefaultPreset}
            disabled={!draft || draft.id === activeId}
            title="Use this preset for Shift + Clean PNG stamping"
          >
            <Star size={12} fill={draft && draft.id === activeId ? "currentColor" : "none"} />
            <span>{draft && draft.id === activeId ? "Default" : "Set Default"}</span>
          </button>
          <button
            type="button"
            className={`hm-wm-btn ${isDirty ? "is-primary" : ""}`}
            onClick={flushSave}
            disabled={busy || !draft || !isDirty}
            title="Save changes to this preset"
          >
            <Save size={12} />
            <span>Save</span>
          </button>
          <button type="button" className="hm-wm-btn" onClick={() => createPreset(draft)} disabled={busy || !draft} title="Save current settings as a new preset">
            <Copy size={12} />
            <span>{isDirty ? "Save as New" : "Clone"}</span>
          </button>
          {isDirty ? (
            <button type="button" className="hm-wm-btn" onClick={revertDraft} disabled={busy} title="Discard unsaved edits">
              <RotateCcw size={12} />
              <span>Revert</span>
            </button>
          ) : (
            <button type="button" className="hm-wm-btn" onClick={() => createPreset(null)} disabled={busy} title="Create blank preset">
              <Plus size={12} />
              <span>New</span>
            </button>
          )}
          <button
            type="button"
            className={`hm-wm-btn is-danger ${confirmDelete ? "is-confirm" : ""}`}
            onClick={deletePreset}
            disabled={busy || !draft || presets.length <= 1}
            title={presets.length <= 1 ? "Cannot delete the last preset" : "Delete preset"}
          >
            <Trash2 size={12} />
            <span>{confirmDelete ? "Sure?" : "Delete"}</span>
          </button>
        </div>

        <div className="hm-wm-body">
          {/* LIVE PREVIEW */}
          <div className="hm-wm-preview">
            <div className="hm-wm-preview-bar">
              <div className="hm-wm-seg" role="tablist" aria-label="Preview background">
                {[
                  { id: "photo", label: "Image" },
                  { id: "dark", label: "Dark" },
                  { id: "bright", label: "Bright" },
                ].map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="tab"
                    aria-selected={previewBg === o.id}
                    className={previewBg === o.id ? "is-on" : ""}
                    onClick={() => setPreviewBg(o.id)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="hm-wm-preview-actions">
                <button
                  type="button"
                  className="hm-wm-btn"
                  onClick={saveWatermarkedImage}
                  disabled={!draft || isVideo || exportingImage}
                  title="Save a copy of the watermarked image to original folder"
                >
                  <Save size={12} />
                  <span>{exportingImage ? "Saving…" : "Save Image"}</span>
                </button>
                <button
                  type="button"
                  className="hm-wm-btn is-primary"
                  onClick={testCopy}
                  disabled={!draft || isVideo}
                  title="Copy watermarked PNG to clipspace (strips ComfyUI metadata if enabled)"
                >
                  <Copy size={12} />
                  <span>Clipspace</span>
                </button>
              </div>
            </div>
            <div
              ref={stageRef}
              className={`hm-wm-stage bg-${previewBg} ${view.scale > 1.01 ? "is-zoomed" : ""} ${dragging ? "is-dragging" : ""}`}
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerUp}
              onPointerCancel={handleStagePointerUp}
              onDoubleClick={resetView}
              title={view.scale > 1.01 ? "Drag to pan · Scroll to zoom · Double-click to reset" : "Scroll to zoom in"}
            >
              {isVideo ? (
                <div className="hm-wm-empty">Watermarks are images-only for now.</div>
              ) : previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Watermark preview"
                  draggable={false}
                  style={{
                    transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
                  }}
                />
              ) : (
                <div className="hm-wm-empty">{previewErr || "Rendering preview…"}</div>
              )}
              {view.scale > 1.01 ? (
                <button
                  type="button"
                  className="hm-wm-zoom-pill"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={resetView}
                  title="Reset zoom (or double-click)"
                >
                  {Math.round(view.scale * 100)}% · Reset
                </button>
              ) : null}
              {previewBusy ? (
                <span className="hm-wm-busy">
                  <Loader2 size={13} className="hm-wm-spin" />
                  Rendering
                </span>
              ) : null}
              {previewErr && previewUrl ? <span className="hm-wm-err">{previewErr}</span> : null}
            </div>
            <div className="hm-wm-foot">
              Live preview (scaled for speed) — Save Image, Clipspace &amp; Batch Mark stamp at full original resolution.
            </div>
          </div>

          {/* CONTROLS */}
          <div className="hm-wm-controls">
            {!draft ? (
              <div className="hm-wm-empty">Loading presets…</div>
            ) : (
              <>
                <div className="hm-wm-tabs" role="tablist" aria-label="Watermark layers">
                  {[
                    { id: "logo", label: "Logo", on: logo.enabled },
                    { id: "caption", label: "Caption", on: caption.enabled },
                    { id: "t0", label: "Text 1", on: draft.texts[0]?.enabled },
                    { id: "t1", label: "Text 2", on: draft.texts[1]?.enabled },
                    { id: "t2", label: "Text 3", on: draft.texts[2]?.enabled },
                    { id: "general", label: "General", on: false, noDot: true },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={openSection === tab.id}
                      className={`hm-wm-tab ${openSection === tab.id ? "is-on" : ""}`}
                      onClick={() => setOpenSection(tab.id)}
                    >
                      {!tab.noDot ? <span className={`hm-wm-tab-dot ${tab.on ? "is-on" : ""}`} /> : null}
                      <span>{tab.label}</span>
                    </button>
                  ))}
                </div>

                {openSection === "logo" ? (
                  <div className="hm-wm-tab-panel">
                    <div className="hm-wm-panel-head">
                      <span>Logo Stamp</span>
                      <Switch checked={Boolean(logo.enabled)} onChange={(v) => updateDraft((d) => (d.logo.enabled = v))} label="Logo enabled" />
                    </div>
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Source</span>
                      <div className="hm-wm-seg">
                        <button type="button" className={logo.source === "crest" ? "is-on" : ""} onClick={() => updateDraft((d) => (d.logo.source = "crest"))}>
                          Atelier Stamp
                        </button>
                        <button type="button" className={logo.source === "file" ? "is-on" : ""} onClick={() => updateDraft((d) => (d.logo.source = "file"))}>
                          Custom Logo
                        </button>
                      </div>
                    </div>

                    {logo.source === "crest" ? (
                      <div className="hm-wm-row">
                        <span className="hm-wm-lbl">Stamp color</span>
                        <ColorField value={logo.color} onChange={(v) => updateDraft((d) => (d.logo.color = v))} />
                      </div>
                    ) : (
                      <div className="hm-wm-assets">
                        <div className="hm-wm-asset-grid">
                          {assets.map((fn) => (
                            <div key={fn} className={`hm-wm-asset ${logo.filename === fn ? "is-on" : ""}`}>
                              <button
                                type="button"
                                className="hm-wm-asset-pick"
                                onClick={() =>
                                  updateDraft((d) => {
                                    d.logo.source = "file";
                                    d.logo.filename = fn;
                                  })
                                }
                                title={fn}
                              >
                                <img src={`/api/watermarks/logo/${encodeURIComponent(fn)}`} alt={fn} draggable={false} />
                                {logo.filename === fn ? <Check size={11} className="hm-wm-asset-check" /> : null}
                              </button>
                              <button type="button" className="hm-wm-asset-del" onClick={() => deleteAsset(fn)} title="Delete this logo file" aria-label="Delete logo">
                                <X size={10} />
                              </button>
                            </div>
                          ))}
                          <button type="button" className="hm-wm-asset-upload" onClick={() => fileInputRef.current?.click()} disabled={busy}>
                            <Upload size={14} />
                            <span>Upload</span>
                          </button>
                        </div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/webp,image/jpeg"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            handleLogoFile(f);
                          }}
                        />
                        <div className="hm-wm-hint">Transparent PNG / WebP works best (up to 1600px). Stored in userdata/watermark_logos.</div>
                      </div>
                    )}

                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Position</span>
                      <AnchorGrid value={logo.anchor} onChange={(v) => updateDraft((d) => (d.logo.anchor = v))} />
                    </div>
                    <Slider label="Size" value={logo.size_pct} min={1.5} max={40} step={0.5} onChange={(v) => updateDraft((d) => (d.logo.size_pct = v))} hint="Visual footprint relative to the image (aspect-ratio normalized)" />
                    <Slider label="Distance from side edge" value={logo.margin_x_pct} min={0} max={25} step={0.2} onChange={(v) => updateDraft((d) => (d.logo.margin_x_pct = v))} />
                    <Slider label="Distance from top / bottom edge" value={logo.margin_y_pct} min={0} max={25} step={0.2} onChange={(v) => updateDraft((d) => (d.logo.margin_y_pct = v))} />
                    <Slider label="Opacity" value={logo.opacity} min={5} max={100} step={1} onChange={(v) => updateDraft((d) => (d.logo.opacity = v))} />
                    <Slider label="Rotation" value={logo.rotation} min={-45} max={45} step={1} unit="°" onChange={(v) => updateDraft((d) => (d.logo.rotation = v))} />
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Drop shadow</span>
                      <Switch checked={logo.shadow} onChange={(v) => updateDraft((d) => (d.logo.shadow = v))} label="Logo shadow" />
                    </div>
                  </div>
                ) : null}

                {openSection === "caption" ? (
                  <div className="hm-wm-tab-panel">
                    <div className="hm-wm-panel-head">
                      <span>Logo Caption <small className="hm-wm-badge">under logo</small></span>
                      <Switch checked={Boolean(caption.enabled)} onChange={(v) => updateDraft((d) => (d.logo.caption.enabled = v))} label="Logo Caption enabled" />
                    </div>
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Text</span>
                      <input
                        className="hm-wm-input"
                        value={caption.content}
                        maxLength={80}
                        placeholder="e.g. ATELIER"
                        onChange={(e) => updateDraft((d) => (d.logo.caption.content = e.target.value))}
                      />
                    </div>
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Font</span>
                      <FontSelect value={caption.font} fonts={fonts} onChange={(v) => updateDraft((d) => (d.logo.caption.font = v))} />
                    </div>
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Color</span>
                      <ColorField value={caption.color} onChange={(v) => updateDraft((d) => (d.logo.caption.color = v))} />
                    </div>
                    <Slider label="Text size" value={caption.size_pct} min={0.8} max={8} step={0.1} onChange={(v) => updateDraft((d) => (d.logo.caption.size_pct = v))} />
                    <Slider label="Gap to logo" value={caption.gap_pct} min={0} max={6} step={0.1} onChange={(v) => updateDraft((d) => (d.logo.caption.gap_pct = v))} />
                    <div className="hm-wm-hint">The caption is grouped with the logo, so both move, scale and fade together.</div>
                  </div>
                ) : null}

                {draft.texts.map((t, idx) =>
                  openSection === `t${idx}` ? (
                    <div key={idx} className="hm-wm-tab-panel">
                      <div className="hm-wm-panel-head">
                        <span>Text {idx + 1}</span>
                        <Switch checked={Boolean(t.enabled)} onChange={(v) => updateDraft((d) => (d.texts[idx].enabled = v))} label={`Text ${idx + 1} enabled`} />
                      </div>
                      <div className="hm-wm-row">
                        <span className="hm-wm-lbl">Text</span>
                        <input
                          className="hm-wm-input"
                          value={t.content}
                          maxLength={120}
                          placeholder="@yourname · © 2026 · …"
                          onChange={(e) => updateDraft((d) => (d.texts[idx].content = e.target.value))}
                        />
                      </div>
                      <div className="hm-wm-row">
                        <span className="hm-wm-lbl">Position</span>
                        <AnchorGrid value={t.anchor} onChange={(v) => updateDraft((d) => (d.texts[idx].anchor = v))} />
                      </div>
                      <div className="hm-wm-row">
                        <span className="hm-wm-lbl">Font</span>
                        <FontSelect value={t.font} fonts={fonts} onChange={(v) => updateDraft((d) => (d.texts[idx].font = v))} />
                      </div>
                      <div className="hm-wm-row">
                        <span className="hm-wm-lbl">Color</span>
                        <ColorField value={t.color} onChange={(v) => updateDraft((d) => (d.texts[idx].color = v))} />
                      </div>
                      <Slider label="Size" value={t.size_pct} min={0.8} max={12} step={0.1} onChange={(v) => updateDraft((d) => (d.texts[idx].size_pct = v))} />
                      <Slider label="Opacity" value={t.opacity} min={5} max={100} step={1} onChange={(v) => updateDraft((d) => (d.texts[idx].opacity = v))} />
                      <Slider label="Distance from side edge" value={t.margin_x_pct} min={0} max={25} step={0.2} onChange={(v) => updateDraft((d) => (d.texts[idx].margin_x_pct = v))} />
                      <Slider label="Distance from top / bottom edge" value={t.margin_y_pct} min={0} max={25} step={0.2} onChange={(v) => updateDraft((d) => (d.texts[idx].margin_y_pct = v))} />
                      <div className="hm-wm-row">
                        <span className="hm-wm-lbl">Drop shadow</span>
                        <Switch checked={t.shadow} onChange={(v) => updateDraft((d) => (d.texts[idx].shadow = v))} label="Text shadow" />
                      </div>
                    </div>
                  ) : null
                )}

                {openSection === "general" ? (
                  <div className="hm-wm-tab-panel">
                    <div className="hm-wm-panel-head">
                      <span>General Settings</span>
                    </div>
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Scale stamps by</span>
                      <ThemedSelect
                        className="hm-wm-select"
                        value={draft.size_basis}
                        onChange={(v) => updateDraft((d) => (d.size_basis = v))}
                        options={SIZE_BASIS_OPTIONS.map((o) => ({ value: o.id, label: o.label }))}
                      />
                    </div>
                    <div className="hm-wm-row">
                      <span className="hm-wm-lbl">Strip ComfyUI metadata</span>
                      <Switch checked={draft.strip_metadata} onChange={(v) => updateDraft((d) => (d.strip_metadata = v))} label="Strip metadata" />
                    </div>
                    <div className="hm-wm-hint">
                      “Image area” uses √(width × height), so a square, a portrait and a landscape image of equal resolution
                      all receive an identically sized logo.
                    </div>
                  </div>
                ) : null}

                <div className={`hm-wm-active-logo-card ${!logo.enabled ? "is-off" : ""}`} aria-hidden="true">
                  <div className="hm-wm-active-logo-thumb">
                    {logo.source === "file" && logo.filename ? (
                      <img src={`/api/watermarks/logo/${encodeURIComponent(logo.filename)}`} alt="" draggable={false} />
                    ) : (
                      <img
                        src={`/api/watermarks/crest-preview?color=${encodeURIComponent(logo.color || "#ffffff")}`}
                        alt=""
                        draggable={false}
                      />
                    )}
                  </div>
                  <div className="hm-wm-active-logo-meta">
                    <span className="hm-wm-active-logo-kicker">Active Logo</span>
                    <strong>
                      {logo.source === "file"
                        ? logo.filename || "No custom logo selected"
                        : "Atelier Stamp"}
                    </strong>
                    <span>
                      {!logo.enabled
                        ? "Logo stamp is currently turned off"
                        : `${logo.anchor.replace("-", " ")} · ${Number(logo.size_pct).toFixed(1)}% · ${Math.round(logo.opacity)}% opacity`}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function WatermarkBatchConfirmModal({ request, onCancel, onConfirm }) {
  const [presets, setPresets] = useState([]);
  const [presetId, setPresetId] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!request) return undefined;
    let cancelled = false;
    setLoading(true);
    apiJson("/api/watermarks", { cache: "no-store" })
      .then((d) => {
        if (cancelled) return;
        const list = d?.store?.presets || [];
        setPresets(list);
        setPresetId(d?.store?.active_id || list[0]?.id || "");
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  if (!request) return null;
  const count = request.count || 0;
  const isFolder = request.mode === "folder";

  return (
    <div
      className="hm-unsaved-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Watermark Batch"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel?.();
      }}
    >
      <div className="hm-root-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="hm-root-modal-head">
          <div className="hm-root-modal-title-wrap">
            <div className="hm-root-modal-icon">
              <Sparkles size={16} />
            </div>
            <div>
              <h3>{isFolder ? `Watermark Folder “${request.name}”` : `Batch Mark ${count} Images`}</h3>
              <p className="hm-root-modal-sub">Non-destructive export into a ‘watermark’ subfolder</p>
            </div>
          </div>
          <button type="button" className="hm-wm-icon-btn" onClick={onCancel} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12, fontSize: 12.5, lineHeight: 1.5, color: "var(--stage-text-secondary)" }}>
          <p style={{ margin: 0 }}>
            {isFolder
              ? `Watermark any image in "${request.name}". Inside that folder a new 'watermark' subdirectory will be created and the watermarked images will be saved in there. Original images stay untouched.`
              : `Watermark ${count} selected images. Inside their folder, a 'watermark' subdirectory will be created and the watermarked images will be saved in there. Original images stay untouched.`}
          </p>
          <p style={{ margin: 0, color: "var(--stage-text)", fontWeight: 600 }}>
            Do you really want to watermark {count} {count === 1 ? "image" : "images"}?
          </p>
          <div className="hm-wm-row" style={{ marginTop: 2 }}>
            <span className="hm-wm-lbl">Watermark Preset</span>
            <ThemedSelect
              className="hm-wm-select"
              value={presetId}
              disabled={loading || presets.length === 0}
              onChange={setPresetId}
              options={presets.map((p) => ({ value: p.id, label: p.name }))}
            />
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "0 18px 16px" }}>
          <button type="button" className="hm-wm-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="hm-wm-btn is-primary"
            disabled={loading || count <= 0}
            onClick={() => onConfirm?.(presetId)}
          >
            <Sparkles size={13} />
            <span>Watermark {count} {count === 1 ? "Image" : "Images"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function WatermarkBatchProgressOverlay({ status }) {
  if (!status?.active) return null;
  const total = Number(status.total) || 0;
  const done = Number(status.done) || 0;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  return (
    <div
      className="hm-scan-backdrop"
      role="status"
      aria-live="polite"
      aria-label="Watermarking images"
    >
      <div className="hm-scan-card">
        <div className="hm-scan-card-top">
          <div className="hm-root-modal-icon">
            <Sparkles size={16} />
          </div>
          <div>
            <h3>Watermarking {status.target_label || "Images"}…</h3>
            <p>{status.current ? `Stamping ${status.current}` : "Writing watermarked copies to watermark/…"}</p>
          </div>
        </div>

        <div className="hm-scan-bar-track large">
          <div
            className={`hm-scan-bar-fill ${total <= 0 ? "is-indeterminate" : ""}`}
            style={total > 0 ? { width: `${pct}%` } : undefined}
          />
        </div>

        <div className="hm-scan-card-foot">
          <span>
            {total > 0 ? `${done.toLocaleString()} / ${total.toLocaleString()} images stamped` : "Preparing…"}
          </span>
          {total > 0 && <strong>{pct}%</strong>}
        </div>
      </div>
    </div>
  );
}
