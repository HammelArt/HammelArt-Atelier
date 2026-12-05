# HammelArt Atelier

A tactile, high-craft dark-studio visual gallery, organizer, and showcase workbench for local image & video folders — running as a **standalone borderless Windows Desktop app** (Edge WebView2) or directly in your **Web Browser**, with zero external tool dependencies.

https://github.com/user-attachments/assets/15053f2b-abd0-4ba1-9c59-26252fe9682a

---

## Highlights

- **Six Distinct Display Modes:** Switch instantaneously between **Classic Grid**, **Conveyor Streams**, timed **Slideshow**, interactive **Table Pile Collage Desk**, resizable **Multi-Zone Wall (`Z1..ZN`)**, and the **Music Vault** audio studio.
- **True Borderless Monitor Fullscreen & Idle Screensaver:** Both the Desktop window (`pywebview` / Win32) and Browser mode expand cleanly edge-to-edge without titlebars or taskbars across Slideshow, Table Pile, Lightbox, and Idle Screensaver — while keeping full drag/fling/inspect controls active in manual fullscreen.
- **Big Player, Web Audio DSP & Rhythm VisualFX (`v0.9.7-beta`):** Dual-deck crossfade, 5-band EQ, 48-band Spectrum, synced Lyrics, persistent Playlists, Track Studio tag/cover editor, and a 7-slot audio-reactive VisualFX engine (`Eco Crisp`, `Stage Glow`, `Kinetic Club`, `Full Studio`) with OKLab theme rotation and live Crest/Wave/Spectrum backdrops.
- **Tactile Radial Context Wheel & Curved Arc Slider:** Right-click cards, folders, stages, or Lightbox views for rapid contextual controls — including a theme-tinted curved SVG arc slider (`32% – 156%`) for scaling individual collage prints live.
- **Watermark Studio & Duplicate Finder:** Nondestructive text/logo/PNG watermarking (single & batch) alongside fast duplicate detection and safe Purgatory cleanup.
- **Multi-Root Organizer & Hold-to-Drag:** Mount multiple libraries (`visual`, `music`, or `hybrid`) across drives, save Folder Combos, hide folders non-destructively, toggle count vs disk-size readouts, hold-drag tiles straight into folders, or drop files in from Windows Explorer.
- **Two-Tier Safe Purgatory & 120fps FX:** Stage rejects safely inside Purgatory (`X` / `Del`), rescue anytime, or permanently remove via configurable deletion effects (`Ember`, `Lightning`, `Poof`, `Instant`).
- **Fast Boolean Search & Detailed Media Filters:** Instant `AND` / `OR` (`|`) / `"phrase"` / `-exclude` search across keywords, prompts, models, notes, and curation backed by a deep multi-facet filter modal.
- **1-Click Zero-Node ComfyUI Bridge:** Connects silently across all ComfyUI tabs (Browser, Portable, Desktop Electron, EzI/Tauri) with auto-detected paths, a 1-click installer inside `? → 05 ComfyUI`, **Open in ComfyUI** (opens workflows in a brand-new tab + brings ComfyUI forward), Smart **Sleeping Mode**, Explorer Quick-Open Folders, and `Save Workflow (.json)`.
- **100% Isolated Personal Storage (`userdata/`):** Mounted folders, thumbnails, favorites, pins, notes, presets, themes, and window state stay strictly inside the gitignored `userdata/` folder — leaving your source media folders untouched and `git pull` updates completely safe.

---

## Display Modes & Studio Tools

### 1. Classic Grid Explorer
Structured high-speed masonry/grid browsing with instant `Ctrl + Wheel` density scaling, hover previews, quick multi-select (`Ctrl` / `Shift`), and hold-to-drag sorting into the folder tree.

![HammelArt Atelier — Classic Workspace](docs/screenshots/01_classic_workspace.png)

### 2. Conveyor Streams
Continuous multi-lane streaming belts (horizontal or vertical) with adjustable flow speed, curve bend, paired item alignment, Seam Split transitions, focus pause, and hover/click inspection.

![Conveyor Mode — Continuous Flowing Streams](docs/screenshots/02_conveyor_streams.png)

### 3. Table Pile & Trophy Collage Workshop
An interactive 2.5D oak desk physics stage where prints land organically with varied throw weight and slide friction nudging underlying sheets:
- **Grab, Fling & Tilt:** Pick up unpinned prints with your cursor, fling them across the desk, or scroll (`Wheel`) while hovering/dragging to rotate angles precisely.
- **Tape Trophies & Curved Arc Resizing:** Right-click any print → **Size** (`32% – 156%` curved SVG arc slider with scroll & double-click reset to `100%`) and **Tape** it permanently onto the desk. Taped miniature prints persist across reloads and folder switches, stay locked in place on your collage, and remain single-click inspectable into full-res Lightbox.

![Table Pile — Oak Desk Collage & Curved Arc Size Slider](docs/screenshots/04_table_pile_collage.png)

### 4. Multi-Zone Wall (`Z1..ZN`)
Split your canvas into independent live zones with draggable dividers, Blueprint split/swap handles, and per-zone sources, modes, and `Ctrl + Wheel` density controls.

![Multi-Zone Wall — Independent Live Zones](docs/screenshots/03_multi_zone_wall.png)

### 5. Deep Lightbox & Metadata Inspector
Smooth cursor-centered zoom & pan, native `1:1` pixel toggle, video scrubbing/mute/fullscreen, collapsible thumbnail filmstrip, search-ready Personal Notes, clean metadata-stripped PNG copy, embedded AI generation prompt/checkpoint/sampler parsing, and radial context controls.

![Deep Lightbox & Metadata Inspector](docs/screenshots/05_lightbox_inspector.png)

### 6. Live Customization & Themes
Open **Customize** (or **Edit Wall** in Wall Mode) for a real-time 16:10 scaled preview with Dark/Light stages, Accent Glow swatches, Button Styles (`Candy`, `Silk`, `Keycap`, `Jelly`, `Pulse`, `Orbit`), custom Favorites symbols, deletion FX, and per-mode presets.

![Customize Drawer — Themes & Live FX Preview](docs/screenshots/06_customize_drawer.png)

### 7. Detailed Media Filters & Purgatory
Slice large libraries in milliseconds by media type, file extension (`PNG`, `JPG`, `WEBP`, `AVIF`, `GIF`, `MP4`, `WEBM`, `MOV`), embedded workflow metadata presence, checkpoint/model, curated pins/notes, megapixels, exact pixel dimensions, aspect ratios, file size (`MB`), and file age.

![Detailed Media Filters Modal](docs/screenshots/07_detailed_filters.png)

### 8. Zero-Node ComfyUI Bridge (`v0.9.6-beta`)
Link HammelArt Atelier directly to your live ComfyUI session without cluttering workflows or adding tracker nodes (`bridge/ComfyUI-Atelier-Bridge/`):
- **1-Click Torpedo Install & Auto-Sync:** Start ComfyUI once, open the top-right **ComfyUI** pill or **`? → 05 ComfyUI`**, and click **Install Atelier Bridge** — Atelier locates your exact `custom_nodes` directory via local `127.0.0.1` endpoints and keeps an installed bridge automatically updated during Atelier updates.
- **1-Click "Open in ComfyUI":** Right-click any render → **`Open ▸ ComfyUI`** or click **`Open in ComfyUI`** in the Lightbox Inspector to open the embedded workflow in a **brand-new temporary ComfyUI tab** (preserving your active workspace) and bring the ComfyUI window forward cleanly.
- **Smart Sleeping Mode, Quick-Open Folders & Clean Saving:** Dim Comfy actions quietly into **Sleeping Mode** when ComfyUI is closed (waking automatically on boot), jump straight into `Workflows`, `Output`, `Input`, `Custom Nodes`, or `Models` in Windows Explorer, and save `.json` workflows pre-pointed at `<comfy_root>/user/default/workflows`.

![Zero-Node ComfyUI Bridge Hub](docs/screenshots/08_comfyui_bridge.png)

### 9. Music Vault, Big Player Studio & Rhythm VisualFX (`v0.9.7-beta`)
Turn HammelArt Atelier into an integrated music studio & audio-reactive showcase alongside your visual library:
- **Music Vault & Card Styles:** Browse `music` or `hybrid` roots in `Record 2:3`, `Sleeve 1:1`, `Pure Cover`, or `Detail List` layouts with extracted waveform previews and audio-aware filters.
- **Big Player, Queue & Studio DSP:** Fullscreen player deck with `Cover`, `Vinyl`, synced `Lyrics`, and 48-band `Spectrum` monitors, drag-reorderable Queue & Playlist Studio (`userdata/audio_playlists.json`), 5-band EQ, crossfade, speed/pitch lock, and sleep timer — plus a docked or floating Sideplayer.
- **Rhythm Brain VisualFX:** Volume-independent Dual-Analyser AGC (`Kick`, `Bass`, `Mid`, `High`, `Energy`), 4 Quick Presets (`Eco Crisp` default through `Full Studio`), `Raw | Velvet` transient feel, OKLab theme rotation, and Crest/Wave/Spectrum backdrops across both gallery and music stages.
- **Track Studio, Watermark Studio & Duplicate Finder:** Edit audio tags, crop/extract cover art, or import Suno metadata (`Keep File Date` ON by default); apply nondestructive single/batch watermarks; and scan & clean up duplicates safely through Purgatory.

![HammelArt Atelier v0.9.7-beta — Music Vault, VisualFX & Studio Highlights](docs/screenshots/09_release_highlights.png)

---

## Keyboard & Mouse Controls

> You can also open the searchable built-in cheat sheet & Spotlight UI Tour anytime via **`?`** in the top-right bar.

### Gallery Stage (`Classic` · `Conveyor` · `Wall` · `Purgatory`)
| Input | Action |
| :--- | :--- |
| `Ctrl` + `Wheel` | Zoom card density (Columns / Lanes / hovered Wall Zone) |
| `Hold V` | Peek filenames & metadata badges across all visible tiles |
| `F` | Toggle Favorite on selected or hovered cards |
| `Ctrl` + `A` | Select all visible cards (or active Wall Zone) |
| `Ctrl` + `Click` / `Shift` + `Click` | Add/remove selection / range-select cards |
| `Hold Drag` | Drag selected cards into any Folder Tree entry or Purgatory (`Ctrl` = Copy, `Shift` = Move, `Esc` = Cancel) |
| `X` / `Del` | Send to Purgatory (or Rescue inside Purgatory); add `Shift` to Burn permanently |
| `Right-Click` | Open Context Radial Wheel (card or stage) |
| `Esc` | Clear multi-selection or close active modal |

### Table Pile, Slideshow & Wall
| Input | Action |
| :--- | :--- |
| `←` / `→` or `A` / `D` | Step Previous / Next slide when hovered, active, or fullscreen |
| `Space` | Pause / Resume auto-advancing |
| `Wheel` *(Table Pile)* | Rotate unpinned print angle gently while hovering or dragging |
| `Grab & Fling` *(Table Pile)* | Toss unpinned prints physically across the desk |
| `Left-Click` *(Taped Print)* | Inspect taped trophy in full-res Lightbox without shifting your collage |
| `Maximize` / `F11` | Enter / Exit borderless Fullscreen Showcase (`Esc` exits cleanly) |

### Lightbox Viewer
| Input | Action |
| :--- | :--- |
| `←` / `→` or `A` / `D` | Previous / Next render in active folder or taped trophy deck |
| `Wheel` / `Dbl-Click Image` | Cursor zoom & pan when zoomed |
| `0` / `1` | Fit to viewport (`0`) or crisp `1:1` native pixels (`1`) |
| `Space` / `M` / `Dbl-Click Video` | Play/Pause · Mute/Unmute · Toggle monitor fullscreen (videos) |
| `I` / `H` | Toggle Info & Prompts Inspector (`I`) or Pure View hide HUD (`H`) |
| `F` / `X` / `Del` | Favorite (`F`) · Purgatory (`X`/`Del`) · Burn (`+ Shift`) |
| `Right-Click` | Open Lightbox Radial Menu |
| `Esc` | Exit fullscreen first, or close Lightbox |

### Atelier Big Player
| Input | Action |
| :--- | :--- |
| `Space` | Play / Pause active track |
| `←` / `→` | Seek `-5s` / `+5s` |
| `Shift` + `←` / `→` | Previous / Next track in queue |
| `M` | Mute / Unmute master audio |
| `Esc` | Close Big Player |

---

## Quick Start (Windows)

### 1. Download or Clone
- **Direct ZIP *(No Git required)*:** **[Download Latest Release ZIP](https://github.com/HammelArt/HammelArt-Atelier/archive/refs/heads/main.zip)** · or pick a tagged version on **[GitHub Releases](https://github.com/HammelArt/HammelArt-Atelier/releases)** and extract anywhere you like.
- **Git Clone *(Best for 1-click updates)*:**
```bash
git clone https://github.com/HammelArt/HammelArt-Atelier.git
```

### 2. Launch (No Manual Python or Node Setup Needed)
Double-click any launcher inside the app folder:
- **`Launch_HammelArt_Desktop.bat`** — Opens HammelArt Atelier in a standalone native Windows app window.
- **`Launch_HammelArt_Browser.bat`** — Starts the local server and opens the interface in your default web browser.
- **`Create_Desktop_Shortcut.bat`** — Creates a Desktop shortcut (`Launch_HammelArt_Desktop.vbs`) for silent 1-click launching without a console window.

On **first launch**, **`Setup_HammelArt.bat`** automatically downloads an isolated portable Python runtime (`~10 MB` Python base + `~230 MB` unpacked packages into `python_runtime/`) once — completely sandboxed from your Windows Python environment. Built frontend assets (`dist/`) are included, so no Node.js install is required to run.

When the **Welcome Guide** appears on launch, switch to **02 First Root Folder** to mount your media directory (or take the built-in Spotlight Tour).

---

## Safe Updates & Private Data (`userdata/`)

- **In-App Updater (`?` → `06 Updates`):** Atelier checks GitHub quietly on launch. When a newer release drops, the **`?`** button in the top bar lights up with a glowing green dot (`Update available`) — clicking it opens **`06 Updates`** directly with the release patch notes, **Check for Updates**, **Open on GitHub**, **Run Update** (works safely for both Git clones and Portable ZIP installs), and **Restart Atelier**. If you have `ComfyUI-Atelier-Bridge` installed, Atelier updates it automatically alongside the app.
- **Terminal / Batch Update:** You can also run **`Update_HammelArt.bat`** (or `git pull --ff-only`) inside the folder anytime.

Everything personal is stored strictly inside the gitignored **`userdata/`** folder:
- `userdata/roots_config.json` — Mounted media folders & active root
- `userdata/ui_session.json` — Presets, themes, Table Pile taped prints, notes & UI state
- `userdata/cache/` — Non-destructive index caches, multi-resolution thumbnails, favorites & hidden flags
- `userdata/desktop_window_state.json` & `userdata/webview_profile/` — Standalone window bounds & WebView profile

Nothing is written into your image/video directories (except intentional moves, copies, or deletions you trigger), and Git updates never overwrite `userdata/`.

---

## Developer Build (Optional UI Editing)

If modifying frontend files under `src/`:
```bash
npm install
npm run build
```
Backend entry points:
- [`fx_server.py`](fx_server.py) — Local aiohttp media API, incremental scanner (`backend/indexer.py`), metadata parser (`backend/metadata_engine.py`), and static `dist/` host.
- [`app_desktop.py`](app_desktop.py) — Edge WebView2 desktop shell, Win32 dark titlebar theming, saved window bounds, and true borderless monitor fullscreen bridge.

---

## License

Copyright © 2026 HammelArt.  
Released under the **[GNU General Public License v3.0 (GPL-3.0)](LICENSE)**.

