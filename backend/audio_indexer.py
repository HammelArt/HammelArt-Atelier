"""
backend/audio_indexer.py
========================
Isolated incremental `os.scandir` audio library indexer, `mutagen` metadata/cover
extractor, ComfyUI audio workflow detector, and cached waveform peak generator.

All index JSONs and extracted album covers live strictly inside
`userdata/cache/audio/<dir_hash>/` without modifying the user's audio folders.
"""

from __future__ import annotations

import array
import asyncio
import base64
import hashlib
import html as html_lib
import io
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import wave
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from typing import Any, Dict, List, Optional, Set, Tuple
from PIL import Image

try:
    import mutagen  # type: ignore
    from mutagen.id3 import (  # type: ignore
        APIC,
        COMM,
        ID3,
        ID3NoHeaderError,
        TALB,
        TBPM,
        TCON,
        TDRC,
        TKEY,
        TPE1,
        TPE2,
        TRCK,
        TIT2,
        TXXX,
        USLT,
        WOAS,
    )
    from mutagen.mp4 import MP4, MP4Cover  # type: ignore
    from mutagen.flac import FLAC, Picture as FlacPicture  # type: ignore
    from mutagen.oggvorbis import OggVorbis  # type: ignore
except ImportError:
    mutagen = None
    ID3 = None  # type: ignore
    ID3NoHeaderError = Exception  # type: ignore
    MP4 = None  # type: ignore
    MP4Cover = None  # type: ignore
    FLAC = None  # type: ignore
    FlacPicture = None  # type: ignore
    OggVorbis = None  # type: ignore

SUPPORTED_AUDIO_EXTS = {".mp3", ".wav", ".flac", ".ogg", ".m4a"}
AUDIO_META_VERSION = 3
AUDIO_MIME_MAP = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".flac": "audio/flac",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
}

PACKAGE_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
USERDATA_ROOT = os.path.join(PACKAGE_ROOT, "userdata")
AUDIO_CACHE_ROOT = os.path.join(USERDATA_ROOT, "cache", "audio")
os.makedirs(AUDIO_CACHE_ROOT, exist_ok=True)

_SUBPROCESS_FLAGS = 0x08000000 if sys.platform == "win32" else 0
_COVER_SIDECARS = ("cover.jpg", "cover.png", "folder.jpg", "folder.png")


def _fallback_peaks(filename: str, size_bytes: int, num_bars: int = 72) -> List[float]:
    seed_bytes = hashlib.sha256(f"{filename}:{size_bytes}".encode("utf-8", errors="ignore")).digest()
    peaks: List[float] = []
    for i in range(num_bars):
        b0 = seed_bytes[i % len(seed_bytes)]
        b1 = seed_bytes[(i * 7 + 3) % len(seed_bytes)]
        wave_mod = 0.5 + 0.5 * ((b0 ^ b1) / 255.0)
        envelope = 0.25 + 0.55 * (1.0 - abs((i / max(1, num_bars - 1)) - 0.5) * 0.7)
        val = max(0.15, min(0.85, wave_mod * envelope + 0.12))
        peaks.append(round(val, 3))
    return peaks


def _peaks_from_pcm_s16le(pcm_bytes: bytes, num_bars: int = 72) -> List[float]:
    total_samples = len(pcm_bytes) // 2
    if total_samples <= 0:
        return []
    bucket_size = max(1, total_samples // num_bars)
    raw_bars: List[float] = []
    for i in range(num_bars):
        start_sample = i * bucket_size
        if start_sample >= total_samples:
            raw_bars.append(raw_bars[-1] if raw_bars else 0.08)
            continue
        end_sample = min(total_samples, start_sample + bucket_size)
        # Subsample large buckets evenly so peak calculation stays sub-millisecond
        step = max(1, (end_sample - start_sample) // 64)
        peak = 0
        sq_sum = 0.0
        cnt = 0
        for s_idx in range(start_sample, end_sample, step):
            (val,) = struct.unpack_from("<h", pcm_bytes, s_idx * 2)
            aval = abs(val)
            if aval > peak:
                peak = aval
            sq_sum += val * val
            cnt += 1
        rms = (sq_sum / max(1, cnt)) ** 0.5
        energy = (0.55 * rms + 0.45 * peak) / 32768.0
        raw_bars.append(energy)

    max_e = max(raw_bars) if raw_bars else 0.0
    if max_e <= 1e-6:
        return [0.12] * num_bars
    return [round(max(0.08, min(1.0, val / max_e)), 3) for val in raw_bars]


def _wav_peaks_sync(file_path: str, num_bars: int = 72) -> Optional[List[float]]:
    try:
        with wave.open(file_path, "rb") as wf:
            nchannels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            nframes = wf.getnframes()
            if nframes <= 0 or nchannels <= 0 or sampwidth not in (1, 2, 3, 4):
                return None

            bucket_frames = max(1, nframes // num_bars)
            raw_bars: List[float] = []
            max_scale = float(1 << (sampwidth * 8 - 1))

            for b in range(num_bars):
                pos = min(nframes - 1, b * bucket_frames)
                wf.setpos(pos)
                frames_to_read = min(256, max(1, nframes - pos))
                chunk = wf.readframes(frames_to_read)
                frame_stride = nchannels * sampwidth
                actual_frames = len(chunk) // frame_stride
                if actual_frames <= 0:
                    raw_bars.append(0.08)
                    continue
                step = max(1, actual_frames // 48)
                peak = 0.0
                sq_sum = 0.0
                cnt = 0
                for fi in range(0, actual_frames, step):
                    offset = fi * frame_stride
                    sample_sum = 0.0
                    for ch in range(nchannels):
                        coff = offset + ch * sampwidth
                        if sampwidth == 1:
                            sval = (chunk[coff] - 128) * 256.0
                            norm = sval / 32768.0
                        elif sampwidth == 2:
                            (sval,) = struct.unpack_from("<h", chunk, coff)
                            norm = sval / 32768.0
                        elif sampwidth == 3:
                            b0, b1, b2 = chunk[coff], chunk[coff + 1], chunk[coff + 2]
                            sval = b0 | (b1 << 8) | (b2 << 16)
                            if sval & 0x800000:
                                sval -= 0x1000000
                            norm = sval / max_scale
                        else:
                            (sval,) = struct.unpack_from("<i", chunk, coff)
                            norm = sval / max_scale
                        sample_sum += norm
                    mono = sample_sum / nchannels
                    amono = abs(mono)
                    if amono > peak:
                        peak = amono
                    sq_sum += mono * mono
                    cnt += 1
                rms = (sq_sum / max(1, cnt)) ** 0.5
                raw_bars.append(0.55 * rms + 0.45 * peak)

            max_e = max(raw_bars) if raw_bars else 0.0
            if max_e <= 1e-6:
                return [0.12] * num_bars
            return [round(max(0.08, min(1.0, v / max_e)), 3) for v in raw_bars]
    except Exception:
        return None


def compute_waveform_peaks_checked(
    file_path: str, num_bars: int = 72, size_bytes: int = 0
) -> Tuple[List[float], bool]:
    ext = os.path.splitext(file_path)[1].lower()
    if ext == ".wav":
        wav_peaks = _wav_peaks_sync(file_path, num_bars=num_bars)
        if wav_peaks:
            return wav_peaks, True

    ffmpeg_exe = shutil.which("ffmpeg")
    if ffmpeg_exe:
        proc = None
        kill_timer = None
        timed_out = False
        try:
            proc = subprocess.Popen(
                [ffmpeg_exe, "-v", "error", "-i", file_path, "-ac", "1", "-ar", "4000", "-f", "s16le", "-"],
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                creationflags=_SUBPROCESS_FLAGS,
            )

            def _kill_on_timeout() -> None:
                nonlocal timed_out
                timed_out = True
                try:
                    if proc and proc.poll() is None:
                        proc.kill()
                except Exception:
                    pass

            kill_timer = threading.Timer(8.0, _kill_on_timeout)
            kill_timer.daemon = True
            kill_timer.start()

            block_energies: List[float] = []
            block_samples = 256
            rem_bytes = b""
            assert proc.stdout is not None
            while True:
                chunk = proc.stdout.read(65536)
                if not chunk:
                    break
                buf = rem_bytes + chunk
                even_len = (len(buf) // 2) * 2
                rem_bytes = buf[even_len:]
                if even_len <= 0:
                    continue
                samples = array.array("h")
                samples.frombytes(buf[:even_len])
                if sys.byteorder != "little":
                    samples.byteswap()
                n_samp = len(samples)
                for off in range(0, n_samp, block_samples):
                    sl = samples[off : off + block_samples]
                    if not sl:
                        continue
                    pk = 0
                    sq_sum = 0.0
                    for v in sl:
                        av = -v if v < 0 else v
                        if av > pk:
                            pk = av
                        sq_sum += v * v
                    rms = (sq_sum / len(sl)) ** 0.5
                    block_energies.append((0.55 * rms + 0.45 * pk) / 32768.0)

            rc = proc.wait(timeout=2.0)
            if rc == 0 and not timed_out and block_energies:
                total_b = len(block_energies)
                bucket = max(1, total_b // num_bars)
                raw_bars: List[float] = []
                for i in range(num_bars):
                    s0 = min(total_b - 1, (i * total_b) // num_bars)
                    e0 = min(total_b, ((i + 1) * total_b) // num_bars)
                    if e0 <= s0:
                        e0 = min(total_b, s0 + bucket)
                    slice_e = block_energies[s0:e0]
                    raw_bars.append(sum(slice_e) / max(1, len(slice_e)))
                max_e = max(raw_bars) if raw_bars else 0.0
                if max_e <= 1e-6:
                    return [0.12] * num_bars, True
                return [round(max(0.08, min(1.0, val / max_e)), 3) for val in raw_bars], True
        except Exception:
            pass
        finally:
            if kill_timer is not None:
                kill_timer.cancel()
            if proc is not None and proc.stdout is not None:
                try:
                    proc.stdout.close()
                except Exception:
                    pass
            if proc is not None and proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=1.0)
                except Exception:
                    pass
        return _fallback_peaks(os.path.basename(file_path), size_bytes, num_bars=num_bars), False

    return _fallback_peaks(os.path.basename(file_path), size_bytes, num_bars=num_bars), True


def compute_waveform_peaks(file_path: str, num_bars: int = 72, size_bytes: int = 0) -> List[float]:
    peaks, _ = compute_waveform_peaks_checked(file_path, num_bars=num_bars, size_bytes=size_bytes)
    return peaks


def _save_cover_jpeg(raw_bytes: bytes, cover_out_path: str) -> bool:
    if not raw_bytes:
        return False
    tmp = f"{cover_out_path}.{os.getpid()}.{uuid.uuid4().hex[:6]}.tmp"
    try:
        os.makedirs(os.path.dirname(cover_out_path), exist_ok=True)
        with Image.open(io.BytesIO(raw_bytes)) as img:
            if img.mode not in ("RGB",):
                img = img.convert("RGB")
            img.thumbnail((512, 512), Image.Resampling.LANCZOS)
            img.save(tmp, format="JPEG", quality=88, optimize=True)
            os.replace(tmp, cover_out_path)
        return True
    except Exception:
        return False
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _save_cover_from_sidecar(audio_file_path: str, cover_out_path: str) -> bool:
    parent = os.path.dirname(audio_file_path)
    entries: Dict[str, str] = {}
    try:
        with os.scandir(parent) as it:
            for e in it:
                if e.is_file(follow_symlinks=False) and not e.is_symlink():
                    entries[e.name.lower()] = e.path
    except Exception:
        return False
    for name in _COVER_SIDECARS:
        cand = entries.get(name)
        if cand:
            try:
                with open(cand, "rb") as f:
                    return _save_cover_jpeg(f.read(), cover_out_path)
            except Exception:
                pass
    return False


def _first_tag_str(tags: Any, keys: Tuple[str, ...]) -> str:
    if not tags:
        return ""

    def _to_text(raw_val: Any) -> str:
        if isinstance(raw_val, (bytes, bytearray)):
            return raw_val.decode("utf-8", errors="replace").strip()
        return str(raw_val).strip()

    for k in keys:
        try:
            val = tags.get(k)
        except Exception:
            val = None
        if val is None:
            continue
        if isinstance(val, list):
            for item in val:
                inner = getattr(item, "text", item) if not isinstance(item, (str, bytes, bytearray)) else item
                txt = _to_text(inner)
                if txt:
                    return txt
        else:
            if hasattr(val, "text") and isinstance(val.text, list) and val.text:
                txt = _to_text(val.text[0])
                if txt:
                    return txt
            txt = _to_text(val)
            if txt:
                return txt
    return ""


def _try_classify_comfy_json(raw: Any) -> Tuple[Optional[dict], Optional[dict]]:
    if not isinstance(raw, str):
        return None, None
    txt = raw.strip()
    if not (txt.startswith("{") and txt.endswith("}")):
        return None, None
    try:
        obj = json.loads(txt)
    except Exception:
        return None, None
    if not isinstance(obj, dict) or not obj:
        return None, None
    if isinstance(obj.get("nodes"), list):
        return obj, None
    if any(isinstance(v, dict) and "class_type" in v and "inputs" in v for v in obj.values()):
        return None, obj
    return None, None


def _short_asset_name(raw: Any) -> str:
    if raw is None:
        return ""
    s = str(raw).strip()
    if not s or s.lower() == "unknown":
        return ""
    return s.replace("\\", "/").split("/")[-1] or s


def _trace_audio_text_input(
    val: Any,
    prompt_graph: dict,
    depth: int = 0,
    prefer_keys: Optional[Tuple[str, ...]] = None,
) -> str:
    if depth > 4 or val is None:
        return ""
    if isinstance(val, str):
        return val.strip()
    if isinstance(val, list) and len(val) >= 1 and isinstance(prompt_graph, dict):
        src_node = prompt_graph.get(str(val[0]))
        if not isinstance(src_node, dict):
            return ""
        src_in = src_node.get("inputs", {})
        if not isinstance(src_in, dict):
            return ""
        keys_to_try = prefer_keys or (
            "genre_hint",
            "style",
            "style_prompt",
            "tags",
            "caption",
            "prompt",
            "text",
            "string",
            "value",
            "lyrics",
            "idea",
        )
        for k in keys_to_try:
            cand = src_in.get(k)
            if isinstance(cand, str) and cand.strip():
                return cand.strip()
        for k in ("source", "a_1", "a_2", "b_1", "b_2", "input"):
            cand = src_in.get(k)
            if cand is not None:
                res = _trace_audio_text_input(cand, prompt_graph, depth + 1, prefer_keys=keys_to_try)
                if res:
                    return res
    return ""


def _parse_audio_comfy_recipe(prompt_graph: Optional[dict], workflow_graph: Optional[dict]) -> Dict[str, Any]:
    recipe: Dict[str, Any] = {
        "model": "",
        "model_raw": "",
        "positive": "",
        "negative": "",
        "lyrics": "",
        "seed": None,
        "steps": None,
        "cfg": None,
        "sampler": "",
        "scheduler": "",
        "denoise": None,
        "extra_params": {},
    }

    if not isinstance(prompt_graph, dict) or not prompt_graph:
        # Fallback: inspect UI workflow nodes if only UI workflow is present
        if isinstance(workflow_graph, dict) and isinstance(workflow_graph.get("nodes"), list):
            for n in workflow_graph["nodes"]:
                if not isinstance(n, dict):
                    continue
                ctype = str(n.get("type") or "").lower()
                wv = n.get("widgets_values")
                if not isinstance(wv, list) or not wv:
                    continue
                if any(tok in ctype for tok in ("checkpoint", "loader", "unet")) and not recipe["model"]:
                    first_s = next((x for x in wv if isinstance(x, str) and (".safetensors" in x or ".ckpt" in x or ".pt" in x)), "")
                    if first_s:
                        recipe["model_raw"] = first_s
                        recipe["model"] = _short_asset_name(first_s)
        return recipe

    pos_parts: List[str] = []
    neg_parts: List[str] = []
    lyric_parts: List[str] = []

    def _add_unique(bucket: List[str], val: str) -> None:
        clean = str(val or "").strip()
        if clean and clean not in bucket:
            bucket.append(clean)

    # Pass 1: models, samplers, and explicit generator/planner/text nodes
    for nid, node in prompt_graph.items():
        if not isinstance(node, dict):
            continue
        ctype = str(node.get("class_type") or "")
        cl = ctype.lower()
        inputs = node.get("inputs", {})
        if not isinstance(inputs, dict):
            continue

        # Model detection
        for mk in ("ckpt_name", "unet_name", "model_name", "stage1_model", "stage2_model"):
            mv = inputs.get(mk)
            if isinstance(mv, str) and mv.strip() and not recipe["model"]:
                recipe["model_raw"] = mv.strip()
                recipe["model"] = _short_asset_name(mv)
                break

        # Sampler / generator params
        is_sampler = "sampler" in cl
        is_audio_gen = any(tok in cl for tok in ("yue", "acestep", "ace_step", "audiogen", "music", "songplanner", "stableaudio"))
        if is_sampler or is_audio_gen:
            for sk in ("seed", "noise_seed", "seed_a"):
                if sk in inputs and not isinstance(inputs[sk], list) and recipe["seed"] is None:
                    recipe["seed"] = inputs[sk]
            if "steps" in inputs and not isinstance(inputs["steps"], list) and recipe["steps"] is None:
                recipe["steps"] = inputs["steps"]
            if "cfg" in inputs and not isinstance(inputs["cfg"], list) and recipe["cfg"] is None:
                recipe["cfg"] = inputs["cfg"]
            if "sampler_name" in inputs and isinstance(inputs["sampler_name"], str) and not recipe["sampler"]:
                recipe["sampler"] = inputs["sampler_name"]
            if "scheduler" in inputs and isinstance(inputs["scheduler"], str) and not recipe["scheduler"]:
                recipe["scheduler"] = inputs["scheduler"]
            if "denoise" in inputs and not isinstance(inputs["denoise"], list) and recipe["denoise"] is None:
                recipe["denoise"] = inputs["denoise"]

            for ek in ("mode", "genre_hint", "vocal_config", "language", "max_duration", "duration_seconds", "temperature", "top_p", "top_k", "repetition_penalty", "guidance_scale"):
                ev = inputs.get(ek)
                if ev is not None and not isinstance(ev, (list, dict)) and ek not in recipe["extra_params"]:
                    sval = str(ev).strip()
                    if sval:
                        recipe["extra_params"][ek] = ev

        # Lyrics extraction
        for lk in ("lyrics", "lyric", "text_lyrics"):
            if lk in inputs:
                resolved = _trace_audio_text_input(inputs[lk], prompt_graph)
                if resolved and not resolved.lstrip().startswith("{"):
                    _add_unique(lyric_parts, resolved)

        # Negative prompt
        for nk in ("negative_prompt", "negative"):
            if nk in inputs and (nk != "negative" or isinstance(inputs[nk], str)):
                resolved = _trace_audio_text_input(inputs[nk], prompt_graph)
                if resolved and not resolved.lstrip().startswith("{"):
                    _add_unique(neg_parts, resolved)

        # Positive style/prompt extraction
        style_keys = ("genre_hint", "style", "style_prompt", "tags", "caption", "prompt", "text", "idea")
        if any(tok in cl for tok in ("textencode", "cliptextencode", "songplanner", "yue", "acestep", "ace_step", "prompt", "style")):
            for pk in style_keys:
                if pk in inputs:
                    resolved = _trace_audio_text_input(inputs[pk], prompt_graph, prefer_keys=style_keys)
                    if resolved and not resolved.lstrip().startswith("{"):
                        if resolved.upper().startswith("CRITICAL INSTRUCTION:"):
                            continue
                        _add_unique(pos_parts, resolved)

        # Explicit negative encoder node
        if "negative" in cl and "text" in inputs:
            resolved = _trace_audio_text_input(inputs.get("text"), prompt_graph)
            if resolved:
                _add_unique(neg_parts, resolved)

    # Compose clean style summary without raw JSON
    gh = str(recipe["extra_params"].get("genre_hint") or "").strip()
    vc = str(recipe["extra_params"].get("vocal_config") or "").strip()
    if gh and all(gh.lower() not in p.lower() for p in pos_parts):
        pos_parts.insert(0, gh)
    if vc and all(vc.lower() not in p.lower() for p in pos_parts):
        pos_parts.append(vc)

    # Avoid exact duplicate between negative & positive
    pos_joined = "\n".join(pos_parts).strip()
    neg_joined = "\n".join(p for p in neg_parts if p not in pos_parts).strip()

    recipe["positive"] = pos_joined
    recipe["negative"] = neg_joined
    recipe["lyrics"] = "\n".join(lyric_parts).strip()
    return recipe


def _compact_raw_frame_value(val: str) -> str:
    s = str(val or "").strip()
    wf, pg = _try_classify_comfy_json(s)
    if wf is not None:
        kb = round(len(s.encode("utf-8", errors="ignore")) / 1024.0, 1)
        return f"[ComfyUI UI Workflow JSON · {kb} KB]"
    if pg is not None:
        kb = round(len(s.encode("utf-8", errors="ignore")) / 1024.0, 1)
        return f"[ComfyUI Prompt Graph JSON · {kb} KB]"
    if len(s) > 400:
        return s[:400] + "…"
    return s


def _classify_audio_origin(
    has_workflow: bool,
    source_url: str,
    suno_marker: bool,
    has_any_core_tag: bool,
    override_val: str = "",
) -> str:
    ov = str(override_val or "").strip().lower()
    if ov in ("comfyui", "suno", "standard", "untagged"):
        return ov
    if has_workflow:
        return "comfyui"
    ul = str(source_url or "").lower()
    if suno_marker or "suno.com" in ul or "suno.ai" in ul:
        return "suno"
    if has_any_core_tag:
        return "standard"
    return "untagged"


def _format_lrc_timestamp(ms: int) -> str:
    """Format millisecond offset as LRC [MM:SS.xx] tag."""
    safe_ms = max(0, int(ms))
    mins = safe_ms // 60000
    rem_ms = safe_ms % 60000
    secs = rem_ms // 1000
    hundredths = (rem_ms % 1000) // 10
    return f"[{mins:02d}:{secs:02d}.{hundredths:02d}]"


def _sylt_frame_to_lrc(frame: Any) -> str:
    """Convert a Mutagen ID3 SYLT frame (format==2 milliseconds) into LRC lines."""
    if getattr(frame, "format", None) != 2:
        return ""
    entries = getattr(frame, "text", None)
    if not isinstance(entries, (list, tuple)):
        return ""
    lines: List[str] = []
    for item in entries:
        if not isinstance(item, (list, tuple)) or len(item) < 2:
            continue
        txt, ts = item[0], item[1]
        if not isinstance(ts, (int, float)):
            continue
        clean_txt = str(txt or "").replace("\r\n", " ").replace("\n", " ").strip()
        if clean_txt:
            lines.append(f"{_format_lrc_timestamp(int(ts))}{clean_txt}")
    return "\n".join(lines).strip()


def _find_sidecar_lrc_path(audio_file_path: str) -> str:
    """Locate existing sibling <stem>.lrc sidecar case-insensitively, or return empty string."""
    stem_path, _ = os.path.splitext(audio_file_path)
    direct = f"{stem_path}.lrc"
    if os.path.isfile(direct) and not os.path.islink(direct):
        return direct
    if sys.platform == "win32":
        return ""
    parent = os.path.dirname(audio_file_path)
    target_name = (os.path.basename(stem_path) + ".lrc").lower()
    try:
        with os.scandir(parent) as it:
            for e in it:
                if e.is_file(follow_symlinks=False) and not e.is_symlink() and e.name.lower() == target_name:
                    return e.path
    except Exception:
        pass
    return ""


def _read_sidecar_lrc_text(audio_file_path: str) -> str:
    """Read sibling <stem>.lrc sidecar lyrics if present (capped at 512 KB)."""
    cand_path = _find_sidecar_lrc_path(audio_file_path)
    if not cand_path:
        return ""
    try:
        if os.path.getsize(cand_path) > 512 * 1024:
            return ""
        with open(cand_path, "rb") as f:
            raw = f.read()
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                return raw.decode(enc).strip()
            except UnicodeDecodeError:
                continue
        return raw.decode("utf-8", errors="replace").strip()
    except Exception:
        return ""


def _extract_id3_fields(tags: Any, include_raw: bool = False) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "title": "",
        "artist": "",
        "album": "",
        "album_artist": "",
        "genre": "",
        "year": "",
        "track_number": "",
        "bpm": "",
        "musical_key": "",
        "lyrics": "",
        "synced_lyrics": "",
        "comment": "",
        "style_prompt": "",
        "negative_style": "",
        "ai_model": "",
        "source_url": "",
        "encoder": "",
        "audio_origin_override": "",
        "suno_marker": False,
        "workflow": None,
        "prompt_graph": None,
        "cover_bytes": b"",
        "cover_mime": "",
        "raw_frames": [],
    }
    if not tags or not hasattr(tags, "values"):
        return out

    apics = []
    explicit_style_prompts: List[str] = []
    txxx_prompts: List[str] = []
    comms: List[str] = []
    uslts: List[str] = []
    sylts: List[str] = []
    raw_frames: List[Dict[str, str]] = []
    urls_by_priority: Dict[str, str] = {}

    for frame in tags.values():
        fid = getattr(frame, "FrameID", "") or ""
        desc_raw = str(getattr(frame, "desc", "") or "").strip()
        desc = desc_raw.lower()

        if fid == "TIT2" and not out["title"] and getattr(frame, "text", None):
            out["title"] = str(frame.text[0]).strip()
        elif fid == "TPE1" and not out["artist"] and getattr(frame, "text", None):
            out["artist"] = str(frame.text[0]).strip()
        elif fid == "TALB" and not out["album"] and getattr(frame, "text", None):
            out["album"] = str(frame.text[0]).strip()
        elif fid == "TPE2" and not out["album_artist"] and getattr(frame, "text", None):
            out["album_artist"] = str(frame.text[0]).strip()
        elif fid == "TCON" and not out["genre"] and getattr(frame, "text", None):
            out["genre"] = str(frame.text[0]).strip()
        elif fid in ("TDRC", "TYER") and not out["year"] and getattr(frame, "text", None):
            out["year"] = str(frame.text[0]).strip()
        elif fid == "TRCK" and not out["track_number"] and getattr(frame, "text", None):
            out["track_number"] = str(frame.text[0]).strip()
        elif fid == "TBPM" and not out["bpm"] and getattr(frame, "text", None):
            out["bpm"] = str(frame.text[0]).strip()
        elif fid == "TKEY" and not out["musical_key"] and getattr(frame, "text", None):
            out["musical_key"] = str(frame.text[0]).strip()
        elif fid == "TSSE" and not out["encoder"] and getattr(frame, "text", None):
            out["encoder"] = str(frame.text[0]).strip()
        elif fid in ("WOAS", "WOAR", "WXXX") and getattr(frame, "url", None):
            uval = str(frame.url).strip()
            if uval:
                if fid not in urls_by_priority:
                    urls_by_priority[fid] = uval
                if "suno.com" in uval.lower() or "suno.ai" in uval.lower():
                    out["suno_marker"] = True
        elif fid == "APIC" and getattr(frame, "data", None):
            apics.append(frame)
        elif fid == "USLT" and getattr(frame, "text", None):
            uslts.append(str(frame.text).strip())
        elif fid == "SYLT":
            lrc_txt = _sylt_frame_to_lrc(frame)
            if lrc_txt:
                sylts.append(lrc_txt)
        elif fid == "TXXX" and getattr(frame, "text", None):
            val = " ".join(str(t) for t in frame.text).strip()
            if val:
                wf, pg = _try_classify_comfy_json(val)
                if wf is not None and out["workflow"] is None:
                    out["workflow"] = wf
                elif pg is not None and out["prompt_graph"] is None:
                    out["prompt_graph"] = pg
                elif wf is None and pg is None:
                    if desc == "audio_origin":
                        out["audio_origin_override"] = val.lower()
                    elif desc in ("negative_style", "negative_tags", "negative_prompt"):
                        if not out["negative_style"]:
                            out["negative_style"] = val
                    elif desc == "ai_model":
                        if not out["ai_model"]:
                            out["ai_model"] = val
                    elif desc == "style_prompt":
                        explicit_style_prompts.append(val)
                    elif any(tok in desc for tok in ("prompt", "style", "genre", "tags", "suno", "description")):
                        txxx_prompts.append(val)
                    elif "bpm" in desc and not out["bpm"]:
                        out["bpm"] = val
                    if "suno" in desc or "suno.com" in val.lower() or "suno.ai" in val.lower():
                        out["suno_marker"] = True
        elif fid == "COMM" and getattr(frame, "text", None):
            val = " ".join(str(t) for t in frame.text).strip()
            if val:
                wf, pg = _try_classify_comfy_json(val)
                if wf is not None and out["workflow"] is None:
                    out["workflow"] = wf
                elif pg is not None and out["prompt_graph"] is None:
                    out["prompt_graph"] = pg
                else:
                    comms.append(val)
                    vlow = val.lower()
                    if "suno" in vlow:
                        out["suno_marker"] = True
                        if "woas" not in {k.lower() for k in urls_by_priority} and "id=" in vlow:
                            um = _SUNO_UUID_RE.search(val)
                            if um:
                                urls_by_priority.setdefault("COMM_ID", f"https://suno.com/song/{um.group(1).lower()}")

        if include_raw and fid and fid != "APIC":
            raw_val = ""
            if fid == "GEOB" and getattr(frame, "data", None):
                kb = round(len(frame.data) / 1024.0, 1)
                mime = str(getattr(frame, "mime", "") or "binary")
                raw_val = f"[{mime} · {kb} KB]"
            elif getattr(frame, "url", None):
                raw_val = str(frame.url).strip()
            elif getattr(frame, "text", None) is not None:
                raw_val = (
                    " ".join(str(t) for t in frame.text).strip()
                    if isinstance(frame.text, list)
                    else str(frame.text).strip()
                )
            if raw_val:
                raw_frames.append(
                    {
                        "frame_id": fid,
                        "desc": desc_raw,
                        "value": _compact_raw_frame_value(raw_val),
                    }
                )

    out["source_url"] = (
        urls_by_priority.get("WOAS")
        or urls_by_priority.get("WOAR")
        or urls_by_priority.get("WXXX")
        or urls_by_priority.get("COMM_ID")
        or ""
    )

    if apics:
        front = next((a for a in apics if getattr(a, "type", 0) == 3), apics[0])
        out["cover_bytes"] = bytes(front.data)
        out["cover_mime"] = str(getattr(front, "mime", "") or "")
    if uslts:
        out["lyrics"] = "\n".join(u for u in uslts if u).strip()
    if sylts:
        out["synced_lyrics"] = "\n".join(sylts).strip()
    if comms:
        out["comment"] = "\n".join(comms).strip()
    if explicit_style_prompts:
        out["style_prompt"] = explicit_style_prompts[0]
    elif txxx_prompts:
        out["style_prompt"] = txxx_prompts[0]
    out["raw_frames"] = raw_frames
    return out


def _read_audio_container_fields(file_path: str, include_raw: bool = False) -> Dict[str, Any]:
    filename = os.path.basename(file_path)
    stem, ext = os.path.splitext(filename)
    ext = ext.lower()

    fields: Dict[str, Any] = {
        "title": "",
        "artist": "",
        "album": "",
        "album_artist": "",
        "genre": "",
        "year": "",
        "track_number": "",
        "bpm": "",
        "musical_key": "",
        "lyrics": "",
        "synced_lyrics": "",
        "comment": "",
        "style_prompt": "",
        "negative_style": "",
        "ai_model": "",
        "source_url": "",
        "encoder": "",
        "audio_origin_override": "",
        "suno_marker": False,
        "workflow": None,
        "prompt_graph": None,
        "cover_bytes": b"",
        "cover_mime": "",
        "raw_frames": [],
        "duration_sec": 0.0,
        "bitrate_kbps": 0,
        "bitrate_mode": "",
        "sample_rate": 0,
        "channels": 0,
        "tag_standard": "Untagged",
    }

    if mutagen is not None:
        try:
            audio = mutagen.File(file_path, easy=False)
            if audio is not None:
                info = getattr(audio, "info", None)
                if info is not None:
                    fields["duration_sec"] = round(float(getattr(info, "length", 0.0) or 0.0), 2)
                    br = int(getattr(info, "bitrate", 0) or 0)
                    fields["bitrate_kbps"] = br // 1000 if br > 1000 else br
                    fields["sample_rate"] = int(getattr(info, "sample_rate", 0) or 0)
                    fields["channels"] = int(getattr(info, "channels", 0) or 0)
                    bmode = getattr(info, "bitrate_mode", None)
                    if bmode is not None:
                        bname = getattr(bmode, "name", str(bmode)).upper()
                        if "VBR" in bname:
                            fields["bitrate_mode"] = "VBR"
                        elif "CBR" in bname:
                            fields["bitrate_mode"] = "CBR"
                        elif "ABR" in bname:
                            fields["bitrate_mode"] = "ABR"
                    if getattr(info, "encoder_info", None):
                        fields["encoder"] = str(info.encoder_info).strip()

                tags = getattr(audio, "tags", None)
                if tags is not None and any(k in type(tags).__name__ for k in ("ID3",)):
                    ver = getattr(tags, "version", None)
                    fields["tag_standard"] = f"ID3v{ver[0]}.{ver[1]}" if isinstance(ver, tuple) and len(ver) >= 2 else "ID3v2"
                    id3_data = _extract_id3_fields(tags, include_raw=include_raw)
                    for k in ("title", "artist", "album", "album_artist", "genre", "year", "track_number", "bpm", "musical_key", "lyrics", "synced_lyrics", "comment", "style_prompt", "negative_style", "ai_model", "source_url", "audio_origin_override", "suno_marker", "workflow", "prompt_graph", "cover_bytes", "cover_mime", "raw_frames"):
                        fields[k] = id3_data[k]
                    if id3_data["encoder"]:
                        fields["encoder"] = id3_data["encoder"]
                elif tags is not None:
                    if ext == ".m4a" or "MP4" in type(tags).__name__:
                        fields["tag_standard"] = "MP4"
                        fields["title"] = _first_tag_str(tags, ("\xa9nam", "title"))
                        fields["artist"] = _first_tag_str(tags, ("\xa9ART", "artist"))
                        fields["album"] = _first_tag_str(tags, ("\xa9alb", "album"))
                        fields["album_artist"] = _first_tag_str(tags, ("aART", "albumartist"))
                        fields["genre"] = _first_tag_str(tags, ("\xa9gen", "genre"))
                        fields["year"] = _first_tag_str(tags, ("\xa9day", "date"))
                        trkn = tags.get("trkn") if hasattr(tags, "get") else None
                        if isinstance(trkn, list) and trkn and isinstance(trkn[0], tuple):
                            fields["track_number"] = str(trkn[0][0])
                        fields["bpm"] = _first_tag_str(tags, ("tmpo", "bpm"))
                        fields["musical_key"] = _first_tag_str(tags, ("----:com.apple.iTunes:initialkey", "----:com.apple.iTunes:INITIALKEY"))
                        fields["lyrics"] = _first_tag_str(tags, ("\xa9lyr", "lyrics"))
                        fields["comment"] = _first_tag_str(tags, ("\xa9cmt", "comment", "desc"))
                        fields["style_prompt"] = _first_tag_str(tags, ("----:com.apple.iTunes:style_prompt",))
                        fields["negative_style"] = _first_tag_str(tags, ("----:com.apple.iTunes:negative_style",))
                        fields["ai_model"] = _first_tag_str(tags, ("----:com.apple.iTunes:ai_model",))
                        fields["source_url"] = _first_tag_str(tags, ("----:com.apple.iTunes:source_url", "----:com.apple.iTunes:URL", "----:com.apple.iTunes:url"))
                        ov = _first_tag_str(tags, ("----:com.apple.iTunes:audio_origin",)).lower()
                        fields["audio_origin_override"] = ov
                        covr = tags.get("covr")
                        if isinstance(covr, list) and covr:
                            fields["cover_bytes"] = bytes(covr[0])
                        if include_raw and hasattr(tags, "items"):
                            for rk, rv in tags.items():
                                if rk == "covr":
                                    continue
                                rstr = str(rv)[:300]
                                fields["raw_frames"].append({"frame_id": str(rk), "desc": "", "value": rstr})
                    else:
                        fields["tag_standard"] = "Vorbis"
                        fields["title"] = _first_tag_str(tags, ("title", "TITLE"))
                        fields["artist"] = _first_tag_str(tags, ("artist", "ARTIST"))
                        fields["album"] = _first_tag_str(tags, ("album", "ALBUM"))
                        fields["album_artist"] = _first_tag_str(tags, ("albumartist", "ALBUMARTIST"))
                        fields["genre"] = _first_tag_str(tags, ("genre", "GENRE"))
                        fields["year"] = _first_tag_str(tags, ("date", "DATE", "year", "YEAR"))
                        fields["track_number"] = _first_tag_str(tags, ("tracknumber", "TRACKNUMBER"))
                        fields["bpm"] = _first_tag_str(tags, ("bpm", "BPM", "tempo"))
                        fields["musical_key"] = _first_tag_str(tags, ("initialkey", "INITIALKEY", "key"))
                        fields["lyrics"] = _first_tag_str(tags, ("lyrics", "LYRICS", "unsyncedlyrics"))
                        fields["comment"] = _first_tag_str(tags, ("comment", "COMMENT", "description"))
                        fields["source_url"] = _first_tag_str(tags, ("source_url", "SOURCE_URL", "url", "URL", "woas"))
                        fields["negative_style"] = _first_tag_str(tags, ("negative_style", "NEGATIVE_STYLE", "negative_tags", "NEGATIVE_TAGS"))
                        fields["ai_model"] = _first_tag_str(tags, ("ai_model", "AI_MODEL"))
                        fields["audio_origin_override"] = _first_tag_str(tags, ("audio_origin", "AUDIO_ORIGIN")).lower()
                        sp_raw = _first_tag_str(tags, ("style_prompt", "STYLE_PROMPT", "style", "STYLE", "prompt", "PROMPT"))
                        if sp_raw:
                            wf_sp, pg_sp = _try_classify_comfy_json(sp_raw)
                            if wf_sp is None and pg_sp is None:
                                fields["style_prompt"] = sp_raw
                        for wf_key in ("workflow", "WORKFLOW", "prompt", "PROMPT"):
                            wtxt = _first_tag_str(tags, (wf_key,))
                            if wtxt:
                                wf, pg = _try_classify_comfy_json(wtxt)
                                if wf is not None and fields["workflow"] is None:
                                    fields["workflow"] = wf
                                elif pg is not None and fields["prompt_graph"] is None:
                                    fields["prompt_graph"] = pg
                        mbp = tags.get("metadata_block_picture") if hasattr(tags, "get") else None
                        if isinstance(mbp, list) and mbp and FlacPicture is not None:
                            for raw_b64 in mbp:
                                try:
                                    pic = FlacPicture(base64.b64decode(raw_b64))
                                    if getattr(pic, "data", None):
                                        fields["cover_bytes"] = bytes(pic.data)
                                        fields["cover_mime"] = str(getattr(pic, "mime", "") or "")
                                        break
                                except Exception:
                                    continue
                        if include_raw and hasattr(tags, "items"):
                            for rk, rv in tags.items():
                                if str(rk).lower() == "metadata_block_picture":
                                    continue
                                rstr = " ".join(str(x) for x in rv) if isinstance(rv, list) else str(rv)
                                fields["raw_frames"].append({"frame_id": str(rk), "desc": "", "value": _compact_raw_frame_value(rstr)})

                pics = getattr(audio, "pictures", None)
                if not fields["cover_bytes"] and isinstance(pics, list) and pics:
                    front = next((p for p in pics if getattr(p, "type", 0) == 3), pics[0])
                    if getattr(front, "data", None):
                        fields["cover_bytes"] = bytes(front.data)
                        fields["cover_mime"] = str(getattr(front, "mime", "") or "")
        except Exception:
            pass

    if ext == ".wav" and fields["duration_sec"] <= 0.0:
        try:
            with wave.open(file_path, "rb") as wf:
                fr = wf.getframerate()
                nf = wf.getnframes()
                if fr > 0 and nf > 0:
                    fields["duration_sec"] = round(nf / float(fr), 2)
                    fields["sample_rate"] = fields["sample_rate"] or int(fr)
                    fields["channels"] = fields["channels"] or int(wf.getnchannels())
        except Exception:
            pass

    if "suno.com" in fields["source_url"].lower() or "suno.ai" in fields["source_url"].lower():
        fields["suno_marker"] = True
    fields["has_workflow"] = bool(fields["workflow"] or fields["prompt_graph"])
    return fields


def extract_audio_metadata(
    file_path: str,
    cover_out_path: str,
    compute_waveform: bool = True,
    cached_waveform: Optional[List[float]] = None,
) -> Dict[str, Any]:
    filename = os.path.basename(file_path)
    stem, ext = os.path.splitext(filename)
    ext = ext.lower()
    format_label = ext[1:].upper() if ext else "AUDIO"

    try:
        st = os.stat(file_path)
        size_bytes = int(st.st_size)
    except OSError:
        size_bytes = 0

    fields = _read_audio_container_fields(file_path, include_raw=False)
    has_explicit_title = bool(fields["title"])
    title = fields["title"] or stem
    artist = fields["artist"]
    album = fields["album"]
    genre = fields["genre"]
    bpm = fields["bpm"]
    year = fields["year"]
    duration_sec = fields["duration_sec"]
    bitrate_kbps = fields["bitrate_kbps"]
    sample_rate = fields["sample_rate"]
    lyrics_text = fields["lyrics"]
    style_prompt = fields["style_prompt"]
    has_workflow = fields["has_workflow"]
    cover_bytes = fields["cover_bytes"]

    ai_model_short = ""
    if has_workflow:
        recipe = _parse_audio_comfy_recipe(fields["prompt_graph"], fields["workflow"])
        ai_model_short = recipe.get("model", "")
        if not style_prompt and recipe.get("positive"):
            style_prompt = recipe["positive"]
        if not lyrics_text and recipe.get("lyrics"):
            lyrics_text = recipe["lyrics"]

    has_cover = False
    cover_mtime = 0.0
    if cover_bytes:
        has_cover = _save_cover_jpeg(cover_bytes, cover_out_path)
    if not has_cover:
        has_cover = _save_cover_from_sidecar(file_path, cover_out_path)
    if has_cover and os.path.isfile(cover_out_path):
        try:
            cover_mtime = os.path.getmtime(cover_out_path)
        except OSError:
            cover_mtime = 0.0

    has_any_core_tag = any(
        [
            has_explicit_title,
            bool(artist),
            bool(album),
            bool(genre),
            bool(lyrics_text),
            bool(fields["comment"]),
            bool(style_prompt),
            bool(cover_bytes),
        ]
    )
    audio_origin = _classify_audio_origin(
        has_workflow=has_workflow,
        source_url=fields["source_url"],
        suno_marker=bool(fields["suno_marker"]),
        has_any_core_tag=has_any_core_tag,
        override_val=fields["audio_origin_override"],
    )

    if isinstance(cached_waveform, list) and len(cached_waveform) > 0:
        waveform_peaks = cached_waveform
        waveform_ready = True
    elif compute_waveform:
        waveform_peaks = compute_waveform_peaks(file_path, num_bars=72, size_bytes=size_bytes)
        waveform_ready = True
    else:
        waveform_peaks = _fallback_peaks(filename, size_bytes, num_bars=72)
        waveform_ready = False

    return {
        "audio_meta_version": AUDIO_META_VERSION,
        "title": title,
        "artist": artist,
        "album": album,
        "genre": genre,
        "year": year,
        "bpm": bpm,
        "duration_sec": duration_sec,
        "bitrate_kbps": bitrate_kbps,
        "sample_rate": sample_rate,
        "format_label": format_label,
        "file_size_bytes": size_bytes,
        "file_size_mb": round(size_bytes / (1024 * 1024), 2) if size_bytes else 0.0,
        "has_cover": has_cover,
        "cover_mtime": cover_mtime,
        "has_lyrics": bool(lyrics_text),
        "lyrics_preview": lyrics_text[:240] if lyrics_text else "",
        "style_prompt": style_prompt,
        "has_workflow": has_workflow,
        "audio_origin": audio_origin,
        "source_url": fields["source_url"],
        "ai_model": ai_model_short or fields["ai_model"],
        "waveform_peaks": waveform_peaks,
        "waveform_ready": waveform_ready,
    }


def _find_sidecar_cover_path(audio_file_path: str) -> Optional[str]:
    parent = os.path.dirname(audio_file_path)
    entries: Dict[str, str] = {}
    try:
        with os.scandir(parent) as it:
            for e in it:
                if e.is_file(follow_symlinks=False) and not e.is_symlink():
                    entries[e.name.lower()] = e.path
    except Exception:
        return None
    for name in _COVER_SIDECARS:
        if name in entries:
            return entries[name]
    return None


def _inspect_image_bytes(raw_bytes: bytes) -> Tuple[int, int, str]:
    if not raw_bytes:
        return 0, 0, ""
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            w, h = img.size
            fmt = str(img.format or "").upper()
            return int(w), int(h), fmt
    except Exception:
        return 0, 0, ""


def read_audio_track_detail(file_path: str, cover_out_path: str) -> Dict[str, Any]:
    filename = os.path.basename(file_path)
    stem, ext = os.path.splitext(filename)
    ext = ext.lower()
    format_label = ext[1:].upper() if ext else "AUDIO"

    try:
        st = os.stat(file_path)
        size_bytes = int(st.st_size)
        mtime = float(st.st_mtime)
        ctime = float(st.st_ctime)
    except OSError:
        size_bytes = 0
        mtime = 0.0
        ctime = 0.0

    fields = _read_audio_container_fields(file_path, include_raw=True)
    has_explicit_title = bool(fields["title"])
    has_workflow = fields["has_workflow"]
    comfy_recipe = _parse_audio_comfy_recipe(fields["prompt_graph"], fields["workflow"]) if has_workflow else None

    cover_source = "none"
    cw, ch, cfmt = 0, 0, ""
    has_cover = False
    if fields["cover_bytes"]:
        cover_source = "embedded"
        cw, ch, cfmt = _inspect_image_bytes(fields["cover_bytes"])
        has_cover = _save_cover_jpeg(fields["cover_bytes"], cover_out_path)
    else:
        sidecar = _find_sidecar_cover_path(file_path)
        if sidecar:
            cover_source = "sidecar"
            try:
                with open(sidecar, "rb") as f:
                    cw, ch, cfmt = _inspect_image_bytes(f.read())
            except Exception:
                pass
            has_cover = _save_cover_from_sidecar(file_path, cover_out_path)

    cover_mtime = 0.0
    if has_cover and os.path.isfile(cover_out_path):
        try:
            cover_mtime = os.path.getmtime(cover_out_path)
        except OSError:
            cover_mtime = 0.0

    has_any_core_tag = any(
        [
            has_explicit_title,
            bool(fields["artist"]),
            bool(fields["album"]),
            bool(fields["genre"]),
            bool(fields["lyrics"]),
            bool(fields["comment"]),
            bool(fields["style_prompt"]),
            bool(fields["cover_bytes"]),
        ]
    )
    audio_origin = _classify_audio_origin(
        has_workflow=has_workflow,
        source_url=fields["source_url"],
        suno_marker=bool(fields["suno_marker"]),
        has_any_core_tag=has_any_core_tag,
        override_val=fields["audio_origin_override"],
    )

    sidecar_lrc = _read_sidecar_lrc_text(file_path)
    synced_lyrics = sidecar_lrc or fields.get("synced_lyrics") or ""

    return {
        "filename": filename,
        "stem": stem,
        "format_label": format_label,
        "editable_supported": ext in {".mp3", ".flac", ".ogg", ".m4a"},
        "duration_sec": fields["duration_sec"],
        "bitrate_kbps": fields["bitrate_kbps"],
        "bitrate_mode": fields["bitrate_mode"],
        "sample_rate": fields["sample_rate"],
        "channels": fields["channels"],
        "encoder": fields["encoder"],
        "tag_standard": fields["tag_standard"],
        "file_size_bytes": size_bytes,
        "file_size_mb": round(size_bytes / (1024 * 1024), 2) if size_bytes else 0.0,
        "mtime": mtime,
        "ctime": ctime,
        "has_cover": has_cover,
        "cover_mtime": cover_mtime,
        "cover_source": cover_source,
        "cover_width": cw,
        "cover_height": ch,
        "cover_format": cfmt,
        "title": fields["title"],
        "artist": fields["artist"],
        "album": fields["album"],
        "album_artist": fields["album_artist"],
        "genre": fields["genre"],
        "year": fields["year"],
        "track_number": fields["track_number"],
        "bpm": fields["bpm"],
        "musical_key": fields["musical_key"],
        "style_prompt": fields["style_prompt"],
        "negative_style": fields["negative_style"],
        "ai_model": (comfy_recipe.get("model") if comfy_recipe and comfy_recipe.get("model") else fields["ai_model"]),
        "lyrics": fields["lyrics"],
        "synced_lyrics": synced_lyrics,
        "has_lrc_sidecar": bool(sidecar_lrc),
        "comment": fields["comment"],
        "source_url": fields["source_url"],
        "audio_origin": audio_origin,
        "audio_origin_override": fields["audio_origin_override"],
        "has_workflow": has_workflow,
        "comfy_recipe": comfy_recipe,
        "raw_frames": fields["raw_frames"],
    }


def extract_audio_workflow(file_path: str) -> Dict[str, Any]:
    fields = _read_audio_container_fields(file_path, include_raw=False)
    return {
        "workflow": fields.get("workflow"),
        "prompt_graph": fields.get("prompt_graph"),
    }


def _is_permission_err(exc: BaseException, _depth: int = 0) -> bool:
    if _depth > 4 or exc is None:
        return False
    if isinstance(exc, PermissionError):
        return True
    if getattr(exc, "winerror", None) in (5, 32, 33):
        return True
    cause = getattr(exc, "__cause__", None) or getattr(exc, "__context__", None)
    if cause is not None and _is_permission_err(cause, _depth + 1):
        return True
    # mutagen wraps OS lock errors inside MutagenError(str) sometimes
    if mutagen is not None and isinstance(exc, getattr(mutagen, "MutagenError", ())):
        msg = str(exc).lower()
        if "permission denied" in msg or "winerror 32" in msg or "being used by another process" in msg:
            return True
    return False


def _retry_io(fn: Any) -> Any:
    last_err: Optional[Exception] = None
    for attempt in range(4):
        try:
            return fn()
        except Exception as exc:
            if not _is_permission_err(exc):
                raise
            last_err = exc
            time.sleep(0.10 * (attempt + 1))
    if last_err is not None:
        raise last_err


def _staged_audio_edit(file_path: str, edit_fn: Any) -> None:
    """Copy audio file to a sibling temp copy (same ext), mutate, fsync, and atomically replace."""
    parent = os.path.dirname(os.path.abspath(file_path))
    base = os.path.basename(file_path)
    stem, ext = os.path.splitext(base)
    tmp_path = os.path.join(parent, f".{stem[:40]}.atelier_{os.getpid()}_{uuid.uuid4().hex[:8]}.tmp{ext}")
    try:
        shutil.copy2(file_path, tmp_path)
        edit_fn(tmp_path)
        try:
            with open(tmp_path, "rb+") as fh:
                fh.flush()
                os.fsync(fh.fileno())
        except OSError:
            pass
        _retry_io(lambda: os.replace(tmp_path, file_path))
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


@contextmanager
def _maybe_preserve_mtime(file_path: str, enabled: bool):
    """Snapshot file access/modified timestamps before writing and restore them on exit."""
    orig_times = None
    if enabled:
        try:
            st = os.stat(file_path)
            orig_times = (st.st_atime_ns, st.st_mtime_ns)
        except OSError:
            orig_times = None
    try:
        yield
    finally:
        if orig_times is not None:
            try:
                os.utime(file_path, ns=orig_times)
            except OSError:
                pass


_AUDIO_WRITE_LOCKS_GUARD = threading.Lock()
_AUDIO_WRITE_LOCKS: Dict[str, threading.Lock] = {}


def _get_audio_file_lock(file_path: str) -> threading.Lock:
    key = os.path.normcase(os.path.abspath(file_path))
    with _AUDIO_WRITE_LOCKS_GUARD:
        lock = _AUDIO_WRITE_LOCKS.get(key)
        if lock is None:
            lock = threading.Lock()
            _AUDIO_WRITE_LOCKS[key] = lock
        return lock


def write_audio_track_tags(file_path: str, updates: Dict[str, Any], preserve_mtime: bool = False) -> None:
    if mutagen is None:
        raise RuntimeError("mutagen is not installed")
    ext = os.path.splitext(file_path)[1].lower()
    if ext == ".wav":
        raise ValueError("WAV files do not support editable ID3 metadata tags")
    if ext not in {".mp3", ".flac", ".ogg", ".m4a"}:
        raise ValueError(f"Unsupported format for tag editing: {ext}")

    with _get_audio_file_lock(file_path):
        with _maybe_preserve_mtime(file_path, preserve_mtime):
            _staged_audio_edit(file_path, lambda target: _write_audio_track_tags_inner(target, ext, updates))


def _write_audio_track_tags_inner(file_path: str, ext: str, updates: Dict[str, Any]) -> None:

    def _norm(key: str) -> str:
        return str(updates.get(key) or "").strip()

    if ext == ".mp3":
        if ID3 is None:
            raise RuntimeError("mutagen.id3 unavailable")
        try:
            tags = ID3(file_path)
        except ID3NoHeaderError:
            tags = ID3()

        simple_map = {
            "title": ("TIT2", TIT2),
            "artist": ("TPE1", TPE1),
            "album": ("TALB", TALB),
            "album_artist": ("TPE2", TPE2),
            "genre": ("TCON", TCON),
            "bpm": ("TBPM", TBPM),
            "musical_key": ("TKEY", TKEY),
            "track_number": ("TRCK", TRCK),
        }
        for key, (fid, cls) in simple_map.items():
            if key in updates:
                val = _norm(key)
                tags.delall(fid)
                if val:
                    tags.add(cls(encoding=3, text=val))

        if "year" in updates:
            val = _norm("year")
            tags.delall("TDRC")
            tags.delall("TYER")
            if val:
                tags.add(TDRC(encoding=3, text=val))

        if "lyrics" in updates:
            val = str(updates.get("lyrics") or "").strip()
            tags.delall("USLT")
            if val:
                tags.add(USLT(encoding=3, lang="eng", desc="", text=val))

        if "comment" in updates:
            val = str(updates.get("comment") or "").strip()
            # Never remove COMM frames carrying ComfyUI workflow/prompt JSON!
            for k in list(tags.keys()):
                if k.startswith("COMM"):
                    fr = tags[k]
                    ftxt = " ".join(str(t) for t in (getattr(fr, "text", None) or [])).strip()
                    wf, pg = _try_classify_comfy_json(ftxt)
                    if wf is None and pg is None:
                        del tags[k]
            if val:
                tags.add(COMM(encoding=3, lang="eng", desc="", text=val))

        if "source_url" in updates:
            val = _norm("source_url")
            tags.delall("WOAS")
            tags.delall("WOAR")
            for k in list(tags.keys()):
                if k.startswith("WXXX:") and str(getattr(tags[k], "desc", "") or "").lower() in ("", "url", "source_url"):
                    del tags[k]
            if val:
                tags.add(WOAS(url=val))

        if "style_prompt" in updates:
            val = str(updates.get("style_prompt") or "").strip()
            for k in list(tags.keys()):
                if k.startswith("TXXX:") and str(getattr(tags[k], "desc", "") or "").lower() == "style_prompt":
                    del tags[k]
            if val:
                tags.add(TXXX(encoding=3, desc="style_prompt", text=val))

        if "negative_style" in updates:
            val = str(updates.get("negative_style") or "").strip()
            for k in list(tags.keys()):
                if k.startswith("TXXX:") and str(getattr(tags[k], "desc", "") or "").lower() in ("negative_style", "negative_tags", "negative_prompt"):
                    del tags[k]
            if val:
                tags.add(TXXX(encoding=3, desc="negative_style", text=val))

        if "ai_model" in updates:
            val = _norm("ai_model")
            for k in list(tags.keys()):
                if k.startswith("TXXX:") and str(getattr(tags[k], "desc", "") or "").lower() == "ai_model":
                    del tags[k]
            if val:
                tags.add(TXXX(encoding=3, desc="ai_model", text=val))

        if "audio_origin_override" in updates:
            val = _norm("audio_origin_override").lower()
            for k in list(tags.keys()):
                if k.startswith("TXXX:") and str(getattr(tags[k], "desc", "") or "").lower() == "audio_origin":
                    del tags[k]
            if val in ("comfyui", "suno", "standard", "untagged"):
                tags.add(TXXX(encoding=3, desc="audio_origin", text=val))

        _retry_io(lambda: tags.save(file_path, v2_version=3))
        return

    if ext == ".m4a":
        mp4 = MP4(file_path)
        if mp4.tags is None:
            mp4.add_tags()
        t = mp4.tags
        m4a_map = {
            "title": "\xa9nam",
            "artist": "\xa9ART",
            "album": "\xa9alb",
            "album_artist": "aART",
            "genre": "\xa9gen",
            "year": "\xa9day",
            "lyrics": "\xa9lyr",
            "comment": "\xa9cmt",
        }
        for key, atom in m4a_map.items():
            if key in updates:
                val = str(updates.get(key) or "").strip()
                if val:
                    t[atom] = [val]
                else:
                    t.pop(atom, None)
        if "bpm" in updates:
            val = _norm("bpm")
            if val:
                try:
                    t["tmpo"] = [int(round(float(val)))]
                except Exception:
                    t.pop("tmpo", None)
            else:
                t.pop("tmpo", None)
        if "track_number" in updates:
            val = _norm("track_number")
            if val:
                try:
                    num = int(val.split("/")[0])
                    t["trkn"] = [(num, 0)]
                except Exception:
                    pass
            else:
                t.pop("trkn", None)
        if "style_prompt" in updates:
            val = str(updates.get("style_prompt") or "").strip()
            k = "----:com.apple.iTunes:style_prompt"
            if val:
                t[k] = [val.encode("utf-8")]
            else:
                t.pop(k, None)
        if "negative_style" in updates:
            val = str(updates.get("negative_style") or "").strip()
            k = "----:com.apple.iTunes:negative_style"
            if val:
                t[k] = [val.encode("utf-8")]
            else:
                t.pop(k, None)
        if "ai_model" in updates:
            val = _norm("ai_model")
            k = "----:com.apple.iTunes:ai_model"
            if val:
                t[k] = [val.encode("utf-8")]
            else:
                t.pop(k, None)
        if "musical_key" in updates:
            val = _norm("musical_key")
            k = "----:com.apple.iTunes:initialkey"
            if val:
                t[k] = [val.encode("utf-8")]
            else:
                t.pop(k, None)
        if "source_url" in updates:
            val = str(updates.get("source_url") or "").strip()
            k = "----:com.apple.iTunes:source_url"
            if val:
                t[k] = [val.encode("utf-8")]
            else:
                t.pop(k, None)
        if "audio_origin_override" in updates:
            val = _norm("audio_origin_override").lower()
            k = "----:com.apple.iTunes:audio_origin"
            if val in ("comfyui", "suno", "standard", "untagged"):
                t[k] = [val.encode("utf-8")]
            else:
                t.pop(k, None)
        _retry_io(lambda: mp4.save())
        return

    # FLAC / OGG (Vorbis & Opus) comments
    if ext == ".flac":
        audio = FLAC(file_path)
    else:
        audio = mutagen.File(file_path, easy=False) if mutagen is not None else None
        if audio is None:
            audio = OggVorbis(file_path)
        elif audio.tags is None and hasattr(audio, "add_tags"):
            try:
                audio.add_tags()
            except Exception:
                pass
    vorbis_map = {
        "title": "title",
        "artist": "artist",
        "album": "album",
        "album_artist": "albumartist",
        "genre": "genre",
        "year": "date",
        "track_number": "tracknumber",
        "bpm": "bpm",
        "musical_key": "initialkey",
        "lyrics": "lyrics",
        "comment": "comment",
        "source_url": "source_url",
        "style_prompt": "style_prompt",
        "negative_style": "negative_style",
        "ai_model": "ai_model",
    }
    for key, vkey in vorbis_map.items():
        if key in updates:
            val = str(updates.get(key) or "").strip()
            if key == "source_url":
                for alias in ("url", "URL"):
                    audio.pop(alias, None)
            if val:
                audio[vkey] = [val]
            else:
                audio.pop(vkey, None)
    if "audio_origin_override" in updates:
        val = _norm("audio_origin_override").lower()
        if val in ("comfyui", "suno", "standard", "untagged"):
            audio["audio_origin"] = [val]
        else:
            audio.pop("audio_origin", None)
    _retry_io(lambda: audio.save())


def _encode_cover_jpeg(raw_bytes: bytes, max_dim: int = 1024) -> Tuple[bytes, int, int]:
    with Image.open(io.BytesIO(raw_bytes)) as img:
        if img.mode != "RGB":
            img = img.convert("RGB")
        if max(img.size) > max_dim:
            img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        w, h = img.size
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=92, optimize=True)
        return buf.getvalue(), int(w), int(h)


def write_audio_track_cover(
    file_path: str,
    raw_image_bytes: Optional[bytes],
    cover_out_path: str,
    preserve_mtime: bool = False,
) -> None:
    if mutagen is None:
        raise RuntimeError("mutagen is not installed")
    ext = os.path.splitext(file_path)[1].lower()
    if ext == ".wav":
        raise ValueError("WAV files do not support embedded cover art")
    if ext not in {".mp3", ".flac", ".ogg", ".m4a"}:
        raise ValueError(f"Unsupported format for cover art: {ext}")

    clean_jpeg_out: Optional[bytes] = None
    with _get_audio_file_lock(file_path):
        with _maybe_preserve_mtime(file_path, preserve_mtime):
            if raw_image_bytes:
                clean_jpeg, cw, ch = _encode_cover_jpeg(raw_image_bytes, max_dim=1024)
                clean_jpeg_out = clean_jpeg
                _staged_audio_edit(
                    file_path,
                    lambda target: _write_audio_track_cover_stage(target, ext, clean_jpeg, cw, ch),
                )
            else:
                _staged_audio_edit(
                    file_path,
                    lambda target: _remove_audio_track_cover_stage(target, ext),
                )

    if clean_jpeg_out is not None:
        _save_cover_jpeg(clean_jpeg_out, cover_out_path)
        return
    if os.path.isfile(cover_out_path):
        try:
            os.remove(cover_out_path)
        except OSError:
            pass
    _save_cover_from_sidecar(file_path, cover_out_path)


def _write_audio_track_cover_stage(
    file_path: str,
    ext: str,
    clean_jpeg: bytes,
    cw: int,
    ch: int,
) -> None:
    if ext == ".mp3":
        try:
            tags = ID3(file_path)
        except ID3NoHeaderError:
            tags = ID3()
        tags.delall("APIC")
        tags.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="Cover", data=clean_jpeg))
        _retry_io(lambda: tags.save(file_path, v2_version=3))
    elif ext == ".m4a":
        mp4 = MP4(file_path)
        if mp4.tags is None:
            mp4.add_tags()
        mp4.tags["covr"] = [MP4Cover(clean_jpeg, imageformat=MP4Cover.FORMAT_JPEG)]
        _retry_io(lambda: mp4.save())
    elif ext == ".flac":
        fl = FLAC(file_path)
        fl.clear_pictures()
        pic = FlacPicture()
        pic.type = 3
        pic.mime = "image/jpeg"
        pic.desc = "Cover"
        pic.width = cw
        pic.height = ch
        pic.depth = 24
        pic.data = clean_jpeg
        fl.add_picture(pic)
        _retry_io(lambda: fl.save())
    elif ext == ".ogg":
        ogg = (mutagen.File(file_path, easy=False) if mutagen is not None else None) or OggVorbis(file_path)
        if getattr(ogg, "tags", None) is None and hasattr(ogg, "add_tags"):
            try:
                ogg.add_tags()
            except Exception:
                pass
        pic = FlacPicture()
        pic.type = 3
        pic.mime = "image/jpeg"
        pic.desc = "Cover"
        pic.width = cw
        pic.height = ch
        pic.depth = 24
        pic.data = clean_jpeg
        ogg["metadata_block_picture"] = [base64.b64encode(pic.write()).decode("ascii")]
        _retry_io(lambda: ogg.save())


def _remove_audio_track_cover_stage(file_path: str, ext: str) -> None:
    if ext == ".mp3":
        try:
            tags = ID3(file_path)
            tags.delall("APIC")
            _retry_io(lambda: tags.save(file_path, v2_version=3))
        except ID3NoHeaderError:
            pass
    elif ext == ".m4a":
        mp4 = MP4(file_path)
        if mp4.tags and "covr" in mp4.tags:
            mp4.tags.pop("covr", None)
            _retry_io(lambda: mp4.save())
    elif ext == ".flac":
        fl = FLAC(file_path)
        fl.clear_pictures()
        _retry_io(lambda: fl.save())
    elif ext == ".ogg":
        ogg = (mutagen.File(file_path, easy=False) if mutagen is not None else None) or OggVorbis(file_path)
        ogg.pop("metadata_block_picture", None)
        _retry_io(lambda: ogg.save())


_SUNO_UUID_RE = re.compile(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", re.I)
_SUNO_ALLOWED_HOSTS = {"suno.com", "www.suno.com", "suno.ai", "www.suno.ai"}


def _is_suno_cdn_host(hostname: str) -> bool:
    h = (hostname or "").strip().lower().rstrip(".")
    return bool(h) and (h == "suno.com" or h.endswith(".suno.com") or h == "suno.ai" or h.endswith(".suno.ai"))


def _is_public_hostname(hostname: str) -> bool:
    import ipaddress
    import socket

    h = (hostname or "").strip().lower()
    if not h or h in ("localhost", "localhost.localdomain"):
        return False
    try:
        infos = socket.getaddrinfo(h, None, proto=socket.IPPROTO_TCP)
    except Exception:
        return False
    if not infos:
        return False
    for info in infos:
        ip_str = info[4][0].split("%", 1)[0]
        try:
            ip = ipaddress.ip_address(ip_str)
            if not ip.is_global:
                return False
        except ValueError:
            return False
    return True


def _safe_suno_urlopen(url: str, headers: Dict[str, str], timeout: float, max_bytes: int, allow_subdomains: bool = False, require_image: bool = False) -> Tuple[str, bytes]:
    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, hdrs, newurl):
            return None

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect)
    cur_url = url
    for _ in range(4):
        parsed = urllib.parse.urlparse(cur_url)
        host = (parsed.hostname or "").lower()
        if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
            raise ValueError("Blocked non-HTTPS or credentialed URL")
        if parsed.port not in (None, 443):
            raise ValueError("Blocked non-443 port")
        host_ok = _is_suno_cdn_host(host) if allow_subdomains else (host in _SUNO_ALLOWED_HOSTS)
        if not host_ok or not _is_public_hostname(host):
            raise ValueError("Blocked disallowed or non-public host")
        req = urllib.request.Request(cur_url, headers=headers)
        try:
            with opener.open(req, timeout=timeout) as resp:
                if require_image:
                    ctype = (resp.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
                    if not ctype.startswith("image/"):
                        raise ValueError("Response is not an image")
                data = resp.read(max_bytes + 1)
                if len(data) > max_bytes:
                    raise ValueError("Response exceeds maximum size")
                return resp.geturl() or cur_url, data
        except urllib.error.HTTPError as exc:
            if exc.code in (301, 302, 303, 307, 308):
                loc = exc.headers.get("Location") or ""
                if not loc:
                    raise
                cur_url = urllib.parse.urljoin(cur_url, loc)
                continue
            raise
    raise ValueError("Too many redirects")


def normalize_suno_song_url(raw_input: str) -> Tuple[str, str]:
    s = str(raw_input or "").strip()
    if not s:
        return "", ""
    m = _SUNO_UUID_RE.search(s)
    if m:
        sid = m.group(1).lower()
        return f"https://suno.com/song/{sid}", sid
    try:
        parsed = urllib.parse.urlparse(s if "://" in s else f"https://{s}")
    except Exception:
        return "", ""
    if parsed.username or parsed.password or parsed.port not in (None, 443):
        return "", ""
    host = (parsed.hostname or "").lower()
    if host in _SUNO_ALLOWED_HOSTS:
        clean_url = urllib.parse.urlunparse(("https", host, parsed.path, "", parsed.query, ""))
        return clean_url, ""
    return "", ""


def _decode_suno_rsc_chunks(html: str) -> Tuple[str, Dict[str, str]]:
    pushes = re.findall(r'self\.__next_f\.push\(\[\s*1\s*,\s*("(?:\\.|[^"\\])*")\s*\]\)', html)
    stream_parts: List[str] = []
    for raw_lit in pushes:
        try:
            decoded = json.loads(raw_lit)
            if isinstance(decoded, str):
                stream_parts.append(decoded)
        except Exception:
            continue
    stream_text = "".join(stream_parts)
    if not stream_text:
        return html, {}

    text_chunks: Dict[str, str] = {}
    stream_bytes = stream_text.encode("utf-8", errors="replace")
    chunk_hdr_re = re.compile(rb"(?:^|\n)([0-9a-f]{1,4}):T([0-9a-f]+),")
    for hdr in chunk_hdr_re.finditer(stream_bytes):
        cid = hdr.group(1).decode("ascii")
        blen = int(hdr.group(2), 16)
        bstart = hdr.end()
        if blen > 0:
            body_bytes = stream_bytes[bstart : bstart + blen]
            text_chunks[cid] = body_bytes.decode("utf-8", errors="replace").strip()
    return stream_text, text_chunks


def _extract_rsc_field(stream_text: str, text_chunks: Dict[str, str], field: str) -> str:
    m = re.search(r'"' + re.escape(field) + r'"\s*:\s*("(?:\\.|[^"\\])*")', stream_text)
    if not m:
        return ""
    try:
        val = json.loads(m.group(1))
    except Exception:
        val = ""
    if not isinstance(val, str):
        return ""
    val = val.strip()
    if val.startswith("$") and len(val) <= 6:
        ref = val[1:]
        if ref in text_chunks:
            return text_chunks[ref]
        return ""
    return val


def fetch_suno_song_metadata(url_or_id: str, include_cover_b64: bool = True) -> Dict[str, Any]:
    target_url, song_id = normalize_suno_song_url(url_or_id)
    if not target_url:
        return {"ok": False, "error": "Enter a valid suno.com song link or Song UUID"}

    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    }
    try:
        final_url, html_bytes = _safe_suno_urlopen(
            target_url, headers=headers, timeout=12, max_bytes=4 * 1024 * 1024, allow_subdomains=False
        )
        html = html_bytes.decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            return {"ok": False, "error": "Song not found or private on Suno (404)"}
        return {"ok": False, "error": f"Suno returned HTTP {exc.code}"}
    except Exception as exc:
        return {"ok": False, "error": f"Could not reach Suno: {exc}"}

    if "cf-turnstile" in html or "<title>Just a moment" in html:
        return {"ok": False, "error": "Suno blocked automated request with a challenge"}

    if not song_id:
        m = _SUNO_UUID_RE.search(final_url) or _SUNO_UUID_RE.search(html[:40000])
        if m:
            song_id = m.group(1).lower()
    canonical_url = f"https://suno.com/song/{song_id}" if song_id else final_url

    stream_text, text_chunks = _decode_suno_rsc_chunks(html)

    og_title_m = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']*)["\']', html, re.I)
    og_img_m = re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']*)["\']', html, re.I)

    def _clean_text(val: Any) -> str:
        s = str(val or "").strip()
        return html_lib.unescape(s).strip() if s else ""

    title = _clean_text(
        (og_title_m.group(1).strip() if og_title_m else "")
        or _extract_rsc_field(stream_text, text_chunks, "title")
    )
    if title.lower() in ("suno", "get the full app experience", "sharing settings"):
        title = ""

    # Locate clip metadata dict around song_id if possible
    clip_slice = stream_text
    if song_id and song_id in stream_text:
        idx = stream_text.rfind(song_id)
        # Prefer the occurrence that sits near a "metadata":{ object
        for occ in re.finditer(re.escape(song_id), stream_text):
            win = stream_text[occ.start() : occ.start() + 3000]
            if '"metadata":{' in win or '"model_name":' in win:
                idx = occ.start()
                break
        clip_slice = stream_text[max(0, idx - 600) : idx + 24000]

    meta_dict: Dict[str, Any] = {}
    meta_match = re.search(r'"metadata"\s*:\s*\{', clip_slice)
    if meta_match:
        brace_pos = meta_match.end() - 1
        try:
            parsed_meta, _ = json.JSONDecoder().raw_decode(clip_slice, brace_pos)
            if isinstance(parsed_meta, dict):
                meta_dict = parsed_meta
        except Exception:
            meta_dict = {}

    def _resolve_val(v: Any) -> str:
        if not isinstance(v, str):
            return ""
        s = v.strip()
        if s.startswith("$") and len(s) <= 8:
            return text_chunks.get(s[1:], "")
        return s

    def _extract_creator_name(src: str) -> str:
        # Creator object on Suno clips pairs user_id + display_name + handle (unlike model badges e.g. "V6")
        m1 = re.search(
            r'"user_id"\s*:\s*"[^"]+"\s*,\s*"display_name"\s*:\s*("(?:\\.|[^"\\])*")',
            src,
        )
        if m1:
            try:
                val = str(json.loads(m1.group(1))).strip()
                if val and not re.match(r"^v\d+(?:\.\d+)?$", val, re.I):
                    return val
            except Exception:
                pass
        m2 = re.search(
            r'"display_name"\s*:\s*("(?:\\.|[^"\\])*")\s*,\s*"handle"\s*:\s*("(?:\\.|[^"\\])*")',
            src,
        )
        if m2:
            try:
                val = str(json.loads(m2.group(1))).strip()
                if val and not re.match(r"^v\d+(?:\.\d+)?$", val, re.I):
                    return val
            except Exception:
                pass
        hm = _extract_rsc_field(src, text_chunks, "handle")
        if hm:
            return hm
        dn = _extract_rsc_field(src, text_chunks, "display_name")
        if dn and not re.match(r"^v\d+(?:\.\d+)?$", dn, re.I):
            return dn
        return ""

    artist = _clean_text(_extract_creator_name(clip_slice) or _extract_creator_name(stream_text))
    style_prompt = _clean_text(
        _resolve_val(meta_dict.get("tags"))
        or _extract_rsc_field(clip_slice, text_chunks, "tags")
    )
    negative_style = _clean_text(_resolve_val(meta_dict.get("negative_tags")))
    genre = _clean_text(
        _extract_rsc_field(clip_slice, text_chunks, "display_tags")
        or _resolve_val(meta_dict.get("display_tags"))
    )
    lyrics = _clean_text(_resolve_val(meta_dict.get("prompt")))
    if not lyrics:
        cand_pr = _clean_text(_extract_rsc_field(clip_slice, text_chunks, "prompt"))
        if cand_pr.strip().lower() not in ("prompt",):
            lyrics = cand_pr
    created_at = _extract_rsc_field(clip_slice, text_chunks, "created_at") or _extract_rsc_field(stream_text, text_chunks, "created_at")
    major_ver = _clean_text(_extract_rsc_field(clip_slice, text_chunks, "major_model_version") or _extract_rsc_field(stream_text, text_chunks, "major_model_version"))
    model_name = _clean_text(_extract_rsc_field(clip_slice, text_chunks, "model_name") or _extract_rsc_field(stream_text, text_chunks, "model_name"))
    if major_ver and model_name and major_ver.lower() not in model_name.lower():
        model_label = f"{major_ver} / {model_name}"
    else:
        model_label = model_name or major_ver

    img_url = (
        _extract_rsc_field(clip_slice, text_chunks, "image_large_url")
        or _extract_rsc_field(clip_slice, text_chunks, "image_url")
        or (og_img_m.group(1).strip() if og_img_m else "")
    )

    year = ""
    if created_at:
        ym = re.match(r"(\d{4})-", created_at)
        if ym:
            year = ym.group(1)

    bpm = ""
    if style_prompt:
        bm = re.search(r"\b(\d{2,3})\s*BPM\b", style_prompt, re.I)
        if bm:
            bnum = int(bm.group(1))
            if 40 <= bnum <= 240:
                bpm = str(bnum)

    if not any([title, artist, style_prompt, negative_style, lyrics, genre]):
        return {"ok": False, "error": "No public Suno metadata found for that song link"}

    cover_data_url = ""
    if include_cover_b64 and img_url and img_url.startswith("https://"):
        try:
            _, raw_cov = _safe_suno_urlopen(
                img_url,
                headers={"User-Agent": headers["User-Agent"]},
                timeout=10,
                max_bytes=16 * 1024 * 1024,
                allow_subdomains=True,
                require_image=True,
            )
            if raw_cov:
                clean_jpg, _, _ = _encode_cover_jpeg(raw_cov, max_dim=1024)
                cover_data_url = "data:image/jpeg;base64," + base64.b64encode(clean_jpg).decode("ascii")
        except Exception:
            cover_data_url = ""

    return {
        "ok": True,
        "suno": {
            "song_id": song_id,
            "url": canonical_url,
            "title": title,
            "artist": artist,
            "genre": genre,
            "style_prompt": style_prompt,
            "negative_style": negative_style,
            "lyrics": lyrics,
            "year": year,
            "bpm": bpm,
            "model_name": model_name,
            "model_label": model_label,
            "cover_url": img_url,
            "cover_data_url": cover_data_url,
        },
    }


class AudioIndexer:
    def __init__(self, output_dir: str):
        self.output_dir = os.path.abspath(output_dir)
        self.executor = ThreadPoolExecutor(max_workers=8, thread_name_prefix="hm_audio_worker")
        self._state_lock = threading.Lock()
        self._io_lock = threading.Lock()
        self._dirty = False

        dir_hash = hashlib.md5(os.path.normcase(self.output_dir).encode("utf-8")).hexdigest()[:12]
        self.cache_dir = os.path.join(AUDIO_CACHE_ROOT, dir_hash)
        self.covers_dir = os.path.join(self.cache_dir, "covers")
        os.makedirs(self.covers_dir, exist_ok=True)
        self.index_path = os.path.join(self.cache_dir, "audio_index.json")

        self._index: Dict[str, Dict[str, Any]] = self._load_json(self.index_path, {})

    @staticmethod
    def _load_json(path: str, default: Any) -> Any:
        if os.path.isfile(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                pass
        return default

    @staticmethod
    def _atomic_write_json(path: str, data: Any) -> None:
        tmp = f"{path}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        except Exception:
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except Exception:
                pass

    @staticmethod
    def make_file_key(subfolder: str, filename: str) -> str:
        clean_sub = (subfolder or "").replace("\\", "/").strip("/")
        return f"{clean_sub}/{filename}" if clean_sub else filename

    def cover_path_for_key(self, rel_key: str) -> str:
        h = hashlib.md5(rel_key.encode("utf-8", errors="ignore")).hexdigest()[:16]
        return os.path.join(self.covers_dir, f"{h}.jpg")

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
            if ext.lower() not in SUPPORTED_AUDIO_EXTS:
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
        return os.path.join(os.path.realpath(cur), filename)

    def _scan_directory_fast(self) -> Tuple[List[Tuple[str, str, str, float, int]], List[str]]:
        results: List[Tuple[str, str, str, float, int]] = []
        folders_set: Set[str] = set()
        if not os.path.exists(self.output_dir):
            return results, []

        def _walk(current_dir: str, rel_prefix: str) -> None:
            try:
                with os.scandir(current_dir) as it:
                    for entry in it:
                        name = entry.name
                        if name.startswith("."):
                            continue
                        try:
                            is_lnk = entry.is_symlink()
                        except OSError:
                            continue
                        if is_lnk:
                            continue
                        try:
                            if entry.is_dir(follow_symlinks=False):
                                next_rel = f"{rel_prefix}/{name}" if rel_prefix else name
                                folders_set.add(next_rel)
                                _walk(entry.path, next_rel)
                            elif entry.is_file(follow_symlinks=False):
                                _, ext = os.path.splitext(name)
                                if ext.lower() in SUPPORTED_AUDIO_EXTS:
                                    st = entry.stat(follow_symlinks=False)
                                    sub = rel_prefix
                                    if sub == "":
                                        folders_set.add("(Root)")
                                    rel_key = f"{sub}/{name}" if sub else name
                                    results.append((rel_key, sub, name, float(st.st_mtime), int(st.st_size)))
                        except OSError:
                            continue
            except OSError:
                pass

        _walk(self.output_dir, "")
        sorted_folders = sorted(folders_set, key=lambda s: (0 if s == "(Root)" else 1, s.lower()))
        return results, sorted_folders

    def scan_and_index_sync(
        self,
        progress_cb: Optional[Any] = None,
        defer_waveforms: bool = True,
    ) -> Dict[str, Any]:
        entries, folders = self._scan_directory_fast()
        total = len(entries)
        dirty = False
        seen_keys: Set[str] = set()
        records_by_key: Dict[str, Dict[str, Any]] = {}
        to_extract: List[Tuple[str, str, str, float, int, str]] = []

        with self._state_lock:
            current_index = dict(self._index)

        for rel_key, subfolder, filename, mtime, size_bytes in entries:
            seen_keys.add(rel_key)
            cover_path = self.cover_path_for_key(rel_key)
            cached = current_index.get(rel_key)
            cover_valid = True
            if cached and cached.get("has_cover"):
                cover_valid = os.path.isfile(cover_path)

            if (
                cached
                and cover_valid
                and cached.get("mtime") == mtime
                and cached.get("file_size_bytes") == size_bytes
                and cached.get("audio_meta_version") == AUDIO_META_VERSION
            ):
                records_by_key[rel_key] = dict(cached)
            else:
                prev_peaks = (
                    cached.get("waveform_peaks")
                    if cached
                    and cached.get("mtime") == mtime
                    and cached.get("file_size_bytes") == size_bytes
                    and cached.get("waveform_ready")
                    else None
                )
                to_extract.append((rel_key, subfolder, filename, mtime, size_bytes, cover_path, prev_peaks))

        done_count = len(records_by_key)
        if progress_cb and total > 0:
            try:
                progress_cb(done_count, total)
            except Exception:
                pass

        def _extract_one(item_tuple: Tuple[str, str, str, float, int, str, Optional[List[float]]]) -> Tuple[str, Optional[Dict[str, Any]]]:
            rel_key, subfolder, filename, mtime, size_bytes, cover_path, prev_peaks = item_tuple
            try:
                full_path = os.path.join(self.output_dir, subfolder.replace("/", os.sep), filename)
                meta = extract_audio_metadata(
                    full_path,
                    cover_path,
                    compute_waveform=(not defer_waveforms),
                    cached_waveform=prev_peaks,
                )
                search_blob = " ".join(
                    [
                        filename.lower(),
                        subfolder.lower(),
                        (meta.get("title") or "").lower(),
                        (meta.get("artist") or "").lower(),
                        (meta.get("album") or "").lower(),
                        (meta.get("genre") or "").lower(),
                        (meta.get("year") or "").lower(),
                        (meta.get("audio_origin") or "").lower(),
                        (meta.get("ai_model") or "").lower(),
                        (meta.get("style_prompt") or "").lower(),
                        (meta.get("lyrics_preview") or "").lower(),
                        (meta.get("format_label") or "").lower(),
                    ]
                )
                record = {
                    "id": rel_key,
                    "file_key": rel_key,
                    "filename": filename,
                    "subfolder": subfolder,
                    "mtime": mtime,
                    **meta,
                    "search_blob": search_blob,
                }
                return rel_key, record
            except Exception as exc:
                print(f"[HammelArt Atelier] Audio extract warning on {filename}: {exc}")
                return rel_key, None

        extracted_new: Dict[str, Dict[str, Any]] = {}
        if to_extract:
            dirty = True
            for rel_key, record in self.executor.map(_extract_one, to_extract):
                if record is not None:
                    records_by_key[rel_key] = record
                    extracted_new[rel_key] = record
                done_count += 1
                if progress_cb and (done_count % 8 == 0 or done_count == total):
                    try:
                        progress_cb(done_count, total)
                    except Exception:
                        pass

        save_snap: Optional[Dict[str, Any]] = None
        with self._state_lock:
            for k, rec in extracted_new.items():
                live = self._index.get(k)
                if (
                    live
                    and live.get("mtime") == rec.get("mtime")
                    and live.get("file_size_bytes") == rec.get("file_size_bytes")
                ):
                    if live.get("waveform_ready") and not rec.get("waveform_ready"):
                        rec["waveform_peaks"] = live.get("waveform_peaks")
                        rec["waveform_ready"] = True
                self._index[k] = rec
            stale = [k for k in list(self._index.keys()) if k not in seen_keys]
            if stale:
                for k in stale:
                    self._index.pop(k, None)
                dirty = True
            for k in seen_keys:
                live = self._index.get(k)
                if live:
                    records_by_key[k] = dict(live)
            if dirty:
                save_snap = {k: dict(v) for k, v in self._index.items()}
                self._dirty = False

        if save_snap is not None:
            with self._io_lock:
                self._atomic_write_json(self.index_path, save_snap)

        tracks = list(records_by_key.values())
        tracks.sort(key=lambda x: x.get("mtime", 0), reverse=True)
        return {"tracks": tracks, "folders": folders}

    async def scan_and_index(
        self,
        progress_cb: Optional[Any] = None,
        defer_waveforms: bool = True,
    ) -> Dict[str, Any]:
        return await asyncio.to_thread(
            self.scan_and_index_sync,
            progress_cb=progress_cb,
            defer_waveforms=defer_waveforms,
        )

    def pending_waveform_keys(self) -> List[str]:
        with self._state_lock:
            pending = [
                (k, float(rec.get("mtime", 0) or 0.0))
                for k, rec in self._index.items()
                if not rec.get("waveform_ready")
            ]
        pending.sort(key=lambda pair: pair[1], reverse=True)
        return [k for k, _ in pending]

    def compute_waveform_for_key_sync(
        self,
        rel_key: str,
        persist: bool = True,
    ) -> Optional[Dict[str, Any]]:
        with self._state_lock:
            rec = self._index.get(rel_key)
            if not rec:
                return None
            if rec.get("waveform_ready"):
                return dict(rec)
            sub = str(rec.get("subfolder") or "")
            fn = str(rec.get("filename") or "")
            sz = int(rec.get("file_size_bytes") or 0)

        full_path = self.resolve_safe_path(sub, fn, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return None
        peaks, is_real = compute_waveform_peaks_checked(full_path, num_bars=72, size_bytes=sz)
        save_snap = None
        result_rec = None
        with self._state_lock:
            cur = self._index.get(rel_key)
            if not cur:
                return None
            cur["waveform_peaks"] = peaks
            cur["waveform_ready"] = bool(is_real)
            self._dirty = True
            if persist:
                save_snap = {k: dict(v) for k, v in self._index.items()}
                self._dirty = False
            result_rec = dict(cur)
        if save_snap is not None:
            with self._io_lock:
                self._atomic_write_json(self.index_path, save_snap)
        return result_rec

    def persist_index_sync(self) -> None:
        save_snap = None
        with self._state_lock:
            if self._dirty:
                save_snap = {k: dict(v) for k, v in self._index.items()}
                self._dirty = False
        if save_snap is not None:
            with self._io_lock:
                self._atomic_write_json(self.index_path, save_snap)

    def get_cover_path_sync(self, subfolder: str, filename: str) -> Optional[str]:
        full_path = self.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return None
        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        rel_key = self.make_file_key(sub_norm, filename)
        cover_path = self.cover_path_for_key(rel_key)
        if os.path.isfile(cover_path):
            return cover_path
        meta = extract_audio_metadata(full_path, cover_path, compute_waveform=False)
        if meta.get("has_cover") and os.path.isfile(cover_path):
            return cover_path
        return None

    async def get_cover_path(self, subfolder: str, filename: str) -> Optional[str]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self.executor, self.get_cover_path_sync, subfolder, filename)

    def refresh_single_track_sync(
        self,
        subfolder: str,
        filename: str,
        old_rel_key: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        sub_norm = (subfolder or "").replace("\\", "/").strip("/")
        if sub_norm == "(Root)":
            sub_norm = ""
        full_path = self.resolve_safe_path(sub_norm, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return None
        rel_key = self.make_file_key(sub_norm, filename)
        cover_path = self.cover_path_for_key(rel_key)
        try:
            st = os.stat(full_path)
            mtime = float(st.st_mtime)
        except OSError:
            mtime = 0.0

        with self._state_lock:
            prev = self._index.get(old_rel_key) if old_rel_key else None
            if not prev:
                prev = self._index.get(rel_key)
            prev_peaks = prev.get("waveform_peaks") if prev and prev.get("waveform_ready") else None

        meta = extract_audio_metadata(
            full_path,
            cover_path,
            compute_waveform=(prev_peaks is None),
            cached_waveform=prev_peaks,
        )
        search_blob = " ".join(
            [
                filename.lower(),
                sub_norm.lower(),
                (meta.get("title") or "").lower(),
                (meta.get("artist") or "").lower(),
                (meta.get("album") or "").lower(),
                (meta.get("genre") or "").lower(),
                (meta.get("year") or "").lower(),
                (meta.get("audio_origin") or "").lower(),
                (meta.get("ai_model") or "").lower(),
                (meta.get("style_prompt") or "").lower(),
                (meta.get("lyrics_preview") or "").lower(),
                (meta.get("format_label") or "").lower(),
            ]
        )
        record = {
            "id": rel_key,
            "file_key": rel_key,
            "filename": filename,
            "subfolder": sub_norm,
            "mtime": mtime,
            **meta,
            "search_blob": search_blob,
        }
        save_snap = None
        with self._state_lock:
            if old_rel_key and old_rel_key != rel_key:
                self._index.pop(old_rel_key, None)
            self._index[rel_key] = record
            save_snap = {k: dict(v) for k, v in self._index.items()}
            self._dirty = False
        with self._io_lock:
            self._atomic_write_json(self.index_path, save_snap)
        return dict(record)

    def get_raw_cover_sync(self, subfolder: str, filename: str) -> Tuple[Optional[bytes], str]:
        full_path = self.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return None, ""
        fields = _read_audio_container_fields(full_path, include_raw=False)
        if fields["cover_bytes"]:
            mime = fields["cover_mime"] or "image/jpeg"
            return fields["cover_bytes"], mime
        sidecar = _find_sidecar_cover_path(full_path)
        if sidecar:
            try:
                with open(sidecar, "rb") as f:
                    data = f.read()
                ext = os.path.splitext(sidecar)[1].lower()
                mime = "image/png" if ext == ".png" else "image/jpeg"
                return data, mime
            except Exception:
                pass
        return None, ""

    def get_audio_workflow_sync(self, subfolder: str, filename: str) -> Dict[str, Any]:
        full_path = self.resolve_safe_path(subfolder, filename, require_supported_ext=True)
        if not full_path or not os.path.isfile(full_path):
            return {"workflow": None, "prompt_graph": None}
        return extract_audio_workflow(full_path)

    def close(self) -> None:
        try:
            self.persist_index_sync()
        except Exception:
            pass
        self.executor.shutdown(wait=False, cancel_futures=True)


def _fmt_enhanced_lrc_ts(sec: float) -> str:
    fsec = float(sec)
    if not math.isfinite(fsec):
        fsec = 0.0
    ms_total = max(0, int(round(fsec * 1000)))
    m, rem = divmod(ms_total, 60000)
    s, ms = divmod(rem, 1000)
    cs = ms // 10
    return f"{m:02d}:{s:02d}.{cs:02d}"


def convert_suno_alignment_to_lrc(words_list: List[Dict[str, Any]], title: str = "", artist: str = "") -> Tuple[str, int, int]:
    """Convert Suno aligned word spans into clean Enhanced LRC text with <mm:ss.xx> tags.
    Handles both trailing-space (v2 API) and leading-space syllable tokens while stripping [bracket] stage cues.
    """
    if not isinstance(words_list, list) or not words_list:
        raise ValueError("No aligned word entries found")

    lines: List[List[Dict[str, Any]]] = [[]]
    in_bracket = False
    prev_ended_space = True

    def _strip_brackets_preserve_newlines(text: str) -> str:
        nonlocal in_bracket
        out_chars: List[str] = []
        for ch in text:
            if ch == "[":
                in_bracket = True
                continue
            if ch == "]":
                in_bracket = False
                continue
            if in_bracket:
                if ch == "\n":
                    out_chars.append("\n")
                continue
            out_chars.append(ch)
        return "".join(out_chars)

    for w in words_list:
        if not isinstance(w, dict):
            continue
        raw = str(w.get("word") or "")
        if not raw:
            continue
        try:
            s_ts = float(w.get("start_s", 0.0))
            e_ts = float(w.get("end_s", s_ts))
        except (TypeError, ValueError):
            continue
        if not math.isfinite(s_ts) or not math.isfinite(e_ts):
            continue
        if e_ts < s_ts:
            e_ts = s_ts

        cleaned = _strip_brackets_preserve_newlines(raw)
        if not cleaned:
            continue

        parts = cleaned.split("\n")
        non_empty_indices = [i for i, p in enumerate(parts) if p.strip()]
        word_part_idx = non_empty_indices[-1] if non_empty_indices else 0

        for pi, part in enumerate(parts):
            if pi > 0:
                if lines[-1]:
                    lines.append([])
                prev_ended_space = True
            if not part:
                continue
            lead_space = part[0].isspace()
            trail_space = part[-1].isspace()
            sub = part.strip()
            if not sub:
                prev_ended_space = True
                continue

            is_pre_break_punct = pi < word_part_idx
            if re.fullmatch(r"[.,!?;:—\-’\'\"]+", sub) and lines[-1]:
                lines[-1][-1]["text"] += sub
                if not is_pre_break_punct:
                    lines[-1][-1]["end"] = max(lines[-1][-1]["end"], e_ts)
                prev_ended_space = trail_space
                continue

            m_pref = re.match(r"^([.,!?;:—]+)\s+(.+)$", sub)
            if m_pref and lines[-1]:
                lines[-1][-1]["text"] += m_pref.group(1)
                sub = m_pref.group(2)
                lead_space = True

            if "—" in sub and not sub.endswith("—"):
                seg_a, seg_b = sub.split("—", 1)
                if seg_a and seg_b:
                    mid_ts = s_ts + (e_ts - s_ts) * (len(seg_a) / max(1, len(seg_a) + len(seg_b)))
                    lines[-1].append({"text": f"{seg_a}—", "start": s_ts, "end": mid_ts})
                    lines[-1].append({"text": seg_b, "start": mid_ts, "end": e_ts})
                    prev_ended_space = trail_space
                    continue

            starts_new_word = lead_space or prev_ended_space or not lines[-1]
            if not starts_new_word and lines[-1]:
                clean_sub = re.sub(r"^-([a-zA-Z]+)$", r"\1", sub)
                lines[-1][-1]["text"] += clean_sub
                if not is_pre_break_punct:
                    lines[-1][-1]["end"] = max(lines[-1][-1]["end"], e_ts)
            else:
                sub_parts = sub.split()
                if len(sub_parts) > 1:
                    dur = max(0.05, e_ts - s_ts)
                    step = dur / len(sub_parts)
                    for si, sp in enumerate(sub_parts):
                        if sp:
                            lines[-1].append(
                                {
                                    "text": sp,
                                    "start": s_ts + si * step,
                                    "end": s_ts + (si + 1) * step,
                                }
                            )
                else:
                    lines[-1].append({"text": sub, "start": s_ts, "end": e_ts})

            prev_ended_space = trail_space

    header: List[str] = []
    if title:
        header.append(f"[ti:{str(title).strip()}]")
    if artist:
        header.append(f"[ar:{str(artist).strip()}]")
    header.append("[re:HammelArt Atelier · Suno Alignment]")
    header.append("")

    body_lines: List[str] = []
    word_count = 0
    for ln in lines:
        if not ln:
            continue
        word_count += len(ln)
        line_start = _fmt_enhanced_lrc_ts(ln[0]["start"])
        chunks = " ".join(
            f"<{_fmt_enhanced_lrc_ts(tok['start'])}>{tok['text']}<{_fmt_enhanced_lrc_ts(tok['end'])}>"
            for tok in ln
        )
        body_lines.append(f"[{line_start}]{chunks}")

    if not body_lines:
        raise ValueError("Alignment produced no lyric lines")

    return "\n".join(header + body_lines) + "\n", len(body_lines), word_count


def normalize_lrc_or_suno_json(raw_text: str, title: str = "", artist: str = "") -> Tuple[str, int, int]:
    """Validate an LRC string or convert pasted Suno alignment JSON to Enhanced LRC."""
    src = str(raw_text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not src:
        raise ValueError("Empty LRC / alignment input")
    if len(src.encode("utf-8")) > 512 * 1024:
        raise ValueError("LRC input exceeds 512 KB limit")

    if src.startswith("{") or src.startswith("["):
        # Distinguish JSON array vs [mm:ss.xx] LRC line
        looks_like_lrc_ts = bool(re.match(r"^\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]", src)) or bool(
            re.match(r"^\[(ti|ar|al|au|by|re|ve|length|id|la|offset):", src, re.I)
        )
        if not looks_like_lrc_ts:
            try:
                parsed = json.loads(src)
                if isinstance(parsed, dict):
                    words = parsed.get("aligned_words") or parsed.get("words")
                elif isinstance(parsed, list):
                    words = parsed
                else:
                    words = None
                if isinstance(words, list) and words:
                    return convert_suno_alignment_to_lrc(words, title=title, artist=artist)
            except json.JSONDecodeError:
                pass
            except ValueError as exc:
                raise exc
            except Exception:
                pass

    has_ts = bool(re.search(r"\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]", src))
    if not has_ts:
        raise ValueError("No valid [mm:ss.xx] timestamps or Suno JSON found")
    line_count = len([ln for ln in src.split("\n") if re.search(r"\[\d{1,3}:\d{1,2}", ln)])
    return src + "\n", line_count, 0


def fetch_suno_aligned_lyrics(
    url_or_id: str,
    bearer_token: str,
    title: str = "",
    artist: str = "",
) -> Dict[str, Any]:
    """Fetch word-level aligned lyrics from Suno studio API using a verified Clerk Bearer JWT."""
    _, clip_id = normalize_suno_song_url(url_or_id)
    if not clip_id:
        return {"ok": False, "error": "Invalid or missing Suno Song UUID"}
    tok = str(bearer_token or "").strip()
    if not tok:
        return {"ok": False, "needs_auth": True, "error": "Missing Suno session token"}

    api_url = f"https://studio-api.prod.suno.com/api/gen/{clip_id}/aligned_lyrics/v2/"
    headers = {
        "Authorization": f"Bearer {tok}",
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    }
    try:
        _, raw_bytes = _safe_suno_urlopen(
            api_url,
            headers=headers,
            timeout=12.0,
            max_bytes=2 * 1024 * 1024,
            allow_subdomains=True,
        )
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            return {"ok": False, "needs_auth": True, "error": "Suno session expired — please reconnect"}
        if exc.code == 404:
            return {"ok": False, "error": "No word-level alignment available for this clip"}
        return {"ok": False, "error": f"Suno API returned HTTP {exc.code}"}
    except Exception as exc:
        return {"ok": False, "error": f"Failed to reach Suno alignment API: {exc}"}

    try:
        payload = json.loads(raw_bytes.decode("utf-8", errors="replace"))
    except Exception:
        return {"ok": False, "error": "Invalid JSON returned by Suno alignment API"}

    if isinstance(payload, dict):
        status_val = str(payload.get("status") or "").lower()
        if status_val == "processing":
            return {"ok": False, "error": "Suno is still processing alignment for this clip — try again in a moment"}
        if status_val == "unavailable":
            return {"ok": False, "error": "Suno marked alignment unavailable for this clip (e.g. instrumental)"}
        words = payload.get("aligned_words") or payload.get("words") or []
    elif isinstance(payload, list):
        words = payload
    else:
        words = []

    if not words:
        return {"ok": False, "error": "Suno returned no aligned words (track may be instrumental or unaligned)"}

    try:
        lrc_text, line_count, word_count = convert_suno_alignment_to_lrc(
            words, title=title, artist=artist
        )
    except Exception as exc:
        return {"ok": False, "error": str(exc)}

    return {
        "ok": True,
        "clip_id": clip_id,
        "lrc_text": lrc_text,
        "line_count": line_count,
        "word_count": word_count,
    }


_LRC_OFFSET_LINE_RE = re.compile(r"^\[offset:([+-]?\d+)\]\s*$", re.IGNORECASE)
_LRC_HEADER_LINE_RE = re.compile(r"^\[(?:ti|ar|al|au|by|re|ve|length|id|la):.*\]\s*$", re.IGNORECASE)


def _extract_lrc_offset_ms(lrc_text: str) -> int:
    for line in str(lrc_text or "").splitlines():
        m = _LRC_OFFSET_LINE_RE.match(line.strip())
        if m:
            try:
                return max(-15000, min(15000, int(m.group(1))))
            except ValueError:
                pass
    return 0


def _apply_lrc_offset_header(lrc_text: str, offset_ms: int) -> str:
    clamped = max(-15000, min(15000, int(round(offset_ms))))
    raw_lines = str(lrc_text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    filtered: List[str] = [ln for ln in raw_lines if not _LRC_OFFSET_LINE_RE.match(ln.strip())]
    if clamped == 0:
        return "\n".join(filtered).strip() + "\n"

    insert_at = 0
    for idx, ln in enumerate(filtered):
        if _LRC_HEADER_LINE_RE.match(ln.strip()):
            insert_at = idx + 1
        elif ln.strip():
            break
    filtered.insert(insert_at, f"[offset:{clamped}]")
    return "\n".join(filtered).strip() + "\n"


def write_sidecar_lrc_for_track(audio_file_path: str, lrc_text: str, preserve_offset: bool = False) -> Dict[str, Any]:
    """Atomically write companion <stem>.lrc next to audio_file_path."""
    lock = _get_audio_file_lock(audio_file_path)
    with lock:
        existing = _find_sidecar_lrc_path(audio_file_path)
        payload_text = str(lrc_text or "")
        if preserve_offset and existing:
            try:
                with open(existing, "rb") as ef:
                    prev_text = ef.read().decode("utf-8", errors="replace")
                prev_offset = _extract_lrc_offset_ms(prev_text)
                if prev_offset != 0 and _extract_lrc_offset_ms(payload_text) == 0:
                    payload_text = _apply_lrc_offset_header(payload_text, prev_offset)
            except Exception:
                pass
        target = existing or (os.path.splitext(audio_file_path)[0] + ".lrc")
        tmp = f"{target}.{os.getpid()}.tmp"
        try:
            with open(tmp, "w", encoding="utf-8", newline="\n") as f:
                f.write(payload_text)
            os.replace(tmp, target)
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except Exception:
                    pass
    return {"ok": True, "lrc_filename": os.path.basename(target)}


def set_sidecar_lrc_offset(audio_file_path: str, offset_ms: int) -> Dict[str, Any]:
    """Update or remove [offset:ms] inside existing sibling <stem>.lrc atomically."""
    clamped = max(-15000, min(15000, int(round(offset_ms))))
    lock = _get_audio_file_lock(audio_file_path)
    with lock:
        existing = _find_sidecar_lrc_path(audio_file_path)
        if not existing:
            raise FileNotFoundError("No companion .lrc file exists for this track")
        with open(existing, "rb") as f:
            raw = f.read()
        current_text = ""
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                current_text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if not current_text:
            current_text = raw.decode("utf-8", errors="replace")
        updated_text = _apply_lrc_offset_header(current_text, clamped)
        tmp = f"{existing}.{os.getpid()}.tmp"
        try:
            with open(tmp, "w", encoding="utf-8", newline="\n") as f:
                f.write(updated_text)
            os.replace(tmp, existing)
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except Exception:
                    pass
    return {"ok": True, "lrc_filename": os.path.basename(existing), "offset_ms": clamped}


def delete_sidecar_lrc_for_track(audio_file_path: str) -> Dict[str, Any]:
    """Remove sibling <stem>.lrc sidecar if present."""
    lock = _get_audio_file_lock(audio_file_path)
    with lock:
        existing = _find_sidecar_lrc_path(audio_file_path)
        if not existing:
            return {"ok": True, "deleted": False}
        os.remove(existing)
    return {"ok": True, "deleted": True, "lrc_filename": os.path.basename(existing)}
