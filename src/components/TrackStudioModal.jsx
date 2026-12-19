import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Disc3,
  Download,
  ExternalLink,
  FileJson2,
  Flame,
  FolderOpen,
  Link2,
  Lock,
  Maximize2,
  Mic2,
  Pause,
  Pencil,
  Pin,
  Play,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Workflow,
  X,
} from "lucide-react";
import { CoverCropStage } from "./CoverCropStage";
import { FavMark } from "../utils/curation";
import { audioController, formatAudioTime, getAudioCoverUrl, useAudioPlayer } from "../utils/audioPlayer";
import { openWorkflowInComfyRequest, saveWorkflowToComfyDialogRequest } from "../utils/comfyBridge";
import { itemKey } from "../utils/lightboxFlight";
import {
  applyTrackLrcOffsetUpdate,
  formatOffsetSec,
  parseLrcLyrics,
} from "../utils/lyricsSync";
import { isValidSunoSongUrl, resolveSunoBrowserUrl } from "../utils/radialBuilders";

const ADV_LOCK_KEY = "hm_track_studio_advanced_v1";
const KEEP_DATE_KEY = "hm_track_studio_keep_date_v1";

function loadAdvancedLock() {
  try {
    return window.localStorage.getItem(ADV_LOCK_KEY) === "1";
  } catch {
    return false;
  }
}

function loadKeepFileDate() {
  try {
    return window.localStorage.getItem(KEEP_DATE_KEY) !== "0";
  } catch {
    return true;
  }
}

const ORIGIN_META = {
  comfyui: { label: "ComfyUI", cls: "is-comfyui" },
  suno: { label: "Suno", cls: "is-suno" },
  standard: { label: "Standard ID3", cls: "is-standard" },
  untagged: { label: "Untagged", cls: "is-untagged" },
};

function makeDraftFromDetail(detail, fallbackTrack) {
  const src = detail || fallbackTrack || {};
  return {
    title: src.title || "",
    artist: src.artist || "",
    album: src.album || "",
    album_artist: src.album_artist || "",
    genre: src.genre || "",
    year: src.year || "",
    track_number: src.track_number || "",
    bpm: src.bpm || "",
    musical_key: src.musical_key || "",
    style_prompt: src.style_prompt || "",
    negative_style: src.negative_style || "",
    ai_model: src.ai_model || "",
    lyrics: src.lyrics || "",
    comment: src.comment || "",
    source_url: src.source_url || "",
    audio_origin_override: src.audio_origin_override || "",
  };
}

function cleanGenreFromSunoFallback(prevGenre, stylePrompt) {
  const gs = String(prevGenre || "").trim();
  const sps = String(stylePrompt || "").trim();
  const isPolluted =
    gs.length > 42 ||
    (gs && sps && sps.toLowerCase().startsWith(gs.slice(0, 28).toLowerCase()));
  if (!isPolluted) return gs;
  const parts = sps
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && p.length <= 22 && !/[.:\[\]]/.test(p));
  const cand = parts.slice(0, 3).join(", ");
  return cand.length <= 40 ? cand : "";
}

function formatUnixDate(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "—";
  try {
    return new Date(n * 1000).toLocaleString();
  } catch {
    return "—";
  }
}

export function TrackStudioModal({
  isOpen,
  hidden = false,
  track,
  tracksList = [],
  onSelectTrack,
  onClose,
  onTrackUpdated,
  stagedCover,
  onStageLocalCover,
  onClearStagedCover,
  onRequestGalleryCoverPicker,
  curation,
  onSendToPurgatory,
  onRescueFromPurgatory,
  onRevealTrack,
  onPrioritizeTrack,
  onOpenSunoGuide,
  onOpenMonitorLyrics,
  onOpenBigPlayer,
}) {
  const audioPlayer = useAudioPlayer();
  const [advancedMode, setAdvancedMode] = useState(() => loadAdvancedLock());
  const [keepFileDate, setKeepFileDate] = useState(() => loadKeepFileDate());
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState(() => makeDraftFromDetail(null, track));
  const [baselineDraft, setBaselineDraft] = useState(() => makeDraftFromDetail(null, track));
  const [noteDraft, setNoteDraft] = useState("");
  const [baselineNote, setBaselineNote] = useState("");
  const [pendingCover, setPendingCover] = useState(null); // null | { action: "set", dataUrl } | { action: "remove" }
  const [savingTags, setSavingTags] = useState(false);
  const [comfyBusy, setComfyBusy] = useState(false);
  const [sunoMode, setSunoMode] = useState("overwrite"); // "fill" | "lyrics_style" | "overwrite"
  const [sunoBusy, setSunoBusy] = useState(false);
  const [sunoForceOpen, setSunoForceOpen] = useState(false);
  const sunoInputRef = useRef(null);

  // Advanced-only Suno Word-Sync (.lrc) state & WebView2 auth status
  const [sunoAuth, setSunoAuth] = useState({ desktop: false, connected: false, checked: false });
  const [lrcBusy, setLrcBusy] = useState(false);
  const [lrcConsentOpen, setLrcConsentOpen] = useState(false);
  const [lrcAuthBusy, setLrcAuthBusy] = useState(false);
  const [sunoDisconnecting, setSunoDisconnecting] = useState(false);
  const lrcFileInputRef = useRef(null);

  // Inline filename rename state
  const [renaming, setRenaming] = useState(false);
  const [renameStem, setRenameStem] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [rawOpen, setRawOpen] = useState(true);

  const waveRef = useRef(null);
  const waveDraggingRef = useRef(false);

  const toggleAdvancedMode = useCallback(() => {
    setAdvancedMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ADV_LOCK_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  const toggleKeepFileDate = useCallback((checked) => {
    const next = Boolean(checked);
    setKeepFileDate(next);
    try {
      window.localStorage.setItem(KEEP_DATE_KEY, next ? "1" : "0");
    } catch {}
  }, []);

  // Sync Atelier personal note whenever active track changes
  const trackKey = track ? itemKey(track) : "";
  const curAtelierNote = trackKey ? curation?.getNote?.(trackKey) || "" : "";

  useEffect(() => {
    if (!isOpen || !track?.filename) return;
    setRenaming(false);
    setPendingCover(null);
    setSunoForceOpen(false);
    setLoadError("");
    setLoadingDetail(true);

    const initDraft = makeDraftFromDetail(null, track);
    setDraft(initDraft);
    setBaselineDraft(initDraft);
    setNoteDraft(curAtelierNote);
    setBaselineNote(curAtelierNote);

    if (!track.waveform_ready) {
      onPrioritizeTrack?.(track);
    }

    const ctrl = new AbortController();
    const qs = new URLSearchParams({
      root_id: track.root_id || "",
      subfolder: track.subfolder || "",
      filename: track.filename || "",
    });
    fetch(`/api/audio/track-detail?${qs.toString()}`, { cache: "no-store", signal: ctrl.signal })
      .then((r) => r.json())
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res?.ok && res.detail) {
          setDetail(res.detail);
          const loaded = makeDraftFromDetail(res.detail, track);
          setDraft(loaded);
          setBaselineDraft(loaded);
          setRenameStem(res.detail.stem || "");
        } else {
          setDetail(null);
          setLoadError(res?.error || "Could not load full track details");
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted && err?.name !== "AbortError") {
          setDetail(null);
          setLoadError("Could not reach server for track details");
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingDetail(false);
      });

    return () => ctrl.abort();
  }, [isOpen, track?.id]);

  // Keep prev/next track navigation indices
  const { currentIndex, prevTrack, nextTrack } = useMemo(() => {
    if (!track || !Array.isArray(tracksList) || tracksList.length === 0) {
      return { currentIndex: -1, prevTrack: null, nextTrack: null };
    }
    const idx = tracksList.findIndex((t) => t?.id === track.id);
    if (idx < 0) return { currentIndex: -1, prevTrack: null, nextTrack: null };
    const len = tracksList.length;
    return {
      currentIndex: idx,
      prevTrack: len > 1 ? tracksList[(idx - 1 + len) % len] : null,
      nextTrack: len > 1 ? tracksList[(idx + 1) % len] : null,
    };
  }, [track, tracksList]);

  const editableSupported = detail ? detail.editable_supported !== false : String(track?.format_label || "").toUpperCase() !== "WAV";

  const isDirty = useMemo(() => {
    const keys = Object.keys(baselineDraft);
    const tagsDirty =
      editableSupported && keys.some((k) => String(draft[k] ?? "") !== String(baselineDraft[k] ?? ""));
    const noteDirty = String(noteDraft ?? "") !== String(baselineNote ?? "");
    return tagsDirty || noteDirty || Boolean(pendingCover);
  }, [draft, baselineDraft, noteDraft, baselineNote, pendingCover, editableSupported]);

  const copyText = useCallback(
    async (text, label = "Text") => {
      const s = String(text || "").trim();
      if (!s) return;
      try {
        await navigator.clipboard.writeText(s);
        curation?.showToast?.(`Copied ${label}`);
      } catch {
        curation?.showToast?.("Clipboard unavailable");
      }
    },
    [curation]
  );

  const activeTrackIdRef = useRef(track?.id || "");
  activeTrackIdRef.current = track?.id || "";

  const handleSaveTags = useCallback(async () => {
    if (!track?.filename || savingTags) return;
    const reqTrackId = track.id;
    const snapTrack = track;
    if (String(noteDraft ?? "") !== String(baselineNote ?? "")) {
      curation?.setNote?.(trackKey, noteDraft);
      setBaselineNote(noteDraft);
    }

    const dirtyUpdates = {};
    for (const k of Object.keys(draft)) {
      if (String(draft[k] ?? "") !== String(baselineDraft[k] ?? "")) {
        dirtyUpdates[k] = draft[k];
      }
    }
    const hasTagEdits = Object.keys(dirtyUpdates).length > 0;
    const hasCoverEdit = Boolean(pendingCover);

    if (!hasTagEdits && !hasCoverEdit) {
      curation?.showToast?.("Saved Atelier Note");
      return;
    }
    if (!editableSupported) {
      curation?.showToast?.("Tag and cover editing is not supported for WAV files");
      return;
    }

    setSavingTags(true);
    const editToken = audioController.suspendTrackForEdit?.(track.id) || null;
    if (editToken) {
      await new Promise((r) => setTimeout(r, 70));
    }
    let finalTrackForResume = track;
    try {
      let latestDetail = null;
      let latestTrack = null;

      if (hasCoverEdit) {
        const covRes = await fetch("/api/audio/track-cover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            root_id: track.root_id || "",
            subfolder: track.subfolder || "",
            filename: track.filename || "",
            action: pendingCover.action,
            image_b64: pendingCover.dataUrl || "",
            preserve_mtime: keepFileDate,
          }),
        });
        const covData = await covRes.json();
        if (!covData?.ok) {
          curation?.showToast?.(covData?.error || "Failed to save cover art");
          return;
        }
        latestDetail = covData.detail || latestDetail;
        latestTrack = covData.track || latestTrack;
        if (activeTrackIdRef.current === reqTrackId) {
          setPendingCover(null);
        }
      }

      if (hasTagEdits) {
        const res = await fetch("/api/audio/track-tags", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            root_id: snapTrack.root_id || "",
            subfolder: snapTrack.subfolder || "",
            filename: snapTrack.filename || "",
            updates: dirtyUpdates,
            preserve_mtime: keepFileDate,
          }),
        });
        const data = await res.json();
        if (!data?.ok) {
          if (latestTrack) onTrackUpdated?.(latestTrack, null, latestDetail);
          curation?.showToast?.(data?.error || "Failed to save tags");
          return;
        }
        latestDetail = data.detail || latestDetail;
        latestTrack = data.track || latestTrack;
      }

      if (activeTrackIdRef.current === reqTrackId) {
        if (latestDetail) {
          setDetail(latestDetail);
          const synced = makeDraftFromDetail(latestDetail, latestTrack || snapTrack);
          setDraft(synced);
          setBaselineDraft(synced);
        } else {
          setBaselineDraft({ ...draft });
        }
      }
      if (latestTrack) {
        finalTrackForResume = latestTrack;
        onTrackUpdated?.(latestTrack, null, latestDetail);
      }
      curation?.showToast?.(
        hasCoverEdit && hasTagEdits
          ? "Saved tags & cover art"
          : hasCoverEdit
          ? "Saved cover art into track"
          : "Tags saved into track"
      );
    } catch {
      curation?.showToast?.("Failed to reach server");
    } finally {
      if (editToken) {
        audioController.resumeTrackAfterEdit?.(finalTrackForResume, editToken);
      }
      setSavingTags(false);
    }
  }, [track, savingTags, draft, baselineDraft, noteDraft, baselineNote, pendingCover, editableSupported, curation, trackKey, onTrackUpdated, keepFileDate]);

  const handleConfirmCropCover = useCallback(
    (jpegDataUrl) => {
      if (!track?.filename || !jpegDataUrl) return;
      setPendingCover({ action: "set", dataUrl: jpegDataUrl });
      onClearStagedCover?.();
      curation?.showToast?.("Cover staged — click Save Track to commit");
    },
    [track, curation, onClearStagedCover]
  );

  const handleRemoveCover = useCallback(() => {
    if (!track?.filename) return;
    onClearStagedCover?.();
    setPendingCover({ action: "remove" });
    curation?.showToast?.("Cover removal staged — click Save Track to commit");
  }, [track, curation, onClearStagedCover]);

  const [extractBusy, setExtractBusy] = useState(false);

  const handleExtractCover = useCallback(async () => {
    if (!track?.filename || extractBusy) return;
    setExtractBusy(true);
    try {
      const res = await fetch("/api/audio/cover-extract-dialog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root_id: track.root_id || "",
          subfolder: track.subfolder || "",
          filename: track.filename || "",
        }),
      });
      const data = await res.json();
      if (data?.cancelled) return;
      if (data?.ok) {
        curation?.showToast?.(`Saved ${data.filename || "cover image"}`);
        return;
      }
      if (data?.error && !/only supported on windows/i.test(data.error)) {
        curation?.showToast?.(data.error);
        return;
      }
      // Non-Windows fallback: browser download endpoint
      const qs = new URLSearchParams({
        root_id: track.root_id || "",
        subfolder: track.subfolder || "",
        filename: track.filename || "",
      });
      const a = document.createElement("a");
      a.href = `/api/audio/cover-download?${qs.toString()}`;
      a.download = "";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      curation?.showToast?.("Downloading cover art…");
    } catch {
      curation?.showToast?.("Could not extract cover art");
    } finally {
      setExtractBusy(false);
    }
  }, [track, extractBusy, curation]);

  const handleCommitRename = useCallback(async () => {
    const cleanStem = renameStem.trim();
    if (!track?.filename || !cleanStem || renameBusy) return;
    if (detail?.stem && cleanStem === detail.stem) {
      setRenaming(false);
      return;
    }
    setRenameBusy(true);
    const editToken = audioController.suspendTrackForEdit?.(track.id) || null;
    if (editToken) {
      await new Promise((r) => setTimeout(r, 70));
    }
    let renamedTrack = track;
    try {
      const res = await fetch("/api/audio/rename", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root_id: track.root_id || "",
          subfolder: track.subfolder || "",
          filename: track.filename || "",
          new_stem: cleanStem,
        }),
      });
      const data = await res.json();
      if (!data?.ok) {
        curation?.showToast?.(data?.error || "Rename failed");
        return;
      }
      if (activeTrackIdRef.current === track.id) {
        setRenaming(false);
        if (data.detail) setDetail(data.detail);
      }
      if (data.track) {
        renamedTrack = data.track;
        onTrackUpdated?.(data.track, data.old_id || track.id, data.detail || null);
      }
      curation?.showToast?.(`Renamed to ${data.track?.filename || cleanStem}`);
    } catch {
      curation?.showToast?.("Rename request failed");
    } finally {
      if (editToken) {
        audioController.resumeTrackAfterEdit?.(renamedTrack, editToken);
      }
      setRenameBusy(false);
    }
  }, [renameStem, track, detail?.stem, renameBusy, curation, onTrackUpdated]);

  const handleOpenInComfy = useCallback(async () => {
    if (!track || comfyBusy) return;
    setComfyBusy(true);
    const res = await openWorkflowInComfyRequest({ ...track, media_type: "audio" });
    setComfyBusy(false);
    curation?.showToast?.(
      res?.ok ? "Workflow opened in ComfyUI" : res?.error || "Could not open workflow in ComfyUI"
    );
  }, [track, comfyBusy, curation]);

  const handleSaveWorkflowJson = useCallback(async () => {
    if (!track || comfyBusy) return;
    setComfyBusy(true);
    const res = await saveWorkflowToComfyDialogRequest({ ...track, media_type: "audio" });
    setComfyBusy(false);
    if (res?.cancelled) return;
    curation?.showToast?.(
      res?.ok ? `Saved ${res.filename || "workflow.json"}` : res?.error || "Failed to save workflow"
    );
  }, [track, comfyBusy, curation]);

  const handleSunoComplete = useCallback(
    async (hasCurrentCover) => {
      if (!track || sunoBusy || !editableSupported) return;
      const rawUrl = String(draft.source_url || "").trim();
      if (!isValidSunoSongUrl(rawUrl)) {
        curation?.showToast?.("Paste a valid suno.com song link or UUID first");
        return;
      }
      const reqTrackId = track.id;
      setSunoBusy(true);
      try {
        const res = await fetch("/api/audio/suno-complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: rawUrl,
            include_cover: sunoMode === "overwrite" || (sunoMode === "fill" && !hasCurrentCover),
          }),
        });
        const data = await res.json();
        if (activeTrackIdRef.current !== reqTrackId) return;
        if (!data?.ok || !data.suno) {
          curation?.showToast?.(data?.error || "Could not fetch Suno metadata");
          return;
        }
        const s = data.suno;
        const resolvedModel = s.model_label || s.model_name || "";
        setDraft((prev) => {
          const next = { ...prev };
          if (s.url) next.source_url = s.url;
          next.audio_origin_override = "suno";
          if (resolvedModel && (!String(prev.ai_model || "").trim() || sunoMode === "overwrite")) {
            next.ai_model = resolvedModel;
          }

          if (sunoMode === "overwrite") {
            if (s.title) next.title = s.title;
            if (s.artist) next.artist = s.artist;
            next.genre = s.genre || cleanGenreFromSunoFallback(prev.genre, s.style_prompt);
            if (s.year) next.year = s.year;
            if (s.bpm) next.bpm = s.bpm;
            if (s.style_prompt) next.style_prompt = s.style_prompt;
            if (s.negative_style !== undefined) next.negative_style = s.negative_style || "";
            if (s.lyrics) next.lyrics = s.lyrics;
          } else if (sunoMode === "lyrics_style") {
            if (s.style_prompt) next.style_prompt = s.style_prompt;
            if (s.negative_style) next.negative_style = s.negative_style;
            if (s.lyrics) next.lyrics = s.lyrics;
            next.genre = s.genre || cleanGenreFromSunoFallback(prev.genre, s.style_prompt);
            if (!String(prev.bpm || "").trim() && s.bpm) next.bpm = s.bpm;
          } else {
            // "fill" — missing fields only
            if (!String(prev.title || "").trim() && s.title) next.title = s.title;
            if (!String(prev.artist || "").trim() && s.artist) next.artist = s.artist;
            if (!String(prev.genre || "").trim() && s.genre) next.genre = s.genre;
            if (!String(prev.year || "").trim() && s.year) next.year = s.year;
            if (!String(prev.bpm || "").trim() && s.bpm) next.bpm = s.bpm;
            if (!String(prev.style_prompt || "").trim() && s.style_prompt) next.style_prompt = s.style_prompt;
            if (!String(prev.negative_style || "").trim() && s.negative_style) next.negative_style = s.negative_style;
            if (!String(prev.lyrics || "").trim() && s.lyrics) next.lyrics = s.lyrics;
          }
          return next;
        });

        if (
          s.cover_data_url &&
          (sunoMode === "overwrite" || (sunoMode === "fill" && !hasCurrentCover))
        ) {
          onClearStagedCover?.();
          setPendingCover({ action: "set", dataUrl: s.cover_data_url });
        }

        curation?.showToast?.("Suno info loaded into draft — click Save Track to write");
      } catch {
        curation?.showToast?.("Failed to fetch from Suno");
      } finally {
        setSunoBusy(false);
      }
    },
    [track, sunoBusy, editableSupported, draft.source_url, detail?.source_url, sunoMode, curation, onClearStagedCover]
  );

  useEffect(() => {
    if (!isOpen || !advancedMode) return undefined;
    let alive = true;
    fetch("/api/audio/suno-auth/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (!alive || !d) return;
        setSunoAuth({
          desktop: Boolean(d.desktop),
          connected: Boolean(d.connected),
          checked: true,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isOpen, advancedMode]);

  const parsedSyncedLrc = useMemo(
    () => parseLrcLyrics(detail?.synced_lyrics || ""),
    [detail?.synced_lyrics]
  );

  const nudgeLrcOffset = useCallback(
    (deltaMs) => {
      if (!track || !detail?.has_lrc_sidecar || lrcBusy) return;
      const nextMs = (parsedSyncedLrc?.offsetMs || 0) + deltaMs;
      applyTrackLrcOffsetUpdate(track, detail, nextMs, {
        onLocalUpdate: (optimisticDetail) => {
          setDetail(optimisticDetail);
          onTrackUpdated?.(track, track.id, optimisticDetail);
        },
        onSaved: (snapTrack, savedDetail) => {
          setDetail((prev) => (prev && activeTrackIdRef.current === snapTrack.id ? savedDetail : prev));
          onTrackUpdated?.(snapTrack, snapTrack.id, savedDetail);
        },
        onError: (msg) => curation?.showToast?.(msg),
      });
    },
    [track, detail, lrcBusy, parsedSyncedLrc?.offsetMs, onTrackUpdated, curation]
  );

  const runFetchSunoWordSync = useCallback(async () => {
    if (!track || lrcBusy) return;
    const snapTrack = track;
    const reqTrackId = snapTrack.id;
    setLrcBusy(true);
    try {
      const res = await fetch("/api/audio/suno-lrc-fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root_id: snapTrack.root_id || "",
          subfolder: snapTrack.subfolder || "",
          filename: snapTrack.filename || "",
          url: String(draft.source_url || "").trim(),
        }),
      });
      const data = await res.json();
      if (data?.needs_auth) {
        setSunoAuth((prev) => ({ ...prev, connected: false }));
        if (activeTrackIdRef.current === reqTrackId) {
          if (sunoAuth.desktop) {
            setLrcConsentOpen(true);
          } else {
            curation?.showToast?.(data?.error || "Suno sign-in requires the Desktop App");
          }
        }
        return;
      }
      if (!data?.ok) {
        curation?.showToast?.(data?.error || "Could not fetch Suno word-sync");
        return;
      }
      if (data.detail) {
        if (activeTrackIdRef.current === reqTrackId) {
          setDetail(data.detail);
        }
        onTrackUpdated?.(snapTrack, snapTrack.id, data.detail);
      }
      curation?.showToast?.(
        `Saved ${data.lrc_filename || ".lrc"} (${data.word_count || 0} synced words)`
      );
    } catch {
      curation?.showToast?.("Failed to fetch Suno word-sync");
    } finally {
      setLrcBusy(false);
    }
  }, [track, lrcBusy, draft.source_url, sunoAuth.desktop, curation, onTrackUpdated]);

  const handleRequestSunoWordSync = useCallback(() => {
    if (!track || lrcBusy) return;
    if (!isValidSunoSongUrl(draft.source_url || "")) {
      curation?.showToast?.("Add a valid suno.com song link above first (or use Import .lrc)");
      return;
    }
    if (!sunoAuth.desktop) {
      curation?.showToast?.("Suno sign-in requires the Desktop App (or use Import .lrc)");
      return;
    }
    if (!sunoAuth.connected) {
      setLrcConsentOpen(true);
      return;
    }
    runFetchSunoWordSync();
  }, [
    track,
    lrcBusy,
    draft.source_url,
    sunoAuth.desktop,
    sunoAuth.connected,
    runFetchSunoWordSync,
    curation,
  ]);

  const handleConfirmSunoConnect = useCallback(async () => {
    if (lrcAuthBusy) return;
    setLrcAuthBusy(true);
    try {
      const res = await fetch("/api/audio/suno-auth/connect", { method: "POST" });
      const data = await res.json();
      if (data?.ok && data?.connected) {
        setSunoAuth((prev) => ({ ...prev, connected: true, checked: true }));
        setLrcConsentOpen(false);
        curation?.showToast?.("Connected to suno.com — fetching word-sync…");
        setLrcAuthBusy(false);
        runFetchSunoWordSync();
        return;
      }
      if (!data?.cancelled) {
        curation?.showToast?.(data?.error || "Suno sign-in did not complete");
      }
    } catch {
      curation?.showToast?.("Failed to open Suno sign-in window");
    } finally {
      setLrcAuthBusy(false);
    }
  }, [lrcAuthBusy, curation, runFetchSunoWordSync]);

  const handleDisconnectSuno = useCallback(async () => {
    if (sunoDisconnecting || lrcAuthBusy) return;
    setSunoDisconnecting(true);
    try {
      const res = await fetch("/api/audio/suno-auth/disconnect", { method: "POST" });
      const data = await res.json();
      setSunoAuth((prev) => ({ ...prev, connected: false }));
      if (data?.ok) {
        curation?.showToast?.("Disconnected from Suno");
      } else {
        curation?.showToast?.(data?.error || "Disconnect finished");
      }
    } catch {
      curation?.showToast?.("Failed to disconnect Suno session");
    } finally {
      setSunoDisconnecting(false);
    }
  }, [sunoDisconnecting, lrcAuthBusy, curation]);

  const handleImportLrcFile = useCallback(
    async (file) => {
      if (!file || !track || lrcBusy) return;
      const snapTrack = track;
      const reqTrackId = snapTrack.id;
      setLrcBusy(true);
      try {
        const text = await file.text();
        const res = await fetch("/api/audio/lrc/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            root_id: snapTrack.root_id || "",
            subfolder: snapTrack.subfolder || "",
            filename: snapTrack.filename || "",
            lrc_text: text,
          }),
        });
        const data = await res.json();
        if (!data?.ok) {
          curation?.showToast?.(data?.error || "Invalid .lrc or alignment file");
          return;
        }
        if (data.detail) {
          if (activeTrackIdRef.current === reqTrackId) {
            setDetail(data.detail);
          }
          onTrackUpdated?.(snapTrack, snapTrack.id, data.detail);
        }
        curation?.showToast?.(`Imported ${data.lrc_filename || ".lrc"}`);
      } catch {
        curation?.showToast?.("Failed to import .lrc file");
      } finally {
        setLrcBusy(false);
      }
    },
    [track, lrcBusy, curation, onTrackUpdated]
  );

  const handleDeleteSidecarLrc = useCallback(async () => {
    if (!track || lrcBusy) return;
    const snapTrack = track;
    const reqTrackId = snapTrack.id;
    setLrcBusy(true);
    try {
      const res = await fetch("/api/audio/lrc/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          root_id: snapTrack.root_id || "",
          subfolder: snapTrack.subfolder || "",
          filename: snapTrack.filename || "",
        }),
      });
      const data = await res.json();
      if (data?.ok && data.detail) {
        if (activeTrackIdRef.current === reqTrackId) {
          setDetail(data.detail);
        }
        onTrackUpdated?.(snapTrack, snapTrack.id, data.detail);
        curation?.showToast?.("Removed companion .lrc file");
      }
    } catch {
      curation?.showToast?.("Failed to remove .lrc file");
    } finally {
      setLrcBusy(false);
    }
  }, [track, lrcBusy, curation, onTrackUpdated]);

  // Modal keyboard handler (Esc, Ctrl+S, Prev/Next outside inputs)
  useEffect(() => {
    if (!isOpen || hidden) return;
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (document.querySelector(".hm-welcome-backdrop")) return;
        e.preventDefault();
        e.stopPropagation();
        if (lrcConsentOpen) {
          setLrcConsentOpen(false);
        } else if (stagedCover?.trackId === track?.id) {
          onClearStagedCover?.();
        } else if (renaming) {
          setRenaming(false);
        } else {
          onClose?.();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        handleSaveTags();
        return;
      }
      const tag = e.target?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.target?.isContentEditable;
      if (inInput) return;

      const lowerKey = e.key.toLowerCase();
      if ((e.key === "ArrowLeft" || lowerKey === "a") && prevTrack) {
        e.preventDefault();
        e.stopPropagation();
        onSelectTrack?.(prevTrack);
      } else if ((e.key === "ArrowRight" || lowerKey === "d") && nextTrack) {
        e.preventDefault();
        e.stopPropagation();
        onSelectTrack?.(nextTrack);
      } else if (e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        audioController.toggleTrack(track, tracksList);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen, hidden, lrcConsentOpen, stagedCover, track, renaming, onClearStagedCover, onClose, handleSaveTags, prevTrack, nextTrack, onSelectTrack, tracksList]);

  if (!isOpen || !track) return null;

  const activeStagedCover = stagedCover?.trackId === track.id ? stagedCover : null;
  const diskCoverUrl = getAudioCoverUrl({
    ...track,
    has_cover: detail ? detail.has_cover : track.has_cover,
    cover_mtime: detail ? detail.cover_mtime : track.cover_mtime,
  });
  const coverUrl =
    pendingCover?.action === "set"
      ? pendingCover.dataUrl
      : pendingCover?.action === "remove"
      ? null
      : diskCoverUrl;

  const isCurrentPlayingTrack = audioPlayer.currentTrack?.id === track.id;
  const isPlaying = isCurrentPlayingTrack && audioPlayer.isPlaying;
  const duration = (isCurrentPlayingTrack && audioPlayer.duration) || detail?.duration_sec || track.duration_sec || 0;
  const currentTime = isCurrentPlayingTrack ? audioPlayer.currentTime : 0;
  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const peaks = Array.isArray(track.waveform_peaks) && track.waveform_peaks.length ? track.waveform_peaks : Array(48).fill(0.32);

  const resolvedOrigin = detail?.audio_origin || track.audio_origin || (track.has_workflow ? "comfyui" : "standard");
  const originMeta = ORIGIN_META[resolvedOrigin] || ORIGIN_META.standard;
  const hasWorkflow = Boolean(detail ? detail.has_workflow : track.has_workflow);
  const recipe = detail?.comfy_recipe || null;
  const isFav = curation?.isFavorited?.(track);
  const isPin = curation?.isPinned?.(track);
  const inPurgatory = curation?.isInPurgatory?.(track);

  const scrubWaveAtClientX = (clientX) => {
    const el = waveRef.current;
    if (!el || !track) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    audioController.playTrackAtRatio(track, ratio, tracksList);
  };

  const handleWavePointerDown = (e) => {
    if (e.button !== 0 || !track) return;
    e.preventDefault();
    waveDraggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrubWaveAtClientX(e.clientX);
  };

  const handleWavePointerMove = (e) => {
    if (!waveDraggingRef.current) return;
    scrubWaveAtClientX(e.clientX);
  };

  const handleWavePointerUp = (e) => {
    if (!waveDraggingRef.current) return;
    waveDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {}
  };

  const patchField = (field, val) => setDraft((prev) => ({ ...prev, [field]: val }));

  const showSunoDock =
    sunoForceOpen || resolvedOrigin === "suno" || /suno\.(com|ai)/i.test(draft.source_url || "");
  const sunoBrowserUrl = resolveSunoBrowserUrl(draft.source_url);
  const sunoCompleteUrlReady = isValidSunoSongUrl(draft.source_url || "");
  const sunoLrcUrlReady = sunoCompleteUrlReady;

  const renderSunoDock = () => {
    if (!showSunoDock) {
      if (resolvedOrigin === "comfyui") return null;
      return (
        <div className="hm-ts-suno-offer">
          <div className="hm-ts-suno-offer-left">
            <span className="hm-ts-suno-badge">
              <Sparkles size={11} /> Suno Complete
            </span>
            <span className="hm-ts-suno-offer-hint">
              {editableSupported
                ? "Fill cover, style & lyrics"
                : "Link URL for .lrc only"}
            </span>
          </div>
          <button
            type="button"
            className="hm-ts-suno-link-trigger"
            onClick={() => {
              setSunoForceOpen(true);
              window.requestAnimationFrame(() => sunoInputRef.current?.focus());
            }}
            title={
              editableSupported
                ? "Link a Suno song URL to auto-fill style, lyrics & metadata"
                : "Link a Suno song URL to fetch Word-Sync (.lrc) for this WAV file"
            }
          >
            <Link2 size={11} />
            <span>+ Suno Link</span>
          </button>
        </div>
      );
    }
    return (
      <div className="hm-ts-suno-dock">
        <div className="hm-ts-suno-row-top">
          <span className="hm-ts-suno-badge">
            <Sparkles size={11} /> Suno Complete
          </span>
          <input
            ref={sunoInputRef}
            type="text"
            className="hm-ts-suno-input"
            value={draft.source_url}
            placeholder="Paste suno.com song URL or UUID…"
            onChange={(e) => patchField("source_url", e.target.value)}
          />
          {sunoBrowserUrl && (
            <a
              href={sunoBrowserUrl}
              target="_blank"
              rel="noreferrer"
              className="hm-ts-suno-open-btn"
              title="Open song page in default browser"
            >
              <ExternalLink size={11} />
              <span>Open</span>
            </a>
          )}
          {sunoForceOpen && resolvedOrigin !== "suno" && !/suno\.(com|ai)/i.test(draft.source_url || "") && (
            <button
              type="button"
              className="hm-ts-icon-btn sm"
              onClick={() => setSunoForceOpen(false)}
              title="Back to Suno Link bar"
            >
              <X size={11} />
            </button>
          )}
        </div>
        <div className="hm-ts-suno-row-bot">
          <div className="hm-ts-suno-modes" role="group" aria-label="Suno Complete apply mode">
            {[
              { id: "overwrite", label: "Overwrite All" },
              { id: "fill", label: "Fill Missing" },
              { id: "lyrics_style", label: "Lyrics & Style" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`hm-ts-suno-mode-pill ${sunoMode === opt.id ? "is-active" : ""}`}
                onClick={() => setSunoMode(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="hm-ts-suno-fetch-btn"
            disabled={sunoBusy || !editableSupported || !sunoCompleteUrlReady}
            title={
              !editableSupported
                ? "WAV files are read-only for embedded tags & cover — use Fetch Word-Sync (.lrc) below instead"
                : !sunoCompleteUrlReady
                ? "Paste a valid suno.com song link or UUID above first"
                : "Fetch public metadata, cover & lyrics from Suno (no sign-in needed)"
            }
            onClick={() => handleSunoComplete(Boolean(coverUrl))}
          >
            <Download size={12} />
            <span>{sunoBusy ? "Fetching…" : "Fetch & Apply"}</span>
          </button>
        </div>
        {!editableSupported && (
          <div className="hm-ts-suno-req-hint">
            Read-only audio — URL above unlocks .lrc only.
          </div>
        )}
      </div>
    );
  };

  const renderSunoLrcDock = () => {
    const hasSidecar = Boolean(detail?.has_lrc_sidecar);
    if (!advancedMode || resolvedOrigin === "comfyui" || (!showSunoDock && !hasSidecar)) {
      return null;
    }
    const hasWordTiming = Boolean(parsedSyncedLrc?.hasWordTiming);
    const hasLineTiming = Boolean(parsedSyncedLrc?.synced);
    const sunoUrlReady = sunoLrcUrlReady;
    const lineCount = parsedSyncedLrc?.lines?.length || 0;

    return (
      <div className="hm-ts-suno-dock hm-ts-lrc-dock">
        <input
          ref={lrcFileInputRef}
          type="file"
          accept=".lrc,.txt,.json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) handleImportLrcFile(f);
          }}
        />
        <div className="hm-ts-suno-row-top">
          <span className="hm-ts-suno-badge">
            <Mic2 size={11} /> Suno Word-Sync (.lrc)
          </span>
          <span
            className={`hm-ts-lrc-pill ${
              hasWordTiming ? "is-word" : hasLineTiming ? "is-line" : ""
            }`}
          >
            {hasWordTiming
              ? `Word-Synced · ${lineCount} lines`
              : hasLineTiming
              ? `Line-Synced · ${lineCount} lines`
              : "No .lrc yet"}
          </span>
          {sunoAuth.desktop && (
            <button
              type="button"
              className={`hm-ts-lrc-auth-pill ${
                sunoDisconnecting ? "is-busy" : sunoAuth.connected ? "is-connected" : ""
              }`}
              disabled={sunoDisconnecting || lrcAuthBusy}
              onClick={() =>
                sunoAuth.connected ? handleDisconnectSuno() : setLrcConsentOpen(true)
              }
              title={
                sunoDisconnecting
                  ? "Signing out of Suno…"
                  : sunoAuth.connected
                  ? "Signed in to suno.com (click to disconnect)"
                  : "Sign in via official suno.com mini-browser (passwords stay private)"
              }
            >
              <ShieldCheck size={10} />
              <span>
                {sunoDisconnecting
                  ? "Disconnecting…"
                  : sunoAuth.connected
                  ? "Suno Ready · ×"
                  : "Connect Suno"}
              </span>
            </button>
          )}
        </div>
        <div className="hm-ts-suno-row-bot">
          <div className="hm-ts-lrc-actions-left">
            <button
              type="button"
              className="hm-ts-suno-open-btn"
              disabled={lrcBusy}
              onClick={() => lrcFileInputRef.current?.click()}
              title="Import any .lrc, .txt, or Suno alignment .json — Atelier auto-renames & saves it beside this song"
            >
              <Upload size={11} />
              <span>Import .lrc</span>
            </button>
            {hasSidecar && (
              <button
                type="button"
                className="hm-ts-suno-open-btn is-danger"
                disabled={lrcBusy}
                onClick={handleDeleteSidecarLrc}
                title="Remove companion .lrc file"
              >
                <Trash2 size={11} />
                <span>Clear</span>
              </button>
            )}
          </div>
          {hasSidecar && parsedSyncedLrc.synced && (
            <div className="hm-lrc-offset-pill" role="group" aria-label="Lyric timing offset and monitor">
              <button
                type="button"
                className="hm-lrc-offset-step"
                disabled={lrcBusy}
                onClick={() => nudgeLrcOffset(-100)}
                title="Shift lyrics 0.1s earlier (-100ms)"
              >
                −
              </button>
              <button
                type="button"
                className={`hm-lrc-offset-val is-monitor-link ${
                  parsedSyncedLrc.offsetMs !== 0 ? "is-tweaked" : ""
                }`}
                disabled={lrcBusy}
                onClick={() => onOpenMonitorLyrics?.(track, tracksList)}
                title={`Open in Lyrics Monitor to tune live (${
                  parsedSyncedLrc.offsetMs > 0 ? "+" : ""
                }${parsedSyncedLrc.offsetMs || 0}ms)`}
              >
                <Play size={9} fill="currentColor" />
                <span>{formatOffsetSec(parsedSyncedLrc.offsetMs)}</span>
              </button>
              <button
                type="button"
                className="hm-lrc-offset-step"
                disabled={lrcBusy}
                onClick={() => nudgeLrcOffset(100)}
                title="Shift lyrics 0.1s later (+100ms)"
              >
                +
              </button>
            </div>
          )}
          <button
            type="button"
            className="hm-ts-suno-fetch-btn"
            disabled={lrcBusy || !sunoUrlReady}
            onClick={handleRequestSunoWordSync}
            title={
              !sunoUrlReady
                ? "Add a valid suno.com song link above first — fetching word timings requires the song URL (or use Import .lrc)"
                : sunoAuth.desktop
                ? "Fetch exact word-by-word timestamps from Suno & save .lrc next to file"
                : "Available in Desktop App (or use Import .lrc)"
            }
          >
            <Download size={12} />
            <span>
              {lrcBusy
                ? "Syncing…"
                : hasWordTiming
                ? "Refresh Word-Sync"
                : "Fetch Word-Sync"}
            </span>
          </button>
        </div>
        {!sunoUrlReady && (
          <div className="hm-ts-suno-req-hint">
            Paste a valid Suno link above to fetch — or use <strong>Import .lrc</strong>
          </div>
        )}
      </div>
    );
  };

  const renderLyricsBlock = (fullColumn = false) => (
    <div className={`hm-ts-field hm-ts-block-field hm-ts-lyrics-field ${fullColumn ? "is-full-col" : ""}`}>
      <div className="hm-ts-label-row">
        <span>Lyrics (USLT)</span>
        <div className="hm-ts-url-actions">
          {draft.lyrics && (
            <button
              type="button"
              className="hm-ts-copy-link"
              onClick={() => copyText(draft.lyrics, "Lyrics")}
            >
              <Copy size={11} /> Copy
            </button>
          )}
        </div>
      </div>
      <textarea
        rows={fullColumn ? 18 : 7}
        value={draft.lyrics}
        disabled={!editableSupported}
        placeholder="[Intro]&#10;[Verse 1]&#10;Write or paste full song lyrics here…"
        onChange={(e) => patchField("lyrics", e.target.value)}
      />
    </div>
  );

  const handleCancelOrClose = () => {
    if (isDirty) {
      setDraft({ ...baselineDraft });
      setNoteDraft(baselineNote);
      setPendingCover(null);
      onClearStagedCover?.();
      curation?.showToast?.("Discarded unsaved edits");
      return;
    }
    onClose?.();
  };

  return (
    <div
      className="hm-ts-backdrop"
      style={hidden ? { display: "none" } : undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !activeStagedCover) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Track Studio: ${track.title || track.filename}`}
    >
      <div className={`hm-ts-shell ${advancedMode ? "is-advanced" : ""}`}>
        {/* Top Bar */}
        <header className="hm-ts-header">
          <div className="hm-ts-head-left">
            <div className="hm-ts-nav-cluster">
              <button
                type="button"
                className="hm-ts-icon-btn"
                onClick={() => prevTrack && onSelectTrack?.(prevTrack)}
                disabled={!prevTrack}
                title="Previous track (← / A)"
                aria-label="Previous track"
              >
                <ChevronLeft size={15} />
              </button>
              <span className="hm-ts-nav-pos">
                {currentIndex >= 0 ? `${currentIndex + 1} / ${tracksList.length}` : "Track"}
              </span>
              <button
                type="button"
                className="hm-ts-icon-btn"
                onClick={() => nextTrack && onSelectTrack?.(nextTrack)}
                disabled={!nextTrack}
                title="Next track (→ / D)"
                aria-label="Next track"
              >
                <ChevronRight size={15} />
              </button>
            </div>

            <span className={`hm-ts-origin-pill ${originMeta.cls}`}>
              <Sparkles size={11} />
              <span>{originMeta.label}</span>
            </span>

            {hasWorkflow && (
              <span className="hm-ts-wf-pill" title="Embedded ComfyUI audio workflow present">
                <Workflow size={11} />
                <span>Workflow</span>
              </span>
            )}

            {isDirty && <span className="hm-ts-dirty-pill">Unsaved edits</span>}
          </div>

          <div className="hm-ts-head-right">
            <button
              type="button"
              className={`hm-ts-adv-toggle ${advancedMode ? "is-on" : ""}`}
              onClick={toggleAdvancedMode}
              title="Toggle persistent Advanced Inspector drawer (stays locked across tracks)"
            >
              {advancedMode ? <Lock size={12} /> : <Unlock size={12} />}
              <span>Advanced</span>
              <span className="hm-ts-adv-state">{advancedMode ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              className="hm-ts-icon-btn"
              onClick={onClose}
              title="Close Track Studio (Esc)"
              aria-label="Close Track Studio"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Main Body: Compact 2:3 Essentials + Morphing Advanced Drawer */}
        <div className="hm-ts-body">
          {/* LEFT / CORE COLUMN */}
          <section className="hm-ts-core">
            {/* Upper Hero Row: Upper-Left 1:1 Cover + Upper-Right Basic Info & Waveform */}
            <div className="hm-ts-hero-row">
              <CoverCropStage
                coverUrl={coverUrl}
                coverMeta={
                  detail
                    ? {
                        source: detail.cover_source,
                        width: detail.cover_width,
                        height: detail.cover_height,
                        format: detail.cover_format,
                      }
                    : null
                }
                stagedImage={activeStagedCover}
                pendingCover={pendingCover}
                busy={savingTags}
                editableSupported={editableSupported}
                onOpenGalleryPicker={() => onRequestGalleryCoverPicker?.(track)}
                onPickDiskFile={(file) => onStageLocalCover?.(track, file)}
                onConfirmCrop={handleConfirmCropCover}
                onCancelCrop={() => onClearStagedCover?.()}
                onRemoveCover={handleRemoveCover}
                onExtractCover={handleExtractCover}
              />

              <div className="hm-ts-basic-col">
                <label className="hm-ts-field hm-ts-title-field">
                  <span>Title</span>
                  <input
                    type="text"
                    value={draft.title}
                    disabled={!editableSupported}
                    placeholder={track.filename?.replace(/\.[^/.]+$/, "") || "Track title"}
                    onChange={(e) => patchField("title", e.target.value)}
                  />
                </label>

                <label className="hm-ts-field">
                  <span>Artist</span>
                  <input
                    type="text"
                    value={draft.artist}
                    disabled={!editableSupported}
                    placeholder="Artist name"
                    onChange={(e) => patchField("artist", e.target.value)}
                  />
                </label>

                <div className="hm-ts-spec-chips">
                  <span>{(detail?.format_label || track.format_label || "AUDIO").toUpperCase()}</span>
                  <span>{formatAudioTime(duration)}</span>
                  {(detail?.bitrate_kbps || track.bitrate_kbps) > 0 && (
                    <span>
                      {detail?.bitrate_kbps || track.bitrate_kbps} kbps
                      {detail?.bitrate_mode ? ` ${detail.bitrate_mode}` : ""}
                    </span>
                  )}
                  {(detail?.sample_rate || track.sample_rate) > 0 && (
                    <span>{((detail?.sample_rate || track.sample_rate) / 1000).toFixed(1).replace(/\.0$/, "")} kHz</span>
                  )}
                  {(draft.ai_model || track.ai_model) && (
                    <span title="AI Generation Model">{draft.ai_model || track.ai_model}</span>
                  )}
                </div>

                {/* Live Interactive Waveform + Transport */}
                <div className="hm-ts-player-strip">
                  <button
                    type="button"
                    className={`hm-ts-play-btn ${isPlaying ? "is-playing" : ""}`}
                    onClick={() => audioController.toggleTrack(track, tracksList)}
                    title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                  >
                    {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                  </button>

                  <div
                    ref={waveRef}
                    className="hm-ts-wave"
                    onPointerDown={handleWavePointerDown}
                    onPointerMove={handleWavePointerMove}
                    onPointerUp={handleWavePointerUp}
                    onPointerCancel={handleWavePointerUp}
                    style={{ touchAction: "none" }}
                    title="Click or drag waveform to scrub"
                    role="slider"
                    aria-label="Audio scrub waveform"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration)}
                    aria-valuenow={Math.round(currentTime)}
                  >
                    {peaks.map((pk, idx) => {
                      const ratio = (idx + 0.5) / peaks.length;
                      const lit = isCurrentPlayingTrack && ratio <= progress;
                      return (
                        <span
                          key={idx}
                          className={`hm-ts-wave-bar ${lit ? "is-lit" : ""}`}
                          style={{ height: `${Math.round(Math.max(12, Math.min(100, (Number(pk) || 0.2) * 100)))}%` }}
                        />
                      );
                    })}
                  </div>

                  <span className="hm-ts-time">
                    {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
                  </span>

                  <button
                    type="button"
                    className="hm-ts-icon-btn sm"
                    onClick={() => onOpenBigPlayer?.()}
                    title="Switch to Atelier Big Player (keeps current playback uninterrupted)"
                    aria-label="Switch to Atelier Big Player"
                  >
                    <Maximize2 size={12} />
                  </button>
                </div>
              </div>
            </div>

            {loadError && <div className="hm-ts-alert">{loadError}</div>}
            {!editableSupported && (
              <div className="hm-ts-alert">
                {detail?.format_label || "WAV"} files are currently read-only for metadata tags &amp; embedded cover art.
              </div>
            )}

            {/* Must-See Core Editable Fields */}
            <div className="hm-ts-core-scroll">
              <div className="hm-ts-grid-4">
                <label className="hm-ts-field hm-ts-span-2">
                  <span>Album</span>
                  <input
                    type="text"
                    value={draft.album}
                    disabled={!editableSupported}
                    placeholder="Album / collection"
                    onChange={(e) => patchField("album", e.target.value)}
                  />
                </label>

                <label className="hm-ts-field">
                  <span>Genre</span>
                  <input
                    type="text"
                    value={draft.genre}
                    disabled={!editableSupported}
                    placeholder="Genre"
                    onChange={(e) => patchField("genre", e.target.value)}
                  />
                </label>

                <div className="hm-ts-mini-pair">
                  <label className="hm-ts-field">
                    <span>BPM</span>
                    <input
                      type="text"
                      value={draft.bpm}
                      disabled={!editableSupported}
                      placeholder="128"
                      onChange={(e) => patchField("bpm", e.target.value)}
                    />
                  </label>
                  <label className="hm-ts-field">
                    <span>Year</span>
                    <input
                      type="text"
                      value={draft.year}
                      disabled={!editableSupported}
                      placeholder="2026"
                      onChange={(e) => patchField("year", e.target.value)}
                    />
                  </label>
                </div>
              </div>

              <label className="hm-ts-field hm-ts-block-field hm-ts-style-field">
                <div className="hm-ts-label-row">
                  <span>Style Prompt / Tags</span>
                  {draft.style_prompt && (
                    <button
                      type="button"
                      className="hm-ts-copy-link"
                      onClick={() => copyText(draft.style_prompt, "Style Prompt")}
                    >
                      <Copy size={11} /> Copy
                    </button>
                  )}
                </div>
                <textarea
                  rows={advancedMode ? 6 : 3}
                  value={draft.style_prompt}
                  disabled={!editableSupported}
                  placeholder="Style tags, Suno prompt, mood, vocal style…"
                  onChange={(e) => patchField("style_prompt", e.target.value)}
                />
              </label>

              <label className="hm-ts-field hm-ts-block-field hm-ts-neg-field">
                <div className="hm-ts-label-row">
                  <span>Excluded / Negative Style</span>
                  {draft.negative_style && (
                    <button
                      type="button"
                      className="hm-ts-copy-link"
                      onClick={() => copyText(draft.negative_style, "Negative Style")}
                    >
                      <Copy size={11} /> Copy
                    </button>
                  )}
                </div>
                <textarea
                  rows={advancedMode ? 4 : 2}
                  value={draft.negative_style}
                  disabled={!editableSupported}
                  placeholder="Excluded styles, instruments, or vocal traits…"
                  onChange={(e) => patchField("negative_style", e.target.value)}
                />
              </label>

              {!advancedMode && renderLyricsBlock(false)}
              {resolvedOrigin !== "comfyui" && (
                <div className="hm-ts-suno-section">
                  <div className="hm-ts-suno-section-head">
                    <span className="hm-ts-suno-section-title">Suno &amp; Word-Sync</span>
                    {onOpenSunoGuide && (
                      <button
                        type="button"
                        className="hm-ts-suno-help-pill"
                        onClick={() => onOpenSunoGuide()}
                        title="Open Help → 07 Suno & Lyrics Guide"
                        aria-label="Open Suno & Lyrics Guide"
                      >
                        ?
                      </button>
                    )}
                  </div>
                  {renderSunoDock()}
                  {renderSunoLrcDock()}
                  {showSunoDock && (
                    <div
                      className="hm-ts-suno-footnote-copy"
                      title="Connect Suno opens suno.com directly inside a private local Edge profile on your PC — passwords are never stored or shared."
                    >
                      <strong>*</strong> Suno Complete: no login · Word-Sync: needs valid link +{" "}
                      <em>Connect Suno</em> (local &amp; password-safe)
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* MIDDLE / DEDICATED FULL-HEIGHT LYRICS STUDIO (Advanced 3-Column Mode) */}
          <section className="hm-ts-lyrics-col" aria-hidden={!advancedMode}>
            <div className="hm-ts-lyrics-col-inner">
              {advancedMode && renderLyricsBlock(true)}
            </div>
          </section>

          {/* RIGHT / ADVANCED "ALL INFO" TELEMETRY & PROVENANCE WING */}
          <aside className="hm-ts-drawer" aria-hidden={!advancedMode}>
            <div className="hm-ts-drawer-inner">
              <div className="hm-ts-drawer-head">
                <SlidersHorizontal size={13} />
                <span>All Info &amp; Deep Studio Inspector</span>
                {loadingDetail && <span className="hm-ts-loading-tag">Reading frames…</span>}
              </div>

              <div className="hm-ts-drawer-scroll">
                {/* 1. Extended Editable Tags */}
                <div className="hm-ts-section">
                  <div className="hm-ts-section-title">Extended File Tags &amp; Curation</div>
                  <div className="hm-ts-grid-3">
                    <label className="hm-ts-field">
                      <span>Album Artist</span>
                      <input
                        type="text"
                        value={draft.album_artist}
                        disabled={!editableSupported}
                        placeholder="Album artist"
                        onChange={(e) => patchField("album_artist", e.target.value)}
                      />
                    </label>
                    <label className="hm-ts-field">
                      <span>Track #</span>
                      <input
                        type="text"
                        value={draft.track_number}
                        disabled={!editableSupported}
                        placeholder="1/12"
                        onChange={(e) => patchField("track_number", e.target.value)}
                      />
                    </label>
                    <label className="hm-ts-field">
                      <span>Musical Key</span>
                      <input
                        type="text"
                        value={draft.musical_key}
                        disabled={!editableSupported}
                        placeholder="Am / F#m"
                        onChange={(e) => patchField("musical_key", e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="hm-ts-grid-3 hm-ts-grid-3-url">
                    <label className="hm-ts-field" title="Source URL (ID3 WOAS)">
                      <div className="hm-ts-label-row hm-ts-label-row-tight">
                        <span>Source URL</span>
                        {draft.source_url && (
                          <span className="hm-ts-url-actions">
                            <button
                              type="button"
                              className="hm-ts-copy-link"
                              onClick={() => copyText(draft.source_url, "Source URL")}
                            >
                              <Copy size={10} />
                            </button>
                            {/^https?:\/\//i.test(draft.source_url) && (
                              <a
                                href={draft.source_url}
                                target="_blank"
                                rel="noreferrer"
                                className="hm-ts-copy-link"
                                title="Open Source URL"
                              >
                                <ExternalLink size={10} />
                              </a>
                            )}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={draft.source_url}
                        disabled={!editableSupported}
                        placeholder="https://suno.com/song/..."
                        onChange={(e) => patchField("source_url", e.target.value)}
                      />
                    </label>

                    <label className="hm-ts-field">
                      <span>AI Model</span>
                      <input
                        type="text"
                        value={draft.ai_model}
                        disabled={!editableSupported}
                        placeholder="e.g. v6 / chirp-hawk"
                        onChange={(e) => patchField("ai_model", e.target.value)}
                      />
                    </label>

                    <label className="hm-ts-field">
                      <span>Origin Stamp</span>
                      <select
                        value={draft.audio_origin_override}
                        disabled={!editableSupported}
                        onChange={(e) => patchField("audio_origin_override", e.target.value)}
                      >
                        <option value="">Auto ({originMeta.label})</option>
                        <option value="comfyui">ComfyUI</option>
                        <option value="suno">Suno</option>
                        <option value="standard">Standard ID3</option>
                        <option value="untagged">Untagged</option>
                      </select>
                    </label>
                  </div>

                  <div className="hm-ts-grid-2">
                    <label className="hm-ts-field hm-ts-block-field">
                      <span>File Comment (COMM)</span>
                      <textarea
                        rows={2}
                        value={draft.comment}
                        disabled={!editableSupported}
                        placeholder="ID3 comment stored inside audio file…"
                        onChange={(e) => patchField("comment", e.target.value)}
                      />
                    </label>

                    <label className="hm-ts-field hm-ts-block-field">
                      <span>Atelier Personal Note (App-only)</span>
                      <textarea
                        rows={2}
                        value={noteDraft}
                        placeholder="Private note stored in HammelArt Atelier…"
                        onChange={(e) => setNoteDraft(e.target.value)}
                      />
                    </label>
                  </div>
                </div>

                {/* 2. File & Stream Telemetry + Disk Rename */}
                <div className="hm-ts-section">
                  <div className="hm-ts-section-title">File &amp; Audio Stream Telemetry</div>

                  <div className="hm-ts-rename-row">
                    {renaming ? (
                      <>
                        <input
                          type="text"
                          className="hm-ts-rename-input"
                          value={renameStem}
                          onChange={(e) => setRenameStem(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleCommitRename();
                            if (e.key === "Escape") setRenaming(false);
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          className="hm-ts-mini-btn is-accent"
                          onClick={handleCommitRename}
                          disabled={renameBusy}
                        >
                          <Check size={12} /> {renameBusy ? "…" : "Rename"}
                        </button>
                        <button
                          type="button"
                          className="hm-ts-mini-btn"
                          onClick={() => setRenaming(false)}
                        >
                          <X size={12} />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="hm-ts-filename-val" title={track.filename}>
                          {track.filename}
                        </span>
                        <button
                          type="button"
                          className="hm-ts-mini-btn"
                          onClick={() => {
                            setRenameStem(detail?.stem || track.filename?.replace(/\.[^/.]+$/, "") || "");
                            setRenaming(true);
                          }}
                          title="Rename file on disk"
                        >
                          <Pencil size={11} /> Rename File
                        </button>
                      </>
                    )}
                  </div>

                  <div className="hm-ts-path-line">
                    <span title={`${track.root_label || ""} / ${track.subfolder || "(Root)"}`}>
                      Folder: {track.root_label || track.root_id} / {track.subfolder || "(Root)"}
                    </span>
                    <button
                      type="button"
                      className="hm-ts-copy-link"
                      onClick={() =>
                        copyText(
                          track.subfolder ? `${track.subfolder}/${track.filename}` : track.filename,
                          "Relative Path"
                        )
                      }
                    >
                      <Copy size={10} /> Path
                    </button>
                  </div>

                  <div className="hm-ts-telemetry-grid">
                    <div>
                      <span>Size</span>
                      <strong>{detail?.file_size_mb ?? track.file_size_mb ?? "—"} MB</strong>
                    </div>
                    <div>
                      <span>Bitrate</span>
                      <strong>
                        {detail?.bitrate_kbps || track.bitrate_kbps || "—"} kbps
                        {detail?.bitrate_mode ? ` (${detail.bitrate_mode})` : ""}
                      </strong>
                    </div>
                    <div>
                      <span>Sample Rate</span>
                      <strong>{detail?.sample_rate || track.sample_rate || "—"} Hz</strong>
                    </div>
                    <div>
                      <span>Channels</span>
                      <strong>
                        {detail?.channels === 2 ? "Stereo (2)" : detail?.channels === 1 ? "Mono (1)" : detail?.channels || "—"}
                      </strong>
                    </div>
                    <div>
                      <span>Tag Container</span>
                      <strong>{detail?.tag_standard || "—"}</strong>
                    </div>
                    <div>
                      <span>Cover Source</span>
                      <strong>
                        {detail?.cover_source === "embedded"
                          ? `Embedded (${detail.cover_width}×${detail.cover_height})`
                          : detail?.cover_source === "sidecar"
                          ? "Sidecar Image"
                          : "None"}
                      </strong>
                    </div>
                    <div>
                      <span>Encoder</span>
                      <strong title={detail?.encoder || ""}>{detail?.encoder || "—"}</strong>
                    </div>
                    <div>
                      <span>Modified</span>
                      <strong>{formatUnixDate(detail?.mtime ?? track.mtime)}</strong>
                    </div>
                  </div>
                </div>

                {/* 3. ComfyUI / AI Generation Recipe */}
                {hasWorkflow && recipe && (
                  <div className="hm-ts-section">
                    <div className="hm-ts-section-title">ComfyUI Audio Generation Recipe</div>
                    <div className="hm-ts-telemetry-grid">
                      {recipe.model && (
                        <div className="hm-ts-span-full">
                          <span>Model / Checkpoint</span>
                          <strong title={recipe.model_raw || recipe.model}>{recipe.model}</strong>
                        </div>
                      )}
                      {recipe.seed != null && (
                        <div>
                          <span>Seed</span>
                          <strong>{String(recipe.seed)}</strong>
                        </div>
                      )}
                      {recipe.steps != null && (
                        <div>
                          <span>Steps</span>
                          <strong>{String(recipe.steps)}</strong>
                        </div>
                      )}
                      {recipe.cfg != null && (
                        <div>
                          <span>CFG</span>
                          <strong>{String(recipe.cfg)}</strong>
                        </div>
                      )}
                      {recipe.sampler && (
                        <div>
                          <span>Sampler</span>
                          <strong>
                            {recipe.sampler}
                            {recipe.scheduler ? ` / ${recipe.scheduler}` : ""}
                          </strong>
                        </div>
                      )}
                    </div>

                    {recipe.extra_params && Object.keys(recipe.extra_params).length > 0 && (
                      <div className="hm-ts-param-chips">
                        {Object.entries(recipe.extra_params).map(([pk, pv]) => (
                          <span key={pk}>
                            <em>{pk}:</em> {String(pv)}
                          </span>
                        ))}
                      </div>
                    )}

                    {recipe.positive && (
                      <div className="hm-ts-ro-box">
                        <div className="hm-ts-label-row">
                          <span>Parsed Workflow Style / Prompt</span>
                          <button
                            type="button"
                            className="hm-ts-copy-link"
                            onClick={() => copyText(recipe.positive, "Workflow Prompt")}
                          >
                            <Copy size={10} /> Copy
                          </button>
                        </div>
                        <pre>{recipe.positive}</pre>
                      </div>
                    )}

                    {recipe.negative && (
                      <div className="hm-ts-ro-box">
                        <div className="hm-ts-label-row">
                          <span>Negative Prompt</span>
                          <button
                            type="button"
                            className="hm-ts-copy-link"
                            onClick={() => copyText(recipe.negative, "Negative Prompt")}
                          >
                            <Copy size={10} /> Copy
                          </button>
                        </div>
                        <pre>{recipe.negative}</pre>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. Raw ID3 / Metadata Frames Safety Net */}
                <div className={`hm-ts-section hm-ts-raw-section ${rawOpen ? "is-open" : ""}`}>
                  <button
                    type="button"
                    className="hm-ts-raw-toggle"
                    onClick={() => setRawOpen((v) => !v)}
                  >
                    <span>Raw Metadata Frames ({detail?.raw_frames?.length || 0})</span>
                    <ChevronDown size={13} className={rawOpen ? "is-open" : ""} />
                  </button>

                  {rawOpen && (
                    <div className="hm-ts-raw-list">
                      {!detail?.raw_frames?.length ? (
                        <div className="hm-ts-raw-empty">No metadata frames present in container.</div>
                      ) : (
                        detail.raw_frames.map((fr, idx) => (
                          <div key={`${fr.frame_id}_${idx}`} className="hm-ts-raw-item">
                            <span className="hm-ts-raw-id">
                              {fr.frame_id}
                              {fr.desc ? `:${fr.desc}` : ""}
                            </span>
                            <span className="hm-ts-raw-val">{fr.value}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Bottom Action Dock */}
        <footer className="hm-ts-footer">
          <div className="hm-ts-foot-left">
            <button
              type="button"
              className={`hm-ts-action-chip ${isFav ? "is-active" : ""}`}
              onClick={() => curation?.toggleFavorite?.(track)}
              title="Toggle Favorite"
            >
              <FavMark favIcon={curation?.favIcon} filled={isFav} size={13} />
              <span>{isFav ? "Favorited" : "Favorite"}</span>
            </button>

            <button
              type="button"
              className={`hm-ts-action-chip ${isPin ? "is-active" : ""}`}
              onClick={() => curation?.togglePin?.(track)}
              title="Pin track to top"
            >
              <Pin size={13} />
              <span>{isPin ? "Pinned" : "Pin"}</span>
            </button>

            <button
              type="button"
              className="hm-ts-action-chip"
              onClick={() => onRevealTrack?.(track)}
              title="Reveal file in Windows Explorer"
            >
              <FolderOpen size={13} />
              <span>Explorer</span>
            </button>

            {inPurgatory ? (
              <button
                type="button"
                className="hm-ts-action-chip is-rescue"
                onClick={() => {
                  onRescueFromPurgatory?.([track]);
                  onClose?.();
                }}
              >
                <RotateCcw size={13} />
                <span>Rescue</span>
              </button>
            ) : (
              <button
                type="button"
                className="hm-ts-action-chip is-danger"
                onClick={() => {
                  onSendToPurgatory?.([track]);
                  onClose?.();
                }}
                title="Send track to Purgatory"
              >
                <Flame size={13} />
                <span>Purgatory</span>
              </button>
            )}
          </div>

          {hasWorkflow && (
            <div className="hm-ts-foot-mid">
              <button
                type="button"
                className="hm-ts-action-chip is-comfy"
                onClick={handleOpenInComfy}
                disabled={comfyBusy}
                title="Send embedded audio workflow straight into ComfyUI"
              >
                <Workflow size={13} />
                <span>Open in ComfyUI</span>
              </button>
              <button
                type="button"
                className="hm-ts-action-chip"
                onClick={handleSaveWorkflowJson}
                disabled={comfyBusy}
                title="Save embedded workflow as .json"
              >
                <FileJson2 size={13} />
                <span>Save .json</span>
              </button>
            </div>
          )}

          <div className="hm-ts-foot-right">
            {editableSupported && (
              <label
                className={`hm-ts-keep-date-toggle ${keepFileDate ? "is-on" : ""}`}
                title="Keep the audio file's original Modified Date on Save Track (preserves Newest/Oldest sort order)"
              >
                <input
                  type="checkbox"
                  checked={keepFileDate}
                  onChange={(e) => toggleKeepFileDate(e.target.checked)}
                />
                <span>Keep File Date</span>
              </label>
            )}
            <button type="button" className="hm-ts-btn-ghost" onClick={handleCancelOrClose}>
              {isDirty ? "Reset Edits" : "Close"}
            </button>
            <button
              type="button"
              className="hm-ts-btn-primary"
              onClick={handleSaveTags}
              disabled={savingTags || !isDirty}
              title="Save tags & cover art into file (Ctrl+S)"
            >
              <Save size={14} />
              <span>{savingTags ? "Saving…" : "Save Track"}</span>
            </button>
          </div>
        </footer>

        {lrcConsentOpen && (
          <div
            className="hm-ts-consent-backdrop"
            onClick={() => !lrcAuthBusy && setLrcConsentOpen(false)}
          >
            <div
              className="hm-ts-consent-card"
              role="dialog"
              aria-modal="true"
              aria-label="Connect Suno for Word-Sync Lyrics"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="hm-ts-consent-head">
                <ShieldCheck size={18} />
                <span>Connect official suno.com</span>
              </div>
              <p className="hm-ts-consent-body">
                To fetch word-by-word lyrics directly from Suno, HammelArt Atelier opens the official{" "}
                <strong>https://suno.com</strong> sign-in page inside a secure Edge mini-browser.
              </p>
              <ul className="hm-ts-consent-list">
                <li>You sign in directly on suno.com — Atelier never sees or stores your password.</li>
                <li>Only reads word-level lyric timings for your track into a local <code>.lrc</code> file.</li>
                <li>Click <strong>Suno Ready · ×</strong> anytime to disconnect immediately.</li>
              </ul>
              <div className="hm-ts-consent-actions">
                <button
                  type="button"
                  className="hm-ts-btn-ghost"
                  disabled={lrcAuthBusy}
                  onClick={() => setLrcConsentOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="hm-ts-btn-primary"
                  disabled={lrcAuthBusy}
                  onClick={handleConfirmSunoConnect}
                >
                  <ExternalLink size={13} />
                  <span>{lrcAuthBusy ? "Waiting for Sign-In…" : "Open suno.com Sign-In"}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
