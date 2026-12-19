"""
HammelArt Atelier — Non-Destructive Image Watermark Engine
==========================================================
Renders proportional logos (built-in HammelArt Crest or custom RGBA PNG/WebP)
and optional secondary text stamps onto gallery images in memory using Pillow.
"""

from __future__ import annotations

import copy
import io
import json
import math
import os
import re
import secrets
import threading
import time
from functools import lru_cache

from PIL import Image, ImageColor, ImageDraw, ImageFilter, ImageFont, ImageOps

_STORE_LOCK = threading.Lock()

VALID_ANCHORS = {
    "top-left",
    "top-center",
    "top-right",
    "center-left",
    "center",
    "center-right",
    "bottom-left",
    "bottom-center",
    "bottom-right",
}

FONT_CANDIDATES = [
    {"id": "segoeui", "label": "Segoe UI Bold", "files": ["segoeuib.ttf", "segoeui.ttf"]},
    {"id": "arial", "label": "Arial Bold", "files": ["arialbd.ttf", "arial.ttf"]},
    {"id": "georgia", "label": "Georgia Bold", "files": ["georgiab.ttf", "georgia.ttf"]},
    {"id": "consolas", "label": "Consolas Bold", "files": ["consolab.ttf", "consola.ttf"]},
    {"id": "impact", "label": "Impact", "files": ["impact.ttf"]},
    {"id": "times", "label": "Times Bold", "files": ["timesbd.ttf", "times.ttf"]},
]

# Built-in HammelArt Crest SVG polygon on 1024x960 viewBox (from src/theme.js)
_CREST_PATH_D = (
    "M 194 0 L 184 1 L 178 2 L 170 4 L 165 7 L 167 8 L 169 8 L 172 10 L 177 11 L 179 12 L 181 13 "
    "L 189 19 L 190 19 L 190 22 L 148 22 L 139 23 L 134 24 L 130 25 L 127 26 L 124 27 L 119 29 "
    "L 113 32 L 103 37 L 92 44 L 83 48 L 81 51 L 88 51 L 94 49 L 100 48 L 102 48 L 103 49 L 106 49 "
    "L 110 53 L 108 55 L 104 56 L 101 56 L 98 57 L 95 58 L 90 60 L 78 66 L 73 69 L 64 75 L 60 78 "
    "L 56 81 L 50 86 L 46 90 L 50 91 L 56 89 L 59 87 L 62 86 L 66 85 L 70 85 L 72 86 L 72 89 L 70 90 "
    "L 65 92 L 53 100 L 49 103 L 45 106 L 35 115 L 28 123 L 26 126 L 24 130 L 26 133 L 30 132 L 35 129 "
    "L 40 127 L 43 129 L 33 139 L 29 144 L 27 147 L 25 150 L 22 155 L 18 163 L 16 168 L 14 173 L 13 176 "
    "L 11 183 L 10 187 L 9 192 L 8 199 L 8 229 L 9 236 L 10 241 L 11 245 L 15 257 L 14 260 L 12 259 "
    "L 4 253 L 1 250 L 0 253 L 1 254 L 2 261 L 5 270 L 7 275 L 16 293 L 20 300 L 23 305 L 29 312 L 31 315 "
    "L 33 319 L 31 322 L 29 321 L 26 319 L 15 310 L 12 309 L 12 312 L 13 315 L 14 318 L 15 320 L 18 325 "
    "L 20 328 L 22 331 L 25 335 L 35 345 L 46 354 L 52 360 L 56 365 L 55 369 L 52 369 L 48 368 L 45 367 "
    "L 40 365 L 36 363 L 36 365 L 38 368 L 52 382 L 56 385 L 60 388 L 63 390 L 68 393 L 74 396 L 84 401 "
    "L 90 403 L 90 406 L 88 408 L 80 408 L 75 407 L 74 406 L 71 406 L 77 413 L 80 415 L 86 418 L 92 420 "
    "L 103 423 L 109 426 L 114 431 L 112 433 L 108 434 L 105 434 L 106 436 L 109 437 L 120 440 L 125 441 "
    "L 130 442 L 136 443 L 156 444 L 156 446 L 153 449 L 151 450 L 144 451 L 142 452 L 140 454 L 146 456 "
    "L 152 457 L 158 458 L 165 459 L 172 460 L 182 461 L 200 462 L 203 462 L 220 461 L 227 460 L 232 459 "
    "L 236 458 L 248 454 L 260 448 L 263 446 L 266 444 L 271 440 L 275 435 L 273 436 L 270 437 L 266 438 "
    "L 256 439 L 241 439 L 231 438 L 226 437 L 222 436 L 213 433 L 207 430 L 197 425 L 192 422 L 189 420 "
    "L 182 415 L 177 411 L 171 406 L 150 385 L 145 379 L 141 374 L 138 370 L 132 361 L 129 356 L 126 350 "
    "L 123 343 L 120 335 L 119 332 L 118 329 L 116 322 L 114 313 L 113 307 L 112 298 L 112 275 L 113 267 "
    "L 114 261 L 115 256 L 118 244 L 120 238 L 125 226 L 123 226 L 119 230 L 115 233 L 114 233 L 112 235 "
    "L 111 233 L 112 231 L 130 214 L 132 208 L 127 210 L 125 207 L 129 204 L 135 200 L 147 193 L 155 187 "
    "L 156 187 L 157 184 L 141 184 L 137 182 L 140 179 L 142 178 L 144 177 L 147 176 L 150 175 L 154 174 "
    "L 159 173 L 164 172 L 170 171 L 176 171 L 182 170 L 188 169 L 194 166 L 192 165 L 190 164 L 179 159 "
    "L 177 159 L 173 157 L 171 156 L 171 153 L 180 153 L 190 154 L 196 155 L 202 156 L 227 162 L 232 163 "
    "L 237 163 L 238 164 L 242 164 L 240 160 L 232 150 L 228 146 L 231 145 L 237 148 L 241 151 L 245 154 "
    "L 250 159 L 255 163 L 264 169 L 266 170 L 269 171 L 273 171 L 273 166 L 272 163 L 271 161 L 269 159 "
    "L 268 157 L 270 156 L 273 159 L 286 173 L 301 185 L 309 192 L 321 204 L 326 210 L 331 217 L 336 225 "
    "L 342 237 L 344 242 L 346 247 L 347 250 L 348 253 L 350 260 L 351 264 L 354 279 L 355 285 L 356 293 "
    "L 357 303 L 358 318 L 359 339 L 360 369 L 360 517 L 359 556 L 357 590 L 357 637 L 356 661 L 355 674 "
    "L 354 683 L 353 690 L 352 696 L 351 702 L 350 707 L 347 719 L 345 726 L 344 729 L 342 734 L 340 739 "
    "L 337 745 L 332 755 L 326 764 L 323 768 L 319 773 L 304 788 L 299 792 L 295 795 L 291 798 L 288 800 "
    "L 283 803 L 278 806 L 269 810 L 267 812 L 284 813 L 291 814 L 298 815 L 303 816 L 315 819 L 333 825 "
    "L 340 828 L 347 831 L 359 837 L 366 841 L 374 846 L 377 848 L 384 853 L 388 856 L 393 860 L 399 865 "
    "L 422 888 L 427 894 L 436 906 L 438 909 L 440 912 L 444 919 L 446 923 L 449 929 L 458 952 L 463 960 "
    "L 463 534 L 465 532 L 558 532 L 560 534 L 561 960 L 562 958 L 566 950 L 572 934 L 582 914 L 590 902 "
    "L 593 898 L 597 893 L 604 886 L 622 867 L 630 860 L 642 851 L 654 843 L 659 840 L 666 836 L 674 832 "
    "L 683 828 L 690 825 L 696 823 L 708 819 L 720 816 L 725 815 L 732 814 L 739 813 L 756 812 L 754 810 "
    "L 750 808 L 745 806 L 740 803 L 728 795 L 724 792 L 718 787 L 705 774 L 700 768 L 697 764 L 695 761 "
    "L 693 758 L 690 753 L 683 739 L 681 734 L 677 722 L 675 715 L 674 711 L 673 706 L 672 701 L 671 695 "
    "L 670 689 L 669 682 L 668 672 L 667 658 L 666 632 L 666 586 L 664 552 L 663 511 L 663 374 L 664 342 "
    "L 665 320 L 666 305 L 667 294 L 668 286 L 669 279 L 670 274 L 671 269 L 674 257 L 676 251 L 679 242 "
    "L 682 235 L 686 227 L 689 222 L 695 213 L 698 209 L 703 203 L 713 193 L 721 186 L 736 174 L 751 158 "
    "L 755 157 L 754 159 L 750 166 L 750 171 L 755 171 L 757 170 L 759 169 L 764 166 L 768 163 L 777 155 "
    "L 782 151 L 785 149 L 788 147 L 792 145 L 795 146 L 791 150 L 787 155 L 783 160 L 781 164 L 785 164 "
    "L 786 163 L 791 163 L 796 162 L 801 161 L 806 159 L 821 156 L 827 155 L 834 154 L 843 153 L 852 156 "
    "L 850 157 L 844 160 L 833 164 L 831 165 L 829 167 L 835 169 L 841 170 L 847 171 L 853 171 L 859 172 "
    "L 864 173 L 869 174 L 873 175 L 877 176 L 882 178 L 886 182 L 882 184 L 866 184 L 866 186 L 869 188 "
    "L 875 192 L 894 204 L 897 206 L 898 210 L 896 210 L 890 209 L 891 211 L 902 221 L 908 227 L 911 231 "
    "L 911 235 L 908 232 L 904 229 L 899 226 L 899 228 L 900 231 L 902 234 L 906 247 L 907 251 L 908 255 "
    "L 909 260 L 910 266 L 911 274 L 911 300 L 910 308 L 909 313 L 908 318 L 907 322 L 906 326 L 904 332 "
    "L 901 341 L 898 348 L 896 352 L 893 358 L 890 363 L 888 366 L 879 378 L 874 384 L 851 407 L 845 412 "
    "L 841 415 L 837 418 L 834 420 L 831 422 L 826 425 L 820 428 L 810 433 L 805 435 L 801 436 L 797 437 "
    "L 792 438 L 782 439 L 768 439 L 757 438 L 753 437 L 750 436 L 748 435 L 751 439 L 752 439 L 756 443 "
    "L 760 446 L 765 449 L 769 451 L 775 454 L 784 457 L 788 458 L 792 459 L 797 460 L 803 461 L 820 462 "
    "L 823 462 L 842 461 L 851 460 L 858 459 L 865 458 L 871 457 L 877 456 L 883 454 L 881 452 L 879 451 "
    "L 876 450 L 872 450 L 870 449 L 867 445 L 869 443 L 887 443 L 893 442 L 898 441 L 903 440 L 907 439 "
    "L 914 437 L 918 434 L 915 434 L 910 432 L 910 430 L 914 426 L 916 425 L 918 424 L 923 422 L 937 418 "
    "L 943 415 L 946 413 L 952 408 L 952 406 L 949 406 L 948 407 L 943 408 L 934 407 L 933 405 L 934 402 "
    "L 939 401 L 946 398 L 948 397 L 955 393 L 960 390 L 963 388 L 966 386 L 971 382 L 986 367 L 987 365 "
    "L 987 363 L 984 364 L 981 366 L 975 368 L 972 368 L 971 369 L 969 369 L 967 367 L 967 365 L 972 360 "
    "L 972 359 L 976 355 L 987 346 L 999 334 L 1004 327 L 1007 322 L 1010 316 L 1011 313 L 1011 309 "
    "L 1007 311 L 996 320 L 993 322 L 990 321 L 990 319 L 991 317 L 992 315 L 998 308 L 1000 305 L 1002 302 "
    "L 1006 295 L 1010 287 L 1017 273 L 1020 265 L 1022 258 L 1023 254 L 1023 251 L 1021 251 L 1018 253 "
    "L 1011 259 L 1007 258 L 1010 252 L 1011 249 L 1012 245 L 1013 241 L 1014 236 L 1015 230 L 1016 218 "
    "L 1016 210 L 1015 198 L 1014 192 L 1013 187 L 1012 183 L 1011 179 L 1008 170 L 1006 165 L 1000 153 "
    "L 994 144 L 991 140 L 981 127 L 983 127 L 991 131 L 996 132 L 999 132 L 999 130 L 998 127 L 996 124 "
    "L 991 118 L 985 112 L 978 106 L 973 102 L 966 97 L 963 95 L 958 92 L 953 90 L 951 89 L 951 86 L 953 85 "
    "L 957 85 L 961 86 L 964 87 L 967 89 L 970 90 L 973 90 L 974 91 L 977 90 L 972 85 L 966 80 L 962 77 "
    "L 955 72 L 952 70 L 947 67 L 933 60 L 928 58 L 925 57 L 922 56 L 915 55 L 913 53 L 917 49 L 920 49 "
    "L 921 48 L 923 48 L 929 49 L 935 51 L 942 51 L 942 49 L 940 48 L 933 45 L 922 38 L 904 29 L 899 27 "
    "L 896 26 L 893 25 L 889 24 L 884 23 L 875 22 L 833 19 L 834 19 L 842 13 L 844 12 L 846 11 L 851 10 "
    "L 854 8 L 856 8 L 858 7 L 857 5 L 854 5 L 850 3 L 845 2 L 839 1 L 829 0 L 816 0 L 807 1 L 801 2 L 796 3 "
    "L 789 5 L 786 6 L 783 7 L 778 9 L 766 15 L 761 18 L 758 20 L 755 22 L 751 25 L 745 28 L 744 26 L 746 23 "
    "L 747 20 L 749 17 L 752 13 L 755 9 L 761 3 L 762 0 L 757 0 L 754 1 L 749 4 L 744 5 L 730 12 L 725 15 "
    "L 722 17 L 718 20 L 714 23 L 698 39 L 695 43 L 692 47 L 688 53 L 688 54 L 685 54 L 685 47 L 687 31 "
    "L 687 26 L 685 26 L 681 29 L 675 34 L 664 45 L 659 51 L 653 60 L 650 65 L 649 67 L 646 74 L 645 77 "
    "L 644 80 L 643 84 L 642 88 L 642 94 L 639 98 L 637 96 L 636 94 L 635 91 L 634 88 L 633 84 L 632 80 "
    "L 632 74 L 631 71 L 625 77 L 623 80 L 620 86 L 617 95 L 616 99 L 615 105 L 614 114 L 611 130 L 611 129 "
    "L 604 119 L 601 116 L 601 115 L 598 113 L 598 115 L 597 116 L 596 127 L 596 140 L 597 148 L 598 153 "
    "L 599 156 L 600 159 L 602 162 L 601 165 L 599 165 L 596 164 L 593 162 L 590 161 L 578 158 L 572 157 "
    "L 564 156 L 529 156 L 535 164 L 544 173 L 550 182 L 554 189 L 555 191 L 556 193 L 559 202 L 560 208 "
    "L 559 467 L 463 466 L 463 210 L 464 203 L 465 199 L 466 196 L 472 184 L 475 179 L 477 176 L 480 172 "
    "L 490 162 L 494 156 L 459 156 L 451 157 L 445 158 L 433 161 L 430 162 L 427 164 L 424 165 L 422 162 "
    "L 422 160 L 424 157 L 425 153 L 426 149 L 427 141 L 427 125 L 426 115 L 425 113 L 422 115 L 420 119 "
    "L 417 122 L 415 126 L 413 129 L 409 130 L 409 112 L 408 104 L 407 99 L 406 95 L 403 86 L 400 80 "
    "L 398 77 L 394 72 L 392 71 L 392 74 L 391 75 L 391 80 L 390 85 L 388 92 L 387 95 L 386 97 L 382 97 "
    "L 381 93 L 381 88 L 380 83 L 377 74 L 375 69 L 372 63 L 369 58 L 367 55 L 364 51 L 360 46 L 347 33 "
    "L 342 29 L 338 26 L 336 26 L 336 29 L 338 45 L 335 54 L 335 53 L 329 44 L 326 40 L 309 23 L 304 19 "
    "L 295 13 L 289 10 L 279 5 L 274 3 L 269 1 L 266 0 L 261 0 L 264 5 L 272 14 L 276 20 L 278 23 L 278 25 "
    "L 279 27 L 277 29 L 275 28 L 271 24 L 259 16 L 245 9 L 240 7 L 231 4 L 227 3 L 222 2 L 217 1 L 207 0 Z"
)


@lru_cache(maxsize=1)
def _crest_points() -> list[tuple[float, float]]:
    tokens = re.findall(r"[MLZ]|-?\d+(?:\.\d+)?", _CREST_PATH_D)
    pts: list[tuple[float, float]] = []
    i = 0
    while i < len(tokens):
        t = tokens[i]
        if t in ("M", "L"):
            pts.append((float(tokens[i + 1]), float(tokens[i + 2])))
            i += 3
        else:
            i += 1
    return pts


def _clamp_float(val, lo: float, hi: float, fallback: float) -> float:
    try:
        n = float(val)
    except (TypeError, ValueError):
        return fallback
    if n != n:
        return fallback
    return max(lo, min(hi, n))


def _clean_color(raw, fallback: str = "#ffffff") -> str:
    s = str(raw or "").strip()
    if not s:
        return fallback
    try:
        ImageColor.getrgb(s)
        return s
    except Exception:
        return fallback


SIZE_BASES = {"area", "short", "width"}
TEXT_SLOT_ANCHORS = ["bottom-left", "top-left", "top-right"]
_CREST_ASPECT = 960.0 / 1024.0


def _clamp_float(val, lo: float, hi: float, fallback: float) -> float:
    try:
        n = float(val)
    except (TypeError, ValueError):
        return fallback
    if n != n:
        return fallback
    return max(lo, min(hi, n))


def _clean_color(raw, fallback: str = "#ffffff") -> str:
    s = str(raw or "").strip()
    if not s:
        return fallback
    try:
        ImageColor.getrgb(s)
        return s
    except Exception:
        return fallback


def _clean_anchor(raw, fallback: str) -> str:
    a = str(raw or fallback).strip().lower()
    return a if a in VALID_ANCHORS else fallback


def _clean_font(raw) -> str:
    valid_fonts = {f["id"] for f in FONT_CANDIDATES}
    fid = str(raw or "segoeui").strip().lower()
    return fid if fid in valid_fonts else "segoeui"


def _default_text_layer(slot: int, content: str = "", enabled: bool = False) -> dict:
    return {
        "enabled": enabled,
        "content": content,
        "anchor": TEXT_SLOT_ANCHORS[slot % len(TEXT_SLOT_ANCHORS)],
        "font": "segoeui",
        "size_pct": 2.8,
        "color": "#ffffff",
        "opacity": 82.0,
        "margin_x_pct": 3.0,
        "margin_y_pct": 3.0,
        "shadow": True,
    }


def default_preset_template(name: str = "New Watermark") -> dict:
    return {
        "id": "",
        "name": name,
        "strip_metadata": True,
        "size_basis": "area",
        "logo": {
            "enabled": True,
            "source": "crest",
            "filename": "",
            "anchor": "bottom-right",
            "size_pct": 9.5,
            "opacity": 76.0,
            "margin_x_pct": 2.8,
            "margin_y_pct": 2.8,
            "rotation": 0.0,
            "shadow": True,
            "color": "#ffffff",
            "caption": {
                "enabled": False,
                "content": "",
                "font": "segoeui",
                "size_pct": 2.2,
                "color": "#ffffff",
                "gap_pct": 0.8,
            },
        },
        "texts": [_default_text_layer(i) for i in range(3)],
    }


def default_starter_presets() -> list[dict]:
    now_ts = int(time.time() * 1000)
    atelier_tag = default_preset_template("Atelier Stamp")
    atelier_tag["id"] = "wm_atelier_stamp"
    atelier_tag["updated_at"] = now_ts
    atelier_tag["texts"][0] = _default_text_layer(0, "Hands off, it's art", True)

    minimal = default_preset_template("Minimal Stamp")
    minimal["id"] = "wm_minimal_stamp"
    minimal["updated_at"] = now_ts - 1000
    minimal["logo"]["size_pct"] = 11.0
    minimal["logo"]["opacity"] = 65.0
    minimal["logo"]["margin_x_pct"] = 3.2
    minimal["logo"]["margin_y_pct"] = 3.2
    return [atelier_tag, minimal]


def _sanitize_text_layer(raw: object, slot: int) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    base = _default_text_layer(slot)
    legacy_margin = raw.get("margin_pct")
    return {
        "enabled": bool(raw.get("enabled", False)),
        "content": str(raw.get("content") or "")[:120],
        "anchor": _clean_anchor(raw.get("anchor"), base["anchor"]),
        "font": _clean_font(raw.get("font")),
        "size_pct": round(_clamp_float(raw.get("size_pct"), 0.8, 18.0, base["size_pct"]), 2),
        "color": _clean_color(raw.get("color"), "#ffffff"),
        "opacity": round(_clamp_float(raw.get("opacity"), 5.0, 100.0, base["opacity"]), 1),
        "margin_x_pct": round(
            _clamp_float(raw.get("margin_x_pct", legacy_margin), 0.0, 40.0, base["margin_x_pct"]), 2
        ),
        "margin_y_pct": round(
            _clamp_float(raw.get("margin_y_pct", legacy_margin), 0.0, 40.0, base["margin_y_pct"]), 2
        ),
        "shadow": raw.get("shadow", True) is not False,
    }


def sanitize_watermark_preset(raw: object, existing_id: str | None = None) -> dict | None:
    if not isinstance(raw, dict):
        return None
    pid = str(existing_id or raw.get("id") or "").strip()
    name = str(raw.get("name") or "").strip()[:80]
    if not pid:
        pid = f"wm_{int(time.time() * 1000)}_{secrets.token_hex(3)}"
    if not name:
        name = "Untitled Watermark"

    raw_logo = raw.get("logo") if isinstance(raw.get("logo"), dict) else {}
    legacy_logo_margin = raw_logo.get("margin_pct")
    logo_source = "file" if str(raw_logo.get("source") or "").lower() == "file" else "crest"
    logo_file = os.path.basename(str(raw_logo.get("filename") or "").strip())
    raw_cap = raw_logo.get("caption") if isinstance(raw_logo.get("caption"), dict) else {}

    if isinstance(raw.get("texts"), list):
        raw_texts = list(raw["texts"])[:3]
    elif isinstance(raw.get("text"), dict):
        raw_texts = [raw["text"]]
    else:
        raw_texts = []
    texts = [_sanitize_text_layer(raw_texts[i] if i < len(raw_texts) else {}, i) for i in range(3)]

    size_basis = str(raw.get("size_basis") or "area").strip().lower()
    if size_basis not in SIZE_BASES:
        size_basis = "area"

    try:
        updated_at = int(raw.get("updated_at") or int(time.time() * 1000))
    except (TypeError, ValueError):
        updated_at = int(time.time() * 1000)

    return {
        "id": pid,
        "name": name,
        "strip_metadata": raw.get("strip_metadata", True) is not False,
        "size_basis": size_basis,
        "updated_at": updated_at,
        "logo": {
            "enabled": raw_logo.get("enabled", True) is not False,
            "source": logo_source,
            "filename": logo_file,
            "anchor": _clean_anchor(raw_logo.get("anchor"), "bottom-right"),
            "size_pct": round(_clamp_float(raw_logo.get("size_pct"), 1.5, 60.0, 9.5), 2),
            "opacity": round(_clamp_float(raw_logo.get("opacity"), 5.0, 100.0, 76.0), 1),
            "margin_x_pct": round(
                _clamp_float(raw_logo.get("margin_x_pct", legacy_logo_margin), 0.0, 40.0, 2.8), 2
            ),
            "margin_y_pct": round(
                _clamp_float(raw_logo.get("margin_y_pct", legacy_logo_margin), 0.0, 40.0, 2.8), 2
            ),
            "rotation": round(_clamp_float(raw_logo.get("rotation"), -180.0, 180.0, 0.0), 1),
            "shadow": raw_logo.get("shadow", True) is not False,
            "color": _clean_color(raw_logo.get("color"), "#ffffff"),
            "caption": {
                "enabled": bool(raw_cap.get("enabled", False)),
                "content": str(raw_cap.get("content") or "")[:80],
                "font": _clean_font(raw_cap.get("font")),
                "size_pct": round(_clamp_float(raw_cap.get("size_pct"), 0.8, 12.0, 2.2), 2),
                "color": _clean_color(raw_cap.get("color"), "#ffffff"),
                "gap_pct": round(_clamp_float(raw_cap.get("gap_pct"), 0.0, 10.0, 0.8), 2),
            },
        },
        "texts": texts,
    }


def load_watermarks_store(store_path: str) -> dict:
    with _STORE_LOCK:
        file_existed = os.path.isfile(store_path)
        if file_existed:
            try:
                with open(store_path, "r", encoding="utf-8") as fh:
                    data = json.load(fh)
                raw_presets = data.get("presets") if isinstance(data, dict) else []
                presets = []
                for p in raw_presets if isinstance(raw_presets, list) else []:
                    clean = sanitize_watermark_preset(p)
                    if clean is not None:
                        presets.append(clean)
                if presets:
                    active_id = str(data.get("active_id") or "").strip()
                    if not any(p["id"] == active_id for p in presets):
                        active_id = presets[0]["id"]
                    return {"version": 2, "active_id": active_id, "presets": presets}
            except Exception as exc:
                print(f"[HammelArt Atelier] Warning: failed to read {store_path}, returning defaults in-memory without overwriting disk: {exc}")

        starters = default_starter_presets()
        initial = {"version": 2, "active_id": starters[0]["id"], "presets": starters}
        if not file_existed:
            _write_store_locked(store_path, initial)
        else:
            print(f"[HammelArt Atelier] Warning: existing {store_path} had no valid presets; preserving file on disk.")
        return copy.deepcopy(initial)


def _write_store_locked(store_path: str, payload: dict) -> None:
    os.makedirs(os.path.dirname(store_path), exist_ok=True)
    tmp_path = f"{store_path}.{os.getpid()}.{threading.get_ident()}.tmp"
    try:
        with open(tmp_path, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, indent=2)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, store_path)
    finally:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def save_watermarks_store(store_path: str, store: dict) -> dict:
    with _STORE_LOCK:
        raw_presets = store.get("presets") if isinstance(store, dict) else []
        presets = []
        for p in raw_presets if isinstance(raw_presets, list) else []:
            clean = sanitize_watermark_preset(p)
            if clean is not None:
                presets.append(clean)
        if not presets:
            presets = default_starter_presets()
        active_id = str(store.get("active_id") or "").strip() if isinstance(store, dict) else ""
        if not any(p["id"] == active_id for p in presets):
            active_id = presets[0]["id"]
        clean_store = {"version": 2, "active_id": active_id, "presets": presets}
        _write_store_locked(store_path, clean_store)
        return copy.deepcopy(clean_store)


def list_available_fonts() -> list[dict]:
    win_fonts = os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts")
    available = []
    for entry in FONT_CANDIDATES:
        resolved = next(
            (os.path.join(win_fonts, fn) for fn in entry["files"] if os.path.isfile(os.path.join(win_fonts, fn))),
            "",
        )
        if resolved or entry["id"] == "segoeui":
            available.append({"id": entry["id"], "label": entry["label"], "available": bool(resolved)})
    return available


def _load_ttf_font(font_id: str, px_size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    win_fonts = os.path.join(os.environ.get("WINDIR", "C:\\Windows"), "Fonts")
    spec = next((f for f in FONT_CANDIDATES if f["id"] == font_id), FONT_CANDIDATES[0])
    search_files = list(spec["files"]) + ["segoeuib.ttf", "arialbd.ttf", "arial.ttf"]
    for fn in search_files:
        p = os.path.join(win_fonts, fn)
        if os.path.isfile(p):
            try:
                return ImageFont.truetype(p, size=max(10, int(px_size)))
            except Exception:
                continue
    return ImageFont.load_default()


def _ref_dim(w: int, h: int, basis: str) -> float:
    """Aspect-ratio normalized reference length.

    `area` uses the geometric mean sqrt(w*h) so images with equal pixel area
    (1024x1024, 724x1448, 1448x724 ...) receive identically sized stamps.
    """
    if basis == "short":
        return float(min(w, h))
    if basis == "width":
        return float(w)
    return math.sqrt(float(w) * float(h))


def _anchor_xy(
    anchor: str,
    canvas_w: int,
    canvas_h: int,
    item_w: int,
    item_h: int,
    margin_x: int,
    margin_y: int,
) -> tuple[int, int]:
    parts = anchor.split("-")
    v = parts[0] if len(parts) >= 1 else "bottom"
    h = parts[1] if len(parts) >= 2 else ("center" if v == "center" else "right")

    if h == "left":
        x = margin_x
    elif h == "right":
        x = canvas_w - margin_x - item_w
    else:
        x = (canvas_w - item_w) // 2

    if v == "top":
        y = margin_y
    elif v == "bottom":
        y = canvas_h - margin_y - item_h
    else:
        y = (canvas_h - item_h) // 2

    cx = ((canvas_w - item_w) // 2) if item_w >= canvas_w else max(0, min(canvas_w - item_w, x))
    cy = ((canvas_h - item_h) // 2) if item_h >= canvas_h else max(0, min(canvas_h - item_h, y))
    return cx, cy


def _apply_alpha_scale(rgba_img: Image.Image, opacity_pct: float) -> Image.Image:
    scale = max(0.0, min(1.0, opacity_pct / 100.0))
    if scale >= 0.999:
        return rgba_img
    out = rgba_img.copy()
    alpha = out.getchannel("A")
    alpha = alpha.point(lambda a: int(round(a * scale)))
    out.putalpha(alpha)
    return out


@lru_cache(maxsize=16)
def _render_crest_cached(target_w: int, rgb: tuple[int, int, int]) -> Image.Image:
    supersample = 2 if target_w < 1024 else 1
    hi_w = min(2048, max(32, int(round(target_w * supersample))))
    hi_h = max(30, int(round(hi_w * _CREST_ASPECT)))
    sx = hi_w / 1024.0
    sy = hi_h / 960.0
    pts = [(x * sx, y * sy) for x, y in _crest_points()]
    hi = Image.new("RGBA", (hi_w, hi_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(hi)
    if pts:
        draw.polygon(pts, fill=(rgb[0], rgb[1], rgb[2], 255))

    # Knock out a clean horizontal ribbon across the center and stamp ATELIER through it
    band_top = int(round(hi_h * 0.40))
    band_bot = int(round(hi_h * 0.62))
    if band_bot > band_top + 4:
        alpha = hi.getchannel("A")
        a_draw = ImageDraw.Draw(alpha)
        a_draw.rectangle([0, band_top, hi_w, band_bot], fill=0)
        hi.putalpha(alpha)

        label = "A T E L I E R"
        band_h = band_bot - band_top
        font_px = max(8, int(round(band_h * 0.72)))
        font = _load_ttf_font("segoeui", font_px)
        bbox = draw.textbbox((0, 0), label, font=font)
        tw = max(1, bbox[2] - bbox[0])
        if tw > hi_w * 0.92:
            font_px = max(6, int(round(font_px * (hi_w * 0.92) / tw)))
            font = _load_ttf_font("segoeui", font_px)
            bbox = draw.textbbox((0, 0), label, font=font)
        tw = max(1, bbox[2] - bbox[0])
        th = max(1, bbox[3] - bbox[1])
        tx = int(round((hi_w - tw) * 0.5 - bbox[0]))
        ty = int(round(band_top + (band_h - th) * 0.5 - bbox[1]))
        draw.text((tx, ty), label, font=font, fill=(rgb[0], rgb[1], rgb[2], 255))

    out_w = max(16, int(round(target_w)))
    out_h = max(15, int(round(out_w * _CREST_ASPECT)))
    if hi.size == (out_w, out_h):
        return hi
    return hi.resize((out_w, out_h), Image.Resampling.LANCZOS)


def _render_crest_logo(target_w: int, color_hex: str) -> Image.Image:
    rgb = ImageColor.getrgb(_clean_color(color_hex, "#ffffff"))[:3]
    return _render_crest_cached(max(16, int(target_w)), (rgb[0], rgb[1], rgb[2])).copy()


def _add_drop_shadow(layer_rgba: Image.Image, radius: int, offset: tuple[int, int]) -> tuple[Image.Image, int]:
    pad = max(4, radius * 2 + max(abs(offset[0]), abs(offset[1])))
    w, h = layer_rgba.size
    canvas = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    alpha = layer_rgba.getchannel("A").point(lambda a: int(round(a * 0.65)))
    shadow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shadow.putalpha(alpha)
    canvas.paste(shadow, (pad + offset[0], pad + offset[1]))
    canvas = canvas.filter(ImageFilter.GaussianBlur(radius=max(1, radius)))
    canvas.alpha_composite(layer_rgba, (pad, pad))
    return canvas, pad


def _composite_at(base: Image.Image, layer: Image.Image, x: int, y: int) -> None:
    bw, bh = base.size
    lw, lh = layer.size
    sx = max(0, -x)
    sy = max(0, -y)
    dx = max(0, x)
    dy = max(0, y)
    cw = min(lw - sx, bw - dx)
    ch = min(lh - sy, bh - dy)
    if cw <= 0 or ch <= 0:
        return
    base.alpha_composite(layer.crop((sx, sy, sx + cw, sy + ch)), (dx, dy))


def _render_text_image(text: str, font_id: str, px: int, color_hex: str, opacity_pct: float) -> Image.Image:
    font = _load_ttf_font(font_id, px)
    tmp_draw = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    bbox = tmp_draw.textbbox((0, 0), text, font=font)
    tw = max(4, bbox[2] - bbox[0])
    th = max(4, bbox[3] - bbox[1])
    pad = max(2, px // 6)
    layer = Image.new("RGBA", (tw + pad * 2, th + pad * 2), (0, 0, 0, 0))
    rgb = ImageColor.getrgb(_clean_color(color_hex, "#ffffff"))[:3]
    alpha_val = int(round(255 * max(0.05, min(1.0, opacity_pct / 100.0))))
    ImageDraw.Draw(layer).text(
        (pad - bbox[0], pad - bbox[1]), text, font=font, fill=(rgb[0], rgb[1], rgb[2], alpha_val)
    )
    return layer


def _build_logo_image(logo_cfg: dict, ref: float, canvas_w: int, canvas_h: int, assets_dir: str) -> Image.Image:
    footprint = max(8.0, ref * (float(logo_cfg.get("size_pct", 9.5)) / 100.0))
    logo_img: Image.Image | None = None

    if logo_cfg.get("source") == "file" and logo_cfg.get("filename") and assets_dir:
        cand = os.path.join(assets_dir, os.path.basename(logo_cfg["filename"]))
        if os.path.isfile(cand) and not os.path.islink(cand):
            try:
                with Image.open(cand) as lf:
                    lf_tr = ImageOps.exif_transpose(lf)
                    lf_rgba = lf_tr.convert("RGBA") if lf_tr.mode != "RGBA" else lf_tr.copy()
                    if lf_tr is not lf:
                        lf_tr.close()
                lw, lh = lf_rgba.size
                # Normalize by visual footprint sqrt(w*h): wide wordmarks and square
                # crests keep an equal visual weight for the same size slider value.
                scale = footprint / math.sqrt(float(max(1, lw)) * float(max(1, lh)))
                nw = max(4, int(round(lw * scale)))
                nh = max(4, int(round(lh * scale)))
                logo_img = lf_rgba.resize((nw, nh), Image.Resampling.LANCZOS)
                lf_rgba.close()
            except Exception:
                logo_img = None

    if logo_img is None:
        crest_w = footprint / math.sqrt(_CREST_ASPECT)
        logo_img = _render_crest_logo(int(round(crest_w)), logo_cfg.get("color", "#ffffff"))

    rot = float(logo_cfg.get("rotation") or 0)
    if abs(rot) >= 0.5:
        rotated = logo_img.rotate(-rot, expand=True, resample=Image.Resampling.BICUBIC)
        logo_img.close()
        logo_img = rotated

    lw, lh = logo_img.size
    max_w = canvas_w * 0.9
    max_h = canvas_h * 0.9
    shrink = min(1.0, max_w / float(lw), max_h / float(lh))
    if shrink < 1.0:
        shrunk = logo_img.resize(
            (max(4, int(round(lw * shrink))), max(4, int(round(lh * shrink)))),
            Image.Resampling.LANCZOS,
        )
        logo_img.close()
        logo_img = shrunk
    return logo_img


def _synthesize_background(w: int, h: int, bg: str) -> Image.Image:
    grad = Image.linear_gradient("L").resize((max(1, w), max(1, h)), Image.Resampling.BILINEAR)
    if bg == "dark":
        colored = ImageOps.colorize(grad, black=(8, 8, 14), white=(40, 38, 54))
    else:
        colored = ImageOps.colorize(grad, black=(255, 255, 255), white=(204, 207, 214))
    return colored.convert("RGBA")


def _apply_background(base: Image.Image, background: str) -> Image.Image:
    bg = str(background or "").strip().lower()
    if bg not in ("dark", "bright"):
        return base
    w, h = base.size
    return _synthesize_background(w, h, bg)


def apply_watermark_to_path(
    src_path: str,
    preset: dict,
    *,
    assets_dir: str = "",
    max_dim: int = 0,
    out_format: str = "png",
    quality: int = 92,
    background: str = "",
) -> bytes:
    src_info: dict = {}
    exif_bytes: bytes = b""
    icc_profile: bytes = b""
    bg_mode = str(background or "").strip().lower()
    if bg_mode in ("dark", "bright"):
        with Image.open(src_path) as im_raw:
            src_info = dict(getattr(im_raw, "info", {}) or {})
            w0, h0 = im_raw.size
            try:
                orient = im_raw.getexif().get(274)
                if orient in (5, 6, 7, 8):
                    w0, h0 = h0, w0
            except Exception:
                pass
        if max_dim and max_dim > 0:
            longest = max(w0, h0)
            if longest > max_dim:
                scale = max_dim / float(longest)
                w0 = max(1, int(round(w0 * scale)))
                h0 = max(1, int(round(h0 * scale)))
        base = _synthesize_background(w0, h0, bg_mode)
    else:
        with Image.open(src_path) as im_raw:
            src_info = dict(getattr(im_raw, "info", {}) or {})
            raw_icc = src_info.get("icc_profile")
            if isinstance(raw_icc, (bytes, bytearray)) and raw_icc:
                icc_profile = bytes(raw_icc)
            try:
                ex = im_raw.getexif()
                if ex:
                    if 274 in ex:
                        ex[274] = 1
                    exif_bytes = ex.tobytes()
            except Exception:
                exif_bytes = b""
            base = ImageOps.exif_transpose(im_raw)
            base = base.convert("RGBA") if base.mode != "RGBA" else base.copy()

        if max_dim and max_dim > 0:
            w0, h0 = base.size
            longest = max(w0, h0)
            if longest > max_dim:
                scale = max_dim / float(longest)
                base = base.resize(
                    (max(1, int(round(w0 * scale))), max(1, int(round(h0 * scale)))),
                    Image.Resampling.LANCZOS,
                )
    w, h = base.size
    clean_preset = sanitize_watermark_preset(preset) or default_starter_presets()[0]
    ref = _ref_dim(w, h, clean_preset.get("size_basis", "area"))

    # 1. Logo layer (+ optional caption grouped underneath as one unit)
    logo_cfg = clean_preset.get("logo") or {}
    if logo_cfg.get("enabled"):
        logo_img = _build_logo_image(logo_cfg, ref, w, h, assets_dir)
        cap_cfg = logo_cfg.get("caption") or {}
        cap_text = str(cap_cfg.get("content") or "").strip()
        group = logo_img
        if cap_cfg.get("enabled") and cap_text:
            cap_px = max(10, int(round(ref * float(cap_cfg.get("size_pct", 2.2)) / 100.0)))
            cap_img = _render_text_image(cap_text, cap_cfg.get("font", "segoeui"), cap_px, cap_cfg.get("color", "#ffffff"), 100.0)
            gap = int(round(ref * float(cap_cfg.get("gap_pct", 0.8)) / 100.0))
            gw = max(logo_img.width, cap_img.width)
            gh = logo_img.height + gap + cap_img.height
            group = Image.new("RGBA", (gw, gh), (0, 0, 0, 0))
            group.alpha_composite(logo_img, ((gw - logo_img.width) // 2, 0))
            group.alpha_composite(cap_img, ((gw - cap_img.width) // 2, logo_img.height + gap))

        group = _apply_alpha_scale(group, float(logo_cfg.get("opacity", 76.0)))
        pad = 0
        if logo_cfg.get("shadow", True):
            blur_r = max(2, int(round(min(group.width, group.height) * 0.05)))
            group, pad = _add_drop_shadow(group, blur_r, (max(1, blur_r // 2), max(1, blur_r // 2)))
        item_w = group.width - pad * 2
        item_h = group.height - pad * 2
        mx = int(round(ref * float(logo_cfg.get("margin_x_pct", 2.8)) / 100.0))
        my = int(round(ref * float(logo_cfg.get("margin_y_pct", 2.8)) / 100.0))
        lx, ly = _anchor_xy(logo_cfg.get("anchor", "bottom-right"), w, h, item_w, item_h, mx, my)
        _composite_at(base, group, lx - pad, ly - pad)

    # 2. Independent corner text layers
    for text_cfg in clean_preset.get("texts") or []:
        text_str = str(text_cfg.get("content") or "").strip()
        if not (text_cfg.get("enabled") and text_str):
            continue
        font_px = max(10, int(round(ref * float(text_cfg.get("size_pct", 2.8)) / 100.0)))
        t_layer = _render_text_image(
            text_str,
            text_cfg.get("font", "segoeui"),
            font_px,
            text_cfg.get("color", "#ffffff"),
            float(text_cfg.get("opacity", 82.0)),
        )
        pad = 0
        if text_cfg.get("shadow", True):
            blur_r = max(2, int(round(font_px * 0.09)))
            t_layer, pad = _add_drop_shadow(t_layer, blur_r, (max(1, font_px // 18), max(1, font_px // 16)))
        item_w = t_layer.width - pad * 2
        item_h = t_layer.height - pad * 2
        mx = int(round(ref * float(text_cfg.get("margin_x_pct", 3.0)) / 100.0))
        my = int(round(ref * float(text_cfg.get("margin_y_pct", 3.0)) / 100.0))
        tx, ty = _anchor_xy(text_cfg.get("anchor", "bottom-left"), w, h, item_w, item_h, mx, my)
        _composite_at(base, t_layer, tx - pad, ty - pad)

    buf = io.BytesIO()
    fmt = str(out_format or "png").strip().lower()
    keep_meta = clean_preset.get("strip_metadata", True) is False and not background
    save_extra: dict = {}
    if icc_profile and not background:
        save_extra["icc_profile"] = icc_profile
    if keep_meta and exif_bytes:
        if fmt in ("jpg", "jpeg"):
            if len(exif_bytes) <= 65500:
                save_extra["exif"] = exif_bytes
        else:
            save_extra["exif"] = exif_bytes

    if fmt in ("jpg", "jpeg"):
        bg_rgb = Image.new("RGB", base.size, (255, 255, 255))
        bg_rgb.paste(base, mask=base.getchannel("A"))
        try:
            try:
                bg_rgb.save(buf, format="JPEG", quality=max(50, min(99, int(quality))), **save_extra)
            except ValueError:
                if "exif" not in save_extra:
                    raise
                save_extra.pop("exif", None)
                buf.seek(0)
                buf.truncate(0)
                bg_rgb.save(buf, format="JPEG", quality=max(50, min(99, int(quality))), **save_extra)
        finally:
            bg_rgb.close()
    elif fmt == "webp":
        base.save(buf, format="WEBP", quality=max(50, min(99, int(quality))), **save_extra)
    else:
        pnginfo = None
        if keep_meta:
            try:
                from PIL.PngImagePlugin import PngInfo

                pnginfo = PngInfo()
                for k, v in src_info.items():
                    if isinstance(k, str) and isinstance(v, str) and len(v) < 4_000_000:
                        pnginfo.add_text(k, v)
            except Exception:
                pnginfo = None
        png_kwargs: dict = {"optimize": False, "pnginfo": pnginfo}
        if icc_profile and not background:
            png_kwargs["icc_profile"] = icc_profile
        base.save(buf, format="PNG", **png_kwargs)
    return buf.getvalue()
