r"""
core/indexer.py
===============
High-speed Incremental `os.scandir` Media Indexer, Thumbnail Engine, and Non-Destructive Cache Manager.

Key Architectural Upgrades:
1. Zero-Pollution Storage: All index caches, thumbnails, favorites, and hidden states are stored
   inside `userdata/cache/<dir_hash>/`, leaving the user's media root folders 100% untouched.
2. Fast `os.scandir` Delta Walk: Uses Windows `DirEntry.stat()` in-memory attributes so scanning
   thousands of files takes <15ms once cached.
3. Aspect-Preserving HD Thumbnails (640px max edge, JPEG Q88) for both images and videos (OpenCV / FFmpeg).
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import subprocess
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set, Tuple
from PIL import Image, ImageOps

from .metadata_engine import extract_media_metadata

SUPPORTED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
SUPPORTED_VIDEO_EXTS = {".mp4", ".webm", ".mov"}
SUPPORTED_EXTS = SUPPORTED_IMAGE_EXTS | SUPPORTED_VIDEO_EXTS

PACKAGE_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
USERDATA_ROOT = os.path.join(PACKAGE_ROOT, "userdata")
_LEGACY_CACHE_ROOT = os.path.join(PACKAGE_ROOT, ".cache")
CACHE_ROOT = os.path.join(USERDATA_ROOT, "cache")

os.makedirs(USERDATA_ROOT, exist_ok=True)
if not os.path.exists(CACHE_ROOT) and os.path.isdir(_LEGACY_CACHE_ROOT):
    try:
        os.replace(_LEGACY_CACHE_ROOT, CACHE_ROOT)
    except OSError:
        CACHE_ROOT = _LEGACY_CACHE_ROOT


class GalleryIndexer:
    def __init__(self, output_dir: str, sandbox_readonly: bool = True):
        self.output_dir = os.path.abspath(output_dir)
        self.sandbox_readonly = sandbox_readonly
        self.executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="hm_gallery_worker")
        self._warm_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="hm_warm_worker")
        self._live_thumb_inflight = 0
        self._last_live_thumb_ts = 0.0
        self._thumb_lock_guard = threading.Lock()
        self._thumb_locks: Dict[str, threading.Lock] = {}
        self._state_lock = getattr(self, "_state_lock", None) or threading.RLock()
        self._scan_gen = getattr(self, "_scan_gen", 0) + 1

        dir_hash = hashlib.md5(self.output_dir.lower().encode("utf-8")).hexdigest()[:10]
        self.storage_dir = os.path.join(CACHE_ROOT, f"workspace_{dir_hash}")
        self.thumb_dir = os.path.join(self.storage_dir, "thumbnails")
        self.index_file = os.path.join(self.storage_dir, "gallery_index_v2.json")
        self.favorites_file = os.path.join(self.storage_dir, "favorites.json")
        self.hidden_file = os.path.join(self.storage_dir, "hidden.json")
        self.muted_folders_file = os.path.join(self.storage_dir, "muted_folders.json")

        os.makedirs(self.thumb_dir, exist_ok=True)

        self._index: Dict[str, Dict[str, Any]] = self._load_json(self.index_file, {})
        self._favorites: Set[str] = set(self._load_json(self.favorites_file, []))
        self._hidden: Set[str] = set(self._load_json(self.hidden_file, []))
        self._muted_folders: List[str] = self._load_json(self.muted_folders_file, [])

    @staticmethod
    def _load_json(path: str, default: Any) -> Any:
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return default
        return default

    @staticmethod
    def _save_json(path: str, data: Any) -> None:
        tmp_path = f"{path}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp_path, path)
        except Exception as exc:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except Exception:
                    pass
            print(f"[HammelArt Atelier] Cache write note ({os.path.basename(path)}): {exc}")

    def close(self) -> None:
        for pool in (getattr(self, "executor", None), getattr(self, "_warm_executor", None)):
            if pool is not None:
                try:
                    pool.shutdown(wait=False, cancel_futures=True)
                except Exception:
                    pass

    def set_output_dir(self, new_dir: str, sandbox_readonly: Optional[bool] = None) -> None:
        with self._state_lock:
            self._scan_gen += 1
            self.close()
            if sandbox_readonly is not None:
                self.sandbox_readonly = sandbox_readonly
            self.__init__(new_dir, self.sandbox_readonly)

    def resolve_safe_path(
        self, subfolder: str, filename: str, require_supported_ext: bool = False
    ) -> Optional[str]:
        if not filename or not isinstance(filename, str):
            return None
        if any(ch in filename for ch in ("/", "\\", ":", "\x00")) or os.path.basename(filename) != filename:
            return None
        if filename in (".", ".."):
            return None
        if require_supported_ext:
            _, ext = os.path.splitext(filename)
            if ext.lower() not in SUPPORTED_EXTS:
                return None

        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        parts = [p for p in sub_norm.split("/") if p]
        if any(p in (".", "..") or ":" in p or "\x00" in p for p in parts):
            return None

        cur = os.path.realpath(self.output_dir)
        for p in parts:
            cur = os.path.join(cur, p)
            if os.path.islink(cur):
                return None
        candidate = os.path.join(cur, filename)
        if os.path.islink(candidate):
            return None

        root_real = os.path.normcase(os.path.realpath(self.output_dir))
        cand_real = os.path.normcase(os.path.realpath(candidate))
        try:
            if os.path.commonpath([root_real, cand_real]) != root_real or cand_real == root_real:
                return None
        except ValueError:
            return None
        return os.path.realpath(candidate)

    @staticmethod
    def make_file_key(subfolder: str, filename: str) -> str:
        clean_sub = (subfolder or "").replace("\\", "/").strip("/")
        return f"{clean_sub}/{filename}" if clean_sub else filename

    def _scan_directory_fast(self, output_dir: Optional[str] = None) -> Tuple[List[Tuple[str, str, str, float, int]], List[str]]:
        """
        Recursively scans `output_dir` using `os.scandir` for zero-overhead `DirEntry.stat()`.
        Returns (entries, folder_list) where each entry is (rel_key, subfolder, filename, mtime, size_bytes).
        """
        root_dir = output_dir or self.output_dir
        results: List[Tuple[str, str, str, float, int]] = []
        folders_set: Set[str] = set()

        if not os.path.exists(root_dir):
            return results, []

        def _walk(current_dir: str, rel_prefix: str) -> None:
            try:
                with os.scandir(current_dir) as it:
                    for entry in it:
                        try:
                            name = entry.name
                            if name.startswith("."):
                                continue
                            if entry.is_dir(follow_symlinks=False):
                                sub_rel = f"{rel_prefix}/{name}" if rel_prefix else name
                                folders_set.add(sub_rel)
                                _walk(entry.path, sub_rel)
                            elif entry.is_file(follow_symlinks=False):
                                ext = os.path.splitext(name)[1].lower()
                                if ext in SUPPORTED_EXTS:
                                    st = entry.stat(follow_symlinks=False)
                                    rel_key = f"{rel_prefix}/{name}" if rel_prefix else name
                                    results.append((rel_key, rel_prefix, name, round(st.st_mtime, 3), st.st_size))
                        except OSError:
                            continue
            except Exception as exc:
                print(f"[HammelArt Atelier] Scandir warning in {current_dir}: {exc}")

        _walk(root_dir, "")
        return results, sorted(folders_set)

    def scan_and_index_sync(self, progress_cb=None) -> Dict[str, Any]:
        t0 = time.perf_counter()
        with self._state_lock:
            gen = self._scan_gen
            output_dir = self.output_dir
            index_file = self.index_file
            thumb_dir = self.thumb_dir
            sandbox_ro = self.sandbox_readonly
            index_snap = dict(self._index)
            fav_snap = set(self._favorites)
            hidden_snap = set(self._hidden)
            muted_fallback = list(self._muted_folders)

        raw_entries, all_folders = self._scan_directory_fast(output_dir)
        dirty = False
        seen_keys: Set[str] = set()
        new_records: Dict[str, Dict[str, Any]] = {}
        items: List[Dict[str, Any]] = []
        total_entries = len(raw_entries)

        if progress_cb:
            progress_cb(0, total_entries)

        for idx_num, (rel_key, subfolder, filename, mtime, size_bytes) in enumerate(raw_entries):
            seen_keys.add(rel_key)
            cached = index_snap.get(rel_key)
            if (
                cached
                and cached.get("mtime") == mtime
                and cached.get("file_size_bytes") == size_bytes
                and cached.get("meta_version") == 4
                and "width" in cached
            ):
                record = dict(cached)
            else:
                full_path = os.path.join(output_dir, subfolder.replace("/", os.sep), filename)
                meta = extract_media_metadata(full_path)
                # Omit full heavy workflow/prompt graphs from the list index payload to keep JSON ultra-compact
                meta_light = {k: v for k, v in meta.items() if k not in ("workflow", "prompt_graph")}
                prompt_snip = (meta.get("raw_prompt") or "")[:260]
                lora_names = " ".join(str(l.get("name") or "") for l in (meta.get("loras") or []) if isinstance(l, dict))
                clip_names = " ".join(str(c) for c in (meta.get("clips") or []))
                search_blob = " ".join(
                    [
                        filename.lower(),
                        subfolder.lower(),
                        (meta.get("model") or "").lower(),
                        (meta.get("dialect") or "").lower(),
                        str(meta.get("seed") or "").lower(),
                        (meta.get("sampler") or "").lower(),
                        (meta.get("scheduler") or "").lower(),
                        (meta.get("vae_short") or "").lower(),
                        clip_names.lower(),
                        lora_names.lower(),
                        (meta.get("raw_prompt") or "").lower(),
                        " ".join(meta.get("tags") or []),
                    ]
                )
                record = {
                    "id": rel_key,
                    "file_key": rel_key,
                    "filename": filename,
                    "subfolder": subfolder,
                    "mtime": mtime,
                    **meta_light,
                    "prompt_snippet": prompt_snip,
                    "search_blob": search_blob,
                }
                new_records[rel_key] = record
                dirty = True
                if progress_cb and ((idx_num + 1) % 8 == 0 or idx_num + 1 == total_entries):
                    progress_cb(idx_num + 1, total_entries)

            record["is_favorite"] = rel_key in fav_snap
            record["is_hidden"] = rel_key in hidden_snap
            items.append(record)

        if progress_cb:
            progress_cb(total_entries, total_entries)

        save_snap: Optional[Dict[str, Any]] = None
        thumb_index_snap: Optional[Dict[str, Any]] = None
        aborted_stale = False
        muted_snap = muted_fallback
        with self._state_lock:
            if self._scan_gen != gen:
                aborted_stale = True
            else:
                if new_records:
                    self._index.update(new_records)
                stale_keys = [k for k in self._index if k not in seen_keys]
                if stale_keys:
                    for k in stale_keys:
                        del self._index[k]
                    dirty = True
                live_favs = set(self._favorites)
                live_hidden = set(self._hidden)
                for item in items:
                    rk = item["file_key"]
                    item["is_favorite"] = rk in live_favs
                    item["is_hidden"] = rk in live_hidden
                muted_snap = list(self._muted_folders)
                if dirty:
                    save_snap = dict(self._index)
                    thumb_index_snap = save_snap

        if aborted_stale:
            return {
                "images": items,
                "folders": all_folders,
                "folder_counts": {"all": len(items), "root": 0},
                "muted_folders": muted_snap,
                "output_dir": output_dir,
                "sandbox_readonly": sandbox_ro,
                "scan_ms": round((time.perf_counter() - t0) * 1000, 2),
            }

        if save_snap is not None:
            self._save_json(index_file, save_snap)
            self._prune_orphan_thumbnails(seen_keys, index_map=thumb_index_snap, thumb_dir=thumb_dir)

        items.sort(key=lambda x: x["mtime"], reverse=True)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 2)

        # Build folder counts including recursive child counts
        folder_counts: Dict[str, int] = {"all": len(items), "root": 0}
        for f in all_folders:
            folder_counts[f] = 0
        for item in items:
            sf = item["subfolder"]
            if not sf:
                folder_counts["root"] = folder_counts.get("root", 0) + 1
            else:
                parts = sf.split("/")
                for idx in range(1, len(parts) + 1):
                    prefix = "/".join(parts[:idx])
                    folder_counts[prefix] = folder_counts.get(prefix, 0) + 1

        return {
            "images": items,
            "folders": all_folders,
            "folder_counts": folder_counts,
            "muted_folders": muted_snap,
            "output_dir": output_dir,
            "sandbox_readonly": sandbox_ro,
            "scan_ms": elapsed_ms,
        }

    async def scan_and_index(self, progress_cb=None) -> Dict[str, Any]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self.executor, self.scan_and_index_sync, progress_cb)

    def _prune_orphan_thumbnails(
        self,
        seen_keys: Set[str],
        index_map: Optional[Dict[str, Dict[str, Any]]] = None,
        thumb_dir: Optional[str] = None,
    ) -> int:
        """Removes cached thumbnails whose source file was deleted, moved, or modified."""
        idx_src = index_map if index_map is not None else self._index
        t_dir = thumb_dir or self.thumb_dir
        valid_prefixes: Set[str] = set()
        for rel_key in seen_keys:
            rec = idx_src.get(rel_key)
            if not rec:
                continue
            mtime_int = int(rec.get("mtime") or 0)
            key_hash = hashlib.md5(rel_key.encode("utf-8")).hexdigest()[:12]
            valid_prefixes.add(f"{mtime_int}_{key_hash}_")

        removed = 0
        try:
            with os.scandir(t_dir) as it:
                for entry in it:
                    name = entry.name
                    if not name.endswith(".jpg"):
                        continue
                    parts = name.split("_", 2)
                    if len(parts) < 3 or f"{parts[0]}_{parts[1]}_" not in valid_prefixes:
                        try:
                            os.remove(entry.path)
                            removed += 1
                        except Exception:
                            pass
        except Exception:
            pass
        return removed

    @staticmethod
    def _normalize_thumb_tier(max_edge: int = 640) -> int:
        if max_edge <= 400:
            return 360
        if max_edge <= 700:
            return 640
        return 960

    def _thumb_cache_path(self, subfolder: str, filename: str, mtime: int, max_edge: int = 640) -> str:
        tier = self._normalize_thumb_tier(max_edge)
        rel_key = self.make_file_key(subfolder, filename)
        key_hash = hashlib.md5(rel_key.encode("utf-8")).hexdigest()[:12]
        safe_name = os.path.splitext(filename)[0][:40]
        tier_tag = "" if tier == 640 else f"_{tier}"
        return os.path.join(self.thumb_dir, f"{mtime}_{key_hash}{tier_tag}_{safe_name}.jpg")

    def has_cached_thumbnail(self, subfolder: str, filename: str, mtime: float, max_edge: int = 360) -> bool:
        try:
            return os.path.exists(self._thumb_cache_path(subfolder, filename, int(mtime), max_edge=max_edge))
        except Exception:
            return False

    def _get_thumb_lock(self, thumb_path: str) -> threading.Lock:
        with self._thumb_lock_guard:
            lock = self._thumb_locks.get(thumb_path)
            if lock is None:
                # Keep lock map bounded on huge sessions without invalidating active waiters
                if len(self._thumb_locks) > 4096:
                    self._thumb_locks = {k: v for k, v in self._thumb_locks.items() if v.locked()}
                lock = threading.Lock()
                self._thumb_locks[thumb_path] = lock
            return lock

    @staticmethod
    def _safe_replace_thumb(tmp_path: str, thumb_path: str) -> str:
        """Atomically promote tmp_path -> thumb_path, retrying transient Windows AV/reader locks."""
        last_exc: Optional[Exception] = None
        for attempt in range(8):
            try:
                os.replace(tmp_path, thumb_path)
                return thumb_path
            except PermissionError as exc:
                last_exc = exc
                # Another thread or reader may already hold the completed target file
                if os.path.exists(thumb_path) and os.path.getsize(thumb_path) > 0:
                    try:
                        if os.path.exists(tmp_path):
                            os.remove(tmp_path)
                    except OSError:
                        pass
                    return thumb_path
                time.sleep(0.02 * (attempt + 1))
        if last_exc is not None:
            raise last_exc
        return thumb_path

    def get_or_create_thumbnail_sync(self, subfolder: str, filename: str, max_edge: int = 640) -> Optional[str]:
        full_path = self.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.exists(full_path):
            return None

        tier = self._normalize_thumb_tier(max_edge)
        mtime = int(os.path.getmtime(full_path))
        thumb_path = self._thumb_cache_path(subfolder, filename, mtime, max_edge=tier)

        if os.path.exists(thumb_path):
            return thumb_path

        ext = os.path.splitext(filename)[1].lower()
        is_video = ext in SUPPORTED_VIDEO_EXTS
        thumb_lock = self._get_thumb_lock(thumb_path)

        with thumb_lock:
            if os.path.exists(thumb_path):
                return thumb_path

            tmp_path = f"{thumb_path}.tmp_{os.getpid()}_{time.monotonic_ns()}"
            try:
                img: Optional[Image.Image] = None
                if is_video:
                    # 1. Try OpenCV fast first-frame grab
                    cap = None
                    try:
                        import cv2
                        cap = cv2.VideoCapture(full_path)
                        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
                        if total_frames > 10:
                            cap.set(cv2.CAP_PROP_POS_FRAMES, min(5, total_frames // 4))
                        ok, frame = cap.read()
                        if ok and frame is not None:
                            frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                            img = Image.fromarray(frame_rgb)
                    except Exception:
                        img = None
                    finally:
                        if cap is not None:
                            try:
                                cap.release()
                            except Exception:
                                pass

                    # 2. Fallback to ffmpeg single frame extraction (0.2s then 0s for ultra-short clips)
                    if img is None:
                        creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                        for seek_pos in ("0.2", "0"):
                            try:
                                subprocess.run(
                                    [
                                        "ffmpeg", "-y", "-ss", seek_pos, "-i", full_path,
                                        "-vframes", "1", "-vf", f"scale={tier}:{tier}:force_original_aspect_ratio=decrease",
                                        "-q:v", "4" if tier < 640 else "3", "-f", "image2", tmp_path,
                                    ],
                                    stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL,
                                    timeout=6,
                                    check=True,
                                    creationflags=creation_flags,
                                )
                                if os.path.exists(tmp_path) and os.path.getsize(tmp_path) > 0:
                                    return self._safe_replace_thumb(tmp_path, thumb_path)
                            except Exception:
                                if os.path.exists(tmp_path):
                                    try:
                                        os.remove(tmp_path)
                                    except Exception:
                                        pass

                    if img is None:
                        return None
                else:
                    img = Image.open(full_path)
                    if ext in (".jpg", ".jpeg"):
                        try:
                            img.draft("RGB", (tier, tier))
                        except Exception:
                            pass
                    try:
                        transposed = ImageOps.exif_transpose(img)
                        if transposed is not img:
                            img.close()
                            img = transposed
                    except Exception:
                        pass

                try:
                    resample = getattr(Image, "Resampling", Image).LANCZOS
                    img.thumbnail((tier, tier), resample)
                    if img.mode != "RGB":
                        has_alpha = img.mode in ("RGBA", "LA", "PA") or (
                            img.mode == "P" and "transparency" in (getattr(img, "info", {}) or {})
                        )
                        if img.mode.startswith("I"):
                            u8 = img.point(lambda x: x >> 8).convert("L")
                            converted = u8.convert("RGB")
                            u8.close()
                        elif has_alpha:
                            rgba = img.convert("RGBA")
                            bg = Image.new("RGB", rgba.size, (20, 20, 26))
                            bg.paste(rgba, mask=rgba.getchannel("A"))
                            rgba.close()
                            converted = bg
                        else:
                            converted = img.convert("RGB")
                        img.close()
                        img = converted
                    img.save(tmp_path, format="JPEG", quality=(82 if tier < 640 else 88), optimize=True)
                finally:
                    try:
                        img.close()
                    except Exception:
                        pass
                return self._safe_replace_thumb(tmp_path, thumb_path)
            except Exception as exc:
                if os.path.exists(tmp_path):
                    try:
                        os.remove(tmp_path)
                    except Exception:
                        pass
                print(f"[HammelArt Atelier] Thumbnail error for {filename}: {exc}")
                return None

    async def get_or_create_thumbnail(self, subfolder: str, filename: str, max_edge: int = 640, live: bool = True) -> Optional[str]:
        loop = asyncio.get_running_loop()
        if live:
            self._live_thumb_inflight += 1
            self._last_live_thumb_ts = time.monotonic()
            try:
                return await loop.run_in_executor(
                    self.executor, self.get_or_create_thumbnail_sync, subfolder, filename, max_edge
                )
            finally:
                self._live_thumb_inflight = max(0, self._live_thumb_inflight - 1)
                self._last_live_thumb_ts = time.monotonic()
        return await loop.run_in_executor(
            self._warm_executor, self.get_or_create_thumbnail_sync, subfolder, filename, max_edge
        )

    def get_full_metadata_sync(self, subfolder: str, filename: str) -> Optional[Dict[str, Any]]:
        full_path = self.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.exists(full_path):
            return None
        meta = extract_media_metadata(full_path)
        rel_key = self.make_file_key(subfolder, filename)
        meta["file_key"] = rel_key
        meta["filename"] = filename
        meta["subfolder"] = subfolder
        meta["is_favorite"] = rel_key in self._favorites
        meta["is_hidden"] = rel_key in self._hidden
        return meta

    async def get_full_metadata(self, subfolder: str, filename: str) -> Optional[Dict[str, Any]]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self.executor, self.get_full_metadata_sync, subfolder, filename)

    def get_clean_png_bytes_sync(self, subfolder: str, filename: str) -> Optional[bytes]:
        full_path = self.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.exists(full_path):
            return None
        ext = os.path.splitext(filename)[1].lower()
        if ext in SUPPORTED_VIDEO_EXTS:
            return None
        try:
            with Image.open(full_path) as img_raw:
                norm = None
                clean = None
                try:
                    transposed = ImageOps.exif_transpose(img_raw)
                    src_im = transposed
                    has_alpha = src_im.mode in ("RGBA", "LA", "PA") or (
                        src_im.mode == "P" and "transparency" in (getattr(src_im, "info", {}) or {})
                    )
                    if has_alpha:
                        norm = src_im.convert("RGBA") if src_im.mode != "RGBA" else src_im
                    elif src_im.mode.startswith("I"):
                        u8 = src_im.point(lambda x: x >> 8).convert("L")
                        norm = u8.convert("RGB")
                        u8.close()
                    elif src_im.mode != "RGB":
                        norm = src_im.convert("RGB")
                    else:
                        norm = src_im
                    clean = Image.frombytes(norm.mode, norm.size, norm.tobytes())
                    buf = io.BytesIO()
                    clean.save(buf, format="PNG")
                    return buf.getvalue()
                finally:
                    for tmp_im in (clean, norm):
                        if tmp_im is not None and tmp_im is not img_raw:
                            try:
                                tmp_im.close()
                            except Exception:
                                pass
        except Exception:
            return None

    async def get_clean_png_bytes(self, subfolder: str, filename: str) -> Optional[bytes]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self.executor, self.get_clean_png_bytes_sync, subfolder, filename)

    def toggle_favorite(self, file_key: str) -> bool:
        with self._state_lock:
            if file_key in self._favorites:
                self._favorites.remove(file_key)
                state = False
            else:
                self._favorites.add(file_key)
                state = True
            snap = sorted(self._favorites)
            fav_file = self.favorites_file
        self._save_json(fav_file, snap)
        return state

    def toggle_hidden(self, file_key: str) -> bool:
        with self._state_lock:
            if file_key in self._hidden:
                self._hidden.remove(file_key)
                state = False
            else:
                self._hidden.add(file_key)
                state = True
            snap = sorted(self._hidden)
            hidden_file = self.hidden_file
        self._save_json(hidden_file, snap)
        return state

    def set_muted_folders(self, folders: List[str]) -> List[str]:
        with self._state_lock:
            self._muted_folders = sorted(set(folders))
            snap = list(self._muted_folders)
            muted_file = self.muted_folders_file
        self._save_json(muted_file, snap)
        return snap
