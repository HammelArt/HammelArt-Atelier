"""
HammelArt Atelier Standalone Desktop Shell (WebView2)
=====================================================
Boots the local aiohttp gallery backend on a free localhost port in a background
thread and opens HammelArt Atelier inside a native theme-tinted WebView2 window.
"""

from __future__ import annotations

import argparse
import asyncio
import ctypes
from ctypes import wintypes
import json
import os
import socket
import subprocess
import sys
import threading
import time
import traceback
import uuid
from aiohttp import web
import webview

LAB_ROOT = os.path.dirname(os.path.abspath(__file__))
if LAB_ROOT not in sys.path:
    sys.path.insert(0, LAB_ROOT)

from fx_server import create_app, SESSION_STATE_PATH, USERDATA_DIR  # noqa: E402

APP_USER_MODEL_ID = "HammelArt.Atelier.Desktop"
ICON_PATH = os.path.join(LAB_ROOT, "assets", "hammelart_gallery.ico")
SOURCE_ICON_PNG = os.path.join(LAB_ROOT, "assets", "hammelart_icon.png")
THEME_ICON_DIR = os.path.join(USERDATA_DIR, "cache", "icons")

_LEGACY_PROFILE_DIR = os.path.join(LAB_ROOT, ".webview_profile")
PROFILE_DIR = os.path.join(USERDATA_DIR, "webview_profile")
if not os.path.exists(PROFILE_DIR) and os.path.isdir(_LEGACY_PROFILE_DIR):
    try:
        os.replace(_LEGACY_PROFILE_DIR, PROFILE_DIR)
    except OSError:
        PROFILE_DIR = _LEGACY_PROFILE_DIR

_LEGACY_WINDOW_STATE = os.path.join(LAB_ROOT, "desktop_window_state.json")
WINDOW_STATE_PATH = os.path.join(USERDATA_DIR, "desktop_window_state.json")
if not os.path.exists(WINDOW_STATE_PATH) and os.path.isfile(_LEGACY_WINDOW_STATE):
    try:
        os.replace(_LEGACY_WINDOW_STATE, WINDOW_STATE_PATH)
    except OSError:
        pass

_DEFAULT_W = 1480
_DEFAULT_H = 920
_MIN_W = 960
_MIN_H = 620


def _enumerate_monitor_work_rects_win32() -> list[tuple[int, int, int, int]]:
    """Returns list of (left, top, right, bottom) work areas across all active monitors."""
    if sys.platform != "win32":
        return []
    _ensure_win32_prototypes()
    rects: list[tuple[int, int, int, int]] = []
    try:
        user32 = ctypes.windll.user32
        MONITORENUMPROC = ctypes.WINFUNCTYPE(
            wintypes.BOOL,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.POINTER(wintypes.RECT),
            wintypes.LPARAM,
        )

        def _cb(hmon, _hdc, _lprc, _data):
            mi = _MONITORINFO()
            mi.cbSize = ctypes.sizeof(_MONITORINFO)
            if user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
                w = mi.rcWork
                rects.append((int(w.left), int(w.top), int(w.right), int(w.bottom)))
            return True

        cb_fn = MONITORENUMPROC(_cb)
        user32.EnumDisplayMonitors(None, None, cb_fn, 0)
    except Exception:
        pass
    return rects


def _clamp_window_bounds(
    x: int | None, y: int | None, width: int, height: int
) -> tuple[int | None, int | None, int, int]:
    """Clamps saved desktop coordinates/size safely onto currently connected monitors."""
    w = max(_MIN_W, int(width))
    h = max(_MIN_H, int(height))
    monitors = _enumerate_monitor_work_rects_win32()
    if not monitors:
        return (x, y, w, h)

    if x is None or y is None or x <= -30000 or y <= -30000:
        ml, mt, mr, mb = monitors[0]
        return (None, None, min(w, max(_MIN_W, mr - ml)), min(h, max(_MIN_H, mb - mt)))

    # Pick monitor with largest intersection area; if none overlaps, fall back to primary work area center.
    best_mon = None
    best_area = 0
    for ml, mt, mr, mb in monitors:
        ix = max(0, min(x + w, mr) - max(x, ml))
        iy = max(0, min(y + h, mb) - max(y, mt))
        area = ix * iy
        if area > best_area:
            best_area = area
            best_mon = (ml, mt, mr, mb)

    if best_mon is None or best_area < 80 * 80:
        ml, mt, mr, mb = monitors[0]
        w = min(w, max(_MIN_W, mr - ml))
        h = min(h, max(_MIN_H, mb - mt))
        return (ml + max(0, (mr - ml - w) // 2), mt + max(0, (mb - mt - h) // 2), w, h)

    ml, mt, mr, mb = best_mon
    mw = max(_MIN_W, mr - ml)
    mh = max(_MIN_H, mb - mt)
    w = min(w, mw)
    h = min(h, mh)
    cx = max(ml, min(int(x), mr - w))
    cy = max(mt, min(int(y), mb - h))
    return (cx, cy, w, h)


def _load_window_state() -> dict:
    fallback = {"x": None, "y": None, "width": _DEFAULT_W, "height": _DEFAULT_H, "mode": "normal", "ui_zoom": 1.0}
    if not os.path.isfile(WINDOW_STATE_PATH):
        return fallback
    try:
        with open(WINDOW_STATE_PATH, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if not isinstance(raw, dict):
            return fallback
        mode = raw.get("mode", "normal")
        if mode not in ("normal", "maximized", "fullscreen"):
            mode = "normal"
        rx = raw.get("x")
        ry = raw.get("y")
        rw = raw.get("width", _DEFAULT_W)
        rh = raw.get("height", _DEFAULT_H)
        rz = raw.get("ui_zoom", 1.0)
        x = int(rx) if isinstance(rx, (int, float)) else None
        y = int(ry) if isinstance(ry, (int, float)) else None
        w = int(rw) if isinstance(rw, (int, float)) else _DEFAULT_W
        h = int(rh) if isinstance(rh, (int, float)) else _DEFAULT_H
        ui_zoom = round(max(0.75, min(1.25, float(rz))), 2) if isinstance(rz, (int, float)) else 1.0
        cx, cy, cw, ch = _clamp_window_bounds(x, y, w, h)
        return {"x": cx, "y": cy, "width": cw, "height": ch, "mode": mode, "ui_zoom": ui_zoom}
    except Exception:
        return fallback


def _write_window_state(payload: dict) -> None:
    tmp = f"{WINDOW_STATE_PATH}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
        os.replace(tmp, WINDOW_STATE_PATH)
    except Exception:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except Exception:
                pass

_ACCENT_RGB: dict[str, tuple[int, int, int]] = {
    "cyber_violet": (168, 85, 247),
    "codex_pink": (236, 72, 153),
    "crimson_red": (217, 22, 40),
    "darkroom_emerald": (16, 185, 129),
    "midnight_cyan": (56, 189, 248),
    "solar_amber": (245, 158, 11),
    "stealth_obsidian": (148, 163, 184),
}


def _colorref(r: int, g: int, b: int) -> int:
    return ((b & 0xFF) << 16) | ((g & 0xFF) << 8) | (r & 0xFF)


def _blend_rgb(base: tuple[int, int, int], accent: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return (
        int(round(base[0] * (1.0 - t) + accent[0] * t)),
        int(round(base[1] * (1.0 - t) + accent[1] * t)),
        int(round(base[2] * (1.0 - t) + accent[2] * t)),
    )


def _read_session_theme() -> tuple[str, str]:
    if os.path.isfile(SESSION_STATE_PATH):
        try:
            with open(SESSION_STATE_PATH, "r", encoding="utf-8") as f:
                data = json.load(f)
            st = data.get("storage") if isinstance(data, dict) else {}
            if isinstance(st, dict):
                stage = st.get("argon_cb_stage_mode_v1", "dark")
                accent = st.get("argon_cb_accent_id_v1", "cyber_violet")
                return ("light" if stage == "light" else "dark", accent)
        except Exception:
            pass
    return ("dark", "cyber_violet")


def _find_port(preferred: list[int]) -> int:
    for port in preferred:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class _MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", wintypes.RECT),
        ("rcWork", wintypes.RECT),
        ("dwFlags", wintypes.DWORD),
    ]


_WIN32_PROTOS_READY = False


def _ensure_win32_prototypes() -> None:
    global _WIN32_PROTOS_READY
    if _WIN32_PROTOS_READY or sys.platform != "win32":
        return
    try:
        user32 = ctypes.windll.user32
        dwmapi = ctypes.windll.dwmapi
        user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
        user32.FindWindowW.restype = wintypes.HWND
        user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.GetWindowLongW.restype = ctypes.c_long
        user32.IsZoomed.argtypes = [wintypes.HWND]
        user32.IsZoomed.restype = wintypes.BOOL
        user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user32.GetWindowRect.restype = wintypes.BOOL
        user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
        user32.MonitorFromWindow.restype = wintypes.HANDLE
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(_MONITORINFO)]
        user32.GetMonitorInfoW.restype = wintypes.BOOL
        user32.LoadImageW.argtypes = [
            wintypes.HINSTANCE,
            wintypes.LPCWSTR,
            wintypes.UINT,
            ctypes.c_int,
            ctypes.c_int,
            wintypes.UINT,
        ]
        user32.LoadImageW.restype = wintypes.HANDLE
        user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.SendMessageW.restype = ctypes.c_ssize_t
        user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        user32.ShowWindow.restype = wintypes.BOOL
        user32.IsIconic.argtypes = [wintypes.HWND]
        user32.IsIconic.restype = wintypes.BOOL
        user32.IsWindow.argtypes = [wintypes.HWND]
        user32.IsWindow.restype = wintypes.BOOL
        user32.GetForegroundWindow.argtypes = []
        user32.GetForegroundWindow.restype = wintypes.HWND
        user32.BringWindowToTop.argtypes = [wintypes.HWND]
        user32.BringWindowToTop.restype = wintypes.BOOL
        user32.SetForegroundWindow.argtypes = [wintypes.HWND]
        user32.SetForegroundWindow.restype = wintypes.BOOL
        user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
        user32.GetWindowThreadProcessId.restype = wintypes.DWORD
        user32.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
        user32.AttachThreadInput.restype = wintypes.BOOL
        user32.SetWindowPos.argtypes = [
            wintypes.HWND,
            wintypes.HWND,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.c_int,
            wintypes.UINT,
        ]
        user32.SetWindowPos.restype = wintypes.BOOL
        ctypes.windll.kernel32.GetCurrentThreadId.argtypes = []
        ctypes.windll.kernel32.GetCurrentThreadId.restype = wintypes.DWORD
        user32.MessageBoxW.argtypes = [wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.UINT]
        user32.MessageBoxW.restype = ctypes.c_int
        dwmapi.DwmSetWindowAttribute.argtypes = [
            wintypes.HWND,
            wintypes.DWORD,
            ctypes.c_void_p,
            wintypes.DWORD,
        ]
        dwmapi.DwmSetWindowAttribute.restype = ctypes.HRESULT
    except Exception:
        pass
    _WIN32_PROTOS_READY = True


def _get_win32_window_state(
    title_hint: str = "HammelArt Atelier", hwnd: int = 0
) -> tuple[int, bool, bool]:
    """Returns (hwnd, is_borderless_fullscreen, is_maximized) cleanly via Win32."""
    if sys.platform != "win32":
        return (0, False, False)
    _ensure_win32_prototypes()
    try:
        user32 = ctypes.windll.user32
        target_hwnd = int(hwnd) if hwnd else int(user32.FindWindowW(None, title_hint) or 0)
        if not target_hwnd:
            return (0, False, False)
        GWL_STYLE = -16
        WS_CAPTION = 0x00C00000
        style = user32.GetWindowLongW(target_hwnd, GWL_STYLE)
        has_caption = bool(style & WS_CAPTION)
        is_maximized = bool(user32.IsZoomed(target_hwnd))

        rect = wintypes.RECT()
        user32.GetWindowRect(target_hwnd, ctypes.byref(rect))
        MONITOR_DEFAULTTONEAREST = 2
        hmon = user32.MonitorFromWindow(target_hwnd, MONITOR_DEFAULTTONEAREST)
        mi = _MONITORINFO()
        mi.cbSize = ctypes.sizeof(_MONITORINFO)
        covers_monitor = False
        if hmon and user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            m = mi.rcMonitor
            covers_monitor = (
                rect.left <= m.left + 2
                and rect.top <= m.top + 2
                and rect.right >= m.right - 2
                and rect.bottom >= m.bottom - 2
            )
        is_fullscreen = (not has_caption) and covers_monitor
        return (target_hwnd, is_fullscreen, is_maximized)
    except Exception:
        return (0, False, False)


def _apply_win32_chrome(
    title_hint: str = "HammelArt Atelier",
    stage_mode: str | None = None,
    accent_id: str | None = None,
    apply_icon: bool = True,
    is_fullscreen: bool = False,
    hwnd: int = 0,
    rgb_override: tuple[int, int, int] | None = None,
) -> None:
    """Applies accent-matched Windows 11 titlebar, border glow & crisp .ico icon."""
    if sys.platform != "win32":
        return
    _ensure_win32_prototypes()
    try:
        user32 = ctypes.windll.user32
        dwmapi = ctypes.windll.dwmapi
        target_hwnd = int(hwnd) if hwnd else int(user32.FindWindowW(None, title_hint) or 0)
        if not target_hwnd:
            return

        if stage_mode is None or accent_id is None:
            saved_stage, saved_accent = _read_session_theme()
            stage_mode = stage_mode or saved_stage
            accent_id = accent_id or saved_accent

        if (
            isinstance(rgb_override, (tuple, list))
            and len(rgb_override) == 3
        ):
            rgb = tuple(max(0, min(255, int(c))) for c in rgb_override)
        else:
            rgb = _ACCENT_RGB.get(accent_id or "cyber_violet", _ACCENT_RGB["cyber_violet"])
        is_light = stage_mode == "light"

        if rgb_override is None:
            dark = ctypes.c_int(1 if is_fullscreen else (0 if is_light else 1))
            # DWMWA_USE_IMMERSIVE_DARK_MODE = 20
            dwmapi.DwmSetWindowAttribute(target_hwnd, 20, ctypes.byref(dark), ctypes.sizeof(dark))

        if is_fullscreen:
            # Strip Windows 11 border completely in fullscreen (DWMWA_COLOR_NONE = 0xFFFFFFFE)
            no_border = ctypes.c_uint(0xFFFFFFFE)
            black_cap = ctypes.c_uint(0x00000000)
            dwmapi.DwmSetWindowAttribute(target_hwnd, 34, ctypes.byref(no_border), ctypes.sizeof(no_border))
            dwmapi.DwmSetWindowAttribute(target_hwnd, 35, ctypes.byref(black_cap), ctypes.sizeof(black_cap))
        else:
            # Windows 11 DWMWA_BORDER_COLOR (34), DWMWA_CAPTION_COLOR (35), DWMWA_TEXT_COLOR (36)
            caption_rgb = _blend_rgb((244, 244, 248) if is_light else (11, 11, 17), rgb, 0.14 if is_light else 0.24)
            border_rgb = _blend_rgb((210, 212, 224) if is_light else (24, 24, 34), rgb, 0.65 if is_light else 0.72)
            text_rgb = (20, 20, 28) if is_light else _blend_rgb((244, 244, 248), rgb, 0.18)

            c_cap = ctypes.c_uint(_colorref(*caption_rgb))
            c_brd = ctypes.c_uint(_colorref(*border_rgb))
            c_txt = ctypes.c_uint(_colorref(*text_rgb))
            dwmapi.DwmSetWindowAttribute(target_hwnd, 35, ctypes.byref(c_cap), ctypes.sizeof(c_cap))
            dwmapi.DwmSetWindowAttribute(target_hwnd, 34, ctypes.byref(c_brd), ctypes.sizeof(c_brd))
            dwmapi.DwmSetWindowAttribute(target_hwnd, 36, ctypes.byref(c_txt), ctypes.sizeof(c_txt))

        if apply_icon and rgb_override is None:
            resolved_accent = accent_id if accent_id in _ACCENT_RGB else "cyber_violet"
            ico_path = _ensure_accent_ico(resolved_accent)
            if os.path.isfile(ico_path):
                IMAGE_ICON = 1
                LR_LOADFROMFILE = 0x0010
                WM_SETICON = 0x0080
                cached = _HICON_CACHE.get(ico_path)
                if not cached:
                    hicon_sm = int(user32.LoadImageW(None, ico_path, IMAGE_ICON, 16, 16, LR_LOADFROMFILE) or 0)
                    hicon_lg = int(user32.LoadImageW(None, ico_path, IMAGE_ICON, 256, 256, LR_LOADFROMFILE) or 0)
                    if hicon_sm or hicon_lg:
                        _HICON_CACHE[ico_path] = (hicon_sm, hicon_lg)
                    cached = (hicon_sm, hicon_lg)
                hicon_sm, hicon_lg = cached
                if hicon_sm:
                    user32.SendMessageW(target_hwnd, WM_SETICON, 0, int(hicon_sm))
                if hicon_lg:
                    user32.SendMessageW(target_hwnd, WM_SETICON, 1, int(hicon_lg))
                _apply_win32_taskbar_relaunch(target_hwnd, ico_path)
                _sync_shortcuts_async(ico_path)
    except Exception:
        pass


_HICON_CACHE: dict[str, tuple[int, int]] = {}
_SHORTCUT_SYNC_LOCK = threading.Lock()
_LAST_SHORTCUT_ICO = ""


def _ensure_accent_ico(accent_id: str) -> str:
    """
    Generates and caches a crisp theme-tinted multi-size .ico file matching the
    chosen static base accent color (falls back to ICON_PATH if PIL is missing).
    """
    safe_id = accent_id if accent_id in _ACCENT_RGB else "cyber_violet"
    if not os.path.isfile(SOURCE_ICON_PNG):
        return ICON_PATH

    out_path = os.path.join(THEME_ICON_DIR, f"hammelart_{safe_id}_v1.ico")
    try:
        src_mtime = os.path.getmtime(SOURCE_ICON_PNG)
        if os.path.isfile(out_path) and os.path.getsize(out_path) > 1024 and os.path.getmtime(out_path) >= src_mtime:
            return out_path
    except OSError:
        pass

    try:
        from PIL import Image  # type: ignore
    except Exception:
        return ICON_PATH

    tr, tg, tb = _ACCENT_RGB[safe_id]
    is_stealth = safe_id == "stealth_obsidian"
    tmp_path = ""
    try:
        os.makedirs(THEME_ICON_DIR, exist_ok=True)
        with Image.open(SOURCE_ICON_PNG) as src:
            rgba = src.convert("RGBA")
            w, h = rgba.size
            raw = bytearray(rgba.tobytes())
            for i in range(0, len(raw), 4):
                a = raw[i + 3]
                if a == 0:
                    continue
                r, g, b = raw[i], raw[i + 1], raw[i + 2]
                mx = r if r >= g and r >= b else (g if g >= b else b)
                mn = r if r <= g and r <= b else (g if g <= b else b)
                mx_f = mx / 255.0
                if mx_f < 0.16:
                    # Preserve deep obsidian dark badge while lending a subtle theme undertone
                    t_dark = 0.06 if is_stealth else 0.11
                    raw[i] = int(9 * (1.0 - t_dark) + tr * t_dark)
                    raw[i + 1] = int(9 * (1.0 - t_dark) + tg * t_dark)
                    raw[i + 2] = int(14 * (1.0 - t_dark) + tb * t_dark)
                else:
                    sat = (mx - mn) / float(mx) if mx > 0 else 0.0
                    # Target accent tinted at proportional luminance; keep bright neutral glints crisp
                    gain = min(1.18, 0.20 + 0.98 * mx_f)
                    ar = min(255, int(round(tr * gain)))
                    ag = min(255, int(round(tg * gain)))
                    ab = min(255, int(round(tb * gain)))
                    if sat < 0.16 and mx_f > 0.62:
                        hl = min(255, int(round(mx * 0.98)))
                        mix = 0.24 if is_stealth else 0.34
                        raw[i] = int(round(hl * (1.0 - mix) + ar * mix))
                        raw[i + 1] = int(round(hl * (1.0 - mix) + ag * mix))
                        raw[i + 2] = int(round(hl * (1.0 - mix) + ab * mix))
                    else:
                        raw[i] = ar
                        raw[i + 1] = ag
                        raw[i + 2] = ab

            tinted = Image.frombytes("RGBA", (w, h), bytes(raw))
            tmp_path = f"{out_path}.{os.getpid()}_{threading.get_ident()}.tmp.ico"
            tinted.save(
                tmp_path,
                format="ICO",
                sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
            )
            os.replace(tmp_path, out_path)
            return out_path
    except Exception:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass
        return ICON_PATH


class _COMGUID(ctypes.Structure):
    _fields_ = [
        ("Data1", wintypes.DWORD),
        ("Data2", wintypes.WORD),
        ("Data3", wintypes.WORD),
        ("Data4", ctypes.c_ubyte * 8),
    ]

    @classmethod
    def from_str(cls, s: str) -> "_COMGUID":
        u = uuid.UUID(s)
        g = cls()
        g.Data1, g.Data2, g.Data3 = u.time_low, u.time_mid, u.time_hi_version
        for i, b in enumerate(u.bytes[8:]):
            g.Data4[i] = b
        return g


class _PROPERTYKEY(ctypes.Structure):
    _fields_ = [("fmtid", _COMGUID), ("pid", wintypes.DWORD)]


class _PROPVARIANT(ctypes.Structure):
    _fields_ = [
        ("vt", wintypes.USHORT),
        ("wReserved1", wintypes.WORD),
        ("wReserved2", wintypes.WORD),
        ("wReserved3", wintypes.WORD),
        ("pwszVal", wintypes.LPWSTR),
        ("_pad", ctypes.c_void_p),
    ]


def _update_shortcut_lnk(lnk_path: str, ico_path: str) -> bool:
    """
    Uses pure Win32 COM (IShellLinkW + IPersistFile + IPropertyStore) to set
    IconLocation and unified AppUserModel.ID on a HammelArt Atelier .lnk shortcut.
    """
    if sys.platform != "win32" or not os.path.isfile(lnk_path) or not os.path.isfile(ico_path):
        return False
    ole32 = ctypes.windll.ole32
    did_com = False
    sl = ctypes.c_void_p()
    pf = ctypes.c_void_p()
    ps = ctypes.c_void_p()
    try:
        hr_com = ole32.CoInitializeEx(None, 2)  # COINIT_APARTMENTTHREADED
        did_com = hr_com in (0, 1)

        clsid_sl = _COMGUID.from_str("{00021401-0000-0000-C000-000000000046}")
        iid_sl = _COMGUID.from_str("{000214F9-0000-0000-C000-000000000046}")
        iid_pf = _COMGUID.from_str("{0000010b-0000-0000-C000-000000000046}")
        iid_ps = _COMGUID.from_str("{886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99}")

        CoCreateProto = ole32.CoCreateInstance
        CoCreateProto.argtypes = [
            ctypes.POINTER(_COMGUID),
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(_COMGUID),
            ctypes.POINTER(ctypes.c_void_p),
        ]
        CoCreateProto.restype = ctypes.c_long
        hr = CoCreateProto(ctypes.byref(clsid_sl), None, 1, ctypes.byref(iid_sl), ctypes.byref(sl))
        if hr != 0 or not sl.value:
            return False

        def _vtbl(ptr):
            return ctypes.cast(ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))

        QIProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_COMGUID), ctypes.POINTER(ctypes.c_void_p))
        ReleaseProto = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)

        sl_v = _vtbl(sl)
        if QIProto(sl_v[0])(sl, ctypes.byref(iid_pf), ctypes.byref(pf)) != 0 or not pf.value:
            return False
        pf_v = _vtbl(pf)

        LoadProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.LPCWSTR, wintypes.DWORD)
        SaveProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.LPCWSTR, wintypes.BOOL)
        if LoadProto(pf_v[5])(pf, lnk_path, 2) != 0:  # STGM_READWRITE
            return False

        # Verify target/args/name belong to HammelArt Atelier before touching arbitrary pinned links
        buf_t = ctypes.create_unicode_buffer(1024)
        buf_a = ctypes.create_unicode_buffer(1024)
        GetPathProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.LPWSTR, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
        GetArgsProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.LPWSTR, ctypes.c_int)
        GetPathProto(sl_v[3])(sl, buf_t, 1024, None, 0)
        GetArgsProto(sl_v[10])(sl, buf_a, 1024)
        joined = f"{os.path.basename(lnk_path)} {buf_t.value} {buf_a.value}".lower()
        if "hammelart" not in joined and "app_desktop.py" not in joined:
            return False

        # SetIconLocation(ico_path, 0)
        SetIconProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, wintypes.LPCWSTR, ctypes.c_int)
        SetIconProto(sl_v[17])(sl, ico_path, 0)

        # Unify PKEY_AppUserModel_ID on the .lnk so pinned taskbar button merges with running window
        if QIProto(sl_v[0])(sl, ctypes.byref(iid_ps), ctypes.byref(ps)) == 0 and ps.value:
            ps_v = _vtbl(ps)
            SetValueProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_PROPERTYKEY), ctypes.POINTER(_PROPVARIANT))
            CommitProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p)
            fmtid = _COMGUID.from_str("{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}")
            pk = _PROPERTYKEY(fmtid, 5)  # PKEY_AppUserModel_ID
            pv = _PROPVARIANT(vt=31, pwszVal=APP_USER_MODEL_ID)
            SetValueProto(ps_v[6])(ps, ctypes.byref(pk), ctypes.byref(pv))
            CommitProto(ps_v[7])(ps)

        return SaveProto(pf_v[6])(pf, lnk_path, True) == 0
    except Exception:
        return False
    finally:
        ReleaseProto = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)
        for ptr in (ps, pf, sl):
            if ptr.value:
                try:
                    v = ctypes.cast(ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
                    ReleaseProto(v[2])(ptr)
                except Exception:
                    pass
        if did_com:
            ole32.CoUninitialize()


def _sync_shortcuts_worker(ico_path: str) -> None:
    try:
        candidates: list[str] = []
        shell32 = ctypes.windll.shell32

        # Desktop via KnownFolder / CSIDL_DESKTOPDIRECTORY (0x0010)
        buf = ctypes.create_unicode_buffer(520)
        if shell32.SHGetFolderPathW(None, 0x0010, None, 0, buf) == 0 and buf.value:
            candidates.append(os.path.join(buf.value, "HammelArt Atelier.lnk"))
        user_prof = os.environ.get("USERPROFILE", "")
        if user_prof:
            candidates.append(os.path.join(user_prof, "Desktop", "HammelArt Atelier.lnk"))
            candidates.append(os.path.join(user_prof, "OneDrive", "Desktop", "HammelArt Atelier.lnk"))

        # Pinned Taskbar shortcuts
        appdata = os.environ.get("APPDATA", "")
        if appdata:
            tb_dir = os.path.join(appdata, "Microsoft", "Internet Explorer", "Quick Launch", "User Pinned", "TaskBar")
            if os.path.isdir(tb_dir):
                for entry in os.listdir(tb_dir):
                    if entry.lower().endswith(".lnk"):
                        candidates.append(os.path.join(tb_dir, entry))

        seen: set[str] = set()
        updated: list[str] = []
        for raw_p in candidates:
            norm = os.path.normcase(os.path.abspath(raw_p))
            if norm in seen or not os.path.isfile(raw_p):
                continue
            seen.add(norm)
            if _update_shortcut_lnk(raw_p, ico_path):
                updated.append(raw_p)

        if updated:
            for p in updated:
                # SHCNE_UPDATEITEM (0x00002000), SHCNF_PATHW (0x0005)
                shell32.SHChangeNotify(0x00002000, 0x0005, ctypes.c_wchar_p(p), None)
            # SHCNE_ASSOCCHANGED (0x08000000), SHCNF_IDLIST (0x0000)
            shell32.SHChangeNotify(0x08000000, 0x0000, None, None)
    except Exception:
        pass


def _sync_shortcuts_async(ico_path: str) -> None:
    global _LAST_SHORTCUT_ICO
    if sys.platform != "win32" or not ico_path or not os.path.isfile(ico_path):
        return
    with _SHORTCUT_SYNC_LOCK:
        if ico_path == _LAST_SHORTCUT_ICO:
            return
        _LAST_SHORTCUT_ICO = ico_path
    t = threading.Thread(target=_sync_shortcuts_worker, args=(ico_path,), daemon=True)
    t.start()


def _apply_win32_taskbar_relaunch(hwnd: int, ico_path: str | None = None) -> bool:
    """
    Sets Windows 11 HWND AppUserModel Relaunch metadata so pinning HammelArt Atelier
    to the Taskbar saves our custom .ico logo, name, and app_desktop.py launch command
    instead of pinning generic pythonw.exe.
    """
    if sys.platform != "win32" or not hwnd:
        return False
    ps = ctypes.c_void_p()
    ole32 = ctypes.windll.ole32
    did_com = False
    try:
        hr_com = ole32.CoInitializeEx(None, 2)  # COINIT_APARTMENTTHREADED
        did_com = hr_com in (0, 1)
        iid = _COMGUID.from_str("{886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99}")
        hr = ctypes.windll.shell32.SHGetPropertyStoreForWindow(
            wintypes.HWND(hwnd), ctypes.byref(iid), ctypes.byref(ps)
        )
        if hr != 0 or not ps.value:
            return False

        vtbl = ctypes.cast(
            ctypes.cast(ps, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        SetValueProto = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(_PROPERTYKEY), ctypes.POINTER(_PROPVARIANT)
        )
        CommitProto = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p)
        ReleaseProto = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)
        set_value = SetValueProto(vtbl[6])
        commit = CommitProto(vtbl[7])
        release = ReleaseProto(vtbl[2])

        exe_dir = os.path.dirname(sys.executable)
        pythonw_exe = os.path.join(exe_dir, "pythonw.exe")
        launcher = pythonw_exe if os.path.isfile(pythonw_exe) else sys.executable
        desktop_py = os.path.join(LAB_ROOT, "app_desktop.py")
        relaunch_cmd = f'"{launcher}" "{desktop_py}"'
        active_ico = ico_path if (ico_path and os.path.isfile(ico_path)) else ICON_PATH

        fmtid = _COMGUID.from_str("{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}")
        props = [
            (5, APP_USER_MODEL_ID),            # PKEY_AppUserModel_ID
            (2, relaunch_cmd),                 # PKEY_AppUserModel_RelaunchCommand
            (3, f"{active_ico},0"),            # PKEY_AppUserModel_RelaunchIconResource
            (4, "HammelArt Atelier"),          # PKEY_AppUserModel_RelaunchDisplayNameResource
        ]
        for pid, val in props:
            pk = _PROPERTYKEY(fmtid, pid)
            pv = _PROPVARIANT(vt=31, pwszVal=val)  # VT_LPWSTR
            set_value(ps, ctypes.byref(pk), ctypes.byref(pv))
        commit(ps)
        release(ps)
        return True
    except Exception:
        return False
    finally:
        if did_com:
            try:
                ole32.CoUninitialize()
            except Exception:
                pass


class _ServerThread(threading.Thread):
    def __init__(
        self,
        media_dir: str | None,
        port: int,
        on_theme_change=None,
        on_fullscreen_toggle=None,
        on_restart=None,
        on_viewport_resize=None,
        on_ui_zoom=None,
        on_suno_auth=None,
    ) -> None:
        super().__init__(daemon=True)
        self.media_dir = media_dir
        self.port = port
        self.on_theme_change = on_theme_change
        self.on_fullscreen_toggle = on_fullscreen_toggle
        self.on_restart = on_restart
        self.on_viewport_resize = on_viewport_resize
        self.on_ui_zoom = on_ui_zoom
        self.on_suno_auth = on_suno_auth
        self.ready = threading.Event()
        self.error: BaseException | None = None
        self.loop: asyncio.AbstractEventLoop | None = None
        self._stop_event: asyncio.Event | None = None

    def run(self) -> None:
        try:
            self.loop = asyncio.new_event_loop()
            asyncio.set_event_loop(self.loop)
            self._stop_event = asyncio.Event()
            self.loop.run_until_complete(self._serve())
        except BaseException as exc:
            self.error = exc
            self.ready.set()

    async def _serve(self) -> None:
        app = create_app(
            self.media_dir,
            on_theme_change=self.on_theme_change,
            on_fullscreen_toggle=self.on_fullscreen_toggle,
            on_restart=self.on_restart,
            on_viewport_resize=self.on_viewport_resize,
            on_ui_zoom=self.on_ui_zoom,
            on_suno_auth=self.on_suno_auth,
        )
        runner = web.AppRunner(app, access_log=None)
        await runner.setup()
        site = web.TCPSite(runner, host="127.0.0.1", port=self.port)
        await site.start()
        self.ready.set()
        assert self._stop_event is not None
        await self._stop_event.wait()
        await runner.cleanup()

    def stop(self) -> None:
        if self.loop and self._stop_event:
            try:
                self.loop.call_soon_threadsafe(self._stop_event.set)
            except Exception:
                pass


def _suno_session_path() -> str:
    return os.path.join(USERDATA_DIR, "suno_session.json")


def _suno_profile_dir() -> str:
    return os.path.join(USERDATA_DIR, "suno_webview_profile")


def _read_suno_connected_flag() -> bool:
    try:
        with open(_suno_session_path(), "r", encoding="utf-8") as f:
            data = json.load(f)
        return bool(isinstance(data, dict) and data.get("connected"))
    except Exception:
        return False


_SUNO_FLAG_LOCK = threading.Lock()


def _write_suno_connected_flag(val: bool) -> None:
    path = _suno_session_path()
    tmp = f"{path}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp"
    with _SUNO_FLAG_LOCK:
        try:
            os.makedirs(USERDATA_DIR, exist_ok=True)
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"connected": bool(val), "updated_at": time.time()}, f, indent=2)
            os.replace(tmp, path)
        except Exception:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except Exception:
                    pass


def _is_suno_app_url(url: str) -> bool:
    u = str(url or "").strip().lower()
    return u.startswith("https://suno.com") or u.startswith("https://www.suno.com")


def _jwt_is_fresh(tok: str, min_ttl_sec: float = 8.0) -> bool:
    """Verify 3-segment JWT string is unexpired via base64 payload exp claim."""
    if not isinstance(tok, str) or tok.count(".") != 2 or len(tok) < 40:
        return False
    try:
        import base64

        b64 = tok.split(".")[1]
        b64 += "=" * ((4 - len(b64) % 4) % 4)
        payload = json.loads(base64.urlsafe_b64decode(b64).decode("utf-8", errors="replace"))
        exp = payload.get("exp")
        if isinstance(exp, (int, float)):
            return float(exp) > time.time() + min_ttl_sec
        return True
    except Exception:
        return False


def _extract_session_cookie_jwt(swin) -> str:
    """Read fresh __session JWT from WebView2 cookies (handles HttpOnly & SimpleCookie cleanly)."""
    try:
        cookies = swin.get_cookies() or []
    except Exception:
        cookies = []
    for item in cookies:
        try:
            if hasattr(item, "items"):
                # SimpleCookie is a dict subclass mapping cookie_name -> Morsel(value=...)
                for k, v in item.items():
                    if k == "__session" or str(k).startswith("__session_"):
                        val = str(getattr(v, "value", "") or (v if isinstance(v, str) else ""))
                        if _jwt_is_fresh(val):
                            return val
                if item.get("name") in ("__session",) or str(item.get("name") or "").startswith("__session_"):
                    val = str(item.get("value") or "")
                    if _jwt_is_fresh(val):
                        return val
        except Exception:
            continue

    # Direct document.cookie check on suno.com as fast secondary source
    try:
        doc_jwt = swin.evaluate_js(
            """(() => {
                const pairs = document.cookie.split(';');
                for (const p of pairs) {
                    const eq = p.indexOf('=');
                    if (eq <= 0) continue;
                    const k = p.slice(0, eq).trim();
                    if (k === '__session' || k.startsWith('__session_')) {
                        const v = decodeURIComponent(p.slice(eq + 1).trim());
                        if (v && v.split('.').length === 3) return v;
                    }
                }
                return '';
            })()"""
        )
        if _jwt_is_fresh(doc_jwt):
            return str(doc_jwt)
    except Exception:
        pass
    return ""


def _extract_suno_jwt_in_worker(
    swin,
    timeout_sec: float = 12.0,
    wait_for_login: bool = False,
    closed_ev: threading.Event | None = None,
) -> tuple[str, str]:
    """Poll Suno session (via native __session cookie OR Clerk JS) ONLY while URL is on suno.com."""
    deadline = time.time() + timeout_sec
    saw_unauthed_at = 0.0
    while time.time() < deadline:
        if closed_ev is not None and closed_ev.is_set():
            return ("cancelled", "Sign-in window closed")
        try:
            cur_url = str(swin.get_current_url() or "")
        except Exception:
            cur_url = ""

        # Never touch JS/cookies while user is on Google / Discord / Microsoft / Apple OAuth pages
        if not _is_suno_app_url(cur_url):
            time.sleep(0.45)
            continue

        # 1. Native WebView2 cookie check (works even when window.Clerk isn't exposed on window)
        cookie_jwt = _extract_session_cookie_jwt(swin)
        if cookie_jwt:
            return ("ok", cookie_jwt)

        # 2. Fallback: check Clerk frontend API & sign-in state on suno.com
        try:
            probe = swin.evaluate_js(
                """(() => {
                    if (document.cookie.includes('__client_uat=') && !document.cookie.includes('__client_uat=0')) {
                        return "LIKELY_IN";
                    }
                    const c = window.Clerk;
                    if (c && c.user && c.session) return "SIGNED_IN";
                    if (c && c.loaded) return "SIGNED_OUT";
                    if (location.pathname.includes('sign-in')) return "SIGNED_OUT";
                    return "LOADING";
                })()"""
            )
        except Exception:
            probe = "LOADING"

        if probe == "SIGNED_IN":
            try:
                swin.evaluate_js(
                    """(() => {
                        window.__hmSunoTok = "";
                        try {
                            window.Clerk.session.getToken().then(t => {
                                window.__hmSunoTok = t || "";
                            }).catch(() => {});
                        } catch (e) {}
                        return true;
                    })()"""
                )
            except Exception:
                pass
            tok_deadline = min(deadline, time.time() + 3.5)
            while time.time() < tok_deadline:
                if closed_ev is not None and closed_ev.is_set():
                    return ("cancelled", "Sign-in window closed")
                cookie_jwt = _extract_session_cookie_jwt(swin)
                if cookie_jwt:
                    return ("ok", cookie_jwt)
                try:
                    tok = swin.evaluate_js("window.__hmSunoTok || ''")
                except Exception:
                    tok = ""
                if _jwt_is_fresh(tok):
                    return ("ok", tok)
                time.sleep(0.18)
        elif probe == "LIKELY_IN":
            # Suno app UI loaded as signed in; try fetching fresh session JWT via clerk frontend API
            try:
                swin.evaluate_js(
                    """(() => {
                        if (window.__hmClerkFetch) return true;
                        window.__hmClerkFetch = true;
                        window.__hmSunoTok = "";
                        fetch("https://auth.suno.com/v1/client?_is_native=true", { credentials: "include" })
                          .then(r => r.json())
                          .then(d => {
                              const sess = d && d.response && Array.isArray(d.response.sessions) && d.response.sessions[0];
                              const jwt = sess && sess.last_active_token && sess.last_active_token.jwt;
                              if (jwt) window.__hmSunoTok = jwt;
                          })
                          .catch(() => {
                              fetch("https://clerk.suno.com/v1/client?_is_native=true", { credentials: "include" })
                                .then(r => r.json())
                                .then(d => {
                                    const sess = d && d.response && Array.isArray(d.response.sessions) && d.response.sessions[0];
                                    const jwt = sess && sess.last_active_token && sess.last_active_token.jwt;
                                    if (jwt) window.__hmSunoTok = jwt;
                                })
                                .catch(() => {});
                          });
                        return true;
                    })()"""
                )
            except Exception:
                pass
            for _ in range(10):
                cookie_jwt = _extract_session_cookie_jwt(swin)
                if cookie_jwt:
                    return ("ok", cookie_jwt)
                try:
                    tok = swin.evaluate_js("window.__hmSunoTok || ''")
                except Exception:
                    tok = ""
                if _jwt_is_fresh(tok):
                    return ("ok", tok)
                time.sleep(0.2)
        elif probe == "SIGNED_OUT" and not wait_for_login:
            if saw_unauthed_at == 0.0:
                saw_unauthed_at = time.time()
            elif time.time() - saw_unauthed_at > 2.0:
                return ("needs_auth", "Not signed in on suno.com")

        time.sleep(0.45)
    return ("timeout", "Timed out waiting for Suno session")


def _run_suno_auth_worker(action: str, out_path: str | None, center_pos: tuple[int, int] | None = None) -> int:
    """Isolated WebView2 worker process for Suno OAuth & silent JWT refresh."""
    res: dict = {"ok": False, "error": "Unknown Suno auth worker error"}
    if sys.platform == "win32":
        _ensure_win32_prototypes()
        try:
            ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        except Exception:
            pass
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("HammelArt.Atelier.SunoAuth")
        except Exception:
            pass

    suno_prof = _suno_profile_dir()
    os.makedirs(suno_prof, exist_ok=True)
    is_connect = action == "connect"
    is_disconnect = action == "disconnect"
    start_url = "https://suno.com/sign-in" if is_connect else "https://suno.com"
    win_title = "Connect Suno — suno.com" if is_connect else "Suno Session"

    closed_ev = threading.Event()
    loaded_ev = threading.Event()

    create_kw: dict = {
        "width": 540 if is_connect else 440,
        "height": 760 if is_connect else 560,
        "resizable": False,
        "hidden": not is_connect,
        "focus": is_connect,
        "background_color": "#0e0e14",
        "text_select": True,
    }
    if is_connect and center_pos is not None:
        cx, cy = center_pos
        wx = int(cx - 540 // 2)
        wy = int(cy - 760 // 2)
        wx, wy, _, _ = _clamp_window_bounds(wx, wy, 540, 760)
        if wx is not None and wy is not None:
            create_kw["x"] = wx
            create_kw["y"] = wy

    swin = webview.create_window(
        win_title,
        start_url,
        **create_kw,
    )
    if swin is None:
        res = {"ok": False, "error": "Could not create Suno WebView2 window"}
        if out_path:
            with open(out_path, "w", encoding="utf-8") as f:
                json.dump(res, f)
        return 1

    swin.events.closing += lambda: closed_ev.set()
    swin.events.loaded += lambda: loaded_ev.set()
    if is_connect:
        def _tint_connect_win():
            def _apply_tint():
                time.sleep(0.08)
                _apply_win32_chrome(win_title, apply_icon=True, is_fullscreen=False)

            threading.Thread(target=_apply_tint, daemon=True).start()

        swin.events.shown += _tint_connect_win

    def _worker_logic() -> None:
        nonlocal res
        loaded_ev.wait(timeout=7.0)
        try:
            if is_disconnect:
                if _is_suno_app_url(str(swin.get_current_url() or "")):
                    try:
                        swin.evaluate_js(
                            """(() => {
                                try { localStorage.clear(); } catch {}
                                try { fetch('https://auth.suno.com/v1/client', { method: 'DELETE', credentials: 'include' }); } catch {}
                                try { window.Clerk?.signOut?.(); } catch {}
                            })()"""
                        )
                        time.sleep(0.5)
                    except Exception:
                        pass
                try:
                    swin.clear_cookies()
                except Exception:
                    pass
                _write_suno_connected_flag(False)
                res = {"ok": True, "connected": False}
            elif is_connect:
                st, val = _extract_suno_jwt_in_worker(
                    swin, timeout_sec=300.0, wait_for_login=True, closed_ev=closed_ev
                )
                if st == "ok":
                    _write_suno_connected_flag(True)
                    res = {"ok": True, "connected": True, "token": val}
                else:
                    res = {"ok": False, "cancelled": st == "cancelled", "error": val}
            else:
                st, val = _extract_suno_jwt_in_worker(
                    swin, timeout_sec=10.0, wait_for_login=False, closed_ev=closed_ev
                )
                if st == "ok":
                    _write_suno_connected_flag(True)
                    res = {"ok": True, "token": val}
                elif st == "needs_auth":
                    _write_suno_connected_flag(False)
                    res = {"ok": False, "needs_auth": True, "error": val}
                else:
                    res = {"ok": False, "error": val}
        except Exception as exc:
            res = {"ok": False, "error": str(exc)}
        finally:
            if out_path:
                try:
                    with open(out_path, "w", encoding="utf-8") as f:
                        json.dump(res, f)
                except Exception:
                    pass
            if not closed_ev.is_set():
                try:
                    swin.destroy()
                except Exception:
                    pass
            threading.Timer(3.0, lambda: os._exit(0 if res.get("ok") else 1)).start()

    try:
        webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = False
        webview.settings["ALLOW_DOWNLOADS"] = False
        webview.start(
            func=_worker_logic,
            gui="edgechromium",
            private_mode=False,
            storage_path=suno_prof,
            icon=ICON_PATH if os.path.isfile(ICON_PATH) else None,
        )
    except Exception as exc:
        res = {"ok": False, "error": str(exc)}
        if out_path:
            try:
                with open(out_path, "w", encoding="utf-8") as f:
                    json.dump(res, f)
            except Exception:
                pass
    return 0 if res.get("ok") else 1


def main() -> None:
    parser = argparse.ArgumentParser(description="HammelArt Atelier Standalone Desktop")
    parser.add_argument("--dir", default=None, help="Optional initial media root directory")
    parser.add_argument("--port", type=int, default=0, help="Optional fixed localhost port")
    parser.add_argument("--suno-auth", default="", help="Internal isolated Suno WebView2 worker action")
    parser.add_argument("--suno-out", default="", help="Output JSON file for isolated Suno worker")
    parser.add_argument("--suno-pos", default="", help="Optional center x,y for connect window")
    args = parser.parse_args()

    if args.suno_auth:
        cpos = None
        if args.suno_pos and "," in args.suno_pos:
            try:
                px, py = args.suno_pos.split(",", 1)
                cpos = (int(px), int(py))
            except Exception:
                cpos = None
        sys.exit(_run_suno_auth_worker(args.suno_auth.strip().lower(), args.suno_out or None, center_pos=cpos))

    if sys.platform == "win32":
        _ensure_win32_prototypes()
        try:
            ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))  # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
        except Exception:
            try:
                ctypes.windll.shcore.SetProcessDpiAwareness(2)
            except Exception:
                try:
                    ctypes.windll.user32.SetProcessDPIAware()
                except Exception:
                    pass
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(
                "HammelArt.Atelier.Desktop"
            )
        except Exception:
            pass
        # Single-instance check via named Win32 Mutex (never collides with File Explorer windows)
        try:
            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            k32.CreateMutexW.argtypes = [ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR]
            k32.CreateMutexW.restype = wintypes.HANDLE
            _instance_mutex = k32.CreateMutexW(None, False, "Local\\HammelArt_Atelier_Desktop_Instance")
            ERROR_ALREADY_EXISTS = 183
            if _instance_mutex and ctypes.get_last_error() == ERROR_ALREADY_EXISTS:
                existing_hwnd = ctypes.windll.user32.FindWindowW(None, "HammelArt Atelier")
                if existing_hwnd:
                    sw_cmd = 9 if ctypes.windll.user32.IsIconic(existing_hwnd) else 5
                    ctypes.windll.user32.ShowWindow(existing_hwnd, sw_cmd)
                    ctypes.windll.user32.SetForegroundWindow(existing_hwnd)
                return
        except Exception:
            pass

    preferred = [args.port] if args.port > 0 else [8192, 8191, 8193, 8194]
    port = _find_port(preferred)

    saved_geo = _load_window_state()
    win_state: dict = {
        "win": None,
        "hwnd": 0,
        "lb_entered_fs": False,
        "saved": None,
        "fs_transition": False,
        "os_fullscreen": saved_geo["mode"] == "fullscreen",
        "last_normal": {
            "x": saved_geo["x"],
            "y": saved_geo["y"],
            "width": saved_geo["width"],
            "height": saved_geo["height"],
        },
        "last_mode": saved_geo["mode"],
        "ui_zoom": saved_geo["ui_zoom"],
        "ready_to_track": False,
        "save_timer": None,
        "save_lock": threading.Lock(),
        "fg_restore_timer": None,
    }

    def _get_winforms_form(w):
        try:
            import webview.platforms.winforms as wf  # type: ignore

            return wf, wf.BrowserView.instances.get(w.uid)
        except Exception:
            return None, None

    def _run_on_form_ui(wf, form, fn) -> None:
        if form is None or getattr(form, "IsDisposed", False) or not getattr(form, "IsHandleCreated", True):
            return
        try:
            if form.InvokeRequired:
                form.Invoke(wf.Func[wf.Type](fn))
            else:
                fn()
        except Exception:
            pass

    def _capture_and_save_window_state() -> None:
        w = win_state.get("win")
        if w is None:
            return
        wf, form = _get_winforms_form(w)
        if wf is None or form is None:
            return

        payload_box: list[dict] = []

        def _read_on_ui():
            try:
                if win_state.get("fs_transition"):
                    return
                WinForms = wf.WinForms
                normal = dict(win_state["last_normal"])
                mode = win_state["last_mode"]
                scr_b = WinForms.Screen.FromControl(form).Bounds

                def _is_valid_normal_rect(x_val: int, y_val: int, w_val: int, h_val: int) -> bool:
                    if x_val <= -30000 or w_val < _MIN_W or h_val < _MIN_H:
                        return False
                    # Guard against poisoned monitor-sized RestoreBounds saved during fullscreen entry
                    if w_val >= int(scr_b.Width) - 4 and h_val >= int(scr_b.Height) - 4:
                        return False
                    return True

                if win_state["lb_entered_fs"]:
                    saved = win_state.get("saved") or {}
                    saved_st = saved.get("state")
                    mode = "maximized" if saved_st == WinForms.FormWindowState.Maximized else "normal"
                    rb = saved.get("restore_bounds")
                    if rb and _is_valid_normal_rect(int(rb[0]), int(rb[1]), int(rb[2]), int(rb[3])):
                        normal = {"x": int(rb[0]), "y": int(rb[1]), "width": int(rb[2]), "height": int(rb[3])}
                else:
                    h_cur = int(form.Handle.ToInt64()) if form is not None else win_state.get("hwnd", 0)
                    _hwnd, is_fs_win32, _is_max_win32 = _get_win32_window_state("HammelArt Atelier", hwnd=h_cur)
                    is_fs = bool(getattr(form, "is_fullscreen", False) or is_fs_win32)
                    if is_fs:
                        mode = "fullscreen"
                    elif form.WindowState == WinForms.FormWindowState.Maximized:
                        mode = "maximized"
                        rb = form.RestoreBounds
                        if _is_valid_normal_rect(int(rb.X), int(rb.Y), int(rb.Width), int(rb.Height)):
                            normal = {"x": int(rb.X), "y": int(rb.Y), "width": int(rb.Width), "height": int(rb.Height)}
                    elif form.WindowState == WinForms.FormWindowState.Minimized:
                        rb = form.RestoreBounds
                        if _is_valid_normal_rect(int(rb.X), int(rb.Y), int(rb.Width), int(rb.Height)):
                            normal = {"x": int(rb.X), "y": int(rb.Y), "width": int(rb.Width), "height": int(rb.Height)}
                    else:
                        mode = "normal"
                        b = form.Bounds
                        if b.X > -30000 and b.Width >= _MIN_W and b.Height >= _MIN_H:
                            normal = {"x": int(b.X), "y": int(b.Y), "width": int(b.Width), "height": int(b.Height)}

                win_state["last_normal"] = normal
                win_state["last_mode"] = mode
                payload_box.append(
                    {
                        "x": normal.get("x"),
                        "y": normal.get("y"),
                        "width": normal.get("width", _DEFAULT_W),
                        "height": normal.get("height", _DEFAULT_H),
                        "mode": mode,
                        "ui_zoom": round(float(win_state.get("ui_zoom", 1.0)), 2),
                    }
                )
            except Exception:
                pass

        try:
            _run_on_form_ui(wf, form, _read_on_ui)
            if payload_box:
                _write_window_state(payload_box[0])
        except Exception:
            pass

    def _schedule_save_window_state() -> None:
        if win_state.get("fs_transition") or not win_state.get("ready_to_track"):
            return
        with win_state["save_lock"]:
            old = win_state.get("save_timer")
            if old is not None:
                old.cancel()
            t = threading.Timer(0.45, _capture_and_save_window_state)
            t.daemon = True
            win_state["save_timer"] = t
            t.start()

    def _on_theme_change(
        stage: str,
        accent: str,
        rgb: tuple[int, int, int] | None = None,
    ) -> None:
        h_cur = win_state.get("hwnd", 0)
        is_fs = bool(win_state["os_fullscreen"])
        if not is_fs:
            _hwnd, is_fs_now, _is_max = _get_win32_window_state("HammelArt Atelier", hwnd=h_cur)
            is_fs = is_fs_now
        _apply_win32_chrome(
            "HammelArt Atelier",
            stage_mode=stage,
            accent_id=accent,
            apply_icon=(rgb is None),
            is_fullscreen=is_fs,
            hwnd=h_cur,
            rgb_override=rgb,
        )

    def _force_win32_topmost_and_foreground(target_hwnd: int, bounds_tuple: tuple[int, int, int, int] | None = None) -> None:
        if sys.platform != "win32" or not target_hwnd:
            return
        _ensure_win32_prototypes()
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        HWND_TOPMOST = wintypes.HWND(-1)
        SWP_SHOWWINDOW = 0x0040
        SWP_FRAMECHANGED = 0x0020
        SWP_NOMOVE = 0x0002
        SWP_NOSIZE = 0x0001
        SW_RESTORE = 9
        SW_SHOW = 5
        try:
            if user32.IsIconic(target_hwnd):
                user32.ShowWindow(target_hwnd, SW_RESTORE)
            else:
                user32.ShowWindow(target_hwnd, SW_SHOW)

            if bounds_tuple is not None:
                bx, by, bw, bh = bounds_tuple
                user32.SetWindowPos(target_hwnd, HWND_TOPMOST, int(bx), int(by), int(bw), int(bh), SWP_FRAMECHANGED | SWP_SHOWWINDOW)
            else:
                user32.SetWindowPos(target_hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)

            fg = int(user32.GetForegroundWindow() or 0)
            if fg and fg != int(target_hwnd):
                fg_tid = user32.GetWindowThreadProcessId(wintypes.HWND(fg), None)
                cur_tid = kernel32.GetCurrentThreadId()
                attached = bool(fg_tid and fg_tid != cur_tid and user32.AttachThreadInput(fg_tid, cur_tid, True))
                try:
                    user32.SetForegroundWindow(wintypes.HWND(target_hwnd))
                finally:
                    if attached:
                        user32.AttachThreadInput(fg_tid, cur_tid, False)
            else:
                user32.SetForegroundWindow(wintypes.HWND(target_hwnd))
        except Exception:
            pass

    def _restore_prev_window_focus_and_z(target_hwnd: int, prev_fg: int) -> None:
        if sys.platform != "win32" or not prev_fg or prev_fg == int(target_hwnd):
            return
        _ensure_win32_prototypes()
        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32
        SWP_NOMOVE = 0x0002
        SWP_NOSIZE = 0x0001
        SWP_NOACTIVATE = 0x0010
        try:
            prev_w = wintypes.HWND(prev_fg)
            if not user32.IsWindow(prev_w):
                return
            if not user32.IsIconic(prev_w):
                # Guarantee Z-order: place Atelier right behind the previously active window
                user32.SetWindowPos(wintypes.HWND(target_hwnd), prev_w, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)

            fg = int(user32.GetForegroundWindow() or 0)
            fg_tid = user32.GetWindowThreadProcessId(wintypes.HWND(fg), None) if fg else 0
            prev_tid = user32.GetWindowThreadProcessId(prev_w, None)
            cur_tid = kernel32.GetCurrentThreadId()
            att_fg = bool(fg_tid and fg_tid != cur_tid and user32.AttachThreadInput(fg_tid, cur_tid, True))
            att_prev = bool(prev_tid and prev_tid != cur_tid and prev_tid != fg_tid and user32.AttachThreadInput(prev_tid, cur_tid, True))
            try:
                user32.BringWindowToTop(prev_w)
                user32.SetForegroundWindow(prev_w)
            finally:
                if att_prev:
                    user32.AttachThreadInput(prev_tid, cur_tid, False)
                if att_fg:
                    user32.AttachThreadInput(fg_tid, cur_tid, False)
        except Exception:
            pass

    def _clear_win32_topmost(target_hwnd: int, prev_fg: int = 0) -> None:
        if sys.platform != "win32" or not target_hwnd:
            return
        _ensure_win32_prototypes()
        user32 = ctypes.windll.user32
        HWND_NOTOPMOST = wintypes.HWND(-2)
        SWP_NOMOVE = 0x0002
        SWP_NOSIZE = 0x0001
        SWP_NOACTIVATE = 0x0010
        try:
            user32.SetWindowPos(target_hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
            if prev_fg:
                _restore_prev_window_focus_and_z(target_hwnd, prev_fg)
        except Exception:
            pass

    def _schedule_prev_fg_restore(target_hwnd: int, prev_fg: int) -> None:
        if sys.platform != "win32" or not target_hwnd or not prev_fg:
            return
        old_t = win_state.get("fg_restore_timer")
        if old_t is not None:
            try:
                old_t.cancel()
            except Exception:
                pass
        def _delayed():
            if win_state.get("screensaver_topmost"):
                return
            wf_d, form_d = _get_winforms_form(win_state.get("win"))
            if wf_d is not None and form_d is not None:
                _run_on_form_ui(wf_d, form_d, lambda: _restore_prev_window_focus_and_z(target_hwnd, prev_fg))
            else:
                _restore_prev_window_focus_and_z(target_hwnd, prev_fg)
        t = threading.Timer(0.06, _delayed)
        t.daemon = True
        win_state["fg_restore_timer"] = t
        t.start()

    def _on_fullscreen_toggle(want: bool | str | None, topmost: bool | None = None) -> dict:
        w = win_state.get("win")
        if w is None:
            return {"ok": False, "fullscreen": False, "already_fullscreen": False}

        wf, form = _get_winforms_form(w)
        h_cur = win_state.get("hwnd", 0)
        hwnd, is_fs_now, is_max_now = _get_win32_window_state("HammelArt Atelier", hwnd=h_cur)
        cur_fs = bool(
            win_state["os_fullscreen"]
            or is_fs_now
            or (form is not None and getattr(form, "is_fullscreen", False))
        )
        if want == "status":
            return {"ok": True, "fullscreen": cur_fs, "already_fullscreen": cur_fs}

        is_app_toggle = want is None
        target = (not cur_fs) if is_app_toggle else bool(want)
        want_topmost = bool(topmost) if topmost is not None else False

        if target:
            if want_topmost and sys.platform == "win32":
                old_t = win_state.get("fg_restore_timer")
                if old_t is not None:
                    try:
                        old_t.cancel()
                    except Exception:
                        pass
                    win_state["fg_restore_timer"] = None
                _ensure_win32_prototypes()
                try:
                    fg = int(ctypes.windll.user32.GetForegroundWindow() or 0)
                    my_h = int(hwnd or h_cur or 0)
                    win_state["screensaver_prev_fg"] = fg if (fg and fg != my_h) else 0
                except Exception:
                    win_state["screensaver_prev_fg"] = 0
                win_state["screensaver_topmost"] = True

            if cur_fs:
                # Already fullscreen: keep existing temporary ownership intact, and elevate topmost if requested
                _apply_win32_chrome("HammelArt Atelier", apply_icon=False, is_fullscreen=True, hwnd=hwnd)
                if want_topmost:
                    if wf is not None and form is not None:
                        def _elevate_existing():
                            h = int(form.Handle.ToInt64())
                            win_state["hwnd"] = h
                            scr_bounds = wf.WinForms.Screen.FromControl(form).Bounds
                            form.TopMost = True
                            _force_win32_topmost_and_foreground(
                                h,
                                (int(scr_bounds.X), int(scr_bounds.Y), int(scr_bounds.Width), int(scr_bounds.Height)),
                            )
                        _run_on_form_ui(wf, form, _elevate_existing)
                    else:
                        _force_win32_topmost_and_foreground(int(hwnd or h_cur or 0))
                return {"ok": True, "fullscreen": True, "already_fullscreen": True}

            win_state["lb_entered_fs"] = not is_app_toggle
            if wf is not None and form is not None:
                def _enter():
                    WinForms = wf.WinForms
                    dwmapi = ctypes.windll.dwmapi
                    win_state["fs_transition"] = True
                    try:
                        h = int(form.Handle.ToInt64())
                        win_state["hwnd"] = h
                        was_minimized = form.WindowState == WinForms.FormWindowState.Minimized
                        if was_minimized:
                            ctypes.windll.user32.ShowWindow(h, 9)  # SW_RESTORE
                        scr_bounds = WinForms.Screen.FromControl(form).Bounds
                        rb = form.RestoreBounds if form.WindowState != WinForms.FormWindowState.Normal else form.Bounds
                        ln = win_state.get("last_normal") or {}
                        # Only trust RestoreBounds if valid and NOT already poisoned to monitor size
                        if (
                            rb.X > -30000
                            and rb.Width >= _MIN_W
                            and rb.Height >= _MIN_H
                            and not (
                                form.WindowState != WinForms.FormWindowState.Normal
                                and rb.Width >= int(scr_bounds.Width) - 4
                                and rb.Height >= int(scr_bounds.Height) - 4
                            )
                        ):
                            rb_tuple = (int(rb.X), int(rb.Y), int(rb.Width), int(rb.Height))
                        elif (
                            ln.get("width", 0) >= _MIN_W
                            and ln.get("height", 0) >= _MIN_H
                            and not (
                                int(ln.get("width", 0)) >= int(scr_bounds.Width) - 4
                                and int(ln.get("height", 0)) >= int(scr_bounds.Height) - 4
                            )
                        ):
                            rb_tuple = (
                                int(ln["x"]) if ln.get("x") is not None else int(scr_bounds.X + max(0, (scr_bounds.Width - ln["width"]) // 2)),
                                int(ln["y"]) if ln.get("y") is not None else int(scr_bounds.Y + max(0, (scr_bounds.Height - ln["height"]) // 2)),
                                int(ln["width"]),
                                int(ln["height"]),
                            )
                        else:
                            dw = min(_DEFAULT_W, max(_MIN_W, int(scr_bounds.Width) - 80))
                            dh = min(_DEFAULT_H, max(_MIN_H, int(scr_bounds.Height) - 80))
                            rb_tuple = (
                                int(scr_bounds.X + (scr_bounds.Width - dw) // 2),
                                int(scr_bounds.Y + (scr_bounds.Height - dh) // 2),
                                dw,
                                dh,
                            )
                        win_state["saved"] = {
                            "state": form.WindowState,
                            "style": form.FormBorderStyle,
                            "location": form.Location,
                            "size": form.Size,
                            "restore_bounds": rb_tuple,
                            "was_minimized": was_minimized,
                        }
                        win_state["os_fullscreen"] = True
                        form.is_fullscreen = True
                        if form.WindowState != WinForms.FormWindowState.Normal:
                            form.WindowState = WinForms.FormWindowState.Normal
                        form.FormBorderStyle = getattr(WinForms.FormBorderStyle, "None")
                        form.Bounds = scr_bounds
                        if want_topmost:
                            form.TopMost = True
                            _force_win32_topmost_and_foreground(
                                h,
                                (int(scr_bounds.X), int(scr_bounds.Y), int(scr_bounds.Width), int(scr_bounds.Height)),
                            )
                        c_round = ctypes.c_int(1)
                        no_border = ctypes.c_uint(0xFFFFFFFE)
                        black_cap = ctypes.c_uint(0x00000000)
                        dwmapi.DwmSetWindowAttribute(h, 33, ctypes.byref(c_round), ctypes.sizeof(c_round))
                        dwmapi.DwmSetWindowAttribute(h, 34, ctypes.byref(no_border), ctypes.sizeof(no_border))
                        dwmapi.DwmSetWindowAttribute(h, 35, ctypes.byref(black_cap), ctypes.sizeof(black_cap))
                    finally:
                        win_state["fs_transition"] = False

                _run_on_form_ui(wf, form, _enter)
            else:
                _apply_win32_chrome("HammelArt Atelier", apply_icon=False, is_fullscreen=True, hwnd=hwnd)
                w.toggle_fullscreen()
                if want_topmost:
                    _force_win32_topmost_and_foreground(int(hwnd or h_cur or 0))

            win_state["os_fullscreen"] = True
            return {"ok": True, "fullscreen": True, "already_fullscreen": False}

        # Clear Screensaver TopMost first even if user already owned fullscreen underneath
        prev_fg_to_restore = 0
        had_ss_topmost = bool(win_state.get("screensaver_topmost"))
        if had_ss_topmost:
            win_state["screensaver_topmost"] = False
            prev_fg_to_restore = int(win_state.pop("screensaver_prev_fg", 0) or 0)
            if wf is not None and form is not None:
                def _drop_topmost():
                    h = int(form.Handle.ToInt64())
                    form.TopMost = False
                    _clear_win32_topmost(h, prev_fg_to_restore if not is_app_toggle and not win_state["lb_entered_fs"] else 0)
                _run_on_form_ui(wf, form, _drop_topmost)
            else:
                _clear_win32_topmost(int(hwnd or h_cur or 0), prev_fg_to_restore if not is_app_toggle and not win_state["lb_entered_fs"] else 0)

        # Exiting Lightbox/Stage/Screensaver fullscreen (ignore want=False if user/boot owned app fullscreen)
        if not is_app_toggle and not win_state["lb_entered_fs"]:
            if had_ss_topmost and prev_fg_to_restore:
                _schedule_prev_fg_restore(int(win_state.get("hwnd", 0) or hwnd or h_cur or 0), prev_fg_to_restore)
            return {"ok": True, "fullscreen": cur_fs, "already_fullscreen": cur_fs}

        saved = win_state.get("saved")
        win_state["saved"] = None

        if wf is not None and form is not None:
            def _exit():
                WinForms = wf.WinForms
                dwmapi = ctypes.windll.dwmapi
                win_state["fs_transition"] = True
                try:
                    h = int(form.Handle.ToInt64())
                    win_state["hwnd"] = h
                    scr_bounds = WinForms.Screen.FromControl(form).Bounds
                    form.TopMost = False
                    form.is_fullscreen = False
                    win_state["os_fullscreen"] = False
                    form.WindowState = WinForms.FormWindowState.Normal
                    if saved is not None:
                        form.FormBorderStyle = saved["style"]
                        rb = saved.get("restore_bounds")
                        # Always restore normal bounds BEFORE re-maximizing so WinForms RestoreBounds isn't stuck at monitor size!
                        if rb and rb[2] >= _MIN_W and rb[3] >= _MIN_H:
                            form.SetBounds(int(rb[0]), int(rb[1]), int(rb[2]), int(rb[3]))
                        else:
                            form.Location = saved["location"]
                            form.Size = saved["size"]
                        if saved.get("was_minimized"):
                            form.WindowState = WinForms.FormWindowState.Minimized
                        elif saved["state"] == WinForms.FormWindowState.Maximized:
                            form.WindowState = WinForms.FormWindowState.Maximized
                    else:
                        ln = win_state.get("last_normal") or {}
                        nx = ln.get("x")
                        ny = ln.get("y")
                        nw = int(ln.get("width") or _DEFAULT_W)
                        nh = int(ln.get("height") or _DEFAULT_H)
                        # If last_normal was previously poisoned to full monitor size, reset safely to studio default
                        if nw >= int(scr_bounds.Width) - 4 and nh >= int(scr_bounds.Height) - 4:
                            nw = min(_DEFAULT_W, max(_MIN_W, int(scr_bounds.Width) - 80))
                            nh = min(_DEFAULT_H, max(_MIN_H, int(scr_bounds.Height) - 80))
                            nx = int(scr_bounds.X + (scr_bounds.Width - nw) // 2)
                            ny = int(scr_bounds.Y + (scr_bounds.Height - nh) // 2)
                            win_state["last_normal"] = {"x": nx, "y": ny, "width": nw, "height": nh}
                        form.FormBorderStyle = WinForms.FormBorderStyle.Sizable
                        if nx is not None and ny is not None:
                            form.SetBounds(int(nx), int(ny), nw, nh)
                        else:
                            form.Width = nw
                            form.Height = nh
                    c_round = ctypes.c_int(0)
                    dwmapi.DwmSetWindowAttribute(h, 33, ctypes.byref(c_round), ctypes.sizeof(c_round))
                    _clear_win32_topmost(h, prev_fg_to_restore if had_ss_topmost else 0)
                finally:
                    win_state["fs_transition"] = False

            _run_on_form_ui(wf, form, _exit)
            win_state["os_fullscreen"] = False
            win_state["lb_entered_fs"] = False
            _apply_win32_chrome("HammelArt Atelier", apply_icon=False, is_fullscreen=False, hwnd=win_state.get("hwnd", 0))
            if had_ss_topmost and prev_fg_to_restore:
                _schedule_prev_fg_restore(int(win_state.get("hwnd", 0) or hwnd or h_cur or 0), prev_fg_to_restore)
        else:
            if cur_fs:
                w.toggle_fullscreen()
            win_state["os_fullscreen"] = False
            win_state["lb_entered_fs"] = False
            _clear_win32_topmost(int(hwnd or h_cur or 0), prev_fg_to_restore if had_ss_topmost else 0)
            _apply_win32_chrome("HammelArt Atelier", apply_icon=False, is_fullscreen=False, hwnd=h_cur)
            if had_ss_topmost and prev_fg_to_restore:
                _schedule_prev_fg_restore(int(hwnd or h_cur or 0), prev_fg_to_restore)

        _schedule_save_window_state()
        return {"ok": True, "fullscreen": False, "already_fullscreen": False}

    def _on_restart() -> None:
        # Save window bounds cleanly before tearing down, then relaunch in detached helper
        try:
            on_closing()
        except Exception:
            pass
        vbs_path = os.path.join(LAB_ROOT, "Launch_HammelArt_Desktop.vbs")
        cur_pid = os.getpid()
        helper = (
            "import ctypes, subprocess, time, sys\n"
            "from ctypes import wintypes\n"
            f"pid = {cur_pid}\n"
            "if sys.platform == 'win32':\n"
            "    k32 = ctypes.windll.kernel32\n"
            "    k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]\n"
            "    k32.OpenProcess.restype = wintypes.HANDLE\n"
            "    k32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]\n"
            "    k32.WaitForSingleObject.restype = wintypes.DWORD\n"
            "    k32.CloseHandle.argtypes = [wintypes.HANDLE]\n"
            "    k32.CloseHandle.restype = wintypes.BOOL\n"
            "    h = k32.OpenProcess(0x00100000, False, pid)\n"
            "    if h:\n"
            "        k32.WaitForSingleObject(h, 10000)\n"
            "        k32.CloseHandle(h)\n"
            "    time.sleep(0.25)\n"
            "else:\n"
            "    time.sleep(2.5)\n"
        )
        if os.path.isfile(vbs_path):
            helper += f"subprocess.Popen(['wscript.exe', {vbs_path!r}], cwd={LAB_ROOT!r})\n"
        else:
            helper += f"subprocess.Popen([sys.executable, {os.path.abspath(__file__)!r}], cwd={LAB_ROOT!r})\n"
        cflags = 0x08000000 if sys.platform == "win32" else 0
        subprocess.Popen([sys.executable, "-c", helper], cwd=LAB_ROOT, creationflags=cflags)
        # Hard-exit fallback guarantees the helper never hangs waiting on WinForms/threads
        threading.Timer(0.9, lambda: os._exit(0)).start()
        w = win_state.get("win")
        if w is not None:
            try:
                wf, form = _get_winforms_form(w)
                if wf is not None and form is not None:
                    _run_on_form_ui(wf, form, lambda: form.Close())
                    return
                w.destroy()
            except Exception:
                os._exit(0)
        else:
            os._exit(0)

    def _on_viewport_resize(payload: dict) -> dict:
        w = win_state.get("win")
        if w is None or sys.platform != "win32":
            return {"ok": False, "error": "Desktop window not ready"}
        wf, form = _get_winforms_form(w)
        if wf is None or form is None:
            return {"ok": False, "error": "WinForms host unavailable"}

        result_box: dict = {"ok": False}

        def _apply() -> None:
            import System.Windows.Forms as WinForms  # type: ignore

            if payload.get("restore"):
                saved = win_state.pop("pre_emulate_bounds", None)
                if saved:
                    form.WindowState = WinForms.FormWindowState.Normal
                    form.SetBounds(int(saved["x"]), int(saved["y"]), int(saved["w"]), int(saved["h"]))
                    if saved.get("maximized"):
                        form.WindowState = WinForms.FormWindowState.Maximized
                    _schedule_save_window_state()
                result_box["ok"] = True
                result_box["restored"] = True
                return

            try:
                css_w = max(480, min(3840, int(payload.get("width") or 1536)))
                css_h = max(360, min(2160, int(payload.get("height") or 864)))
                dpr = max(0.5, min(3.0, float(payload.get("dpr") or 1.0)))
            except (TypeError, ValueError):
                result_box["error"] = "Invalid viewport dimensions"
                return

            if "pre_emulate_bounds" not in win_state:
                is_max = form.WindowState == WinForms.FormWindowState.Maximized
                rb = form.RestoreBounds if is_max else form.Bounds
                win_state["pre_emulate_bounds"] = {
                    "x": int(rb.X),
                    "y": int(rb.Y),
                    "w": int(rb.Width),
                    "h": int(rb.Height),
                    "maximized": bool(is_max),
                }

            if form.WindowState != WinForms.FormWindowState.Normal:
                form.WindowState = WinForms.FormWindowState.Normal

            chrome_w = max(0, int(form.Width) - int(form.ClientSize.Width))
            chrome_h = max(0, int(form.Height) - int(form.ClientSize.Height))
            target_w = int(round(css_w * dpr)) + chrome_w
            target_h = int(round(css_h * dpr)) + chrome_h

            wa = WinForms.Screen.FromControl(form).WorkingArea
            nx = max(int(wa.X), int(wa.X + (int(wa.Width) - target_w) // 2))
            ny = max(int(wa.Y), int(wa.Y + (int(wa.Height) - target_h) // 2))
            form.SetBounds(nx, ny, target_w, target_h)
            result_box["ok"] = True
            result_box["width"] = css_w
            result_box["height"] = css_h

        _run_on_form_ui(wf, form, _apply)
        return result_box

    def _find_webview2_ctrl(form):
        wv = getattr(getattr(form, "browser", None), "webview", None)
        if wv is not None and hasattr(wv, "ZoomFactor"):
            return wv
        try:
            for ctrl in form.Controls:
                if hasattr(ctrl, "ZoomFactor"):
                    return ctrl
        except Exception:
            pass
        return None

    def _on_ui_zoom(payload: dict) -> dict:
        w = win_state.get("win")
        if w is None or sys.platform != "win32":
            return {"ok": False, "error": "Desktop window not ready"}
        if "zoom" not in payload:
            return {"ok": True, "zoom": round(float(win_state.get("ui_zoom", 1.0)), 2)}
        try:
            z = round(max(0.75, min(1.25, float(payload.get("zoom")))), 2)
        except (TypeError, ValueError):
            return {"ok": False, "error": "Invalid zoom factor"}
        wf, form = _get_winforms_form(w)
        if wf is None or form is None:
            return {"ok": False, "error": "WinForms host unavailable"}

        result_box: dict = {"ok": False}

        def _apply() -> None:
            wv = _find_webview2_ctrl(form)
            if wv is None:
                result_box["error"] = "WebView2 control not found"
                return
            try:
                wv.ZoomFactor = float(z)
                win_state["ui_zoom"] = z
                _schedule_save_window_state()
                result_box["ok"] = True
                result_box["zoom"] = z
            except Exception as exc:
                result_box["error"] = str(exc)

        _run_on_form_ui(wf, form, _apply)
        return result_box

    suno_auth_state: dict = {
        "lock": threading.Lock(),
        "subproc_lock": threading.Lock(),
        "active_proc": None,
        "token": "",
        "expires_at": 0.0,
        "running_connect": False,
        "running_disconnect": False,
    }

    def _run_suno_subprocess(action: str, timeout_sec: float, center_pos: tuple[int, int] | None = None) -> dict:
        out_path = os.path.join(USERDATA_DIR, f".suno_res_{os.getpid()}_{uuid.uuid4().hex[:8]}.json")
        cmd = [
            sys.executable,
            os.path.abspath(__file__),
            "--suno-auth",
            action,
            "--suno-out",
            out_path,
        ]
        if center_pos is not None:
            cmd.extend(["--suno-pos", f"{int(center_pos[0])},{int(center_pos[1])}"])
        cflags = 0x08000000 if sys.platform == "win32" else 0
        proc = None
        try:
            proc = subprocess.Popen(
                cmd,
                cwd=LAB_ROOT,
                creationflags=cflags,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            with suno_auth_state["lock"]:
                suno_auth_state["active_proc"] = proc
            proc.communicate(timeout=timeout_sec)
            if os.path.isfile(out_path):
                with open(out_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    return data
            return {"ok": False, "error": "Suno sign-in window closed unexpectedly"}
        except subprocess.TimeoutExpired:
            if proc is not None and proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=2.0)
                except Exception:
                    pass
            return {"ok": False, "error": "Suno sign-in timed out"}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}
        finally:
            with suno_auth_state["lock"]:
                if suno_auth_state.get("active_proc") is proc:
                    suno_auth_state["active_proc"] = None
            if os.path.exists(out_path):
                try:
                    os.remove(out_path)
                except Exception:
                    pass

    def _on_suno_auth(payload: dict) -> dict:
        if sys.platform != "win32" or win_state.get("win") is None:
            return {"ok": False, "desktop": False, "error": "Suno Connect requires Desktop App"}

        action = str((payload or {}).get("action") or "status").strip().lower()
        if action == "status":
            with suno_auth_state["lock"]:
                has_fresh = bool(suno_auth_state["token"] and time.time() < suno_auth_state["expires_at"])
            return {
                "ok": True,
                "desktop": True,
                "connected": _read_suno_connected_flag(),
                "has_fresh_token": has_fresh,
            }

        if action == "connect":
            with suno_auth_state["lock"]:
                if suno_auth_state["running_connect"] or suno_auth_state["running_disconnect"]:
                    return {"ok": False, "desktop": True, "error": "Suno sign-in window is already active"}
                suno_auth_state["running_connect"] = True
            center_pos = None
            try:
                wf_m, form_m = _get_winforms_form(win_state.get("win"))
                if wf_m is not None and form_m is not None:
                    box: list[tuple[int, int]] = []

                    def _read_center() -> None:
                        b = form_m.Bounds
                        box.append((int(b.X) + int(b.Width) // 2, int(b.Y) + int(b.Height) // 2))

                    _run_on_form_ui(wf_m, form_m, _read_center)
                    if box:
                        center_pos = box[0]
            except Exception:
                center_pos = None
            try:
                with suno_auth_state["subproc_lock"]:
                    res = _run_suno_subprocess("connect", timeout_sec=315.0, center_pos=center_pos)
            finally:
                with suno_auth_state["lock"]:
                    suno_auth_state["running_connect"] = False

            tok = res.pop("token", "") if isinstance(res, dict) else ""
            if res.get("ok") and isinstance(tok, str) and len(tok) > 20:
                with suno_auth_state["lock"]:
                    suno_auth_state["token"] = tok
                    suno_auth_state["expires_at"] = time.time() + 45.0
                _write_suno_connected_flag(True)
                return {"ok": True, "desktop": True, "connected": True}
            return {"desktop": True, **res}

        if action == "token":
            with suno_auth_state["lock"]:
                if suno_auth_state["token"] and time.time() < suno_auth_state["expires_at"]:
                    return {"ok": True, "desktop": True, "token": suno_auth_state["token"]}

            if not _read_suno_connected_flag():
                return {"ok": False, "desktop": True, "needs_auth": True, "error": "Suno account not connected"}

            with suno_auth_state["subproc_lock"]:
                with suno_auth_state["lock"]:
                    if suno_auth_state["token"] and time.time() < suno_auth_state["expires_at"]:
                        return {"ok": True, "desktop": True, "token": suno_auth_state["token"]}
                res = _run_suno_subprocess("token", timeout_sec=18.0)
            tok = str(res.get("token") or "") if isinstance(res, dict) else ""
            if res.get("ok") and len(tok) > 20:
                with suno_auth_state["lock"]:
                    suno_auth_state["token"] = tok
                    suno_auth_state["expires_at"] = time.time() + 45.0
                return {"ok": True, "desktop": True, "token": tok}
            if res.get("needs_auth"):
                _write_suno_connected_flag(False)
                return {"ok": False, "desktop": True, "needs_auth": True, "error": res.get("error") or "Not signed in"}
            return {"ok": False, "desktop": True, "error": res.get("error") or "Failed to refresh Suno session"}

        if action == "disconnect":
            with suno_auth_state["lock"]:
                if suno_auth_state["running_disconnect"]:
                    return {"ok": True, "desktop": True, "connected": False, "already_disconnecting": True}
                suno_auth_state["running_disconnect"] = True
                suno_auth_state["token"] = ""
                suno_auth_state["expires_at"] = 0.0
            _write_suno_connected_flag(False)
            try:
                with suno_auth_state["subproc_lock"]:
                    _run_suno_subprocess("disconnect", timeout_sec=12.0)
            finally:
                with suno_auth_state["lock"]:
                    suno_auth_state["running_disconnect"] = False
            return {"ok": True, "desktop": True, "connected": False}

        return {"ok": False, "error": "Unknown suno_auth action"}

    srv = _ServerThread(
        args.dir,
        port,
        on_theme_change=_on_theme_change,
        on_fullscreen_toggle=_on_fullscreen_toggle,
        on_restart=_on_restart,
        on_viewport_resize=_on_viewport_resize,
        on_ui_zoom=_on_ui_zoom,
        on_suno_auth=_on_suno_auth,
    )
    srv.start()
    ready_ok = srv.ready.wait(timeout=10.0)
    if not ready_ok or srv.error is not None:
        srv.stop()
        srv.join(timeout=2.0)
        raise RuntimeError(f"Local server failed to start on port {port}: {srv.error or 'startup timed out'}")

    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
        except Exception:
            pass

    os.makedirs(PROFILE_DIR, exist_ok=True)
    url = f"http://127.0.0.1:{port}/"

    create_kwargs: dict = {
        "width": saved_geo["width"],
        "height": saved_geo["height"],
        "min_size": (_MIN_W, _MIN_H),
        "maximized": saved_geo["mode"] == "maximized",
        "fullscreen": saved_geo["mode"] == "fullscreen",
        "background_color": "#09090c",
        "text_select": True,
    }
    if saved_geo["x"] is not None and saved_geo["y"] is not None:
        create_kwargs["x"] = saved_geo["x"]
        create_kwargs["y"] = saved_geo["y"]

    win = webview.create_window(
        "HammelArt Atelier",
        url,
        **create_kwargs,
    )
    win_state["win"] = win

    def on_shown() -> None:
        def _polish():
            time.sleep(0.12)
            wf, form = _get_winforms_form(win)
            h_cur = 0
            if wf is not None and form is not None:
                def _grab_hwnd():
                    try:
                        win_state["hwnd"] = int(form.Handle.ToInt64())
                    except Exception:
                        pass

                _run_on_form_ui(wf, form, _grab_hwnd)
                h_cur = win_state.get("hwnd", 0)
            _apply_win32_chrome(
                "HammelArt Atelier",
                apply_icon=True,
                is_fullscreen=bool(saved_geo["mode"] == "fullscreen"),
                hwnd=h_cur,
            )
            if sys.platform == "win32" and h_cur:
                try:
                    _ensure_win32_prototypes()
                    ctypes.windll.user32.ShowWindow(int(h_cur), 5)  # Safety net against SW_HIDE callers
                except Exception:
                    pass
            time.sleep(0.25)
            wf, form = _get_winforms_form(win)
            if wf is not None and form is not None:
                def _bind():
                    try:
                        win_state["hwnd"] = int(form.Handle.ToInt64())

                        def _on_geom(_sender, _args):
                            _schedule_save_window_state()

                        form.LocationChanged += _on_geom
                        form.SizeChanged += _on_geom
                        init_zoom = float(win_state.get("ui_zoom", 1.0))
                        if abs(init_zoom - 1.0) > 1e-4:
                            wv = _find_webview2_ctrl(form)
                            if wv is not None:
                                wv.ZoomFactor = init_zoom
                    except Exception:
                        pass
                    win_state["ready_to_track"] = True

                _run_on_form_ui(wf, form, _bind)
            else:
                win_state["ready_to_track"] = True

        threading.Thread(target=_polish, daemon=True).start()

    def on_closing() -> None:
        with win_state["save_lock"]:
            old = win_state.get("save_timer")
            if old is not None:
                old.cancel()
                win_state["save_timer"] = None
        _capture_and_save_window_state()

    if win is not None:
        win.events.shown += on_shown
        win.events.closing += on_closing

    try:
        if sys.platform == "win32":
            import webview.platforms.winforms as wf  # type: ignore

            if getattr(wf, "renderer", "") != "edgechromium":
                raise RuntimeError(
                    "Microsoft Edge WebView2 Runtime is required to run HammelArt Atelier Desktop."
                )
        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.start(
            gui="edgechromium",
            private_mode=False,
            storage_path=PROFILE_DIR,
            icon=ICON_PATH if os.path.isfile(ICON_PATH) else None,
        )
    finally:
        with suno_auth_state["lock"]:
            active_suno_proc = suno_auth_state.get("active_proc")
        if active_suno_proc is not None and active_suno_proc.poll() is None:
            try:
                active_suno_proc.terminate()
            except Exception:
                pass
        with win_state["save_lock"]:
            old = win_state.get("save_timer")
            if old is not None:
                old.cancel()
                win_state["save_timer"] = None
        srv.stop()
        srv.join(timeout=3.0)


def _show_fatal_desktop_error(exc: BaseException) -> None:
    log_path = os.path.join(USERDATA_DIR, "desktop_error.log")
    try:
        os.makedirs(USERDATA_DIR, exist_ok=True)
        with open(log_path, "w", encoding="utf-8") as f:
            f.write(traceback.format_exc())
    except Exception:
        pass
    msg = (
        "HammelArt Atelier Desktop could not start.\n\n"
        f"Error: {exc}\n\n"
        "Fixes to try:\n"
        "1. Install Microsoft Edge WebView2 Runtime if on older Windows 10.\n"
        "2. Or run Launch_HammelArt_Browser.bat to open in your web browser.\n\n"
        f"Details saved to:\n{log_path}"
    )
    if sys.platform == "win32":
        try:
            _ensure_win32_prototypes()
            ctypes.windll.user32.MessageBoxW(None, msg, "HammelArt Atelier — Launch Error", 0x10)
            return
        except Exception:
            pass
    print(msg, file=sys.stderr)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        _show_fatal_desktop_error(exc)
        sys.exit(1)
