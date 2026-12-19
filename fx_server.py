"""
HammelArt Atelier Standalone Server (Port 8191)
===============================================
Serves the built React HammelArt Atelier UI (`dist/`) and local `/api/*`
media, indexer, metadata, folder-organization & Purgatory endpoints cleanly.
Zero dependency on ComfyUI installation directories.
"""

from __future__ import annotations

import argparse
import asyncio
from collections import deque
import ctypes
from ctypes import wintypes
import errno
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
from typing import Any
from urllib.parse import urlparse, quote
import uuid
from aiohttp import web

LAB_ROOT = os.path.dirname(os.path.abspath(__file__))
if LAB_ROOT not in sys.path:
    sys.path.insert(0, LAB_ROOT)
DIST_DIR = os.path.join(LAB_ROOT, "dist")
USERDATA_DIR = os.path.join(LAB_ROOT, "userdata")
os.makedirs(USERDATA_DIR, exist_ok=True)


def _user_data_path(filename: str) -> str:
    """Returns path inside `userdata/`, seamlessly migrating legacy root JSON files."""
    target = os.path.join(USERDATA_DIR, filename)
    legacy = os.path.join(LAB_ROOT, filename)
    if not os.path.exists(target) and os.path.isfile(legacy):
        try:
            os.replace(legacy, target)
        except OSError:
            shutil.copy2(legacy, target)
    return target


ROOTS_CONFIG_PATH = _user_data_path("roots_config.json")
AUDIO_ROOTS_CONFIG_PATH = _user_data_path("audio_roots_config.json")
SESSION_STATE_PATH = _user_data_path("ui_session.json")
_SESSION_LOCK = threading.Lock()
AUDIO_PLAYLISTS_PATH = _user_data_path("audio_playlists.json")
_PLAYLISTS_LOCK = threading.Lock()
WATERMARKS_PATH = _user_data_path("watermarks.json")
_WATERMARKS_LOCK = threading.Lock()
WATERMARK_ASSETS_DIR = os.path.join(USERDATA_DIR, "watermark_logos")
os.makedirs(WATERMARK_ASSETS_DIR, exist_ok=True)
VISUALFX_PRESETS_PATH = _user_data_path("visualfx_presets.json")
_VISUALFX_LOCK = threading.Lock()
VISUALFX_PERF_LOG_PATH = _user_data_path("vfx_perf_log.json")
_VISUALFX_PERF_LOCK = threading.Lock()
_ROOTS_LOCK = threading.Lock()
_SCAN_STATUS_LOCK = threading.Lock()


def _safe_rename_windows(old_path: str, new_path: str) -> None:
    """Perform safe NTFS case-only renames via a 2-step sibling temp name on Windows."""
    if old_path == new_path:
        return
    if sys.platform == "win32" and os.path.normcase(old_path) == os.path.normcase(new_path):
        tmp_path = f"{old_path}.__case_{uuid.uuid4().hex[:8]}"
        os.rename(old_path, tmp_path)
        try:
            os.rename(tmp_path, new_path)
        except Exception:
            try:
                if os.path.exists(tmp_path):
                    os.rename(tmp_path, old_path)
            except OSError:
                pass
            raise
        return
    os.rename(old_path, new_path)


def _vfx_clamp(val, lo: float, hi: float, fallback: float) -> float:
    try:
        n = float(val)
    except (TypeError, ValueError):
        return fallback
    return max(lo, min(hi, n))


def _sanitize_vfx_tuning(raw: object) -> dict:
    src = raw if isinstance(raw, dict) else {}
    return {
        "sensitivity": round(_vfx_clamp(src.get("sensitivity"), 0.4, 2.5, 1.0), 2),
        "kickThreshold": round(_vfx_clamp(src.get("kickThreshold"), 0.1, 0.9, 0.42), 2),
        "kickDecay": round(_vfx_clamp(src.get("kickDecay"), 0.65, 0.96, 0.84), 2),
        "kickCooldownMs": int(round(_vfx_clamp(src.get("kickCooldownMs"), 60, 260, 110))),
        "smoothing": round(_vfx_clamp(src.get("smoothing"), 0.1, 0.85, 0.45), 2),
        "agcStrength": round(_vfx_clamp(src.get("agcStrength"), 0.0, 1.0, 0.80), 2),
    }


def _default_vfx_presets() -> list[dict]:
    now_ts = int(time.time() * 1000)
    return [
        {
            "id": "vfx_metal_kick",
            "name": "Symphonic Metal Kick",
            "updated_at": now_ts,
            "tuning": {
                "sensitivity": 1.05,
                "kickThreshold": 0.42,
                "kickDecay": 0.82,
                "kickCooldownMs": 95,
                "smoothing": 0.40,
                "agcStrength": 0.80,
            },
        },
        {
            "id": "vfx_sub_bass",
            "name": "Sub-Bass Heavy",
            "updated_at": now_ts - 1000,
            "tuning": {
                "sensitivity": 1.0,
                "kickThreshold": 0.50,
                "kickDecay": 0.86,
                "kickCooldownMs": 120,
                "smoothing": 0.45,
                "agcStrength": 0.95,
            },
        },
        {
            "id": "vfx_chill_ambient",
            "name": "Chill Ambient",
            "updated_at": now_ts - 2000,
            "tuning": {
                "sensitivity": 1.10,
                "kickThreshold": 0.28,
                "kickDecay": 0.92,
                "kickCooldownMs": 160,
                "smoothing": 0.65,
                "agcStrength": 0.65,
            },
        },
        {
            "id": "vfx_acoustic",
            "name": "Acoustic & Vocals",
            "updated_at": now_ts - 3000,
            "tuning": {
                "sensitivity": 1.15,
                "kickThreshold": 0.32,
                "kickDecay": 0.87,
                "kickCooldownMs": 125,
                "smoothing": 0.48,
                "agcStrength": 0.70,
            },
        },
    ]


def _sanitize_vfx_preset(raw: object, existing_id: str | None = None) -> dict | None:
    if not isinstance(raw, dict):
        return None
    name = str(raw.get("name") or "").strip()[:80] or "Custom Reactivity"
    pid = existing_id or str(raw.get("id") or "").strip()
    if not pid:
        pid = f"vfx_{secrets.token_hex(4)}"
    pid = re.sub(r"[^a-zA-Z0-9_\-]", "", pid)[:48] or f"vfx_{secrets.token_hex(4)}"
    return {
        "id": pid,
        "name": name,
        "updated_at": int(time.time() * 1000),
        "tuning": _sanitize_vfx_tuning(raw.get("tuning")),
    }


def _load_vfx_store_unlocked(strict: bool = False) -> dict:
    if os.path.isfile(VISUALFX_PRESETS_PATH):
        try:
            with open(VISUALFX_PRESETS_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and isinstance(data.get("presets"), list):
                cleaned = [p for p in (_sanitize_vfx_preset(x) for x in data["presets"]) if p]
                if cleaned:
                    aid = str(data.get("active_id") or "")
                    if not any(p["id"] == aid for p in cleaned):
                        aid = cleaned[0]["id"]
                    return {"version": 1, "active_id": aid, "presets": cleaned}
            raise ValueError("Invalid visualfx_presets.json structure")
        except Exception as exc:
            if strict:
                raise RuntimeError(f"Could not read visualfx_presets.json: {exc}") from exc
            print(f"[HammelArt Atelier] Warning: failed to read {VISUALFX_PRESETS_PATH}, returning defaults in-memory only: {exc}")
            starters = _default_vfx_presets()
            return {"version": 1, "active_id": starters[0]["id"], "presets": starters}
    starters = _default_vfx_presets()
    store = {"version": 1, "active_id": starters[0]["id"], "presets": starters}
    _save_vfx_store_locked(store)
    return store


def _load_vfx_store() -> dict:
    with _VISUALFX_LOCK:
        return _load_vfx_store_unlocked()


def _save_vfx_store_locked(store: dict) -> None:
    os.makedirs(os.path.dirname(VISUALFX_PRESETS_PATH), exist_ok=True)
    tmp = f"{VISUALFX_PRESETS_PATH}.{os.getpid()}.{uuid.uuid4().hex[:6]}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(store, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, VISUALFX_PRESETS_PATH)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _save_vfx_store(store: dict) -> dict:
    with _VISUALFX_LOCK:
        cleaned = [p for p in (_sanitize_vfx_preset(x) for x in (store.get("presets") or [])) if p]
        if not cleaned:
            cleaned = _default_vfx_presets()
        aid = str(store.get("active_id") or "")
        if not any(p["id"] == aid for p in cleaned):
            aid = cleaned[0]["id"]
        out = {"version": 1, "active_id": aid, "presets": cleaned}
        _save_vfx_store_locked(out)
        return out


def _mutate_vfx_store(mutator) -> tuple[Any, dict]:
    with _VISUALFX_LOCK:
        store = _load_vfx_store_unlocked(strict=True)
        result = mutator(store)
        cleaned = [p for p in (_sanitize_vfx_preset(x) for x in (store.get("presets") or [])) if p]
        if not cleaned:
            cleaned = _default_vfx_presets()
        aid = str(store.get("active_id") or "")
        if not any(p["id"] == aid for p in cleaned):
            aid = cleaned[0]["id"]
        out = {"version": 1, "active_id": aid, "presets": cleaned}
        _save_vfx_store_locked(out)
        return result, out


def _read_vfx_perf_log() -> list:
    with _VISUALFX_PERF_LOCK:
        if not os.path.isfile(VISUALFX_PERF_LOG_PATH):
            return []
        try:
            with open(VISUALFX_PERF_LOG_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and isinstance(data.get("entries"), list):
                return data["entries"]
            if isinstance(data, list):
                return data
        except Exception:
            pass
        return []


def _append_vfx_perf_log(new_entries: list) -> int:
    if not new_entries:
        return len(_read_vfx_perf_log())
    with _VISUALFX_PERF_LOCK:
        cur: list = []
        if os.path.isfile(VISUALFX_PERF_LOG_PATH):
            try:
                with open(VISUALFX_PERF_LOG_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict) and isinstance(data.get("entries"), list):
                    cur = data["entries"]
            except Exception:
                cur = []
        cur.extend([e for e in new_entries if isinstance(e, dict)][:200])
        if len(cur) > 1500:
            cur = cur[-1500:]
        os.makedirs(os.path.dirname(VISUALFX_PERF_LOG_PATH), exist_ok=True)
        tmp = f"{VISUALFX_PERF_LOG_PATH}.{os.getpid()}.{uuid.uuid4().hex[:6]}.tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"version": 1, "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "entries": cur}, f, ensure_ascii=False, indent=2)
            os.replace(tmp, VISUALFX_PERF_LOG_PATH)
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
        return len(cur)


def _clear_vfx_perf_log() -> None:
    with _VISUALFX_PERF_LOCK:
        if os.path.isfile(VISUALFX_PERF_LOG_PATH):
            try:
                os.remove(VISUALFX_PERF_LOG_PATH)
            except Exception:
                pass

from backend.comfy_bridge import (  # noqa: E402
    inspect_picked_comfy_folder,
    install_bridge_to_comfy,
    open_comfy_folder_explorer,
    open_workflow_in_comfy,
    probe_comfy_status,
    sanitize_json_value,
    save_binary_windows_dialog,
    save_workflow_windows_dialog,
    sync_installed_bridge_if_needed,
    uninstall_bridge_from_comfy,
)
from backend.audio_indexer import (  # noqa: E402
    AUDIO_MIME_MAP,
    SUPPORTED_AUDIO_EXTS,
    AudioIndexer,
    _get_audio_file_lock,
    delete_sidecar_lrc_for_track,
    fetch_suno_aligned_lyrics,
    fetch_suno_song_metadata,
    normalize_lrc_or_suno_json,
    read_audio_track_detail,
    set_sidecar_lrc_offset,
    write_audio_track_cover,
    write_audio_track_tags,
    write_sidecar_lrc_for_track,
)
from backend.indexer import GalleryIndexer, SUPPORTED_EXTS, SUPPORTED_VIDEO_EXTS  # noqa: E402
from backend.updater import apply_update, check_updates  # noqa: E402
from backend.watermark import (  # noqa: E402
    apply_watermark_to_path,
    default_starter_presets,
    list_available_fonts,
    load_watermarks_store,
    sanitize_watermark_preset,
    save_watermarks_store,
)


def _normalize_playlist_track_ids(raw_ids) -> list[str]:
    if not isinstance(raw_ids, list):
        return []
    seen: set[str] = set()
    out: list[str] = []
    for item in raw_ids:
        tid = str(item or "").strip()
        if not tid or tid in seen:
            continue
        seen.add(tid)
        out.append(tid)
    return out


def _sanitize_playlist_entry(raw: object) -> dict | None:
    if not isinstance(raw, dict):
        return None
    pid = str(raw.get("id") or "").strip()
    name = str(raw.get("name") or "").strip()[:120]
    if not pid or not name:
        return None
    now_ts = int(time.time() * 1000)
    try:
        created_at = int(raw.get("created_at") or now_ts)
    except (TypeError, ValueError):
        created_at = now_ts
    try:
        updated_at = int(raw.get("updated_at") or created_at)
    except (TypeError, ValueError):
        updated_at = created_at
    return {
        "id": pid,
        "name": name,
        "description": str(raw.get("description") or "").strip()[:500],
        "track_ids": _normalize_playlist_track_ids(raw.get("track_ids")),
        "created_at": created_at,
        "updated_at": updated_at,
    }


def _load_audio_playlists_unlocked(strict: bool = False) -> list[dict]:
    if not os.path.isfile(AUDIO_PLAYLISTS_PATH):
        return []
    try:
        with open(AUDIO_PLAYLISTS_PATH, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except Exception as exc:
        if strict:
            raise RuntimeError(f"Could not read audio_playlists.json: {exc}") from exc
        return []
    raw_list = data.get("playlists") if isinstance(data, dict) else (data if isinstance(data, list) else [])
    if not isinstance(raw_list, list):
        if strict:
            raise RuntimeError("Invalid audio_playlists.json structure")
        return []
    cleaned = []
    for entry in raw_list:
        item = _sanitize_playlist_entry(entry)
        if item is not None:
            cleaned.append(item)
    cleaned.sort(key=lambda x: x.get("updated_at", 0), reverse=True)
    return cleaned


def _load_audio_playlists() -> list[dict]:
    with _PLAYLISTS_LOCK:
        return _load_audio_playlists_unlocked()


def _save_audio_playlists_unlocked(playlists: list[dict]) -> None:
    os.makedirs(os.path.dirname(AUDIO_PLAYLISTS_PATH), exist_ok=True)
    payload = {"version": 1, "playlists": playlists}
    tmp_path = f"{AUDIO_PLAYLISTS_PATH}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        with open(tmp_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, AUDIO_PLAYLISTS_PATH)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def _save_audio_playlists(playlists: list[dict]) -> None:
    with _PLAYLISTS_LOCK:
        _save_audio_playlists_unlocked(playlists)


class _LASTINPUTINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.UINT),
        ("dwTime", wintypes.DWORD),
    ]


def get_windows_idle_ms() -> int:
    try:
        lii = _LASTINPUTINFO()
        lii.cbSize = ctypes.sizeof(_LASTINPUTINFO)
        if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(lii)):
            return -1
        now32 = ctypes.windll.kernel32.GetTickCount64() & 0xFFFFFFFF
        elapsed = (now32 - lii.dwTime) & 0xFFFFFFFF
        return int(elapsed)
    except Exception:
        return -1


class _SHFILEOPSTRUCTW(ctypes.Structure):
    _fields_ = [
        ("hwnd", wintypes.HWND),
        ("wFunc", ctypes.c_uint),
        ("pFrom", wintypes.LPCWSTR),
        ("pTo", wintypes.LPCWSTR),
        ("fFlags", ctypes.c_ushort),
        ("fAnyOperationsAborted", wintypes.BOOL),
        ("hNameMappings", ctypes.c_void_p),
        ("lpszProgressTitle", wintypes.LPCWSTR),
    ]


def send_to_recycle_bin(path: str) -> tuple[bool, int]:
    """Safely sends a file to the Windows Recycle Bin with zero UI prompt."""
    FO_DELETE = 3
    FOF_SILENT = 0x0004
    FOF_NOCONFIRMATION = 0x0010
    FOF_ALLOWUNDO = 0x0040
    FOF_NOERRORUI = 0x0400
    op = _SHFILEOPSTRUCTW()
    op.hwnd = None
    op.wFunc = FO_DELETE
    op.pFrom = os.path.normpath(path) + "\0\0"
    op.pTo = None
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI
    op.fAnyOperationsAborted = False
    op.hNameMappings = None
    op.lpszProgressTitle = None
    rc = ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op))
    return (rc == 0 and not op.fAnyOperationsAborted, int(rc))


def permanent_delete_file(path: str) -> tuple[bool, str]:
    """Permanently deletes a file from disk (bypasses Windows Recycle Bin)."""
    try:
        norm = os.path.normpath(path)
        if not os.path.exists(norm):
            return (True, "already_missing")
        os.remove(norm)
        return (True, "")
    except Exception as exc:
        return (False, str(exc))


def reveal_in_explorer(path: str) -> bool:
    """Reveals & selects file in Windows Explorer natively via Win32 shell32 (no shell interpolation)."""
    norm_path = os.path.normpath(path)
    if sys.platform == "win32":
        ole32 = ctypes.windll.ole32
        shell32 = ctypes.windll.shell32
        ILCreateFromPathW = shell32.ILCreateFromPathW
        ILCreateFromPathW.argtypes = [wintypes.LPCWSTR]
        ILCreateFromPathW.restype = ctypes.c_void_p
        SHOpenFolderAndSelectItems = shell32.SHOpenFolderAndSelectItems
        SHOpenFolderAndSelectItems.argtypes = [
            ctypes.c_void_p,
            wintypes.UINT,
            ctypes.c_void_p,
            wintypes.DWORD,
        ]
        SHOpenFolderAndSelectItems.restype = ctypes.HRESULT
        ILFree = shell32.ILFree
        ILFree.argtypes = [ctypes.c_void_p]
        ILFree.restype = None

        hr_init = ole32.CoInitialize(None)
        did_com = hr_init in (0, 1)
        pidl = None
        try:
            pidl = ILCreateFromPathW(norm_path)
            if pidl:
                hr = SHOpenFolderAndSelectItems(pidl, 0, None, 0)
                if hr == 0:
                    return True
        except Exception:
            pass
        finally:
            if pidl:
                try:
                    ILFree(pidl)
                except Exception:
                    pass
            if did_com:
                try:
                    ole32.CoUninitialize()
                except Exception:
                    pass
    subprocess.Popen(["explorer.exe", f"/select,{norm_path}"])
    return True


def open_folder_in_explorer(dir_path: str) -> bool:
    """Opens a directory directly in Windows Explorer."""
    norm_dir = os.path.normpath(dir_path)
    subprocess.Popen(["explorer.exe", norm_dir])
    return True


def _make_root_id(path: str, is_first: bool = False, existing_roots: list | None = None) -> str:
    if is_first:
        return "root_1"
    abs_p = os.path.abspath(os.path.normpath(path))
    digest = hashlib.md5(abs_p.lower().encode("utf-8")).hexdigest()[:8]
    cand = f"r_{digest}"
    existing_ids = {r.get("id") for r in (existing_roots or [])}
    if cand not in existing_ids:
        return cand
    i = 2
    while f"{cand}_{i}" in existing_ids:
        i += 1
    return f"{cand}_{i}"


def _normalize_root_kind(raw: Any) -> str:
    k = str(raw or "visual").strip().lower()
    return k if k in ("visual", "music", "hybrid") else "visual"


def _make_root_entry(
    path: str,
    root_id: str = "root_1",
    label: str | None = None,
    kind: str = "visual",
) -> dict:
    abs_path = os.path.abspath(os.path.normpath(path))
    lbl = (label or "").strip() or os.path.basename(abs_path) or abs_path
    return {"id": root_id, "label": lbl, "path": abs_path, "kind": _normalize_root_kind(kind)}


def _canonical_item_key(root_id: str, subfolder: str, filename: str) -> str:
    clean_sub = (subfolder or "").replace("\\", "/").strip("/")
    if clean_sub == "(Root)":
        clean_sub = ""
    rel = f"{clean_sub}/{filename}"
    if root_id and root_id != "root_1":
        return f"{root_id}::{rel}"
    return rel


def _load_roots_config(default_dir: str | None) -> dict:
    """Loads unified root config (`visual`/`music`/`hybrid`); migrates legacy audio_roots_config.json."""
    roots: list[dict] = []
    active_id = ""
    seen_paths: dict[str, int] = {}
    migrated_dirty = False

    if os.path.isfile(ROOTS_CONFIG_PATH):
        try:
            with open(ROOTS_CONFIG_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                raw_roots = data.get("roots", [])
                if isinstance(raw_roots, list):
                    for i, entry in enumerate(raw_roots):
                        if not isinstance(entry, dict):
                            continue
                        p = str(entry.get("path", "")).strip()
                        if not p:
                            continue
                        abs_p = os.path.abspath(os.path.normpath(p))
                        norm_k = os.path.normcase(abs_p)
                        if norm_k in seen_paths:
                            continue
                        seen_paths[norm_k] = len(roots)
                        rid = str(entry.get("id") or _make_root_id(abs_p, is_first=(i == 0), existing_roots=roots))
                        lbl = str(entry.get("label") or os.path.basename(abs_p) or abs_p)
                        kind = _normalize_root_kind(entry.get("kind", "visual"))
                        roots.append({"id": rid, "label": lbl, "path": abs_p, "kind": kind})
                active_id = str(data.get("activeRootId") or (roots[0]["id"] if roots else ""))
        except Exception:
            roots = []
            seen_paths = {}

    if not roots and default_dir:
        candidate = os.path.abspath(os.path.normpath(default_dir))
        if os.path.isdir(candidate):
            seen_paths[os.path.normcase(candidate)] = 0
            roots = [_make_root_entry(candidate, "root_1", kind="visual")]
            active_id = "root_1"
            migrated_dirty = True

    # Seamless one-time merge of legacy `userdata/audio_roots_config.json` into unified roots
    if os.path.isfile(AUDIO_ROOTS_CONFIG_PATH):
        try:
            with open(AUDIO_ROOTS_CONFIG_PATH, "r", encoding="utf-8") as f:
                legacy_audio = json.load(f)
            raw_audio_roots = legacy_audio.get("roots") if isinstance(legacy_audio, dict) else []
            if isinstance(raw_audio_roots, list):
                for entry in raw_audio_roots:
                    if not isinstance(entry, dict):
                        continue
                    p = str(entry.get("path", "")).strip()
                    if not p:
                        continue
                    abs_p = os.path.abspath(os.path.normpath(p))
                    norm_k = os.path.normcase(abs_p)
                    if norm_k in seen_paths:
                        idx_pos = seen_paths[norm_k]
                        if roots[idx_pos].get("kind") == "visual":
                            roots[idx_pos]["kind"] = "hybrid"
                            migrated_dirty = True
                        continue
                    rid = _make_root_id(abs_p, is_first=(len(roots) == 0), existing_roots=roots)
                    lbl = str(entry.get("label") or os.path.basename(abs_p) or abs_p)
                    seen_paths[norm_k] = len(roots)
                    roots.append({"id": rid, "label": lbl, "path": abs_p, "kind": "music"})
                    migrated_dirty = True
            migrated_path = f"{AUDIO_ROOTS_CONFIG_PATH}.migrated"
            try:
                os.replace(AUDIO_ROOTS_CONFIG_PATH, migrated_path)
            except OSError:
                pass
        except Exception:
            pass

    if roots and not any(r["id"] == active_id for r in roots):
        active_id = roots[0]["id"]

    cfg = {"roots": roots, "activeRootId": active_id}
    if migrated_dirty and roots:
        _save_roots_config(cfg)
    return cfg


def _save_roots_config(cfg: dict) -> None:
    with _ROOTS_LOCK:
        tmp_path = f"{ROOTS_CONFIG_PATH}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(cfg, f, indent=2)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp_path, ROOTS_CONFIG_PATH)
        except Exception:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except Exception:
                    pass
            raise


def _build_audio_indexers(roots: list[dict]) -> dict[str, AudioIndexer]:
    indexers: dict[str, AudioIndexer] = {}
    for entry in roots:
        kind = _normalize_root_kind(entry.get("kind", "visual"))
        if kind not in ("music", "hybrid"):
            continue
        p = entry.get("path")
        if p and os.path.isdir(p):
            indexers[entry["id"]] = AudioIndexer(output_dir=p)
    return indexers


def _open_modern_folder_dialog_sync(initial_dir: str | None = None, title: str = "Select Folder for HammelArt Atelier") -> dict:
    """
    Opens the modern Windows 10/11 Explorer Folder Picker (`IFileOpenDialog` + `FOS_PICKFOLDERS`)
    directly in-process via COM in an STA thread — ZERO PowerShell / console window.
    """
    class _GUID(ctypes.Structure):
        _fields_ = [
            ("Data1", wintypes.DWORD),
            ("Data2", wintypes.WORD),
            ("Data3", wintypes.WORD),
            ("Data4", ctypes.c_ubyte * 8),
        ]

    ole32 = ctypes.WinDLL("ole32")
    shell32 = ctypes.WinDLL("shell32")
    user32 = ctypes.WinDLL("user32")

    ole32.CLSIDFromString.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(_GUID)]
    ole32.CLSIDFromString.restype = ctypes.c_long
    ole32.CoInitializeEx.argtypes = [ctypes.c_void_p, wintypes.DWORD]
    ole32.CoInitializeEx.restype = ctypes.c_long
    ole32.CoCreateInstance.argtypes = [
        ctypes.POINTER(_GUID),
        ctypes.c_void_p,
        wintypes.DWORD,
        ctypes.POINTER(_GUID),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    ole32.CoCreateInstance.restype = ctypes.c_long
    ole32.CoTaskMemFree.argtypes = [ctypes.c_void_p]
    shell32.SHCreateItemFromParsingName.argtypes = [
        wintypes.LPCWSTR,
        ctypes.c_void_p,
        ctypes.POINTER(_GUID),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    shell32.SHCreateItemFromParsingName.restype = ctypes.c_long

    CLSID_FileOpenDialog = _GUID()
    IID_IFileOpenDialog = _GUID()
    IID_IShellItem = _GUID()
    ole32.CLSIDFromString("{DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7}", ctypes.byref(CLSID_FileOpenDialog))
    ole32.CLSIDFromString("{D57C7288-D4AD-4768-BE02-9D969532D960}", ctypes.byref(IID_IFileOpenDialog))
    ole32.CLSIDFromString("{43826D1E-E718-42EE-BC55-A1E261C37BFE}", ctypes.byref(IID_IShellItem))

    hr_init = ole32.CoInitializeEx(None, 0x2)  # COINIT_APARTMENTTHREADED
    did_init = hr_init in (0, 1)  # S_OK or S_FALSE
    p_dlg = ctypes.c_void_p()
    p_init_si = ctypes.c_void_p()
    p_res_si = ctypes.c_void_p()

    def _release(ptr):
        if ptr and ptr.value:
            vtbl = ctypes.cast(ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
            ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])(ptr)

    try:
        hr = ole32.CoCreateInstance(
            ctypes.byref(CLSID_FileOpenDialog),
            None,
            1,  # CLSCTX_INPROC_SERVER
            ctypes.byref(IID_IFileOpenDialog),
            ctypes.byref(p_dlg),
        )
        if hr != 0 or not p_dlg.value:
            return {"ok": False, "cancelled": False, "error": f"CoCreateInstance failed (0x{hr & 0xFFFFFFFF:08X})"}

        vtbl = ctypes.cast(ctypes.cast(p_dlg, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        Show = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.HWND)(vtbl[3])
        SetOptions = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.DWORD)(vtbl[9])
        GetOptions = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(wintypes.DWORD))(vtbl[10])
        SetFolder = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)(vtbl[12])
        SetTitle = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.LPCWSTR)(vtbl[17])
        GetResult = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p))(vtbl[20])

        opts = wintypes.DWORD(0)
        GetOptions(p_dlg, ctypes.byref(opts))
        FOS_PICKFOLDERS = 0x00000020
        FOS_FORCEFILESYSTEM = 0x00000040
        SetOptions(p_dlg, opts.value | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)
        SetTitle(p_dlg, title)

        if initial_dir and os.path.isdir(initial_dir):
            hr_si = shell32.SHCreateItemFromParsingName(
                os.path.abspath(initial_dir), None, ctypes.byref(IID_IShellItem), ctypes.byref(p_init_si)
            )
            if hr_si == 0 and p_init_si.value:
                SetFolder(p_dlg, p_init_si)

        hwnd_owner = user32.GetForegroundWindow()
        hr_show = Show(p_dlg, hwnd_owner)
        if hr_show in (-2147023673, 0x800704C7):  # HRESULT_FROM_WIN32(ERROR_CANCELLED)
            return {"ok": True, "cancelled": True, "path": ""}
        if hr_show != 0:
            return {"ok": False, "cancelled": False, "error": f"Folder dialog failed (0x{hr_show & 0xFFFFFFFF:08X})"}

        hr_res = GetResult(p_dlg, ctypes.byref(p_res_si))
        if hr_res != 0 or not p_res_si.value:
            return {"ok": True, "cancelled": True, "path": ""}

        si_vtbl = ctypes.cast(ctypes.cast(p_res_si, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
        GetDisplayName = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(ctypes.c_void_p))(si_vtbl[5])
        p_path_str = ctypes.c_void_p()
        SIGDN_FILESYSPATH = 0x80058000
        hr_dn = GetDisplayName(p_res_si, SIGDN_FILESYSPATH, ctypes.byref(p_path_str))
        if hr_dn == 0 and p_path_str.value:
            chosen = ctypes.wstring_at(p_path_str.value)
            ole32.CoTaskMemFree(p_path_str)
            if chosen and os.path.isdir(chosen):
                return {"ok": True, "cancelled": False, "path": os.path.abspath(chosen)}
        return {"ok": True, "cancelled": True, "path": ""}
    except Exception as exc:
        return {"ok": False, "cancelled": False, "error": str(exc)}
    finally:
        _release(p_res_si)
        _release(p_init_si)
        _release(p_dlg)
        if did_init:
            ole32.CoUninitialize()


def browse_windows_folder(initial_dir: str | None = None) -> dict:
    """Opens a silent modern Windows 11 Explorer Folder Picker inside an STA worker thread."""
    if sys.platform != "win32":
        return {"ok": False, "cancelled": False, "error": "Folder dialog only supported on Windows"}

    result_box: dict = {"result": None}

    def _run_sta():
        result_box["result"] = _open_modern_folder_dialog_sync(initial_dir)

    th = threading.Thread(target=_run_sta, daemon=True)
    th.start()
    th.join(timeout=180)
    if result_box["result"] is None:
        return {"ok": False, "cancelled": True, "error": "Folder dialog timed out"}
    return result_box["result"]


_RESERVED_WIN_NAMES = frozenset(
    {"CON", "PRN", "AUX", "NUL"}
    | {f"COM{i}" for i in range(1, 10)}
    | {f"LPT{i}" for i in range(1, 10)}
)


def _is_reserved_win_name(name: str) -> bool:
    stem = os.path.splitext(name.strip())[0].upper()
    return stem in _RESERVED_WIN_NAMES


@web.middleware
async def _localhost_security_middleware(request: web.Request, handler):
    sockname = request.transport.get_extra_info("sockname") if request.transport else None
    bound_port = sockname[1] if isinstance(sockname, tuple) and len(sockname) >= 2 else None
    host_hdr = (request.headers.get("Host") or "").strip().lower()
    if not host_hdr:
        return web.json_response({"ok": False, "error": "Missing Host header"}, status=403)
    if bound_port is not None:
        allowed_hosts = {f"127.0.0.1:{bound_port}", f"localhost:{bound_port}"}
        if host_hdr not in allowed_hosts:
            return web.json_response({"ok": False, "error": "Forbidden Host"}, status=403)
    else:
        parsed_host = host_hdr.split(":", 1)[0]
        if parsed_host not in ("127.0.0.1", "localhost"):
            return web.json_response({"ok": False, "error": "Forbidden Host"}, status=403)

    if request.path.startswith("/api/"):
        sec_fetch = (request.headers.get("Sec-Fetch-Site") or "").strip().lower()
        if sec_fetch and sec_fetch not in ("same-origin", "none"):
            return web.json_response({"ok": False, "error": "Forbidden cross-site request"}, status=403)

    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = (request.headers.get("Origin") or "").strip()
        if origin:
            try:
                parsed = urlparse(origin)
                origin_ok = (
                    parsed.scheme == "http"
                    and (parsed.hostname or "").lower() in ("127.0.0.1", "localhost")
                    and (bound_port is None or parsed.port == bound_port)
                )
            except Exception:
                origin_ok = False
            if not origin_ok:
                return web.json_response({"ok": False, "error": "Forbidden Origin"}, status=403)

    return await handler(request)


def create_app(
    output_dir: str | None = None,
    on_theme_change=None,
    on_fullscreen_toggle=None,
    on_restart=None,
    on_viewport_resize=None,
    on_ui_zoom=None,
    on_suno_auth=None,
) -> web.Application:
    app = web.Application(
        middlewares=[_localhost_security_middleware],
        client_max_size=512 * 1024 * 1024,
    )
    cfg = _load_roots_config(output_dir)

    def _build_indexers(roots: list[dict]) -> dict[str, GalleryIndexer]:
        out: dict[str, GalleryIndexer] = {}
        for r in roots:
            kind = _normalize_root_kind(r.get("kind", "visual"))
            if kind not in ("visual", "hybrid"):
                continue
            rid = r.get("id", "")
            path = r.get("path", "")
            if rid and path and os.path.isdir(path):
                out[rid] = GalleryIndexer(output_dir=path, sandbox_readonly=True)
        return out

    state: dict = {
        "roots": cfg["roots"],
        "active_root_id": cfg["activeRootId"],
        "indexers": _build_indexers(cfg["roots"]),
        "audio_indexers": _build_audio_indexers(cfg["roots"]),
        "warmup_task": None,
        "audio_waveform_task": None,
        "audio_waveform_priority": deque(),
        "audio_waveform_status": {"active": False, "done": 0, "total": 0},
        "watcher_task": None,
        "watcher_baseline": None,
        "library_rev": 0,
        "event_queues": set(),
        "dup_cache_lock": threading.Lock(),
        "dup_edge_cache": {},
        "dup_hash_cache": {},
        "scan_status": {
            "active": False,
            "rootLabel": "",
            "scanned": 0,
            "total": 0,
            "phase": "idle",
        },
    }

    def _active_audio_entries() -> list[tuple[dict, AudioIndexer]]:
        entries: list[tuple[dict, AudioIndexer]] = []
        for r in state["roots"]:
            kind = _normalize_root_kind(r.get("kind", "visual"))
            if kind not in ("music", "hybrid"):
                continue
            idx = state["audio_indexers"].get(r["id"])
            if idx is not None:
                entries.append((r, idx))
        return entries

    def _resolve_audio_indexer(root_id: str | None = None) -> tuple[str, AudioIndexer | None]:
        rid = (root_id or "").strip()
        if rid:
            idx = state["audio_indexers"].get(rid)
            return (rid, idx) if idx is not None else ("", None)
        for entry, idx in _active_audio_entries():
            return entry["id"], idx
        return "", None

    def _format_audio_record(rid: str, it: dict) -> dict:
        root_entry = next((r for r in state["roots"] if r.get("id") == rid), {})
        rlabel = root_entry.get("label") or rid
        rkind = _normalize_root_kind(root_entry.get("kind", "music"))
        rec = dict(it)
        rec["root_id"] = rid
        rec["root_label"] = rlabel
        rec["root_kind"] = rkind
        sub = rec.get("subfolder") or ""
        rec["id"] = _canonical_item_key(rid, sub, rec["filename"])
        rec["scoped_subfolder"] = f"{rid}::{sub or '(Root)'}"
        return rec

    async def _resolve_media_workflow_meta(root_id: str, subfolder: str, filename: str, media_type: str = "") -> Optional[dict]:
        is_audio = (
            media_type == "audio"
            or os.path.splitext(filename)[1].lower() in SUPPORTED_AUDIO_EXTS
        )
        if is_audio:
            _, aidx = _resolve_audio_indexer(root_id)
            if aidx is None:
                return None
            return await asyncio.to_thread(aidx.get_audio_workflow_sync, subfolder, filename)
        _, idx = _resolve_indexer(root_id)
        if idx is None:
            return None
        return await idx.get_full_metadata(subfolder, filename)

    def _broadcast_sse(ev_name: str, payload_obj: dict) -> None:
        payload = json.dumps(payload_obj)
        dead: list[asyncio.Queue] = []
        for q in list(state["event_queues"]):
            try:
                if q.full():
                    try:
                        q.get_nowait()
                    except Exception:
                        pass
                q.put_nowait((ev_name, payload))
            except Exception:
                dead.append(q)
        for q in dead:
            state["event_queues"].discard(q)

    def _broadcast_library_change(added_count: int = 0, removed_count: int = 0) -> None:
        state["library_rev"] += 1
        _broadcast_sse(
            "library-changed",
            {
                "rev": state["library_rev"],
                "added": int(added_count),
                "removed": int(removed_count),
            },
        )

    def _snapshot_mounted_roots() -> tuple[dict[tuple[str, str], tuple[int, int]], set[tuple[str, str]]]:
        """Fast os.scandir snapshot of mounted visual & audio roots for debounced change detection."""
        files: dict[tuple[str, str], tuple[int, int]] = {}
        dirs: set[tuple[str, str]] = set()
        for r in list(state["roots"]):
            rid = r.get("id", "")
            root_path = r.get("path", "")
            kind = _normalize_root_kind(r.get("kind", "visual"))
            allowed_exts = set()
            if kind in ("visual", "hybrid"):
                allowed_exts.update(SUPPORTED_EXTS)
            if kind in ("music", "hybrid"):
                allowed_exts.update(SUPPORTED_AUDIO_EXTS)
            if not rid or not root_path or not allowed_exts or not os.path.isdir(root_path):
                continue
            stack = [(root_path, "")]
            while stack:
                cur_dir, rel = stack.pop()
                try:
                    with os.scandir(cur_dir) as it:
                        for entry in it:
                            name = entry.name
                            if not name or name.startswith(".") or ".hm_tmp_" in name:
                                continue
                            if name.endswith((".tmp", ".part", ".crdownload")):
                                continue
                            rel_item = f"{rel}/{name}" if rel else name
                            if entry.is_dir(follow_symlinks=False):
                                dirs.add((rid, rel_item))
                                stack.append((entry.path, rel_item))
                            elif entry.is_file(follow_symlinks=False):
                                _, ext = os.path.splitext(name)
                                if ext.lower() not in allowed_exts:
                                    continue
                                st = entry.stat(follow_symlinks=False)
                                files[(rid, rel_item)] = (int(st.st_mtime_ns), int(st.st_size))
                except OSError:
                    continue
        return files, dirs

    def _check_changed_files_readable(changed_items: list[tuple[str, str]]) -> bool:
        """Verify newly created/modified media files are no longer exclusively write-locked."""
        for rid, rel_item in changed_items[:12]:
            idx = state["indexers"].get(rid) or state["audio_indexers"].get(rid)
            if not idx:
                continue
            full_path = os.path.join(idx.output_dir, rel_item.replace("/", os.sep))
            if not os.path.isfile(full_path):
                continue
            try:
                with open(full_path, "rb") as f:
                    f.read(1)
            except OSError:
                return False
        return True

    def _schedule_audio_waveform_warmup(force: bool = True) -> None:
        old_task = state.get("audio_waveform_task")
        if not force and old_task is not None and not old_task.done():
            return
        if old_task is not None and not old_task.done():
            old_task.cancel()

        pending_pairs: list[tuple[str, AudioIndexer, str]] = []
        total_tracks = 0
        for r, aidx in _active_audio_entries():
            rid = r["id"]
            with aidx._state_lock:
                total_tracks += len(aidx._index)
            for rel_key in aidx.pending_waveform_keys():
                pending_pairs.append((rid, aidx, rel_key))

        if not pending_pairs:
            state["audio_waveform_status"] = {
                "active": False,
                "done": total_tracks,
                "total": total_tracks,
            }
            state["audio_waveform_task"] = None
            return

        done_so_far = max(0, total_tracks - len(pending_pairs))
        state["audio_waveform_status"] = {
            "active": True,
            "done": done_so_far,
            "total": total_tracks,
        }
        _broadcast_sse("audio-waveform-progress", {**state["audio_waveform_status"], "updated": []})

        pending_map: dict[tuple[str, str], AudioIndexer] = {
            (rid, rel_key): aidx for rid, aidx, rel_key in pending_pairs
        }
        queue_order = deque((rid, rel_key) for rid, _aidx, rel_key in pending_pairs)

        async def _waveform_runner() -> None:
            nonlocal done_so_far
            batch_updates: list[dict] = []
            try:
                await asyncio.sleep(0.35)
                while pending_map:
                    next_pair = None
                    while state["audio_waveform_priority"]:
                        cand = state["audio_waveform_priority"].popleft()
                        if cand in pending_map:
                            next_pair = cand
                            break
                    if next_pair is None:
                        while queue_order:
                            cand = queue_order.popleft()
                            if cand in pending_map:
                                next_pair = cand
                                break
                    if next_pair is None:
                        break

                    rid, rel_key = next_pair
                    aidx = pending_map.pop(next_pair, None)
                    if aidx is None or aidx not in state["audio_indexers"].values():
                        continue

                    try:
                        rec = await asyncio.to_thread(
                            aidx.compute_waveform_for_key_sync, rel_key, False
                        )
                    except Exception:
                        rec = None

                    done_so_far += 1
                    if rec:
                        sub = rec.get("subfolder") or ""
                        canon_id = _canonical_item_key(rid, sub, rec["filename"])
                        batch_updates.append(
                            {"id": canon_id, "waveform_peaks": rec.get("waveform_peaks") or []}
                        )

                    if len(batch_updates) >= 12 or not pending_map:
                        for _, active_aidx in _active_audio_entries():
                            try:
                                await asyncio.to_thread(active_aidx.persist_index_sync)
                            except Exception:
                                pass
                        state["audio_waveform_status"] = {
                            "active": len(pending_map) > 0,
                            "done": min(total_tracks, done_so_far),
                            "total": total_tracks,
                        }
                        _broadcast_sse(
                            "audio-waveform-progress",
                            {**state["audio_waveform_status"], "updated": batch_updates},
                        )
                        batch_updates = []
                    await asyncio.sleep(0.01)
            except asyncio.CancelledError:
                for _, active_aidx in _active_audio_entries():
                    try:
                        active_aidx.persist_index_sync()
                    except Exception:
                        pass
                return
            finally:
                if state["audio_waveform_status"].get("active") and not pending_map:
                    state["audio_waveform_status"] = {
                        "active": False,
                        "done": total_tracks,
                        "total": total_tracks,
                    }

        state["audio_waveform_task"] = asyncio.create_task(_waveform_runner())

    async def _sync_watcher_baseline() -> None:
        if state["event_queues"]:
            state["watcher_baseline"] = await asyncio.to_thread(_snapshot_mounted_roots)
        else:
            state["watcher_baseline"] = None

    async def _folder_watcher_loop() -> None:
        try:
            while True:
                await asyncio.sleep(2.0)
                if (
                    not state["event_queues"]
                    or (not state["indexers"] and not state["audio_indexers"])
                    or state["scan_status"].get("active")
                ):
                    if not state["event_queues"]:
                        state["watcher_baseline"] = None
                    continue
                try:
                    if state["watcher_baseline"] is None:
                        state["watcher_baseline"] = await asyncio.to_thread(_snapshot_mounted_roots)
                        continue
                    last_committed = state["watcher_baseline"]
                    curr = await asyncio.to_thread(_snapshot_mounted_roots)
                    if curr == last_committed:
                        continue

                    # Debounce & wait for active external writes (e.g. PNG/MP4 flushes) to settle
                    settled = False
                    prev_probe = curr
                    for _attempt in range(6):
                        await asyncio.sleep(0.55)
                        if state["scan_status"].get("active"):
                            break
                        next_probe = await asyncio.to_thread(_snapshot_mounted_roots)
                        if next_probe == prev_probe:
                            prev_files, _ = last_committed
                            cur_files, _ = next_probe
                            changed_keys = [
                                k for k, meta in cur_files.items() if prev_files.get(k) != meta
                            ]
                            if not changed_keys or await asyncio.to_thread(
                                _check_changed_files_readable, changed_keys
                            ):
                                curr = next_probe
                                settled = True
                                break
                        prev_probe = next_probe
                    if not settled:
                        curr = prev_probe

                    last_committed = state["watcher_baseline"] or last_committed
                    if curr == last_committed:
                        continue
                    prev_files, _ = last_committed
                    cur_files, _ = curr
                    added_cnt = sum(1 for k in cur_files if k not in prev_files)
                    removed_cnt = sum(1 for k in prev_files if k not in cur_files)
                    state["watcher_baseline"] = curr
                    _broadcast_library_change(added_cnt, removed_cnt)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    continue
        except asyncio.CancelledError:
            return

    def _schedule_warmup(idx_scans: list[tuple[GalleryIndexer, list[dict]]]) -> None:
        old_task = state.get("warmup_task")
        if old_task is not None and not old_task.done():
            old_task.cancel()

        candidates: list[tuple[float, GalleryIndexer, str, str]] = []
        for idx, images in idx_scans:
            if idx is None or not images:
                continue
            for it in images:
                fn = it.get("filename", "")
                if not fn:
                    continue
                sub = it.get("subfolder") or ""
                mtime = float(it.get("mtime", 0) or 0)
                candidates.append((mtime, idx, sub, fn))

        if not candidates:
            state["warmup_task"] = None
            return

        candidates.sort(key=lambda row: row[0], reverse=True)

        async def _warmup_runner() -> None:
            try:
                await asyncio.sleep(1.2)
                thumb_name_cache: dict[int, set[str]] = {}

                def _snapshot_thumbs(dirs: list[tuple[int, str]]) -> dict[int, set[str]]:
                    out: dict[int, set[str]] = {}
                    for key_id, tdir in dirs:
                        try:
                            out[key_id] = set(os.listdir(tdir)) if tdir and os.path.isdir(tdir) else set()
                        except OSError:
                            out[key_id] = set()
                    return out

                unique_idxs = list({id(idx): idx for _, idx, _, _ in candidates}.values())
                if unique_idxs:
                    thumb_name_cache = await asyncio.to_thread(
                        _snapshot_thumbs, [(id(i), i.thumb_dir) for i in unique_idxs]
                    )

                skipped = 0
                for mtime, idx, sub, fn in candidates:
                    if idx not in state["indexers"].values():
                        continue
                    cached_names = thumb_name_cache.get(id(idx))
                    if cached_names is not None:
                        thumb_name = os.path.basename(idx._thumb_cache_path(sub, fn, int(mtime), max_edge=360))
                        if thumb_name in cached_names:
                            skipped += 1
                            if skipped % 200 == 0:
                                await asyncio.sleep(0)
                            continue
                    elif idx.has_cached_thumbnail(sub, fn, mtime, max_edge=360):
                        continue
                    while any(
                        active_idx._live_thumb_inflight > 0
                        or (time.monotonic() - active_idx._last_live_thumb_ts) < 0.85
                        for active_idx in list(state["indexers"].values())
                    ):
                        await asyncio.sleep(0.25)
                    if idx not in state["indexers"].values():
                        continue
                    try:
                        await idx.get_or_create_thumbnail(sub, fn, max_edge=360, live=False)
                    except Exception:
                        pass
                    await asyncio.sleep(0.015)
            except asyncio.CancelledError:
                return

        state["warmup_task"] = asyncio.create_task(_warmup_runner())

    def _begin_scan_status(label: str) -> None:
        with _SCAN_STATUS_LOCK:
            state["active_scans"] = int(state.get("active_scans", 0)) + 1
            state["scan_status"] = {
                "active": True,
                "rootLabel": label,
                "scanned": 0,
                "total": 0,
                "phase": "discovering",
            }

    def _update_scan_status(label: str, scanned: int, total: int) -> None:
        with _SCAN_STATUS_LOCK:
            if int(state.get("active_scans", 0)) <= 0:
                return
            state["scan_status"] = {
                "active": True,
                "rootLabel": label,
                "scanned": int(scanned),
                "total": int(total),
                "phase": "indexing" if total > 0 else "discovering",
            }

    def _end_scan_status() -> None:
        with _SCAN_STATUS_LOCK:
            rem = max(0, int(state.get("active_scans", 0)) - 1)
            state["active_scans"] = rem
            if rem > 0:
                return
            state["scan_status"] = {
                "active": False,
                "rootLabel": "",
                "scanned": 0,
                "total": 0,
                "phase": "idle",
            }

    def _root_kind(root_id: str | None = None) -> str:
        rid = (root_id or "").strip()
        hit = next((r for r in state["roots"] if r.get("id") == rid), None)
        return _normalize_root_kind(hit.get("kind", "visual")) if hit else "visual"

    def _resolve_indexer(root_id: str | None = None) -> tuple[str, GalleryIndexer | None]:
        rid = (root_id or "").strip()
        if rid:
            idx = state["indexers"].get(rid)
            return (rid, idx) if idx is not None else ("", None)
        active_id = state["active_root_id"]
        if active_id and active_id in state["indexers"]:
            return active_id, state["indexers"][active_id]
        if state["roots"]:
            first_id = state["roots"][0]["id"]
            if first_id in state["indexers"]:
                return first_id, state["indexers"][first_id]
        for k, v in state["indexers"].items():
            return k, v
        return "", None

    def _resolve_any_indexer(root_id: str | None = None) -> tuple[str, Any]:
        rid = (root_id or "").strip()
        if rid:
            if rid in state["indexers"]:
                return rid, state["indexers"][rid]
            if rid in state["audio_indexers"]:
                return rid, state["audio_indexers"][rid]
            return "", None
        vr_id, vidx = _resolve_indexer("")
        if vidx is not None:
            return vr_id, vidx
        return _resolve_audio_indexer("")

    def _resolve_file_indexer(root_id: str | None, filename: str) -> tuple[str, Any, str]:
        """Resolves root indexer matching filename media family ('visual' or 'audio')."""
        rid = (root_id or "").strip()
        _, ext = os.path.splitext(str(filename or ""))
        ext_low = ext.lower()
        if ext_low in SUPPORTED_AUDIO_EXTS:
            ar_id, aidx = _resolve_audio_indexer(rid)
            return ar_id, aidx, "audio"
        if ext_low in SUPPORTED_EXTS:
            vr_id, vidx = _resolve_indexer(rid)
            return vr_id, vidx, "visual"
        return "", None, ""

    def _active_root_path() -> str:
        _, idx = _resolve_indexer(None)
        if idx:
            return idx.output_dir
        rid = state["active_root_id"]
        hit = next((r for r in state["roots"] if r.get("id") == rid), None)
        return hit["path"] if hit else (state["roots"][0]["path"] if state["roots"] else "")

    def _persist_state() -> None:
        _save_roots_config({"roots": [dict(r) for r in state["roots"]], "activeRootId": state["active_root_id"]})

    def _load_session_snapshot_unlocked(strict: bool = False) -> dict[str, str]:
        if os.path.isfile(SESSION_STATE_PATH):
            try:
                with open(SESSION_STATE_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
                raw = data.get("storage") if isinstance(data, dict) and isinstance(data.get("storage"), dict) else data
                if isinstance(raw, dict):
                    return {str(k): str(v) for k, v in raw.items() if isinstance(k, str) and isinstance(v, str)}
                raise ValueError("Invalid ui_session.json structure")
            except Exception as exc:
                if strict:
                    raise RuntimeError(f"Could not read ui_session.json: {exc}") from exc
        return {}

    def _load_session_state_sync() -> dict[str, str]:
        with _SESSION_LOCK:
            return _load_session_snapshot_unlocked()

    def _save_session_state_sync(storage: dict, replace: bool = False) -> dict:
        with _SESSION_LOCK:
            merged: dict[str, str] = {} if replace else _load_session_snapshot_unlocked(strict=True)
            for k, v in (storage or {}).items():
                if not isinstance(k, str):
                    continue
                if v is None:
                    merged.pop(k, None)
                else:
                    merged[k] = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
            tmp_path = f"{SESSION_STATE_PATH}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
            try:
                with open(tmp_path, "w", encoding="utf-8") as f:
                    json.dump({"version": 1, "storage": merged}, f, indent=2, ensure_ascii=False)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp_path, SESSION_STATE_PATH)
            except Exception:
                if os.path.exists(tmp_path):
                    try:
                        os.remove(tmp_path)
                    except Exception:
                        pass
                raise
            return merged

    routes = web.RouteTableDef()

    @routes.get("/api/session-state")
    async def api_get_session_state(request: web.Request) -> web.Response:
        storage = await asyncio.to_thread(_load_session_state_sync)
        return web.json_response({"ok": True, "storage": storage})

    @routes.post("/api/session-state")
    async def api_save_session_state(request: web.Request) -> web.Response:
        try:
            raw_text = await request.text()
            body = json.loads(raw_text) if raw_text else {}
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        storage = body.get("storage") if isinstance(body.get("storage"), dict) else body
        replace = bool(body.get("replace", False))
        saved = await asyncio.to_thread(_save_session_state_sync, storage, replace)
        if on_theme_change is not None and any(
            k in storage for k in ("argon_cb_accent_id_v1", "argon_cb_stage_mode_v1")
        ):
            stage_arg = saved.get("argon_cb_stage_mode_v1", "dark")
            accent_arg = saved.get("argon_cb_accent_id_v1", "cyber_violet")

            async def _run_theme_bg() -> None:
                try:
                    await asyncio.to_thread(on_theme_change, stage_arg, accent_arg)
                except Exception:
                    pass

            asyncio.create_task(_run_theme_bg())
        return web.json_response({"ok": True, "count": len(saved)})

    @routes.get("/api/roots")
    async def api_get_roots(request: web.Request) -> web.Response:
        return web.json_response(
            {
                "ok": True,
                "roots": state["roots"],
                "activeRootId": state["active_root_id"],
                "activeRootPath": _active_root_path(),
                "needsSetup": len(state["roots"]) == 0 or len(state["indexers"]) == 0,
            }
        )

    @routes.get("/api/roots/scan-status")
    async def api_scan_status(request: web.Request) -> web.Response:
        return web.json_response({"ok": True, **state["scan_status"]})

    @routes.post("/api/roots/browse")
    async def api_browse_root(request: web.Request) -> web.Response:
        initial = _active_root_path() or (output_dir or "")
        try:
            body = await request.json()
            if isinstance(body, dict) and body.get("initialDir"):
                initial = str(body.get("initialDir"))
        except Exception:
            pass
        result = await asyncio.to_thread(browse_windows_folder, initial)
        return web.json_response(result)

    @routes.post("/api/roots/set-first")
    async def api_set_first_root(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        raw_path = str(body.get("path", "")).strip().strip('"')
        kind = _normalize_root_kind(body.get("kind", "visual"))
        if not raw_path:
            return web.json_response({"ok": False, "error": "Please enter or browse to a folder path."}, status=400)
        abs_path = os.path.abspath(os.path.normpath(raw_path))
        if not await asyncio.to_thread(os.path.isdir, abs_path):
            return web.json_response({"ok": False, "error": f"Folder does not exist: {abs_path}"}, status=400)

        entry = _make_root_entry(abs_path, "root_1", kind=kind)
        existing_others = [
            r
            for r in state["roots"]
            if r.get("id") != "root_1" and os.path.normcase(r.get("path", "")) != os.path.normcase(abs_path)
        ]
        keep_other_ids = {r.get("id") for r in existing_others if r.get("id")}
        removed_ids = {
            r.get("id") for r in state["roots"] if r.get("id") and r.get("id") not in keep_other_ids
        }
        removed_ids.add("root_1")
        new_roots = [entry] + existing_others
        state["roots"] = new_roots
        state["active_root_id"] = "root_1"
        for rem_id in removed_ids:
            old_idx = state["indexers"].pop(rem_id, None)
            if old_idx is not None:
                old_idx.close()
            old_aidx = state["audio_indexers"].pop(rem_id, None)
            if old_aidx is not None:
                old_aidx.close()

        v_idx = None
        a_idx = None
        if kind in ("visual", "hybrid"):
            v_idx = GalleryIndexer(output_dir=abs_path, sandbox_readonly=True)
            state["indexers"]["root_1"] = v_idx
        if kind in ("music", "hybrid"):
            a_idx = AudioIndexer(output_dir=abs_path)
            state["audio_indexers"]["root_1"] = a_idx
        await asyncio.to_thread(_persist_state)

        img_count = 0
        track_count = 0
        folder_count = 0
        _begin_scan_status(entry["label"])
        try:
            if v_idx is not None:
                vscan = await v_idx.scan_and_index(
                    progress_cb=lambda s, t: _update_scan_status(entry["label"], s, t)
                )
                img_count = len(vscan.get("images", []))
                folder_count = len(vscan.get("folders", []))
                _schedule_warmup([(v_idx, vscan.get("images", []))])
            if a_idx is not None:
                ascan = await a_idx.scan_and_index(
                    progress_cb=lambda s, t: _update_scan_status(entry["label"], s, t),
                    defer_waveforms=True,
                )
                track_count = len(ascan.get("tracks", []))
                folder_count = max(folder_count, len(ascan.get("folders", [])))
                _schedule_audio_waveform_warmup()
        finally:
            _end_scan_status()
        await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": True,
                "root": entry,
                "roots": state["roots"],
                "activeRootId": state["active_root_id"],
                "activeRootPath": abs_path,
                "imageCount": img_count,
                "trackCount": track_count,
                "folderCount": folder_count,
            }
        )

    @routes.post("/api/roots/add")
    async def api_add_root(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        raw_path = str(body.get("path", "")).strip().strip('"')
        custom_label = str(body.get("label", "")).strip()
        kind = _normalize_root_kind(body.get("kind", "visual"))
        if not raw_path:
            return web.json_response({"ok": False, "error": "Please choose or enter a valid folder path."}, status=400)
        abs_path = os.path.abspath(os.path.normpath(raw_path))
        if not await asyncio.to_thread(os.path.isdir, abs_path):
            return web.json_response({"ok": False, "error": f"Folder does not exist: {abs_path}"}, status=400)

        norm_target = os.path.normcase(abs_path)
        dup = next((r for r in state["roots"] if os.path.normcase(r.get("path", "")) == norm_target), None)
        if dup:
            old_kind = _normalize_root_kind(dup.get("kind", "visual"))
            if old_kind == "hybrid" or old_kind == kind:
                return web.json_response(
                    {"ok": False, "error": f"Folder is already mounted as '{dup['label']}' ({old_kind})."},
                    status=400,
                )
            # Complementary mount (visual + music -> hybrid): upgrade existing root seamlessly
            dup["kind"] = "hybrid"
            if custom_label:
                dup["label"] = custom_label
            rid = dup["id"]
            img_count = 0
            track_count = 0
            folder_count = 0
            _begin_scan_status(dup["label"])
            try:
                if rid not in state["indexers"]:
                    v_idx = GalleryIndexer(output_dir=abs_path, sandbox_readonly=True)
                    state["indexers"][rid] = v_idx
                    vscan = await v_idx.scan_and_index(
                        progress_cb=lambda s, t: _update_scan_status(dup["label"], s, t)
                    )
                    img_count = len(vscan.get("images", []))
                    folder_count = len(vscan.get("folders", []))
                    _schedule_warmup([(v_idx, vscan.get("images", []))])
                if rid not in state["audio_indexers"]:
                    a_idx = AudioIndexer(output_dir=abs_path)
                    state["audio_indexers"][rid] = a_idx
                    ascan = await a_idx.scan_and_index(
                        progress_cb=lambda s, t: _update_scan_status(dup["label"], s, t),
                        defer_waveforms=True,
                    )
                    track_count = len(ascan.get("tracks", []))
                    folder_count = max(folder_count, len(ascan.get("folders", [])))
                    _schedule_audio_waveform_warmup()
            finally:
                _end_scan_status()
            await asyncio.to_thread(_persist_state)
            await _sync_watcher_baseline()
            return web.json_response(
                {
                    "ok": True,
                    "upgradedToHybrid": True,
                    "root": dup,
                    "roots": state["roots"],
                    "activeRootId": state["active_root_id"],
                    "activeRootPath": _active_root_path(),
                    "imageCount": img_count,
                    "trackCount": track_count,
                    "folderCount": folder_count,
                }
            )

        rid = _make_root_id(abs_path, is_first=(len(state["roots"]) == 0), existing_roots=state["roots"])
        entry = _make_root_entry(abs_path, rid, label=custom_label or None, kind=kind)
        state["roots"].append(entry)
        if not state["active_root_id"]:
            state["active_root_id"] = rid

        v_idx = None
        a_idx = None
        if kind in ("visual", "hybrid"):
            v_idx = GalleryIndexer(output_dir=abs_path, sandbox_readonly=True)
            state["indexers"][rid] = v_idx
        if kind in ("music", "hybrid"):
            a_idx = AudioIndexer(output_dir=abs_path)
            state["audio_indexers"][rid] = a_idx
        await asyncio.to_thread(_persist_state)

        img_count = 0
        track_count = 0
        folder_count = 0
        _begin_scan_status(entry["label"])
        try:
            if v_idx is not None:
                vscan = await v_idx.scan_and_index(
                    progress_cb=lambda s, t: _update_scan_status(entry["label"], s, t)
                )
                img_count = len(vscan.get("images", []))
                folder_count = len(vscan.get("folders", []))
                _schedule_warmup([(v_idx, vscan.get("images", []))])
            if a_idx is not None:
                ascan = await a_idx.scan_and_index(
                    progress_cb=lambda s, t: _update_scan_status(entry["label"], s, t),
                    defer_waveforms=True,
                )
                track_count = len(ascan.get("tracks", []))
                folder_count = max(folder_count, len(ascan.get("folders", [])))
                _schedule_audio_waveform_warmup()
        finally:
            _end_scan_status()
        await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": True,
                "root": entry,
                "roots": state["roots"],
                "activeRootId": state["active_root_id"],
                "activeRootPath": _active_root_path(),
                "imageCount": img_count,
                "trackCount": track_count,
                "folderCount": folder_count,
            }
        )

    @routes.post("/api/roots/set-kind")
    async def api_set_root_kind(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        rid = str(body.get("rootId", "")).strip()
        next_kind = _normalize_root_kind(body.get("kind", "visual"))
        target = next((r for r in state["roots"] if r.get("id") == rid), None)
        if not target:
            return web.json_response({"ok": False, "error": "Root folder not found"}, status=404)

        old_kind = _normalize_root_kind(target.get("kind", "visual"))
        if old_kind == next_kind:
            return web.json_response({"ok": True, "root": target, "roots": state["roots"]})

        target["kind"] = next_kind
        path = target.get("path", "")

        if next_kind in ("visual", "hybrid"):
            if rid not in state["indexers"] and path and os.path.isdir(path):
                v_idx = GalleryIndexer(output_dir=path, sandbox_readonly=True)
                state["indexers"][rid] = v_idx
                await v_idx.scan_and_index()
        else:
            old_v = state["indexers"].pop(rid, None)
            if old_v is not None:
                old_v.close()

        if next_kind in ("music", "hybrid"):
            if rid not in state["audio_indexers"] and path and os.path.isdir(path):
                a_idx = AudioIndexer(output_dir=path)
                state["audio_indexers"][rid] = a_idx
                await a_idx.scan_and_index(defer_waveforms=True)
                _schedule_audio_waveform_warmup()
        else:
            old_a = state["audio_indexers"].pop(rid, None)
            if old_a is not None:
                old_a.close()

        await asyncio.to_thread(_persist_state)
        await _sync_watcher_baseline()
        return web.json_response({"ok": True, "root": target, "roots": state["roots"]})

    @routes.post("/api/roots/remove")
    async def api_remove_root(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        rid = str(body.get("rootId", "")).strip()
        if not rid or not any(r.get("id") == rid for r in state["roots"]):
            return web.json_response({"ok": False, "error": "Root folder not found"}, status=404)

        state["roots"] = [r for r in state["roots"] if r.get("id") != rid]
        old_idx = state["indexers"].pop(rid, None)
        if old_idx is not None:
            old_idx.close()
        old_aidx = state["audio_indexers"].pop(rid, None)
        if old_aidx is not None:
            old_aidx.close()
        if state["active_root_id"] == rid:
            state["active_root_id"] = state["roots"][0]["id"] if state["roots"] else ""
        await asyncio.to_thread(_persist_state)
        await _sync_watcher_baseline()
        _schedule_audio_waveform_warmup()
        return web.json_response(
            {
                "ok": True,
                "removedRootId": rid,
                "roots": state["roots"],
                "activeRootId": state["active_root_id"],
                "activeRootPath": _active_root_path(),
            }
        )

    @routes.post("/api/roots/reorder")
    async def api_reorder_roots(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        root_ids = body.get("rootIds", [])
        if not isinstance(root_ids, list):
            return web.json_response({"ok": False, "error": "rootIds must be a list"}, status=400)
        by_id = {r["id"]: r for r in state["roots"]}
        reordered = [by_id[rid] for rid in root_ids if rid in by_id]
        seen = {r["id"] for r in reordered}
        for r in state["roots"]:
            if r["id"] not in seen:
                reordered.append(r)
        state["roots"] = reordered
        await asyncio.to_thread(_persist_state)
        return web.json_response({"ok": True, "roots": state["roots"]})

    @routes.get("/api/images")
    async def api_images(request: web.Request) -> web.Response:
        if not state["roots"]:
            return web.json_response(
                {
                    "images": [],
                    "folders": [],
                    "folders_by_root": {},
                    "scoped_folders": [],
                    "roots": state["roots"],
                    "active_root_id": state["active_root_id"],
                    "active_root_path": _active_root_path(),
                    "needs_setup": True,
                }
            )

        active_entries = [
            (r, state["indexers"].get(r["id"]))
            for r in state["roots"]
            if state["indexers"].get(r["id"]) is not None
        ]
        if not active_entries:
            return web.json_response(
                {
                    "images": [],
                    "folders": [],
                    "folders_by_root": {},
                    "scoped_folders": [],
                    "roots": state["roots"],
                    "active_root_id": state["active_root_id"],
                    "active_root_path": _active_root_path(),
                    "needs_setup": False,
                }
            )
        _begin_scan_status(active_entries[0][0]["label"] if len(active_entries) == 1 else f"{len(active_entries)} root libraries")
        try:
            root_totals = {r["id"]: (0, 0) for r, _ in active_entries}

            def _make_cb(rid: str, rlabel: str):
                def _cb(s: int, t: int):
                    root_totals[rid] = (s, t)
                    tot_s = sum(v[0] for v in root_totals.values())
                    tot_t = sum(v[1] for v in root_totals.values())
                    _update_scan_status(rlabel, tot_s, tot_t)
                return _cb

            scans = await asyncio.gather(
                *(idx.scan_and_index(progress_cb=_make_cb(r["id"], r["label"])) for r, idx in active_entries)
            )
        finally:
            _end_scan_status()

        all_images: list[dict] = []
        folders_by_root: dict[str, list[str]] = {}
        scoped_folders: list[str] = []
        primary_folders: list[str] = []

        for i, ((root_entry, _idx), scan) in enumerate(zip(active_entries, scans)):
            rid = root_entry["id"]
            rlabel = root_entry["label"]
            rf = list(scan.get("folders", []))
            folders_by_root[rid] = rf
            if i == 0:
                primary_folders = rf
            for sub in rf:
                scoped_folders.append(f"{rid}::{sub}")
            for it in scan.get("images", []):
                rec = dict(it)
                rec["root_id"] = rid
                rec["root_label"] = rlabel
                sub = rec.get("subfolder") or ""
                rec["id"] = _canonical_item_key(rid, sub, rec["filename"])
                rec["scoped_subfolder"] = f"{rid}::{sub or '(Root)'}"
                all_images.append(rec)

        all_images.sort(key=lambda x: x.get("mtime", 0), reverse=True)
        await _sync_watcher_baseline()
        _schedule_warmup([
            (idx, scan.get("images", []))
            for (_root_entry, idx), scan in zip(active_entries, scans)
        ])
        return web.json_response(
            {
                "images": all_images,
                "folders": primary_folders,
                "folders_by_root": folders_by_root,
                "scoped_folders": scoped_folders,
                "roots": state["roots"],
                "active_root_id": state["active_root_id"],
                "active_root_path": _active_root_path(),
                "needs_setup": False,
            }
        )

    @routes.get("/api/thumbnail")
    async def api_thumbnail(request: web.Request) -> web.StreamResponse:
        root_id = request.rel_url.query.get("root_id", "")
        _, idx = _resolve_indexer(root_id)
        if idx is None:
            return web.Response(status=404)
        filename = request.rel_url.query.get("filename", "")
        subfolder = request.rel_url.query.get("subfolder", "")
        raw_max = request.rel_url.query.get("max", "")
        try:
            max_edge = int(raw_max) if raw_max else 640
        except Exception:
            max_edge = 640
        thumb_path = await idx.get_or_create_thumbnail(subfolder, filename, max_edge=max_edge, live=True)
        if thumb_path and os.path.exists(thumb_path):
            return web.FileResponse(thumb_path, headers={"Cache-Control": "public, max-age=86400"})
        return web.Response(status=404)

    @routes.get("/api/media")
    async def api_media(request: web.Request) -> web.StreamResponse:
        root_id = request.rel_url.query.get("root_id", "")
        _, idx = _resolve_indexer(root_id)
        if idx is None:
            return web.Response(status=404)
        filename = request.rel_url.query.get("filename", "")
        subfolder = request.rel_url.query.get("subfolder", "")
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if full_path and os.path.exists(full_path) and os.path.isfile(full_path):
            return web.FileResponse(full_path)
        return web.Response(status=404)

    @routes.post("/api/open-explorer")
    async def api_open_explorer(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        root_id = str(body.get("root_id", ""))
        filename = str(body.get("filename", ""))
        subfolder = str(body.get("subfolder", ""))
        _, idx, _ = _resolve_file_indexer(root_id, filename)
        if idx is None:
            return web.json_response({"ok": False, "error": "No compatible root folder configured"}, status=400)
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "File not found"}, status=404)

        await asyncio.to_thread(reveal_in_explorer, full_path)
        return web.json_response({"ok": True})

    @routes.post("/api/delete")
    async def api_delete(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        root_id = str(body.get("root_id", ""))
        filename = str(body.get("filename", ""))
        subfolder = str(body.get("subfolder", ""))
        _, idx, _ = _resolve_file_indexer(root_id, filename)
        if idx is None:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        permanent = bool(body.get("permanent", False))
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "File not found"}, status=404)
        if permanent:
            ok, err = await asyncio.to_thread(permanent_delete_file, full_path)
            if not ok:
                return web.json_response({"ok": False, "error": f"Erase failed: {err}"}, status=500)
            await _sync_watcher_baseline()
            return web.json_response({"ok": True, "permanent": True})
        ok, rc = await asyncio.to_thread(send_to_recycle_bin, full_path)
        if not ok:
            return web.json_response({"ok": False, "error": f"SHFileOperation failed ({rc})"}, status=500)
        await _sync_watcher_baseline()
        return web.json_response({"ok": True, "recycled": True})

    @routes.post("/api/delete-batch")
    async def api_delete_batch(request: web.Request) -> web.Response:
        if not state["indexers"] and not state["audio_indexers"]:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        items = body.get("items", [])
        if not isinstance(items, list):
            return web.json_response({"ok": False, "error": "items must be a list"}, status=400)
        permanent = bool(body.get("permanent", True))
        deleted = []
        failed = []
        for entry in items:
            if not isinstance(entry, dict):
                continue
            filename = str(entry.get("filename", ""))
            subfolder = str(entry.get("subfolder", ""))
            rid, idx, _ = _resolve_file_indexer(str(entry.get("root_id", "")), filename)
            key = str(entry.get("key") or _canonical_item_key(rid, subfolder, filename))
            if idx is None:
                failed.append({"key": key, "error": "Root not mounted"})
                continue
            full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
            if not full_path:
                failed.append({"key": key, "error": "Invalid path"})
                continue
            if not await asyncio.to_thread(os.path.isfile, full_path):
                deleted.append(key)
                continue
            if permanent:
                ok, err = await asyncio.to_thread(permanent_delete_file, full_path)
                if ok:
                    deleted.append(key)
                else:
                    failed.append({"key": key, "error": err})
            else:
                ok, rc = await asyncio.to_thread(send_to_recycle_bin, full_path)
                if ok:
                    deleted.append(key)
                else:
                    failed.append({"key": key, "error": f"SHFileOperation ({rc})"})
        if deleted:
            await _sync_watcher_baseline()
        return web.json_response({"ok": len(failed) == 0 or len(deleted) > 0, "deleted": deleted, "failed": failed})

    def _clean_subfolder(raw_sub: str) -> str | None:
        s = str(raw_sub or "").replace("\\", "/").strip("/")
        if s in ("", "(Root)"):
            return ""
        parts = [p for p in s.split("/") if p]
        if any(p in (".", "..") or ":" in p or "\x00" in p for p in parts):
            return None
        return "/".join(parts)

    def _resolve_safe_dir(idx: GalleryIndexer | None, clean_sub: str) -> str | None:
        if idx is None:
            return None
        base_abs = os.path.abspath(idx.output_dir)
        if os.path.islink(base_abs):
            return None
        parts = [p for p in clean_sub.split("/") if p] if clean_sub else []
        cur = base_abs
        for p in parts:
            cur = os.path.join(cur, p)
            if os.path.islink(cur):
                return None
        base_real = os.path.normcase(os.path.realpath(base_abs))
        target_real = os.path.normcase(os.path.realpath(cur))
        try:
            if os.path.commonpath([base_real, target_real]) != base_real:
                return None
        except Exception:
            return None
        return os.path.join(os.path.realpath(os.path.dirname(cur)), os.path.basename(cur)) if parts else os.path.realpath(base_abs)

    @routes.post("/api/create-folder")
    async def api_create_folder(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        rid, idx = _resolve_any_indexer(str(body.get("rootId") or body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        parent = _clean_subfolder(body.get("parentSubfolder", ""))
        raw_name = str(body.get("name", "")).strip()
        safe_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", raw_name).strip(". ")
        if parent is None or not safe_name or safe_name in (".", "..") or _is_reserved_win_name(safe_name):
            return web.json_response({"ok": False, "error": "Invalid or reserved folder name"}, status=400)
        clean_sub = f"{parent}/{safe_name}" if parent else safe_name
        full_dir = _resolve_safe_dir(idx, clean_sub)
        if not full_dir:
            return web.json_response({"ok": False, "error": "Unsafe folder path"}, status=400)
        await asyncio.to_thread(os.makedirs, full_dir, exist_ok=True)
        await _sync_watcher_baseline()
        return web.json_response({"ok": True, "rootId": rid, "subfolder": clean_sub, "scopedSubfolder": f"{rid}::{clean_sub}"})

    @routes.post("/api/open-explorer-folder")
    async def api_open_explorer_folder(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        rid, idx = _resolve_any_indexer(str(body.get("rootId") or body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        clean_sub = _clean_subfolder(body.get("subfolder", ""))
        if clean_sub is None:
            return web.json_response({"ok": False, "error": "Invalid folder path"}, status=400)
        full_dir = _resolve_safe_dir(idx, clean_sub)
        if not full_dir or not await asyncio.to_thread(os.path.isdir, full_dir):
            return web.json_response(
                {"ok": False, "notFound": True, "error": "Folder not found"}, status=404
            )
        await asyncio.to_thread(open_folder_in_explorer, full_dir)
        return web.json_response({"ok": True})

    @routes.post("/api/rename-folder")
    async def api_rename_folder(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        rid, idx = _resolve_any_indexer(str(body.get("rootId") or body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        old_sub = _clean_subfolder(body.get("subfolder", ""))
        if not old_sub:
            return web.json_response({"ok": False, "error": "Cannot rename root folder"}, status=400)
        raw_name = str(body.get("newName") or body.get("name") or "").strip()
        safe_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", raw_name).strip(". ")
        if not safe_name or safe_name in (".", "..") or _is_reserved_win_name(safe_name):
            return web.json_response({"ok": False, "error": "Invalid or reserved folder name"}, status=400)
        parts = old_sub.split("/")
        parent = "/".join(parts[:-1])
        new_sub = f"{parent}/{safe_name}" if parent else safe_name
        if new_sub == old_sub:
            return web.json_response(
                {
                    "ok": True,
                    "rootId": rid,
                    "oldSubfolder": old_sub,
                    "newSubfolder": new_sub,
                    "oldScoped": f"{rid}::{old_sub}",
                    "newScoped": f"{rid}::{new_sub}",
                }
            )
        old_dir = _resolve_safe_dir(idx, old_sub)
        new_dir = _resolve_safe_dir(idx, new_sub)
        base_dir = os.path.realpath(idx.output_dir)
        if not old_dir or not new_dir or old_dir == base_dir or new_dir == base_dir:
            return web.json_response({"ok": False, "error": "Unsafe folder path"}, status=400)
        if not await asyncio.to_thread(os.path.isdir, old_dir):
            return web.json_response(
                {"ok": False, "notFound": True, "error": "Folder not found on disk"}, status=404
            )
        if os.path.exists(new_dir) and os.path.normcase(old_dir) != os.path.normcase(new_dir):
            return web.json_response({"ok": False, "error": f'Folder "{safe_name}" already exists'}, status=409)
        try:
            await asyncio.to_thread(_safe_rename_windows, old_dir, new_dir)
        except Exception as exc:
            return web.json_response({"ok": False, "error": f"Rename failed: {exc}"}, status=500)
        await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": True,
                "rootId": rid,
                "oldSubfolder": old_sub,
                "newSubfolder": new_sub,
                "oldScoped": f"{rid}::{old_sub}",
                "newScoped": f"{rid}::{new_sub}",
            }
        )

    @routes.post("/api/delete-folder")
    async def api_delete_folder(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        rid, idx = _resolve_any_indexer(str(body.get("rootId") or body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        clean_sub = _clean_subfolder(body.get("subfolder", ""))
        if not clean_sub:
            return web.json_response({"ok": False, "error": "Cannot delete root folder"}, status=400)
        full_dir = _resolve_safe_dir(idx, clean_sub)
        base_dir = os.path.realpath(idx.output_dir)
        if not full_dir or full_dir == base_dir:
            return web.json_response({"ok": False, "error": "Unsafe folder path"}, status=400)
        if not await asyncio.to_thread(os.path.isdir, full_dir):
            return web.json_response(
                {"ok": False, "notFound": True, "error": "Folder not found on disk"}, status=404
            )
        confirmed = bool(body.get("confirmed", False))
        entries = await asyncio.to_thread(os.listdir, full_dir)
        if len(entries) == 0:
            try:
                await asyncio.to_thread(os.rmdir, full_dir)
            except Exception as exc:
                return web.json_response({"ok": False, "error": f"Remove failed: {exc}"}, status=500)
            await _sync_watcher_baseline()
            return web.json_response(
                {"ok": True, "rootId": rid, "subfolder": clean_sub, "empty": True, "recycled": False}
            )
        if not confirmed:
            def _inspect_entries():
                dirs = 0
                files = 0
                for name in entries:
                    if os.path.isdir(os.path.join(full_dir, name)):
                        dirs += 1
                    else:
                        files += 1
                return dirs, files, entries[:4]

            dir_count, file_count, sample_entries = await asyncio.to_thread(_inspect_entries)
            return web.json_response(
                {
                    "ok": False,
                    "needsConfirm": True,
                    "entryCount": len(entries),
                    "dirCount": dir_count,
                    "fileCount": file_count,
                    "sampleEntries": sample_entries,
                    "error": "Folder is not empty",
                }
            )
        ok, rc = await asyncio.to_thread(send_to_recycle_bin, full_dir)
        if not ok:
            return web.json_response(
                {"ok": False, "error": f"Recycle Bin transfer failed ({rc})"}, status=500
            )
        await _sync_watcher_baseline()
        return web.json_response(
            {"ok": True, "rootId": rid, "subfolder": clean_sub, "empty": False, "recycled": True}
        )

    def _next_available_dst(dst_dir: str, filename: str, prefer_copy_suffix: bool = False) -> tuple[str, str]:
        base_name, ext = os.path.splitext(filename)
        dst_name = filename
        dst_path = os.path.join(dst_dir, dst_name)
        if not os.path.exists(dst_path):
            return dst_name, dst_path
        if prefer_copy_suffix:
            cand = f"{base_name}_copy{ext}"
            cand_path = os.path.join(dst_dir, cand)
            if not os.path.exists(cand_path):
                return cand, cand_path
            suffix = 2
            while os.path.exists(cand_path):
                cand = f"{base_name}_copy_{suffix}{ext}"
                cand_path = os.path.join(dst_dir, cand)
                suffix += 1
            return cand, cand_path
        suffix = 1
        while os.path.exists(dst_path):
            dst_name = f"{base_name}_{suffix}{ext}"
            dst_path = os.path.join(dst_dir, dst_name)
            suffix += 1
        return dst_name, dst_path

    def _safe_copy2_verified(src_path: str, dst_path: str) -> None:
        src_size = os.path.getsize(src_path)
        tmp_dst = f"{dst_path}.hm_tmp_{os.getpid()}_{uuid.uuid4().hex[:8]}"
        try:
            shutil.copy2(src_path, tmp_dst)
            if os.path.getsize(tmp_dst) != src_size:
                raise IOError("Copied size verification mismatch")
            os.replace(tmp_dst, dst_path)
        except Exception:
            if os.path.exists(tmp_dst):
                try:
                    os.remove(tmp_dst)
                except Exception:
                    pass
            raise

    def _move_companion_lrc_sync(src_audio_path: str, dst_audio_path: str, same_drive: bool) -> None:
        src_lrc = f"{os.path.splitext(src_audio_path)[0]}.lrc"
        dst_lrc = f"{os.path.splitext(dst_audio_path)[0]}.lrc"
        if not os.path.isfile(src_lrc) or os.path.islink(src_lrc):
            return
        try:
            same_norm = os.path.normcase(src_lrc) == os.path.normcase(dst_lrc)
            if not same_norm and os.path.exists(dst_lrc):
                return
            if same_drive:
                try:
                    _safe_rename_windows(src_lrc, dst_lrc)
                    return
                except OSError as exc:
                    if exc.errno != errno.EXDEV:
                        return
            _safe_copy2_verified(src_lrc, dst_lrc)
            os.remove(src_lrc)
        except Exception:
            pass

    @routes.post("/api/move-batch")
    async def api_move_batch(request: web.Request) -> web.Response:
        if not state["indexers"] and not state["audio_indexers"]:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        items = body.get("items", [])
        if not isinstance(items, list):
            return web.json_response({"ok": False, "error": "items must be a list"}, status=400)
        target_rid, target_idx = _resolve_any_indexer(str(body.get("targetRootId") or body.get("target_root_id") or ""))
        if target_idx is None:
            return web.json_response({"ok": False, "error": "Target root not mounted"}, status=400)
        target_kind = _root_kind(target_rid)
        clean_target = _clean_subfolder(body.get("targetSubfolder", ""))
        if clean_target is None:
            return web.json_response({"ok": False, "error": "Invalid target folder"}, status=400)
        dst_dir = _resolve_safe_dir(target_idx, clean_target)
        if not dst_dir:
            return web.json_response({"ok": False, "error": "Unsafe target directory"}, status=400)

        def _move_sync():
            os.makedirs(dst_dir, exist_ok=True)
            moved_list = []
            failed_list = []
            for entry in items:
                if not isinstance(entry, dict):
                    continue
                filename = str(entry.get("filename", ""))
                src_rid, src_idx, family = _resolve_file_indexer(str(entry.get("root_id", "")), filename)
                raw_sub = str(entry.get("subfolder", ""))
                clean_src_sub = _clean_subfolder(raw_sub)
                old_key = str(entry.get("key") or _canonical_item_key(src_rid, clean_src_sub or "", filename))
                if clean_src_sub is None:
                    failed_list.append({"key": old_key, "error": "Invalid source subfolder"})
                    continue
                if src_idx is None:
                    failed_list.append({"key": old_key, "error": "Source root not mounted"})
                    continue
                if family == "audio" and target_kind == "visual":
                    failed_list.append({"key": old_key, "error": "Cannot move audio into a Visual-only root"})
                    continue
                if family == "visual" and target_kind == "music":
                    failed_list.append({"key": old_key, "error": "Cannot move visual media into a Music-only root"})
                    continue
                src_path = src_idx.resolve_safe_path(clean_src_sub, filename, require_supported_ext=True)
                if not src_path or not os.path.isfile(src_path):
                    failed_list.append({"key": old_key, "error": "Source not found"})
                    continue
                safe_base = os.path.basename(src_path)
                if os.path.normcase(os.path.realpath(os.path.dirname(src_path))) == os.path.normcase(os.path.realpath(dst_dir)):
                    continue
                dst_name, dst_path = _next_available_dst(dst_dir, safe_base, prefer_copy_suffix=False)
                try:
                    same_drive = os.path.splitdrive(src_path)[0].lower() == os.path.splitdrive(dst_path)[0].lower()
                    same_fs_move = src_rid == target_rid and same_drive
                    if same_fs_move:
                        try:
                            os.rename(src_path, dst_path)
                        except OSError as exc:
                            if exc.errno == errno.EXDEV:
                                _safe_copy2_verified(src_path, dst_path)
                                os.remove(src_path)
                                same_fs_move = False
                            else:
                                raise
                    else:
                        # Cross-SSD / cross-root safe copy-verify-unlink
                        _safe_copy2_verified(src_path, dst_path)
                        os.remove(src_path)
                    if family == "audio":
                        _move_companion_lrc_sync(src_path, dst_path, same_fs_move)
                    moved_list.append(
                        {
                            "oldKey": old_key,
                            "newKey": _canonical_item_key(target_rid, clean_target, dst_name),
                            "filename": dst_name,
                            "subfolder": clean_target,
                            "root_id": target_rid,
                        }
                    )
                except Exception as exc:
                    failed_list.append({"key": old_key, "error": str(exc)})
            return moved_list, failed_list

        moved, failed = await asyncio.to_thread(_move_sync)
        if moved:
            await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": len(failed) == 0 or len(moved) > 0,
                "targetRootId": target_rid,
                "targetSubfolder": clean_target,
                "moved": moved,
                "failed": failed,
            }
        )

    @routes.post("/api/copy-batch")
    async def api_copy_batch(request: web.Request) -> web.Response:
        if not state["indexers"] and not state["audio_indexers"]:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        items = body.get("items", [])
        if not isinstance(items, list):
            return web.json_response({"ok": False, "error": "items must be a list"}, status=400)
        has_explicit_target = "targetSubfolder" in body or "targetRootId" in body or "target_root_id" in body
        explicit_rid = str(body.get("targetRootId") or body.get("target_root_id") or "")
        explicit_sub = _clean_subfolder(body.get("targetSubfolder", "")) if "targetSubfolder" in body else None
        if "targetSubfolder" in body and explicit_sub is None:
            return web.json_response({"ok": False, "error": "Invalid target folder"}, status=400)
        prefer_copy_name = bool(body.get("preferCopySuffix", True))

        def _copy_sync():
            copied_list = []
            failed_list = []
            for entry in items:
                if not isinstance(entry, dict):
                    continue
                filename = str(entry.get("filename", ""))
                src_rid, src_idx, family = _resolve_file_indexer(str(entry.get("root_id", "")), filename)
                clean_src_sub = _clean_subfolder(str(entry.get("subfolder", "")))
                src_key = str(entry.get("key") or _canonical_item_key(src_rid, clean_src_sub or "", filename))
                if clean_src_sub is None:
                    failed_list.append({"key": src_key, "error": "Invalid source subfolder"})
                    continue
                if src_idx is None:
                    failed_list.append({"key": src_key, "error": "Source root not mounted"})
                    continue
                src_path = src_idx.resolve_safe_path(clean_src_sub, filename, require_supported_ext=True)
                if not src_path or not os.path.isfile(src_path):
                    failed_list.append({"key": src_key, "error": "Source not found"})
                    continue
                safe_base = os.path.basename(src_path)

                if has_explicit_target:
                    dst_rid, dst_idx = _resolve_any_indexer(explicit_rid or src_rid)
                    dst_sub = explicit_sub if explicit_sub is not None else clean_src_sub
                else:
                    dst_rid, dst_idx = src_rid, src_idx
                    dst_sub = clean_src_sub

                dst_kind = _root_kind(dst_rid)
                if family == "audio" and dst_kind == "visual":
                    failed_list.append({"key": src_key, "error": "Cannot copy audio into a Visual-only root"})
                    continue
                if family == "visual" and dst_kind == "music":
                    failed_list.append({"key": src_key, "error": "Cannot copy visual media into a Music-only root"})
                    continue

                dst_dir = _resolve_safe_dir(dst_idx, dst_sub)
                if not dst_dir:
                    failed_list.append({"key": src_key, "error": "Unsafe target directory"})
                    continue
                os.makedirs(dst_dir, exist_ok=True)

                is_same_place = (src_rid == dst_rid and clean_src_sub.lower() == dst_sub.lower())
                dst_name, dst_path = _next_available_dst(
                    dst_dir, safe_base, prefer_copy_suffix=(is_same_place or prefer_copy_name)
                )
                try:
                    _safe_copy2_verified(src_path, dst_path)
                    copied_list.append(
                        {
                            "sourceKey": src_key,
                            "newKey": _canonical_item_key(dst_rid, dst_sub, dst_name),
                            "filename": dst_name,
                            "subfolder": dst_sub,
                            "root_id": dst_rid,
                        }
                    )
                except Exception as exc:
                    failed_list.append({"key": src_key, "error": str(exc)})
            return copied_list, failed_list

        copied, failed = await asyncio.to_thread(_copy_sync)
        if copied:
            await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": len(failed) == 0 or len(copied) > 0,
                "copied": copied,
                "failed": failed,
            }
        )

    @routes.post("/api/import-files")
    async def api_import_files(request: web.Request) -> web.Response:
        if not state["indexers"]:
            return web.json_response({"ok": False, "error": "No root folder configured"}, status=400)
        try:
            reader = await request.multipart()
        except Exception:
            return web.json_response({"ok": False, "error": "Expected multipart form data"}, status=400)

        MAX_IMPORT_BYTES = 512 * 1024 * 1024
        target_rid_raw = ""
        target_sub_raw = ""
        saw_target_rid = False
        saw_target_sub = False
        total_bytes = 0
        pending_uploads: list[tuple[str, str]] = []
        skipped_list: list[dict] = []
        failed_list: list[dict] = []

        # Stream multipart fields to temporary files cleanly before moving into target dir
        import tempfile
        tmp_dir = tempfile.mkdtemp(prefix="hm_import_")
        try:
            while True:
                part = await reader.next()
                if part is None:
                    break
                field = (part.name or "").strip()
                if field == "targetRootId":
                    target_rid_raw = (await part.text()).strip()
                    saw_target_rid = True
                    continue
                if field == "targetSubfolder":
                    target_sub_raw = (await part.text()).strip()
                    saw_target_sub = True
                    continue
                if field not in ("files", "file"):
                    continue

                if saw_target_rid and target_rid_raw and target_rid_raw not in state["indexers"]:
                    return web.json_response({"ok": False, "error": "Target root not mounted"}, status=400)
                if saw_target_sub and _clean_subfolder(target_sub_raw) is None:
                    return web.json_response({"ok": False, "error": "Invalid target folder"}, status=400)

                raw_filename = part.filename or ""
                base_name = os.path.basename(raw_filename.replace("\\", "/"))
                safe_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", base_name).strip(". ")
                if not safe_name or safe_name in (".", "..") or _is_reserved_win_name(safe_name):
                    skipped_list.append({"filename": raw_filename or "(unnamed)", "reason": "Invalid or reserved filename"})
                    continue
                _, ext = os.path.splitext(safe_name)
                if ext.lower() not in SUPPORTED_EXTS:
                    skipped_list.append({"filename": safe_name, "reason": f"Unsupported format ({ext or 'none'})"})
                    continue

                tmp_part_path = os.path.join(tmp_dir, f"upload_{len(pending_uploads)}_{uuid.uuid4().hex[:6]}_{safe_name}")
                f = None
                try:
                    f = await asyncio.to_thread(open, tmp_part_path, "wb")
                    while True:
                        chunk = await part.read_chunk(1024 * 256)
                        if not chunk:
                            break
                        total_bytes += len(chunk)
                        if total_bytes > MAX_IMPORT_BYTES:
                            return web.json_response(
                                {"ok": False, "error": "Upload batch exceeds 512 MB limit"},
                                status=413,
                            )
                        await asyncio.to_thread(f.write, chunk)
                    pending_uploads.append((safe_name, tmp_part_path))
                except Exception as exc:
                    failed_list.append({"filename": safe_name, "error": str(exc)})
                finally:
                    if f is not None:
                        try:
                            await asyncio.to_thread(f.close)
                        except Exception:
                            pass

            target_rid, target_idx = _resolve_indexer(target_rid_raw)
            if target_idx is None:
                return web.json_response({"ok": False, "error": "Target root not mounted"}, status=400)
            clean_target = _clean_subfolder(target_sub_raw)
            if clean_target is None:
                return web.json_response({"ok": False, "error": "Invalid target folder"}, status=400)
            dst_dir = _resolve_safe_dir(target_idx, clean_target)
            if not dst_dir:
                return web.json_response({"ok": False, "error": "Unsafe target directory"}, status=400)

            def _commit_imports():
                os.makedirs(dst_dir, exist_ok=True)
                imported = []
                for safe_name, tmp_src in pending_uploads:
                    dst_name, dst_path = _next_available_dst(dst_dir, safe_name, prefer_copy_suffix=False)
                    tmp_dst = f"{dst_path}.hm_tmp_{os.getpid()}_{uuid.uuid4().hex[:8]}"
                    try:
                        # Write fresh copy so Windows file timestamp reflects exact moment of import
                        shutil.copyfile(tmp_src, tmp_dst)
                        os.replace(tmp_dst, dst_path)
                        imported.append(
                            {
                                "filename": dst_name,
                                "subfolder": clean_target,
                                "root_id": target_rid,
                                "key": _canonical_item_key(target_rid, clean_target, dst_name),
                            }
                        )
                    except Exception as exc:
                        if os.path.exists(tmp_dst):
                            try:
                                os.remove(tmp_dst)
                            except Exception:
                                pass
                        failed_list.append({"filename": safe_name, "error": str(exc)})
                return imported

            imported_list = await asyncio.to_thread(_commit_imports)
            if imported_list:
                await _sync_watcher_baseline()
            return web.json_response(
                {
                    "ok": len(imported_list) > 0 or (len(failed_list) == 0 and len(skipped_list) == 0),
                    "targetRootId": target_rid,
                    "targetSubfolder": clean_target,
                    "imported": imported_list,
                    "skipped": skipped_list,
                    "failed": failed_list,
                }
            )
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    @routes.get("/api/events")
    async def api_events(request: web.Request) -> web.StreamResponse:
        resp = web.StreamResponse(
            status=200,
            headers={
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )
        await resp.prepare(request)
        q: asyncio.Queue = asyncio.Queue(maxsize=32)
        state["event_queues"].add(q)
        try:
            await resp.write(f"event: ready\ndata: {json.dumps({'rev': state['library_rev']})}\n\n".encode("utf-8"))
            while True:
                try:
                    item = await asyncio.wait_for(q.get(), timeout=25.0)
                    if item is None:
                        break
                    ev_name, data_json = item
                    msg = f"event: {ev_name}\ndata: {data_json}\n\n".encode("utf-8")
                except asyncio.TimeoutError:
                    msg = b": keepalive\n\n"
                await resp.write(msg)
        except (asyncio.CancelledError, ConnectionError, RuntimeError):
            pass
        finally:
            state["event_queues"].discard(q)
        return resp

    def _read_comfy_session_cfg() -> dict:
        try:
            stored = _load_session_state_sync()
            raw = stored.get("argon_cb_comfy_cfg_v1")
            if isinstance(raw, str) and raw.strip():
                parsed = json.loads(raw)
                if isinstance(parsed, dict):
                    return parsed
        except Exception:
            pass
        return {}

    @routes.get("/api/comfy-status")
    async def api_comfy_status(request: web.Request) -> web.Response:
        cfg = await asyncio.to_thread(_read_comfy_session_cfg)
        q = request.rel_url.query
        custom_url = q.get("url") if "url" in q else str(cfg.get("url") or "auto")
        rem_root = q.get("root") if "root" in q else str(cfg.get("rootPath") or "")
        rem_cn = q.get("custom_nodes") if "custom_nodes" in q else str(cfg.get("customNodesPath") or "")
        res = await asyncio.to_thread(probe_comfy_status, LAB_ROOT, custom_url, rem_root, rem_cn)
        return web.json_response(res)

    @routes.get("/api/workflow")
    async def api_get_workflow(request: web.Request) -> web.Response:
        q = request.rel_url.query
        root_id = str(q.get("root_id") or "")
        subfolder = str(q.get("subfolder") or "")
        filename = str(q.get("filename") or "")
        media_type = str(q.get("media_type") or "")
        meta = await _resolve_media_workflow_meta(root_id, subfolder, filename, media_type)
        if not meta:
            return web.json_response({"ok": False, "error": "File not found"}, status=404)
        wf = (
            sanitize_json_value(meta.get("workflow"))
            if isinstance(meta.get("workflow"), dict) and meta.get("workflow")
            else None
        )
        pg = (
            sanitize_json_value(meta.get("prompt_graph"))
            if isinstance(meta.get("prompt_graph"), dict) and meta.get("prompt_graph")
            else None
        )
        return web.json_response(
            {
                "ok": True,
                "has_workflow": bool(wf or pg),
                "workflow": wf,
                "prompt_graph": pg,
                "filename": filename,
            },
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/comfy/open-workflow")
    async def api_comfy_open_workflow(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)

        root_id = str(body.get("root_id") or "")
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        media_type = str(body.get("media_type") or "")
        meta = await _resolve_media_workflow_meta(root_id, subfolder, filename, media_type)
        if not meta:
            return web.json_response({"ok": False, "error": "File not found"}, status=404)

        wf = (
            sanitize_json_value(meta.get("workflow"))
            if isinstance(meta.get("workflow"), dict) and meta.get("workflow")
            else None
        )
        pg = (
            sanitize_json_value(meta.get("prompt_graph"))
            if (not wf and isinstance(meta.get("prompt_graph"), dict) and meta.get("prompt_graph"))
            else None
        )
        if not wf and not pg:
            return web.json_response(
                {"ok": False, "error": "This render does not have an embedded ComfyUI workflow"},
                status=400,
            )

        cfg = await asyncio.to_thread(_read_comfy_session_cfg)
        custom_url = str(body.get("url") or cfg.get("url") or "auto")
        focus_on_open = bool(body.get("focusOnOpen", cfg.get("focusOnOpen", True)))

        status = await asyncio.to_thread(
            probe_comfy_status,
            LAB_ROOT,
            custom_url,
            str(cfg.get("rootPath") or ""),
            str(cfg.get("customNodesPath") or ""),
        )
        if status.get("state") != "ready" or not status.get("url"):
            reason = (
                "ComfyUI is running, but ComfyUI-Atelier-Bridge needs to be installed first (? -> 05 ComfyUI)."
                if status.get("state") == "no_bridge"
                else "ComfyUI is not currently running."
            )
            return web.json_response({"ok": False, "state": status.get("state"), "error": reason}, status=503)

        tab_name = os.path.splitext(filename)[0] or "Atelier Workflow"
        res = await asyncio.to_thread(
            open_workflow_in_comfy,
            str(status["url"]),
            wf,
            pg,
            tab_name,
            focus_on_open,
        )
        return web.json_response(res, status=200 if res.get("ok") else 502)

    @routes.post("/api/comfy/install-bridge")
    async def api_comfy_install_bridge(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            body = {}
        body = body if isinstance(body, dict) else {}
        cfg = await asyncio.to_thread(_read_comfy_session_cfg)
        target_cn = str(body.get("customNodesPath") or cfg.get("customNodesPath") or "")
        target_root = str(body.get("rootPath") or cfg.get("rootPath") or "")

        if not target_cn and not target_root:
            status = await asyncio.to_thread(
                probe_comfy_status, LAB_ROOT, str(body.get("url") or cfg.get("url") or "auto"), "", ""
            )
            target_cn = str(status.get("customNodesPath") or "")
            target_root = str(status.get("rootPath") or "")

        res = await asyncio.to_thread(install_bridge_to_comfy, LAB_ROOT, target_cn, target_root)
        return web.json_response(res, status=200 if res.get("ok") else 400)

    @routes.post("/api/comfy/uninstall-bridge")
    async def api_comfy_uninstall_bridge(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            body = {}
        body = body if isinstance(body, dict) else {}
        cfg = await asyncio.to_thread(_read_comfy_session_cfg)
        target_cn = str(body.get("customNodesPath") or cfg.get("customNodesPath") or "")
        target_root = str(body.get("rootPath") or cfg.get("rootPath") or "")
        res = await asyncio.to_thread(uninstall_bridge_from_comfy, target_cn, target_root, LAB_ROOT)
        return web.json_response(res, status=200 if res.get("ok") else 400)

    @routes.post("/api/comfy/browse-folder")
    async def api_comfy_browse_folder(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            body = {}
        initial = str(body.get("initialPath") or "") if isinstance(body, dict) else ""
        if not initial or not os.path.isdir(initial):
            cfg = await asyncio.to_thread(_read_comfy_session_cfg)
            cand = str(cfg.get("rootPath") or "")
            initial = cand if cand and os.path.isdir(cand) else ""
        picked = await asyncio.to_thread(browse_windows_folder, initial or None)
        if not picked.get("ok") or picked.get("cancelled") or not picked.get("path"):
            return web.json_response(picked)
        inspected = await asyncio.to_thread(inspect_picked_comfy_folder, picked["path"], LAB_ROOT)
        return web.json_response({**picked, **inspected})

    @routes.post("/api/comfy/open-folder")
    async def api_comfy_open_folder(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        folder_key = str(body.get("folder") or "")
        cfg = await asyncio.to_thread(_read_comfy_session_cfg)
        root_path = str(body.get("rootPath") or cfg.get("rootPath") or "")
        cn_path = str(body.get("customNodesPath") or cfg.get("customNodesPath") or "")
        res = await asyncio.to_thread(open_comfy_folder_explorer, folder_key, root_path, cn_path)
        return web.json_response(res, status=200 if res.get("ok") else 400)

    @routes.post("/api/comfy/save-workflow")
    async def api_comfy_save_workflow(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)

        root_id = str(body.get("root_id") or "")
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        media_type = str(body.get("media_type") or "")
        meta = await _resolve_media_workflow_meta(root_id, subfolder, filename, media_type)
        if not meta:
            return web.json_response({"ok": False, "error": "File not found"}, status=404)

        wf = (
            sanitize_json_value(meta.get("workflow"))
            if isinstance(meta.get("workflow"), dict) and meta.get("workflow")
            else None
        )
        pg = (
            sanitize_json_value(meta.get("prompt_graph"))
            if (not wf and isinstance(meta.get("prompt_graph"), dict) and meta.get("prompt_graph"))
            else None
        )
        export_obj = wf or pg
        if not export_obj:
            return web.json_response({"ok": False, "error": "No workflow JSON found in file"}, status=400)

        cfg = await asyncio.to_thread(_read_comfy_session_cfg)
        workflows_dir = str(body.get("workflowsPath") or cfg.get("workflowsPath") or "")
        if not workflows_dir and cfg.get("rootPath"):
            workflows_dir = os.path.join(str(cfg["rootPath"]), "user", "default", "workflows")
        stem = os.path.splitext(filename)[0] or "workflow"
        default_name = f"{stem}.json"
        res = await asyncio.to_thread(save_workflow_windows_dialog, export_obj, default_name, workflows_dir)
        return web.json_response(res)

    @routes.get("/api/audio/tracks")
    async def api_audio_tracks(request: web.Request) -> web.Response:
        entries = _active_audio_entries()
        if not entries:
            state["audio_waveform_status"] = {"active": False, "done": 0, "total": 0}
            return web.json_response(
                {
                    "ok": True,
                    "tracks": [],
                    "folders": [],
                    "folders_by_root": {},
                    "scoped_folders": [],
                    "roots": state["roots"],
                    "waveformStatus": state["audio_waveform_status"],
                    "needs_setup": True,
                }
            )

        _begin_scan_status(entries[0][0]["label"] if len(entries) == 1 else f"{len(entries)} music libraries")
        try:
            root_totals = {r["id"]: (0, 0) for r, _ in entries}

            def _make_acb(rid: str, rlabel: str):
                def _cb(s: int, t: int):
                    root_totals[rid] = (s, t)
                    _update_scan_status(
                        rlabel,
                        sum(v[0] for v in root_totals.values()),
                        sum(v[1] for v in root_totals.values()),
                    )
                return _cb

            scans = await asyncio.gather(
                *(
                    idx.scan_and_index(progress_cb=_make_acb(r["id"], r["label"]), defer_waveforms=True)
                    for r, idx in entries
                )
            )
        finally:
            _end_scan_status()

        all_tracks: list[dict] = []
        folders_by_root: dict[str, list[str]] = {}
        scoped_folders: list[str] = []
        primary_folders: list[str] = []

        for i, ((root_entry, _idx), scan) in enumerate(zip(entries, scans)):
            rid = root_entry["id"]
            rlabel = root_entry["label"]
            rf = list(scan.get("folders", []))
            folders_by_root[rid] = rf
            if i == 0:
                primary_folders = rf
            for sub in rf:
                scoped_folders.append(f"{rid}::{sub}")
            for it in scan.get("tracks", []):
                rec = dict(it)
                rec["root_id"] = rid
                rec["root_label"] = rlabel
                rec["root_kind"] = _normalize_root_kind(root_entry.get("kind", "music"))
                sub = rec.get("subfolder") or ""
                rec["id"] = _canonical_item_key(rid, sub, rec["filename"])
                rec["scoped_subfolder"] = f"{rid}::{sub or '(Root)'}"
                all_tracks.append(rec)

        all_tracks.sort(key=lambda x: x.get("mtime", 0), reverse=True)
        await _sync_watcher_baseline()
        _schedule_audio_waveform_warmup(force=False)
        return web.json_response(
            {
                "ok": True,
                "tracks": all_tracks,
                "folders": primary_folders,
                "folders_by_root": folders_by_root,
                "scoped_folders": scoped_folders,
                "roots": state["roots"],
                "waveformStatus": state["audio_waveform_status"],
                "needs_setup": False,
            }
        )

    @routes.post("/api/audio/waveform-priority")
    async def api_audio_waveform_priority(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)

        reqs: list[tuple[str, str, str]] = []
        if isinstance(body.get("items"), list):
            for entry in body["items"][:24]:
                if isinstance(entry, dict) and entry.get("filename"):
                    reqs.append(
                        (
                            str(entry.get("root_id") or ""),
                            str(entry.get("subfolder") or ""),
                            str(entry.get("filename") or ""),
                        )
                    )
        elif body.get("filename"):
            reqs.append(
                (
                    str(body.get("root_id") or ""),
                    str(body.get("subfolder") or ""),
                    str(body.get("filename") or ""),
                )
            )

        immediate_first = bool(body.get("immediate", True))
        updated: list[dict] = []
        for idx_pos, (rid_raw, sub, fn) in enumerate(reqs):
            rid, aidx = _resolve_audio_indexer(rid_raw)
            if aidx is None:
                continue
            rel_key = aidx.make_file_key(sub, fn)
            if immediate_first and idx_pos < 2:
                rec = await asyncio.to_thread(aidx.compute_waveform_for_key_sync, rel_key, True)
                if rec:
                    canon_id = _canonical_item_key(rid, rec.get("subfolder") or "", rec["filename"])
                    updated.append({"id": canon_id, "waveform_peaks": rec.get("waveform_peaks") or []})
            else:
                pair = (rid, rel_key)
                if pair not in state["audio_waveform_priority"]:
                    state["audio_waveform_priority"].appendleft(pair)

        if updated:
            _broadcast_sse(
                "audio-waveform-progress",
                {**state["audio_waveform_status"], "updated": updated},
            )
        return web.json_response({"ok": True, "updated": updated})

    @routes.get("/api/audio/cover")
    async def api_audio_cover(request: web.Request) -> web.StreamResponse:
        root_id = request.rel_url.query.get("root_id", "")
        _, idx = _resolve_audio_indexer(root_id)
        if idx is None:
            return web.Response(status=404)
        filename = request.rel_url.query.get("filename", "")
        subfolder = request.rel_url.query.get("subfolder", "")
        cover_path = await idx.get_cover_path(subfolder, filename)
        if cover_path and os.path.isfile(cover_path):
            return web.FileResponse(cover_path, headers={"Cache-Control": "public, max-age=86400"})
        return web.Response(status=404)

    @routes.get("/api/audio/stream")
    async def api_audio_stream(request: web.Request) -> web.StreamResponse:
        root_id = request.rel_url.query.get("root_id", "")
        _, idx = _resolve_audio_indexer(root_id)
        if idx is None:
            return web.Response(status=404)
        filename = request.rel_url.query.get("filename", "")
        subfolder = request.rel_url.query.get("subfolder", "")
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.Response(status=404)

        _, ext = os.path.splitext(full_path)
        mime_type = AUDIO_MIME_MAP.get(ext.lower(), "application/octet-stream")
        try:
            file_size = await asyncio.to_thread(os.path.getsize, full_path)
        except OSError:
            return web.Response(status=404)
        range_hdr = (request.headers.get("Range") or "").strip()

        if not range_hdr or file_size <= 0:
            return web.FileResponse(
                full_path,
                headers={
                    "Accept-Ranges": "bytes",
                    "Content-Type": mime_type,
                    "Cache-Control": "no-cache",
                },
            )

        if not range_hdr.lower().startswith("bytes="):
            return web.Response(status=416, headers={"Content-Range": f"bytes */{file_size}"})

        spec = range_hdr[6:].split(",", 1)[0].strip()
        if "-" not in spec:
            return web.Response(status=416, headers={"Content-Range": f"bytes */{file_size}"})

        raw_start, raw_end = spec.split("-", 1)
        try:
            if raw_start == "":
                suffix_len = int(raw_end)
                if suffix_len <= 0:
                    raise ValueError("empty suffix")
                start = max(0, file_size - suffix_len)
                end = file_size - 1
            else:
                start = int(raw_start)
                end = int(raw_end) if raw_end else (file_size - 1)
        except ValueError:
            return web.Response(status=416, headers={"Content-Range": f"bytes */{file_size}"})

        if start < 0 or start >= file_size or end < start:
            return web.Response(status=416, headers={"Content-Range": f"bytes */{file_size}"})

        end = min(end, file_size - 1)
        length = end - start + 1

        resp = web.StreamResponse(
            status=206,
            reason="Partial Content",
            headers={
                "Content-Type": mime_type,
                "Accept-Ranges": "bytes",
                "Content-Range": f"bytes {start}-{end}/{file_size}",
                "Content-Length": str(length),
                "Cache-Control": "no-cache",
            },
        )
        await resp.prepare(request)

        chunk_size = 262144
        remaining = length
        fh = None
        try:
            fh = await asyncio.to_thread(open, full_path, "rb")
            await asyncio.to_thread(fh.seek, start)
            while remaining > 0:
                to_read = min(chunk_size, remaining)
                data = await asyncio.to_thread(fh.read, to_read)
                if not data:
                    break
                await resp.write(data)
                remaining -= len(data)
            await resp.write_eof()
        except (ConnectionError, OSError, asyncio.CancelledError):
            pass
        finally:
            if fh is not None:
                try:
                    await asyncio.to_thread(fh.close)
                except Exception:
                    pass
        return resp

    @routes.post("/api/audio/open-explorer")
    async def api_audio_open_explorer(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        root_id = str(body.get("root_id", ""))
        _, idx = _resolve_audio_indexer(root_id)
        if idx is None:
            return web.json_response({"ok": False, "error": "No music root folder configured"}, status=400)
        filename = str(body.get("filename", ""))
        subfolder = str(body.get("subfolder", ""))
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "Audio file not found"}, status=404)

        await asyncio.to_thread(reveal_in_explorer, full_path)
        return web.json_response({"ok": True})

    @routes.post("/api/open-external-url")
    async def api_open_external_url(request: web.Request) -> web.Response:
        import webbrowser
        from urllib.parse import urlparse, quote

        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        raw_url = str((body or {}).get("url") or "").strip()
        parsed = urlparse(raw_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return web.json_response({"ok": False, "error": "Invalid HTTP/HTTPS URL"}, status=400)
        try:
            await asyncio.to_thread(webbrowser.open, raw_url, 2)
            return web.json_response({"ok": True})
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)

    @routes.get("/api/audio/track-detail")
    async def api_audio_track_detail(request: web.Request) -> web.Response:
        q = request.rel_url.query
        rid, idx = _resolve_audio_indexer(str(q.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No music root folder configured"}, status=400)
        subfolder = str(q.get("subfolder") or "")
        filename = str(q.get("filename") or "")
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "Audio file not found"}, status=404)
        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        rel_key = idx.make_file_key(sub_norm, filename)
        cover_path = idx.cover_path_for_key(rel_key)
        detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        return web.json_response(
            {"ok": True, "detail": sanitize_json_value(detail)},
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/track-tags")
    async def api_audio_track_tags(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        rid, idx = _resolve_audio_indexer(str(body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No music root folder configured"}, status=400)
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        updates = body.get("updates")
        if not isinstance(updates, dict):
            return web.json_response({"ok": False, "error": "Missing updates payload"}, status=400)
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "Audio file not found"}, status=404)

        try:
            await asyncio.to_thread(
                write_audio_track_tags,
                full_path,
                updates,
                bool(body.get("preserve_mtime")),
            )
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)

        rec = await asyncio.to_thread(idx.refresh_single_track_sync, subfolder, filename)
        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        cover_path = idx.cover_path_for_key(idx.make_file_key(sub_norm, filename))
        detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": True,
                "track": _format_audio_record(rid, rec) if rec else None,
                "detail": sanitize_json_value(detail),
            },
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/track-cover")
    async def api_audio_track_cover(request: web.Request) -> web.Response:
        import base64 as _b64

        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        rid, idx = _resolve_audio_indexer(str(body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No music root folder configured"}, status=400)
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        action = str(body.get("action") or "set").strip().lower()
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "Audio file not found"}, status=404)

        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        cover_path = idx.cover_path_for_key(idx.make_file_key(sub_norm, filename))

        raw_img_bytes: Optional[bytes] = None
        if action != "remove":
            raw_b64 = str(body.get("image_b64") or "").strip()
            if "," in raw_b64 and raw_b64.startswith("data:"):
                raw_b64 = raw_b64.split(",", 1)[1]
            if not raw_b64:
                return web.json_response({"ok": False, "error": "No image data provided"}, status=400)
            if len(raw_b64) > 22 * 1024 * 1024:
                return web.json_response({"ok": False, "error": "Cover image exceeds 16 MB limit"}, status=413)
            try:
                raw_img_bytes = _b64.b64decode(raw_b64)
            except Exception:
                return web.json_response({"ok": False, "error": "Invalid base64 image"}, status=400)
            if len(raw_img_bytes) > 16 * 1024 * 1024:
                return web.json_response({"ok": False, "error": "Cover image exceeds 16 MB limit"}, status=413)

        try:
            await asyncio.to_thread(
                write_audio_track_cover,
                full_path,
                raw_img_bytes,
                cover_path,
                bool(body.get("preserve_mtime")),
            )
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)

        rec = await asyncio.to_thread(idx.refresh_single_track_sync, subfolder, filename)
        detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": True,
                "track": _format_audio_record(rid, rec) if rec else None,
                "detail": sanitize_json_value(detail),
            },
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/cover-extract-dialog")
    async def api_audio_cover_extract_dialog(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        _, idx = _resolve_audio_indexer(str(body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No music root folder configured"}, status=400)
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not await asyncio.to_thread(os.path.isfile, full_path):
            return web.json_response({"ok": False, "error": "Audio file not found"}, status=404)

        data, mime = await asyncio.to_thread(idx.get_raw_cover_sync, subfolder, filename)
        if not data:
            return web.json_response({"ok": False, "error": "No cover art embedded in track"}, status=404)

        mime_low = (mime or "").lower()
        ext = "png" if "png" in mime_low else "webp" if "webp" in mime_low else "jpg"
        stem = os.path.splitext(filename)[0] or "cover"
        default_name = f"{stem}_cover.{ext}"
        init_dir = os.path.dirname(full_path)
        res = await asyncio.to_thread(
            save_binary_windows_dialog,
            data,
            default_name,
            init_dir,
            default_ext=ext,
            dialog_title="Extract Cover Art",
        )
        return web.json_response(res)

    @routes.get("/api/audio/cover-download")
    async def api_audio_cover_download(request: web.Request) -> web.Response:
        q = request.rel_url.query
        _, idx = _resolve_audio_indexer(str(q.get("root_id") or ""))
        if idx is None:
            return web.Response(status=404)
        subfolder = str(q.get("subfolder") or "")
        filename = str(q.get("filename") or "")
        data, mime = await asyncio.to_thread(idx.get_raw_cover_sync, subfolder, filename)
        if not data:
            return web.Response(status=404)
        stem = os.path.splitext(filename)[0] or "cover"
        ext = "png" if "png" in (mime or "").lower() else "jpg"
        safe_name = f"{stem}_cover.{ext}".replace('"', "").replace("\r", "").replace("\n", "")
        ascii_name = safe_name.encode("ascii", "replace").decode("ascii")
        utf8_name = quote(safe_name, safe="")
        return web.Response(
            body=data,
            headers={
                "Content-Type": mime or "image/jpeg",
                "Content-Disposition": f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{utf8_name}",
            },
        )

    @routes.post("/api/audio/rename")
    async def api_audio_rename(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        rid, idx = _resolve_audio_indexer(str(body.get("root_id") or ""))
        if idx is None:
            return web.json_response({"ok": False, "error": "No music root folder configured"}, status=400)
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        new_stem = str(body.get("new_stem") or "").strip().rstrip(". ")
        if (
            not new_stem
            or new_stem in (".", "..")
            or any((ord(ch) < 32 or ch in '<>:"/\\|?*') for ch in new_stem)
            or _is_reserved_win_name(new_stem)
        ):
            return web.json_response({"ok": False, "error": "Invalid or reserved filename"}, status=400)

        old_full = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not old_full or not await asyncio.to_thread(os.path.isfile, old_full):
            return web.json_response({"ok": False, "error": "Audio file not found"}, status=404)

        _, orig_ext = os.path.splitext(filename)
        new_filename = f"{new_stem}{orig_ext}"
        if new_filename == filename:
            return web.json_response({"ok": False, "error": "Filename unchanged"}, status=400)
        new_full = idx.resolve_safe_path(subfolder, new_filename, require_supported_ext=True)
        if not new_full:
            return web.json_response({"ok": False, "error": "Invalid target path"}, status=400)
        if os.path.normcase(old_full) != os.path.normcase(new_full) and await asyncio.to_thread(os.path.exists, new_full):
            return web.json_response({"ok": False, "error": f'"{new_filename}" already exists in this folder'}, status=409)

        def _locked_rename() -> None:
            with _get_audio_file_lock(old_full):
                _safe_rename_windows(old_full, new_full)
                _move_companion_lrc_sync(old_full, new_full, True)

        try:
            await asyncio.to_thread(_locked_rename)
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)

        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        old_rel_key = idx.make_file_key(sub_norm, filename)
        old_id = _canonical_item_key(rid, sub_norm, filename)
        rec = await asyncio.to_thread(idx.refresh_single_track_sync, sub_norm, new_filename, old_rel_key)
        cover_path = idx.cover_path_for_key(idx.make_file_key(sub_norm, new_filename))
        detail = await asyncio.to_thread(read_audio_track_detail, new_full, cover_path)
        await _sync_watcher_baseline()
        return web.json_response(
            {
                "ok": True,
                "old_id": old_id,
                "track": _format_audio_record(rid, rec) if rec else None,
                "detail": sanitize_json_value(detail),
            },
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/suno-complete")
    async def api_audio_suno_complete(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        url_or_id = str(body.get("url") or "").strip()
        if not url_or_id:
            return web.json_response({"ok": False, "error": "Missing Suno URL or Song ID"}, status=400)
        include_cover = bool(body.get("include_cover", True))
        res = await asyncio.to_thread(fetch_suno_song_metadata, url_or_id, include_cover)
        status_code = 200 if res.get("ok") else 400
        return web.json_response(
            sanitize_json_value(res),
            status=status_code,
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.get("/api/audio/suno-auth/status")
    async def api_audio_suno_auth_status(_request: web.Request) -> web.Response:
        if on_suno_auth is None:
            return web.json_response({"ok": True, "desktop": False, "connected": False})
        res = await asyncio.to_thread(on_suno_auth, {"action": "status"})
        return web.json_response(res if isinstance(res, dict) else {"ok": False, "desktop": True})

    @routes.post("/api/audio/suno-auth/connect")
    async def api_audio_suno_auth_connect(_request: web.Request) -> web.Response:
        if on_suno_auth is None:
            return web.json_response({"ok": False, "desktop": False, "error": "Available in Desktop App"}, status=400)
        res = await asyncio.to_thread(on_suno_auth, {"action": "connect"})
        return web.json_response(res if isinstance(res, dict) else {"ok": False, "desktop": True})

    @routes.post("/api/audio/suno-auth/disconnect")
    async def api_audio_suno_auth_disconnect(_request: web.Request) -> web.Response:
        if on_suno_auth is None:
            return web.json_response({"ok": True, "desktop": False, "connected": False})
        res = await asyncio.to_thread(on_suno_auth, {"action": "disconnect"})
        return web.json_response(res if isinstance(res, dict) else {"ok": False, "desktop": True})

    def _resolve_track_file_and_cover(body: dict) -> tuple[str, str, str, str, str | None, str | None]:
        """Resolve (root_id, subfolder, filename, full_path, cover_path, err_msg) for audio routes."""
        rid, idx = _resolve_audio_indexer(str(body.get("root_id") or ""))
        if idx is None:
            return rid, "", "", "", None, "No music root folder configured"
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return rid, subfolder, filename, "", None, "Audio file not found"
        sub_norm = subfolder.replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        rel_key = idx.make_file_key(sub_norm, filename)
        cover_path = idx.cover_path_for_key(rel_key)
        return rid, subfolder, filename, full_path, cover_path, None

    @routes.post("/api/audio/suno-lrc-fetch")
    async def api_audio_suno_lrc_fetch(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        _, _sub, filename, full_path, cover_path, err_msg = await asyncio.to_thread(
            _resolve_track_file_and_cover, body
        )
        if err_msg:
            return web.json_response({"ok": False, "error": err_msg}, status=404 if "not found" in err_msg else 400)

        url_or_id = str(body.get("url") or "").strip()
        bearer = str(body.get("token") or "").strip()
        if not bearer:
            if on_suno_auth is None:
                return web.json_response({"ok": False, "desktop": False, "needs_auth": True, "error": "Suno sign-in requires the Desktop App (or import an .lrc file manually)"}, status=400)
            tok_res = await asyncio.to_thread(on_suno_auth, {"action": "token"})
            if not isinstance(tok_res, dict) or not tok_res.get("ok") or not tok_res.get("token"):
                return web.json_response(
                    tok_res if isinstance(tok_res, dict) else {"ok": False, "needs_auth": True, "error": "Suno sign-in required"},
                    status=401 if (isinstance(tok_res, dict) and tok_res.get("needs_auth")) else 400,
                )
            bearer = str(tok_res["token"])

        detail_now = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        url_candidate = url_or_id or str(detail_now.get("source_url") or "")
        res = await asyncio.to_thread(
            fetch_suno_aligned_lyrics,
            url_candidate,
            bearer,
            str(detail_now.get("title") or os.path.splitext(filename)[0]),
            str(detail_now.get("artist") or ""),
        )
        if not res.get("ok"):
            return web.json_response(res, status=401 if res.get("needs_auth") else 400)

        written = await asyncio.to_thread(write_sidecar_lrc_for_track, full_path, res["lrc_text"], True)
        updated_detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        return web.json_response(
            sanitize_json_value({
                "ok": True,
                "lrc_filename": written.get("lrc_filename"),
                "line_count": res.get("line_count", 0),
                "word_count": res.get("word_count", 0),
                "detail": updated_detail,
            }),
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/lrc/import")
    async def api_audio_lrc_import(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        _, _sub, filename, full_path, cover_path, err_msg = await asyncio.to_thread(
            _resolve_track_file_and_cover, body
        )
        if err_msg:
            return web.json_response({"ok": False, "error": err_msg}, status=404 if "not found" in err_msg else 400)

        detail_now = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        try:
            lrc_text, line_count, word_count = normalize_lrc_or_suno_json(
                str(body.get("lrc_text") or ""),
                title=str(detail_now.get("title") or os.path.splitext(filename)[0]),
                artist=str(detail_now.get("artist") or ""),
            )
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)

        written = await asyncio.to_thread(write_sidecar_lrc_for_track, full_path, lrc_text)
        updated_detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        return web.json_response(
            sanitize_json_value({
                "ok": True,
                "lrc_filename": written.get("lrc_filename"),
                "line_count": line_count,
                "word_count": word_count,
                "detail": updated_detail,
            }),
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/lrc/offset")
    async def api_audio_lrc_offset(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        _, _sub, _fn, full_path, cover_path, err_msg = await asyncio.to_thread(
            _resolve_track_file_and_cover, body
        )
        if err_msg:
            return web.json_response({"ok": False, "error": err_msg}, status=404 if "not found" in err_msg else 400)

        try:
            offset_ms = int(round(float(body.get("offset_ms", 0))))
        except (TypeError, ValueError):
            return web.json_response({"ok": False, "error": "Invalid offset_ms value"}, status=400)

        try:
            res = await asyncio.to_thread(set_sidecar_lrc_offset, full_path, offset_ms)
        except FileNotFoundError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=404)
        except Exception as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)

        updated_detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        return web.json_response(
            sanitize_json_value({
                "ok": True,
                "offset_ms": res.get("offset_ms", 0),
                "lrc_filename": res.get("lrc_filename", ""),
                "detail": updated_detail,
            }),
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.post("/api/audio/lrc/delete")
    async def api_audio_lrc_delete(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        _, _sub, _fn, full_path, cover_path, err_msg = await asyncio.to_thread(
            _resolve_track_file_and_cover, body
        )
        if err_msg:
            return web.json_response({"ok": False, "error": err_msg}, status=404 if "not found" in err_msg else 400)

        del_res = await asyncio.to_thread(delete_sidecar_lrc_for_track, full_path)
        updated_detail = await asyncio.to_thread(read_audio_track_detail, full_path, cover_path)
        return web.json_response(
            sanitize_json_value({**del_res, "detail": updated_detail}),
            dumps=lambda obj: json.dumps(obj, allow_nan=False),
        )

    @routes.get("/api/audio/playlists")
    async def api_audio_playlists_list(request: web.Request) -> web.Response:
        playlists = await asyncio.to_thread(_load_audio_playlists)
        return web.json_response({"ok": True, "playlists": playlists})

    @routes.post("/api/audio/playlists")
    async def api_audio_playlists_create(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        name = str(body.get("name") or "").strip()[:120]
        if not name:
            return web.json_response({"ok": False, "error": "Playlist name is required"}, status=400)
        description = str(body.get("description") or "").strip()[:500]
        track_ids = _normalize_playlist_track_ids(body.get("track_ids"))
        now_ts = int(time.time() * 1000)
        created = {
            "id": f"pl_{now_ts}_{secrets.token_hex(3)}",
            "name": name,
            "description": description,
            "track_ids": track_ids,
            "created_at": now_ts,
            "updated_at": now_ts,
        }

        def _create_sync():
            with _PLAYLISTS_LOCK:
                pls = _load_audio_playlists_unlocked(strict=True)
                pls.insert(0, created)
                _save_audio_playlists_unlocked(pls)
                return pls

        try:
            all_pls = await asyncio.to_thread(_create_sync)
        except RuntimeError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        return web.json_response({"ok": True, "playlist": created, "playlists": all_pls})

    @routes.put("/api/audio/playlists/{playlist_id}")
    async def api_audio_playlists_update(request: web.Request) -> web.Response:
        playlist_id = str(request.match_info.get("playlist_id") or "").strip()
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)

        def _update_sync():
            with _PLAYLISTS_LOCK:
                pls = _load_audio_playlists_unlocked(strict=True)
                target = next((p for p in pls if p["id"] == playlist_id), None)
                if target is None:
                    return None, pls
                if "name" in body:
                    new_name = str(body.get("name") or "").strip()[:120]
                    if not new_name:
                        raise ValueError("Playlist name cannot be empty")
                    target["name"] = new_name
                if "description" in body:
                    target["description"] = str(body.get("description") or "").strip()[:500]
                if "track_ids" in body:
                    target["track_ids"] = _normalize_playlist_track_ids(body.get("track_ids"))
                target["updated_at"] = int(time.time() * 1000)
                pls.sort(key=lambda x: x.get("updated_at", 0), reverse=True)
                _save_audio_playlists_unlocked(pls)
                return target, pls

        try:
            updated, all_pls = await asyncio.to_thread(_update_sync)
        except ValueError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=400)
        except RuntimeError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        if updated is None:
            return web.json_response({"ok": False, "error": "Playlist not found"}, status=404)
        return web.json_response({"ok": True, "playlist": updated, "playlists": all_pls})

    @routes.post("/api/audio/playlists/{playlist_id}/tracks")
    async def api_audio_playlists_modify_tracks(request: web.Request) -> web.Response:
        playlist_id = str(request.match_info.get("playlist_id") or "").strip()
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        add_ids = _normalize_playlist_track_ids(body.get("add"))
        remove_set = set(_normalize_playlist_track_ids(body.get("remove")))

        def _modify_sync():
            with _PLAYLISTS_LOCK:
                pls = _load_audio_playlists_unlocked(strict=True)
                target = next((p for p in pls if p["id"] == playlist_id), None)
                if target is None:
                    return None, pls, 0, 0
                cur = list(target.get("track_ids") or [])
                removed_count = 0
                if remove_set:
                    next_cur = [tid for tid in cur if tid not in remove_set]
                    removed_count = len(cur) - len(next_cur)
                    cur = next_cur
                existing = set(cur)
                added_count = 0
                for tid in add_ids:
                    if tid not in existing:
                        cur.append(tid)
                        existing.add(tid)
                        added_count += 1
                target["track_ids"] = cur
                target["updated_at"] = int(time.time() * 1000)
                pls.sort(key=lambda x: x.get("updated_at", 0), reverse=True)
                _save_audio_playlists_unlocked(pls)
                return target, pls, added_count, removed_count

        try:
            updated, all_pls, added_count, removed_count = await asyncio.to_thread(_modify_sync)
        except RuntimeError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        if updated is None:
            return web.json_response({"ok": False, "error": "Playlist not found"}, status=404)
        return web.json_response(
            {
                "ok": True,
                "playlist": updated,
                "playlists": all_pls,
                "added_count": added_count,
                "removed_count": removed_count,
            }
        )

    @routes.delete("/api/audio/playlists/{playlist_id}")
    async def api_audio_playlists_delete(request: web.Request) -> web.Response:
        playlist_id = str(request.match_info.get("playlist_id") or "").strip()

        def _delete_sync():
            with _PLAYLISTS_LOCK:
                pls = _load_audio_playlists_unlocked(strict=True)
                remaining = [p for p in pls if p["id"] != playlist_id]
                if len(remaining) == len(pls):
                    return False, pls
                _save_audio_playlists_unlocked(remaining)
                return True, remaining

        try:
            deleted, remaining = await asyncio.to_thread(_delete_sync)
        except RuntimeError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        if not deleted:
            return web.json_response({"ok": False, "error": "Playlist not found"}, status=404)
        return web.json_response({"ok": True, "deleted_id": playlist_id, "playlists": remaining})

    @routes.post("/api/audio/playlists/migrate-ids")
    async def api_audio_playlists_migrate_ids(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        raw_moves = body.get("moves")
        id_map: dict[str, str] = {}
        if isinstance(raw_moves, list):
            for pair in raw_moves:
                if isinstance(pair, (list, tuple)) and len(pair) >= 2:
                    old_id = str(pair[0] or "").strip()
                    new_id = str(pair[1] or "").strip()
                    if old_id and new_id and old_id != new_id:
                        id_map[old_id] = new_id
        if not id_map:
            pls = await asyncio.to_thread(_load_audio_playlists)
            return web.json_response({"ok": True, "updated": 0, "playlists": pls})

        def _migrate_sync():
            with _PLAYLISTS_LOCK:
                pls = _load_audio_playlists_unlocked(strict=True)
                updated_cnt = 0
                now_ts = int(time.time() * 1000)
                for pl in pls:
                    cur_ids = pl.get("track_ids") or []
                    mapped = [id_map.get(tid, tid) for tid in cur_ids]
                    deduped = _normalize_playlist_track_ids(mapped)
                    if deduped != cur_ids:
                        pl["track_ids"] = deduped
                        pl["updated_at"] = now_ts
                        updated_cnt += 1
                if updated_cnt > 0:
                    pls.sort(key=lambda x: x.get("updated_at", 0), reverse=True)
                    _save_audio_playlists_unlocked(pls)
                return updated_cnt, pls

        try:
            updated_cnt, all_pls = await asyncio.to_thread(_migrate_sync)
        except RuntimeError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        return web.json_response({"ok": True, "updated": updated_cnt, "playlists": all_pls})

    def _list_watermark_assets() -> list[str]:
        if not os.path.isdir(WATERMARK_ASSETS_DIR):
            return []
        exts = {".png", ".webp", ".jpg", ".jpeg"}
        return sorted(
            fn
            for fn in os.listdir(WATERMARK_ASSETS_DIR)
            if os.path.isfile(os.path.join(WATERMARK_ASSETS_DIR, fn))
            and os.path.splitext(fn)[1].lower() in exts
        )

    @routes.get("/api/watermarks")
    async def api_watermarks_get(request: web.Request) -> web.Response:
        store = await asyncio.to_thread(load_watermarks_store, WATERMARKS_PATH)
        fonts = await asyncio.to_thread(list_available_fonts)
        assets = await asyncio.to_thread(_list_watermark_assets)
        return web.json_response({"ok": True, "store": store, "fonts": fonts, "assets": assets})

    @routes.post("/api/watermarks/presets")
    async def api_watermarks_create(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        created = sanitize_watermark_preset(body, existing_id="")
        if created is None:
            return web.json_response({"ok": False, "error": "Invalid preset payload"}, status=400)

        def _create_sync():
            with _WATERMARKS_LOCK:
                st = load_watermarks_store(WATERMARKS_PATH)
                st["presets"].insert(0, created)
                if body.get("set_active"):
                    st["active_id"] = created["id"]
                return save_watermarks_store(WATERMARKS_PATH, st)

        saved = await asyncio.to_thread(_create_sync)
        return web.json_response({"ok": True, "preset": created, "store": saved})

    @routes.put("/api/watermarks/presets/{preset_id}")
    async def api_watermarks_update(request: web.Request) -> web.Response:
        preset_id = str(request.match_info.get("preset_id") or "").strip()
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)

        def _update_sync():
            with _WATERMARKS_LOCK:
                st = load_watermarks_store(WATERMARKS_PATH)
                idx_found = next((i for i, p in enumerate(st["presets"]) if p["id"] == preset_id), -1)
                if idx_found < 0:
                    return None, st
                merged = dict(st["presets"][idx_found])
                if isinstance(body, dict):
                    merged.update({k: v for k, v in body.items() if k != "id"})
                merged["updated_at"] = int(time.time() * 1000)
                clean = sanitize_watermark_preset(merged, existing_id=preset_id)
                st["presets"][idx_found] = clean
                if isinstance(body, dict) and body.get("set_active"):
                    st["active_id"] = preset_id
                saved = save_watermarks_store(WATERMARKS_PATH, st)
                return clean, saved

        updated, saved_store = await asyncio.to_thread(_update_sync)
        if updated is None:
            return web.json_response({"ok": False, "error": "Preset not found"}, status=404)
        return web.json_response({"ok": True, "preset": updated, "store": saved_store})

    @routes.delete("/api/watermarks/presets/{preset_id}")
    async def api_watermarks_delete(request: web.Request) -> web.Response:
        preset_id = str(request.match_info.get("preset_id") or "").strip()

        def _delete_sync():
            with _WATERMARKS_LOCK:
                st = load_watermarks_store(WATERMARKS_PATH)
                if len(st["presets"]) <= 1:
                    return "last", st
                remaining = [p for p in st["presets"] if p["id"] != preset_id]
                if len(remaining) == len(st["presets"]):
                    return "missing", st
                st["presets"] = remaining
                return "ok", save_watermarks_store(WATERMARKS_PATH, st)

        status_flag, saved_store = await asyncio.to_thread(_delete_sync)
        if status_flag == "missing":
            return web.json_response({"ok": False, "error": "Preset not found"}, status=404)
        if status_flag == "last":
            return web.json_response({"ok": False, "error": "Cannot delete the last watermark preset"}, status=400)
        return web.json_response({"ok": True, "deleted_id": preset_id, "store": saved_store})

    @routes.post("/api/watermarks/active")
    async def api_watermarks_set_active(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        pid = str((body or {}).get("id") or "").strip()

        def _active_sync():
            with _WATERMARKS_LOCK:
                st = load_watermarks_store(WATERMARKS_PATH)
                if not any(p["id"] == pid for p in st["presets"]):
                    return None
                st["active_id"] = pid
                return save_watermarks_store(WATERMARKS_PATH, st)

        saved = await asyncio.to_thread(_active_sync)
        if saved is None:
            return web.json_response({"ok": False, "error": "Preset not found"}, status=404)
        return web.json_response({"ok": True, "store": saved})

    @routes.post("/api/watermarks/logo")
    async def api_watermarks_logo_upload(request: web.Request) -> web.Response:
        raw_name = str(request.rel_url.query.get("name") or "logo")
        stem = re.sub(r"[^A-Za-z0-9_-]+", "_", os.path.splitext(os.path.basename(raw_name))[0]).strip("_")[:28] or "logo"
        max_bytes = 16 * 1024 * 1024
        chunks: list[bytes] = []
        total = 0
        async for chunk in request.content.iter_chunked(64 * 1024):
            total += len(chunk)
            if total > max_bytes:
                return web.json_response({"ok": False, "error": "Logo file is larger than 16 MB"}, status=413)
            chunks.append(chunk)
        data = b"".join(chunks)
        if not data:
            return web.json_response({"ok": False, "error": "Empty upload"}, status=400)

        def _store_logo_sync() -> str:
            from PIL import Image as _PILImage

            with _PILImage.open(io.BytesIO(data)) as im:
                im.load()
                rgba = im.convert("RGBA")
            longest = max(rgba.size)
            if longest > 1600:
                scale = 1600.0 / float(longest)
                rgba = rgba.resize(
                    (max(1, int(round(rgba.width * scale))), max(1, int(round(rgba.height * scale)))),
                    _PILImage.Resampling.LANCZOS,
                )
            fname = f"{stem}_{secrets.token_hex(3)}.png"
            os.makedirs(WATERMARK_ASSETS_DIR, exist_ok=True)
            rgba.save(os.path.join(WATERMARK_ASSETS_DIR, fname), format="PNG")
            return fname

        try:
            fname = await asyncio.to_thread(_store_logo_sync)
        except Exception:
            return web.json_response({"ok": False, "error": "File is not a readable image"}, status=400)
        assets = await asyncio.to_thread(_list_watermark_assets)
        return web.json_response({"ok": True, "filename": fname, "assets": assets})

    @routes.get("/api/watermarks/logo/{filename}")
    async def api_watermarks_logo_get(request: web.Request) -> web.StreamResponse:
        fname = os.path.basename(str(request.match_info.get("filename") or ""))
        full = os.path.join(WATERMARK_ASSETS_DIR, fname)
        if not fname or not os.path.isfile(full):
            return web.Response(status=404)
        return web.FileResponse(full)

    @routes.delete("/api/watermarks/logo/{filename}")
    async def api_watermarks_logo_delete(request: web.Request) -> web.Response:
        fname = os.path.basename(str(request.match_info.get("filename") or ""))
        full = os.path.join(WATERMARK_ASSETS_DIR, fname)
        if not fname or not os.path.isfile(full):
            return web.json_response({"ok": False, "error": "Logo not found"}, status=404)
        try:
            os.remove(full)
        except OSError as exc:
            return web.json_response({"ok": False, "error": str(exc)}, status=500)
        assets = await asyncio.to_thread(_list_watermark_assets)
        return web.json_response({"ok": True, "assets": assets})

    @routes.post("/api/watermarks/render")
    async def api_watermarks_render(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)

        root_id = str(body.get("root_id") or "")
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        _, idx = _resolve_indexer(root_id)
        if idx is None:
            return web.json_response({"ok": False, "error": "Root not found"}, status=404)
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return web.json_response({"ok": False, "error": "Image file not found"}, status=404)
        if os.path.splitext(full_path)[1].lower() in SUPPORTED_VIDEO_EXTS:
            return web.json_response({"ok": False, "error": "Watermarks are supported for images only"}, status=400)

        out_fmt = str(body.get("format") or "png").strip().lower()
        if out_fmt not in ("png", "jpg", "jpeg", "webp"):
            out_fmt = "png"
        try:
            max_dim = max(0, min(4096, int(body.get("max_dim") or 0)))
        except (TypeError, ValueError):
            max_dim = 0
        preview_bg = str(body.get("background") or "").strip().lower()
        if preview_bg not in ("dark", "bright"):
            preview_bg = ""

        preset_override = body.get("preset")
        preset_id = str(body.get("preset_id") or "").strip()
        if isinstance(preset_override, dict):
            chosen_preset = sanitize_watermark_preset(preset_override)
        else:
            st = await asyncio.to_thread(load_watermarks_store, WATERMARKS_PATH)
            presets_list = st.get("presets") or default_starter_presets()
            target_id = preset_id or st.get("active_id")
            chosen_preset = next(
                (p for p in presets_list if p["id"] == target_id),
                presets_list[0],
            )

        try:
            raw_bytes = await asyncio.to_thread(
                apply_watermark_to_path,
                full_path,
                chosen_preset,
                assets_dir=WATERMARK_ASSETS_DIR,
                max_dim=max_dim,
                out_format=out_fmt,
                background=preview_bg,
            )
        except Exception as exc:
            return web.json_response({"ok": False, "error": f"Watermark render failed: {exc}"}, status=500)

        mime = (
            "image/jpeg"
            if out_fmt in ("jpg", "jpeg")
            else "image/webp"
            if out_fmt == "webp"
            else "image/png"
        )
        safe_hdr = re.sub(r"[^\w .\-@+()]+", "", str(chosen_preset.get("name") or "Watermark"), flags=re.ASCII)[:80]
        return web.Response(
            body=raw_bytes,
            content_type=mime,
            headers={
                "Cache-Control": "no-store",
                "X-Watermark-Preset": safe_hdr,
            },
        )

    @routes.get("/api/watermarks/crest-preview")
    async def api_watermarks_crest_preview(request: web.Request) -> web.Response:
        from backend.watermark import _render_crest_logo

        color = str(request.rel_url.query.get("color") or "#ffffff").strip()
        def _build() -> bytes:
            im = _render_crest_logo(240, color)
            buf = io.BytesIO()
            im.save(buf, format="PNG")
            return buf.getvalue()

        raw = await asyncio.to_thread(_build)
        return web.Response(body=raw, content_type="image/png", headers={"Cache-Control": "no-store"})

    def _pick_wm_preset(preset_override, preset_id: str) -> dict:
        if isinstance(preset_override, dict):
            res = sanitize_watermark_preset(preset_override)
            if res:
                return res
        st = load_watermarks_store(WATERMARKS_PATH)
        presets_list = st.get("presets") or default_starter_presets()
        target_id = str(preset_id or st.get("active_id") or "").strip()
        return next((p for p in presets_list if p["id"] == target_id), presets_list[0])

    def _export_one_wm_sync(src_path: str, preset_dict: dict) -> str:
        raw_bytes = apply_watermark_to_path(
            src_path,
            preset_dict,
            assets_dir=WATERMARK_ASSETS_DIR,
            max_dim=0,
            out_format="png",
            background="",
        )
        parent_dir = os.path.dirname(src_path)
        stem = os.path.splitext(os.path.basename(src_path))[0]
        out_dir = os.path.join(parent_dir, "watermark")
        os.makedirs(out_dir, exist_ok=True)
        out_path = os.path.join(out_dir, f"{stem}_wm.png")
        tmp_path = f"{out_path}.{os.getpid()}.{uuid.uuid4().hex[:6]}.hm_tmp_wm"
        try:
            with open(tmp_path, "wb") as f:
                f.write(raw_bytes)
            os.replace(tmp_path, out_path)
        finally:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
        return out_path

    @routes.post("/api/watermarks/export")
    async def api_watermarks_export(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)

        root_id = str(body.get("root_id") or "")
        subfolder = str(body.get("subfolder") or "")
        filename = str(body.get("filename") or "")
        _, idx = _resolve_indexer(root_id)
        if idx is None:
            return web.json_response({"ok": False, "error": "Root not found"}, status=404)
        full_path = idx.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return web.json_response({"ok": False, "error": "Image file not found"}, status=404)
        if os.path.splitext(full_path)[1].lower() in SUPPORTED_VIDEO_EXTS:
            return web.json_response({"ok": False, "error": "Watermarks are supported for images only"}, status=400)
        ext = os.path.splitext(full_path)[1].lower()
        if ext in (".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v"):
            return web.json_response({"ok": False, "error": "Watermarks support images only"}, status=400)

        chosen = await asyncio.to_thread(_pick_wm_preset, body.get("preset"), str(body.get("preset_id") or ""))
        try:
            out_path = await asyncio.to_thread(_export_one_wm_sync, full_path, chosen)
        except Exception as exc:
            return web.json_response({"ok": False, "error": f"Export failed: {exc}"}, status=500)
        return web.json_response({
            "ok": True,
            "saved_path": out_path,
            "saved_name": os.path.basename(out_path),
            "folder_name": "watermark",
        })

    wm_batch_state: dict[str, object] = {
        "active": False,
        "done": 0,
        "total": 0,
        "saved": 0,
        "failed": 0,
        "current": "",
        "target_label": "",
        "error": "",
    }
    wm_batch_task: asyncio.Task | None = None

    @routes.get("/api/watermarks/batch/status")
    async def api_watermarks_batch_status(_request: web.Request) -> web.Response:
        return web.json_response({"ok": True, **wm_batch_state})

    @routes.post("/api/watermarks/batch/start")
    async def api_watermarks_batch_start(request: web.Request) -> web.Response:
        nonlocal wm_batch_task
        if wm_batch_state.get("active"):
            return web.json_response({"ok": False, "error": "A watermark batch is already running"}, status=409)
        wm_batch_state["active"] = True
        started_task = False
        try:
            try:
                body = await request.json()
            except Exception:
                return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
            if not isinstance(body, dict):
                return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)

            mode = str(body.get("mode") or "items").strip().lower()
            preset_id = str(body.get("preset_id") or "").strip()
            chosen = await asyncio.to_thread(_pick_wm_preset, body.get("preset"), preset_id)

            video_exts = {".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v"}
            img_exts = {".png", ".jpg", ".jpeg", ".webp", ".avif", ".bmp", ".tiff", ".tif"}
            jobs: list[str] = []
            target_label = "Selected Images"

            if mode == "folder":
                root_id = str(body.get("root_id") or "")
                clean_sub = _clean_subfolder(body.get("subfolder", ""))
                if clean_sub is None:
                    return web.json_response({"ok": False, "error": "Invalid folder path"}, status=400)
                _, idx = _resolve_indexer(root_id)
                if idx is None:
                    return web.json_response({"ok": False, "error": "Root not found"}, status=404)
                folder_path = _resolve_safe_dir(idx, clean_sub)
                if not folder_path or not os.path.isdir(folder_path):
                    return web.json_response({"ok": False, "error": "Folder not found"}, status=404)
                target_label = os.path.basename(folder_path) or clean_sub or "Folder"
                try:
                    def _scan_wm_dir() -> list[str]:
                        found: list[str] = []
                        with os.scandir(folder_path) as it:
                            for entry in it:
                                if not entry.is_file(follow_symlinks=False):
                                    continue
                                ext = os.path.splitext(entry.name)[1].lower()
                                if ext in img_exts and ext not in video_exts:
                                    found.append(entry.path)
                        found.sort()
                        return found

                    jobs = await asyncio.to_thread(_scan_wm_dir)
                except OSError as exc:
                    return web.json_response({"ok": False, "error": str(exc)}, status=500)
            else:
                raw_items = body.get("items") or []
                if not isinstance(raw_items, list) or not raw_items:
                    return web.json_response({"ok": False, "error": "No images selected"}, status=400)
                for it in raw_items:
                    if not isinstance(it, dict):
                        continue
                    _, idx = _resolve_indexer(str(it.get("root_id") or ""))
                    if idx is None:
                        continue
                    p = idx.resolve_safe_path(str(it.get("subfolder") or ""), str(it.get("filename") or ""), require_supported_ext=True)
                    if p and os.path.isfile(p) and os.path.splitext(p)[1].lower() not in video_exts:
                        jobs.append(p)
                target_label = f"{len(jobs)} Selected Images"

            if not jobs:
                return web.json_response({"ok": False, "error": "No watermarkable images found"}, status=400)

            wm_batch_state.update({
                "active": True,
                "done": 0,
                "total": len(jobs),
                "saved": 0,
                "failed": 0,
                "current": os.path.basename(jobs[0]),
                "target_label": target_label,
                "error": "",
            })

            async def _run_batch() -> None:
                try:
                    for i, src_path in enumerate(jobs):
                        wm_batch_state["current"] = os.path.basename(src_path)
                        try:
                            await asyncio.to_thread(_export_one_wm_sync, src_path, chosen)
                            wm_batch_state["saved"] = int(wm_batch_state["saved"]) + 1
                        except Exception as exc:
                            wm_batch_state["failed"] = int(wm_batch_state["failed"]) + 1
                            wm_batch_state["error"] = str(exc)
                        wm_batch_state["done"] = i + 1
                finally:
                    wm_batch_state["active"] = False

            wm_batch_task = asyncio.create_task(_run_batch())
            state["wm_batch_task"] = wm_batch_task
            started_task = True
            return web.json_response({"ok": True, "total": len(jobs), "target_label": target_label})
        finally:
            if not started_task:
                wm_batch_state["active"] = False

    @routes.get("/api/visualfx/presets")
    async def api_visualfx_presets_list(_request: web.Request) -> web.Response:
        store = await asyncio.to_thread(_load_vfx_store)
        return web.json_response({"ok": True, "store": store})

    @routes.post("/api/visualfx/presets")
    async def api_visualfx_presets_create(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        new_id = f"vfx_{secrets.token_hex(4)}"
        created = _sanitize_vfx_preset(body, existing_id=new_id)
        if not created:
            return web.json_response({"ok": False, "error": "Invalid preset"}, status=400)

        def _do_create(st: dict) -> dict:
            st["presets"].append(created)
            st["active_id"] = created["id"]
            return created

        _, saved = await asyncio.to_thread(_mutate_vfx_store, _do_create)
        return web.json_response({"ok": True, "preset": created, "store": saved})

    @routes.put("/api/visualfx/presets/{preset_id}")
    async def api_visualfx_presets_update(request: web.Request) -> web.Response:
        pid = str(request.match_info.get("preset_id") or "").strip()
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        updated = _sanitize_vfx_preset(body, existing_id=pid)
        if not updated:
            return web.json_response({"ok": False, "error": "Invalid preset"}, status=400)

        def _do_update(st: dict) -> bool:
            for i, p in enumerate(st["presets"]):
                if p["id"] == pid:
                    st["presets"][i] = updated
                    return True
            return False

        replaced, saved = await asyncio.to_thread(_mutate_vfx_store, _do_update)
        if not replaced:
            return web.json_response({"ok": False, "error": "Preset not found"}, status=404)
        return web.json_response({"ok": True, "preset": updated, "store": saved})

    @routes.delete("/api/visualfx/presets/{preset_id}")
    async def api_visualfx_presets_delete(request: web.Request) -> web.Response:
        pid = str(request.match_info.get("preset_id") or "").strip()

        def _do_delete(st: dict) -> str:
            if len(st["presets"]) <= 1:
                return "last"
            remaining = [p for p in st["presets"] if p["id"] != pid]
            if len(remaining) == len(st["presets"]):
                return "missing"
            st["presets"] = remaining
            return "ok"

        status_flag, saved = await asyncio.to_thread(_mutate_vfx_store, _do_delete)
        if status_flag == "last":
            return web.json_response({"ok": False, "error": "Cannot delete the last preset"}, status=400)
        if status_flag == "missing":
            return web.json_response({"ok": False, "error": "Preset not found"}, status=404)
        return web.json_response({"ok": True, "store": saved})

    @routes.post("/api/visualfx/active")
    async def api_visualfx_active(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        pid = str((body or {}).get("id") or "").strip()

        def _do_active(st: dict) -> bool:
            if not any(p["id"] == pid for p in st["presets"]):
                return False
            st["active_id"] = pid
            return True

        found, saved = await asyncio.to_thread(_mutate_vfx_store, _do_active)
        if not found:
            return web.json_response({"ok": False, "error": "Preset not found"}, status=404)
        return web.json_response({"ok": True, "store": saved})

    @routes.get("/api/visualfx/perf-log")
    async def api_visualfx_perf_get(_request: web.Request) -> web.Response:
        entries = await asyncio.to_thread(_read_vfx_perf_log)
        return web.json_response({"ok": True, "count": len(entries), "entries": entries})

    @routes.post("/api/visualfx/perf-log")
    async def api_visualfx_perf_append(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Invalid JSON"}, status=400)
        entries = (body or {}).get("entries") if isinstance(body, dict) else None
        if not isinstance(entries, list):
            return web.json_response({"ok": False, "error": "Expected entries list"}, status=400)
        count = await asyncio.to_thread(_append_vfx_perf_log, entries)
        return web.json_response({"ok": True, "count": count})

    @routes.delete("/api/visualfx/perf-log")
    async def api_visualfx_perf_delete(_request: web.Request) -> web.Response:
        await asyncio.to_thread(_clear_vfx_perf_log)
        return web.json_response({"ok": True, "count": 0})

    @routes.get("/api/duplicates")
    async def api_duplicates(request: web.Request) -> web.Response:
        """Exact byte-level duplicate finder (size -> edge bytes -> cached streaming SHA-256)."""
        t0 = time.perf_counter()
        force_rehash = str(request.rel_url.query.get("force", "")).lower() in ("1", "true", "yes")

        def _scan_world_entries(entries_list: list[tuple[str, str, set[str], bool]]) -> tuple[list[dict], int]:
            seen_norm: set[str] = set()
            collected: list[dict] = []
            for rid, root_path, allowed_exts, _ in entries_list:
                if not root_path or not os.path.isdir(root_path):
                    continue
                stack = [(root_path, "")]
                while stack:
                    cur_dir, sub_rel = stack.pop()
                    try:
                        with os.scandir(cur_dir) as it:
                            for entry in it:
                                name = entry.name
                                if name.startswith("."):
                                    continue
                                if entry.is_dir(follow_symlinks=False):
                                    next_sub = f"{sub_rel}/{name}" if sub_rel else name
                                    stack.append((entry.path, next_sub))
                                elif entry.is_file(follow_symlinks=False):
                                    ext = os.path.splitext(name)[1].lower()
                                    if ext not in allowed_exts:
                                        continue
                                    try:
                                        st = entry.stat(follow_symlinks=False)
                                        sz = int(st.st_size)
                                        mt = float(st.st_mtime)
                                        mt_ns = int(getattr(st, "st_mtime_ns", int(mt * 1_000_000_000)))
                                    except OSError:
                                        continue
                                    if sz <= 0:
                                        continue
                                    norm_p = os.path.normcase(os.path.abspath(entry.path))
                                    if norm_p in seen_norm:
                                        continue
                                    seen_norm.add(norm_p)
                                    collected.append(
                                        {
                                            "key": _canonical_item_key(rid, sub_rel, name),
                                            "path": norm_p,
                                            "size": sz,
                                            "mtime": mt,
                                            "mtime_ns": mt_ns,
                                        }
                                    )
                    except OSError:
                        continue
            return collected, len(collected)

        def _edge_digest(path: str, size: int, mtime_ns: int) -> str:
            if not force_rehash:
                with state["dup_cache_lock"]:
                    cached = state["dup_edge_cache"].get(path)
                if cached and cached[0] == mtime_ns and cached[1] == size:
                    return cached[2]
            h = hashlib.sha256()
            edge_len = 65536
            with open(path, "rb") as f:
                h.update(f.read(edge_len))
                if size > edge_len:
                    f.seek(max(0, size - edge_len))
                    h.update(f.read(edge_len))
            ed = h.hexdigest()
            with state["dup_cache_lock"]:
                state["dup_edge_cache"][path] = (mtime_ns, size, ed)
            return ed

        def _full_sha256(path: str, size: int, mtime_ns: int) -> str:
            if not force_rehash:
                with state["dup_cache_lock"]:
                    cached = state["dup_hash_cache"].get(path)
                if cached and cached[0] == mtime_ns and cached[1] == size:
                    return cached[2]
            h = hashlib.sha256()
            with open(path, "rb") as f:
                while True:
                    chunk = f.read(262144)
                    if not chunk:
                        break
                    h.update(chunk)
            digest = h.hexdigest()
            with state["dup_cache_lock"]:
                state["dup_hash_cache"][path] = (mtime_ns, size, digest)
            return digest

        def _find_groups_sync(collected: list[dict], world: str) -> list[dict]:
            by_size: dict[int, list[dict]] = {}
            for rec in collected:
                by_size.setdefault(rec["size"], []).append(rec)

            groups: list[dict] = []
            for sz, bucket in by_size.items():
                if len(bucket) < 2:
                    continue
                seen_real_bucket: set[str] = set()
                deduped_bucket: list[dict] = []
                for rec in bucket:
                    try:
                        rp = os.path.normcase(os.path.realpath(rec["path"]))
                    except OSError:
                        continue
                    if rp in seen_real_bucket:
                        continue
                    seen_real_bucket.add(rp)
                    deduped_bucket.append(rec)
                if len(deduped_bucket) < 2:
                    continue
                bucket = deduped_bucket
                if sz > 131072:
                    edge_buckets: dict[str, list[dict]] = {}
                    for rec in bucket:
                        try:
                            ed = _edge_digest(rec["path"], sz, rec["mtime_ns"])
                            edge_buckets.setdefault(ed, []).append(rec)
                        except OSError:
                            continue
                    candidates = [b for b in edge_buckets.values() if len(b) >= 2]
                else:
                    candidates = [bucket]

                for cand_list in candidates:
                    hash_buckets: dict[str, list[dict]] = {}
                    for rec in cand_list:
                        try:
                            digest = _full_sha256(rec["path"], sz, rec["mtime_ns"])
                            hash_buckets.setdefault(digest, []).append(rec)
                        except OSError:
                            continue
                    for digest, dupes in hash_buckets.items():
                        if len(dupes) < 2:
                            continue
                        dupes.sort(key=lambda x: (-x["mtime"], x["key"]))
                        groups.append(
                            {
                                "id": f"{world}:{digest[:16]}",
                                "hash": digest,
                                "world": world,
                                "sizeBytes": sz,
                                "keys": [d["key"] for d in dupes],
                            }
                        )

            groups.sort(
                key=lambda g: ((len(g["keys"]) - 1) * g["sizeBytes"], g["sizeBytes"]),
                reverse=True,
            )
            return groups

        def _run_duplicate_scan() -> dict:
            visual_roots = [
                (r["id"], r.get("path", ""), SUPPORTED_EXTS, True)
                for r in state["roots"]
                if _normalize_root_kind(r.get("kind", "visual")) in ("visual", "hybrid")
                and r.get("path")
            ]
            music_roots = [
                (r["id"], r.get("path", ""), SUPPORTED_AUDIO_EXTS, True)
                for r in state["roots"]
                if _normalize_root_kind(r.get("kind", "visual")) in ("music", "hybrid")
                and r.get("path")
            ]
            vis_entries, vis_count = _scan_world_entries(visual_roots)
            mus_entries, mus_count = _scan_world_entries(music_roots)
            live_paths = {rec["path"] for rec in vis_entries} | {rec["path"] for rec in mus_entries}
            with state["dup_cache_lock"]:
                stale = [p for p in state["dup_hash_cache"] if p not in live_paths]
                for p in stale:
                    state["dup_hash_cache"].pop(p, None)
                    state["dup_edge_cache"].pop(p, None)
            vis_groups = _find_groups_sync(vis_entries, "visual")
            mus_groups = _find_groups_sync(mus_entries, "music")
            root_labels = [
                r.get("label") or os.path.basename(r.get("path", "")) or r.get("id", "")
                for r in state["roots"]
                if r.get("path")
            ]
            return {
                "ok": True,
                "visual_groups": vis_groups,
                "music_groups": mus_groups,
                "scanned": {
                    "visual_files": vis_count,
                    "visual_roots": len(visual_roots),
                    "music_files": mus_count,
                    "music_roots": len(music_roots),
                    "root_labels": root_labels,
                    "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1),
                },
            }

        payload = await asyncio.to_thread(_run_duplicate_scan)
        return web.json_response(payload)

    @routes.get("/api/idle")
    async def api_idle(request: web.Request) -> web.Response:
        idle_ms = get_windows_idle_ms()
        return web.json_response({"supported": idle_ms >= 0, "idle_ms": idle_ms})

    @routes.get("/api/update/status")
    async def api_update_status(request: web.Request) -> web.Response:
        force = str(request.query.get("force", "")).lower() in ("1", "true", "yes")
        res = await asyncio.to_thread(check_updates, LAB_ROOT, USERDATA_DIR, force)
        return web.json_response(res)

    @routes.post("/api/update/apply")
    async def api_update_apply(request: web.Request) -> web.Response:
        res = await asyncio.to_thread(apply_update, LAB_ROOT, USERDATA_DIR, None)
        return web.json_response(res)

    @routes.post("/api/restart")
    async def api_restart(request: web.Request) -> web.Response:
        if on_restart is not None:
            threading.Timer(0.18, on_restart).start()
            return web.json_response({"ok": True, "mode": "desktop"})

        port = request.url.port or 8191
        script_py = os.path.abspath(__file__)
        helper = (
            "import subprocess, time, sys\n"
            "time.sleep(1.1)\n"
            f"subprocess.Popen([sys.executable, {script_py!r}, '--port', {str(port)!r}], cwd={LAB_ROOT!r})\n"
        )
        cflags = 0x08000000 if sys.platform == "win32" else 0
        subprocess.Popen([sys.executable, "-c", helper], cwd=LAB_ROOT, creationflags=cflags)
        threading.Timer(0.25, lambda: os._exit(0)).start()
        return web.json_response({"ok": True, "mode": "browser"})

    @routes.post("/api/desktop-fullscreen")
    async def api_desktop_fullscreen(request: web.Request) -> web.Response:
        if on_fullscreen_toggle is None:
            return web.json_response({"ok": False, "desktop": False})
        try:
            body = await request.json()
        except Exception:
            body = {}
        want: Any = None
        topmost: Any = None
        if isinstance(body, dict):
            want = "status" if body.get("status") else body.get("fullscreen")
            if "topmost" in body:
                topmost = bool(body.get("topmost"))
        try:
            res = await asyncio.to_thread(on_fullscreen_toggle, want, topmost)
            if isinstance(res, dict):
                return web.json_response({"desktop": True, **res})
            return web.json_response({"ok": True, "desktop": True, "fullscreen": bool(res)})
        except Exception:
            return web.json_response({"ok": False, "desktop": True})

    @routes.post("/api/desktop-chrome-tint")
    async def api_desktop_chrome_tint(request: web.Request) -> web.Response:
        if on_theme_change is None:
            return web.json_response({"ok": False, "desktop": False})
        try:
            body = await request.json()
        except Exception:
            body = {}
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        stage = "light" if body.get("stage") == "light" else "dark"
        accent = str(body.get("accent") or "cyber_violet")
        raw_rgb = body.get("rgb")
        rgb_tuple = None
        if isinstance(raw_rgb, (list, tuple)) and len(raw_rgb) == 3:
            try:
                rgb_tuple = tuple(max(0, min(255, int(round(float(c))))) for c in raw_rgb)
            except Exception:
                rgb_tuple = None
        try:
            await asyncio.to_thread(on_theme_change, stage, accent, rgb_tuple)
        except TypeError:
            await asyncio.to_thread(on_theme_change, stage, accent)
        except Exception:
            return web.json_response({"ok": False, "desktop": True})
        return web.json_response({"ok": True, "desktop": True})

    @routes.post("/api/desktop-viewport")
    async def api_desktop_viewport(request: web.Request) -> web.Response:
        if on_viewport_resize is None:
            return web.json_response({"ok": False, "desktop": False})
        try:
            body = await request.json()
        except Exception:
            body = {}
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Expected JSON object"}, status=400)
        try:
            res = await asyncio.to_thread(on_viewport_resize, body)
            if isinstance(res, dict):
                return web.json_response({"desktop": True, **res})
            return web.json_response({"ok": bool(res), "desktop": True})
        except Exception:
            return web.json_response({"ok": False, "desktop": True})

    @routes.get("/api/desktop-zoom")
    async def api_desktop_zoom_get(_request: web.Request) -> web.Response:
        if on_ui_zoom is None:
            return web.json_response({"ok": False, "desktop": False, "zoom": 1.0})
        try:
            res = await asyncio.to_thread(on_ui_zoom, {})
            if isinstance(res, dict):
                return web.json_response({"desktop": True, **res})
            return web.json_response({"ok": bool(res), "desktop": True, "zoom": 1.0})
        except Exception:
            return web.json_response({"ok": False, "desktop": True, "zoom": 1.0})

    @routes.post("/api/desktop-zoom")
    async def api_desktop_zoom_post(request: web.Request) -> web.Response:
        if on_ui_zoom is None:
            return web.json_response({"ok": False, "desktop": False})
        try:
            body = await request.json()
        except Exception:
            body = {}
        if not isinstance(body, dict) or "zoom" not in body:
            return web.json_response({"ok": False, "error": "Expected JSON object with zoom"}, status=400)
        try:
            res = await asyncio.to_thread(on_ui_zoom, body)
            if isinstance(res, dict):
                return web.json_response({"desktop": True, **res})
            return web.json_response({"ok": bool(res), "desktop": True})
        except Exception:
            return web.json_response({"ok": False, "desktop": True})

    async def _serve_dist_subdir(request: web.Request, subdir: str) -> web.StreamResponse:
        rel = request.match_info.get("filepath", "")
        if not rel or "\\" in rel or ":" in rel or "\x00" in rel or rel.startswith("/"):
            return web.Response(status=404)
        if any(part in ("", ".", "..") for part in rel.split("/")):
            return web.Response(status=404)
        base_dir = os.path.abspath(os.path.join(DIST_DIR, subdir))
        target = os.path.abspath(os.path.join(base_dir, rel))
        if os.path.islink(target):
            return web.Response(status=404)
        base_real = os.path.normcase(os.path.realpath(base_dir))
        target_real = os.path.normcase(os.path.realpath(target))
        try:
            inside = (
                os.path.commonpath([base_real, target_real]) == base_real
                and target_real != base_real
            )
        except ValueError:
            inside = False
        if inside and os.path.isfile(target_real):
            return web.FileResponse(target_real, headers={"Cache-Control": "no-cache"})
        return web.Response(status=404)

    @routes.get("/assets/{filepath:.*}")
    async def serve_assets(request: web.Request) -> web.StreamResponse:
        return await _serve_dist_subdir(request, "assets")

    @routes.get("/rambush/{filepath:.*}")
    async def serve_rambush_assets(request: web.Request) -> web.StreamResponse:
        return await _serve_dist_subdir(request, "rambush")

    @routes.get("/favicon.ico")
    async def serve_favicon(_request: web.Request) -> web.StreamResponse:
        ico = os.path.join(LAB_ROOT, "assets", "hammelart_gallery.ico")
        if os.path.isfile(ico):
            return web.FileResponse(ico, headers={"Cache-Control": "public, max-age=86400"})
        return web.Response(status=204)

    @routes.get("/")
    async def serve_index(request: web.Request) -> web.StreamResponse:
        idx = os.path.join(DIST_DIR, "index.html")
        if os.path.exists(idx):
            return web.FileResponse(idx, headers={"Cache-Control": "no-cache"})
        return web.Response(text="Run npm run build first.", status=404)

    async def _on_startup(_app: web.Application) -> None:
        state["watcher_task"] = asyncio.create_task(_folder_watcher_loop())

    async def _on_shutdown(_app: web.Application) -> None:
        for task_key in ("watcher_task", "warmup_task", "audio_waveform_task", "wm_batch_task"):
            task = state.get(task_key)
            if task is not None and not task.done():
                task.cancel()
        for q in list(state["event_queues"]):
            try:
                if q.full():
                    try:
                        q.get_nowait()
                    except Exception:
                        pass
                q.put_nowait(None)
            except Exception:
                pass

    async def _on_cleanup(_app: web.Application) -> None:
        for task_key in ("watcher_task", "warmup_task", "audio_waveform_task", "wm_batch_task"):
            task = state.get(task_key)
            if task is not None and not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass
        state["event_queues"].clear()
        for idx in list(state["indexers"].values()):
            idx.close()
        for idx in list(state.get("audio_indexers", {}).values()):
            idx.close()

    app.on_startup.append(_on_startup)
    app.on_shutdown.append(_on_shutdown)
    app.on_cleanup.append(_on_cleanup)
    app.add_routes(routes)
    return app


def _pick_server_port(preferred_port: int) -> int:
    import socket
    candidates = [preferred_port] if preferred_port > 0 else []
    for p in (8191, 8192, 8193, 8194):
        if p not in candidates:
            candidates.append(p)
    for cand in candidates:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", cand))
                return cand
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


if __name__ == "__main__":
    import webbrowser
    parser = argparse.ArgumentParser(description="HammelArt Atelier Standalone Server")
    parser.add_argument("--port", type=int, default=8191, help="Preferred HTTP port (0 = auto)")
    parser.add_argument("--dir", default=None, help="Optional initial media root folder")
    parser.add_argument("--open", action="store_true", help="Open default browser automatically on start")
    args = parser.parse_args()
    chosen_port = _pick_server_port(args.port)
    url = f"http://127.0.0.1:{chosen_port}/"
    print(f"[HammelArt Atelier] Serving {url}" + (f" (Initial Folder: {args.dir})" if args.dir else ""))
    if args.open:
        print("[HammelArt Atelier] Opening default browser — keep this window open while browsing.")
        threading.Timer(0.65, lambda: webbrowser.open(url)).start()
    try:
        web.run_app(create_app(args.dir), host="127.0.0.1", port=chosen_port, print=None)
    except OSError as exc:
        print(
            f"[HammelArt Atelier] Could not bind local server to 127.0.0.1:{chosen_port}: {exc}\n"
            "Try another port with --port or check Windows firewall / Hyper-V excluded port ranges."
        )
        sys.exit(1)
