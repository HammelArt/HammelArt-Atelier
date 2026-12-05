# Changelog

All notable changes to **HammelArt Atelier** are documented in this file.

## [v0.9.7-beta.2] - 2026-12-05 — Windows Folder Picker COM GUID Hotfix
### Fixed
- **Add Root Folder `Browse...` (`fx_server.py`, `backend/comfy_bridge.py`):** Switched Windows `IFileOpenDialog` & `IFileSaveDialog` COM calls from the shared global `ctypes.windll.ole32` singleton to isolated `ctypes.WinDLL("ole32")` / `ctypes.WinDLL("shell32")` instances with explicit `argtypes`, eliminating `TypeError: expected LP__COMGUID instance instead of pointer to _GUID` when `pywebview` / `comtypes` is active.

## [v0.9.7-beta.1] - 2026-12-05 — Reliable One-Click Restart Hotfix
### Fixed
- **Desktop WebView2 Restart (`app_desktop.py`):** Closed the WinForms host window safely on its UI thread (`_run_on_form_ui` + `form.Close()`) with a `0.9s` hard-exit fallback instead of calling `w.destroy()` from a background timer thread, ensuring the relauncher boots the updated window immediately after in-app updates.
- **Browser Mode Restart (`App.jsx`, `fx_server.py`):** Removed `--open` duplicate-tab spawning on restart and added `/api/roots` readiness polling in `handleRestartApp` so the active browser tab reloads cleanly into the updated version once the server restarts.

## [v0.9.7-beta] - 2026-12-05 — Music Vault, Big Player Studio, VisualFX & Watermark Studio
### Added
- **Unified Music Vault (`Music` Mode, `backend/audio_indexer.py`, `MusicEngine.jsx`):** Dedicated audio library for `music` and `hybrid` roots with ID3/Vorbis/MP4/RIFF tag, cover art, and waveform-peak indexing, 4 card styles (`Record 2:3`, `Sleeve 1:1`, `Pure Cover`, `Detail List`), `Ctrl + Wheel` density scaling, folder filtering, and audio-aware search & Detailed Filters.
- **Atelier Big Player, Mini Bar & Floating Sideplayer (`BigAudioPlayerModal.jsx`, `MiniAudioPlayerBar.jsx`):** Multi-mode Monitor (`Cover`, `Vinyl`, synced `Lyrics` LRC/USLT auto-scroll, and 48-band live `Spectrum` + Kick/Bass/Mid/High meters), 72-bar interactive waveform scrubber, drag-reorderable **Queue & Playlist Studio** (`userdata/audio_playlists.json`), and docked/floating Sideplayer.
- **Studio DSP Cockpit & Web Audio Graph (`StudioDspRack.jsx`, `audioPlayer.js`):** Real-time dual-deck crossfade (`0s–12s`), 5-band parametric EQ + presets, Stereo Balance, Mono fold-down, Soft Master Limiter, Speed (`0.5×–2.0×`) + Pitch Lock, and Sleep Timer (`End of Track` / `15m` / `30m` / `60m`).
- **Rhythm Brain & 7-Slot VisualFX Engine (`rhythmBrain.js`, `VisualFxPatchPanel.jsx`, `vfxBackdropRenderer.js`):** Volume-independent Dual-Analyser AGC (`Kick`, `Bass`, `Mid`, `High`, `Energy`) with 4 Quick Presets (`Eco Crisp` default, `Stage Glow`, `Kinetic Club`, `Full Studio`), `Transient Feel` (`Raw | Velvet` + Smoothing slider), Global vs Per-Mode Custom overrides, OKLab Theme Color Rotation, Crest/Wave/Spectrum stage & drawer canvases (`crest_scatter`, `crest_stack`, etc.), and an optional live FPS monitor pill + `userdata/vfx_perf_log.json`.
- **Track Studio Tag & Cover Editor (`TrackStudioModal.jsx`, `CoverCropStage.jsx`):** Edit Title, Artist, Album, BPM, Key, Genre, Style Prompt, Lyrics, and embedded Cover Art (`Use as Cover`, interactive 1:1 cropper, extract cover to folder), Suno song metadata/lyrics import (`Overwrite All` / `Fill Empty` / `Cover Only`), and `Keep File Date` enabled by default.
- **Watermark Studio (`WatermarkStudioModal.jsx`, `backend/watermark.py`):** Nondestructive text, logo, and PNG-stamp watermarking with live preview and `Batch Apply`.
- **Duplicate Finder (`DuplicatesView.jsx`) & Boolean Search (`presets.js`):** Scan exact/near duplicates with safe Purgatory cleanup, plus `AND` (space/comma), `OR` (`|` / `OR`), `"exact phrases"`, and `-exclusions` across Image & Music libraries.

### Improved & Fixed
- **240 Hz Compositing & Browser Fullscreen Parity:** Eliminated CSS `:has()` tree-recalc bottlenecks and isolated live meter updates with strict layout containment + in-place text node writes (`~220–240 FPS` in Big Player Spectrum + Studio Rack + full Queue); promoted `.cb-stage-frame` in Browser `useStageFullscreen` so stage crest/backdrop visuals stay visible in Chrome/Edge fullscreen; synced VisualFX, Audio DSP, Track Studio, and Sidebar/Duplicate preferences to `userdata/ui_session.json`.

## [v0.9.6-beta.1] - 2026-11-25 — Live ComfyUI Status Toast & Clearer Install Feedback
### Improved
- **Fading ComfyUI Status Toast (`App.jsx`):** Added a clean, non-blocking fading HUD pill directly beneath the top-right `ComfyUI` pill whenever ComfyUI connects (`ComfyUI Connected`), closes (`ComfyUI Disconnected (Sleeping)`), or disconnects (`ComfyUI Disconnected`).
- **Clearer Bridge Setup & Done Confirmation (`App.jsx`, `WelcomeModal.jsx`):** Added a subtle attention pulse on the top-right `ComfyUI Setup` / `Restart` pill whenever a live ComfyUI session is detected nearby without the bridge, plus bright green `.is-ok` confirmation + floating `"✓ Bridge Installed — Restart ComfyUI once!"` feedback immediately on 1-click install.

## [v0.9.6-beta] - 2026-11-25 — ComfyUI Bridge, Auto-Installer & Smart Sleeping Mode
### Added
- **Zero-Node Companion Bridge (`bridge/ComfyUI-Atelier-Bridge/`):** Bundled lightweight extension (`NODE_CLASS_MAPPINGS = {}` + `WEB_DIRECTORY = "./web"`) that loads silently across every ComfyUI tab (Browser, Portable, Desktop Electron, EzI/Tauri) — no tracker nodes required on workflows.
- **1-Click "Torpedo" Installer & Auto-Path Detection:** Probes `127.0.0.1:8188` and `127.0.0.1:8000` (plus custom URL override) via ComfyUI's own `/internal/folder_paths` & `/system_stats` endpoints to resolve exact `custom_nodes` & root folders privately, installs with one click, remembers Comfy folders even when closed, and **automatically keeps an already-installed bridge updated** during normal Atelier Git/ZIP updates.
- **Top-Right ComfyUI Pill & Sleeping Mode (`App.jsx`):** Shows live `Off` / `Detected` / `Connected` / `Sleeping` / `Setup` states; remembers your ComfyUI link cleanly (`argon_cb_comfy_cfg_v1`) and dims Comfy actions into Sleeping mode with a helpful tooltip whenever ComfyUI is closed, waking automatically when ComfyUI starts.
- **`? → 05 ComfyUI` Hub & Quick-Open Folders (`06 Updates`):** Moved release updates cleanly to `06 Updates` and added the new `05 ComfyUI` tab with bridge controls, 1-click install/update/remove, Explorer Quick-Open buttons (`Workflows`, `Output`, `Input`, `Custom Nodes`, `Models`), and a preview of upcoming Phase 2 Hammelart Studio Nodes.
- **1-Click "Open in ComfyUI" & Window Focus:** Opens any render's workflow into a **brand-new temporary ComfyUI tab** (`app.loadGraphData` / `app.loadApiJson` fallback) without overwriting your active tab, targets the active client `sid` (with headless queue fallback), and brings the ComfyUI window to foreground cleanly on Windows (`Win32`).

### Fixed
- **Unified `Save Workflow (.json)` & Legacy `NaN` Sanitization:** Fixed missing workflows on indexed renders (`GET /api/workflow`), fixed Windows `IFileSaveDialog` COM interface GUID (`0x80004002`), unified saving into one `Save Workflow (.json)` button pre-pointed at `<comfy_root>\user\default\workflows`, and sanitized non-finite floats (`NaN`/`Infinity` inside Comfy `is_changed` prompt metadata) across both Atelier and Bridge so all existing ComfyUI renders open cleanly.

## [v0.9.5-beta.1] - 2026-11-25 — Theme-Synced Welcome, Updates & Tour Accents
### Fixed
- **Dynamic Accent Colors in Welcome, Updates & Spotlight Tour:** Replaced remaining hardcoded purple hexes (`#c084fc`, `#c4b5fd`, `#e9d5ff`, `#9333ea`) across `.hm-welcome-eyebrow`, tab numbers (`01`–`05`), `Git Sync Install` / `Patch Notes` headers, `STEP 1–4` badges, `✦` callout icon, Tour button, and the Un-Blur Spotlight Tour overlay/SVG arrows with `var(--hm-accent*)` theme variables so Solar Amber, Emerald, Cyan, and Obsidian tint cleanly everywhere.

## [v0.9.5-beta] - 2026-11-25 — Smart Saved Filter Presets & Pixaroma Node Support
### Added
- **Pixaroma Node Graph & LoRA Extraction (`metadata_engine.py`, `meta_version: 3`):** Added native support for `PixaromaPrompt` (`PromptState` + wired `text_in`), `PixaromaSwitch` (`SwitchState` / `input_N`), `PixaromaPauseText` (`PauseState`), `PixaromaAIPrompt`, `PixaromaLoraLoader` (`LoraLoaderState` active `on: true` LoRAs), and `PixaromaSaveImage` — automatically re-indexing existing library caches (`meta_version: 3`).
- **Smart Filter Preset Manager (`FilterOverlayModal`):** Save, load, update, and delete dynamic filter presets directly inside **Detailed Media Filters** (`argon_cb_saved_filters_v1`, synced across Desktop & Browser sessions), complete with live rule-summary chips showing every filter inside a preset.
- **Keywords, Favorites ★ & All Folders in Detailed Filters:** Added keyword search, **Favorites Only**, and **All Folders** toggles right inside the Detailed Filters modal (synced with the top bar) so saved presets capture the complete filter recipe in one click.
- **Top-Bar 1-Click Preset Picker:** Added a Bookmark menu beside the search & filter chips showing saved presets with live dynamic match counts, 1-click toggle ON/OFF, and inline quick-saving of the active search.
- **Multi-Select Aspect & Orientation Combos:** Orientation chips (`Portrait`, `Square`, `Landscape`) are now multi-selectable and combine cleanly (`OR`) with `Target Ratios` (e.g. `Portrait + 1:1`), alongside an always-present `Included:` summary line in the Detailed Filters modal so rule selection never shifts modal height.

### Fixed
- **Model Dropdown Visibility & Full SSD Filename Search:** Raised `.hm-themed-menu` stacking (`z-index: 9750`) so the **Checkpoint / Model** dropdown renders cleanly above the Detailed Media Filters modal (even with only 1 model), displays exact bare SSD model filenames, and updated keyword search (`presets.js`) to match full `search_blob` & real SSD model/LoRA filenames.

## [v0.9.4-beta.2] - 2026-11-25 — Desktop Fullscreen Ownership & Escape Hatches
### Fixed
- **Screensaver / Nested Fullscreen Ownership Trap (`app_desktop.py`):** Preserved existing temporary fullscreen ownership (`lb_entered_fs`) when a nested fullscreen request (such as the Idle Screensaver) runs over an already-fullscreen Stage or Lightbox, and finalized UI restoration before clearing flags — preventing temporary screensaver/stage fullscreen from accidentally locking `desktop_window_state.json` into `"mode": "fullscreen"`.
- **Global `F11` & Top-Bar Exit Fullscreen Button:** Moved `F11` into an always-active global listener (works even with modals/overlays open) and added a synced top-right Fullscreen / Exit Fullscreen button next to `?` so Desktop and Browser fullscreen are always one click away.

## [v0.9.4-beta.1] - 2026-11-25 — Fixed-Size Help Modal & Unified Tab Layout
### Changed
- **Fixed-Height Welcome & Help Shell:** Locked `.hm-welcome-modal` to a steady middleground frame (`900px` wide, `min(86vh, 710px)` tall) with `scrollbar-gutter: stable` and automatic scroll-to-top on tab switch so the header, tabs, and footer buttons stay pixel-locked across all 5 tabs.
- **Reorganized 5-Tab Internals:** Switched `01 Welcome` quick-steps to a balanced 2×2 grid, added in-place indexing & media capability cards to `02 First Root Folder`, balanced `03 Mode Overview` grid alignment, pinned the search/filter toolbar inside `04 Shortcuts & Controls`, and made `05 Updates` patch notes flex-fill cleanly without double scrollbars or bottom clipping.

## [v0.9.4-beta] - 2026-11-25 — Lightbox UX Polish & Cumulative Release History
### Added
- **Mouse-Wheel Filmstrip Scrolling:** Vertical and horizontal mouse-wheel scrolling now smoothly scrubs `.lb-filmstrip-track` left and right inside the Lightbox.
- **Cumulative Release History (`05 Updates`):** `updater.py` now exposes all recent GitHub releases (with local `CHANGELOG.md` offline fallback), stacking "All New" notes when upgrading across multiple patches and providing version switcher pills + **All History** view.
- **Shortcuts Cheat Sheet Sync:** Added live `Shift + Radial` morphing, Lightbox click-to-copy telemetry pills & filmstrip scroll, and Table Pile `300ms` living-video hover audio + `M` mute shortcuts to **04 Shortcuts & Controls**.

### Changed
- **Default Lightbox Info Drawer Open:** `DEFAULT_LIGHTBOX_CFG.inspectorOpen` now defaults to `true` on fresh installs so prompts, LoRAs, and telemetry pills appear immediately.
- **Zoom Reset on Fullscreen Entry:** Entering edge-to-edge Lightbox Fullscreen now resets `{ scale: 1, tx: 0, ty: 0 }` so zoomed corners never clip on fullscreen launch.

## [v0.9.3-beta] - 2026-11-23 — Folder Sidebar Unpin Hotfix
### Fixed
- Resolved a stale `ReferenceError` (`setCreatingFolderRootId` → `setCreateTarget`) when unpinning the Folder Tree from **Static** to **Hover Edge** overlay or **Hidden** mode, as well as on fresh startup in Hover mode.

## [v0.9.2-beta] - 2026-11-23 — Telemetry Pills, Live Shift Radial & Living Video Desk
### Added
- **Filename-Pure Generation Telemetry & Click-to-Copy Inspector:** Extracts Model, Seed, Sampler, Scheduler, Steps, CFG, Guidance, Denoise, Shift, VAE, CLIP Encoders, active LoRAs + strengths, and Negative Prompt from ComfyUI graphs & A1111 metadata (`meta_version: 2`), honoring `HammelartLoraLoadout` Solo/Active/Bypass and `rgthree` active slots using real asset filenames only. Click any card or pill to copy exact readouts or bare filenames (with extension), hover for clean filename tooltips, and toggle visible fields in **Lightbox FX**.
- **Live `Shift`-Morphing 8-Slice Radial Wheel:** Holding `Shift` while the radial menu is open dynamically swaps bubble labels, icons, hints, and danger styling. Collapsed redundant normal delete into a symmetrical 8-slice ring (`Purgatory` live-morphs into red `Del Now!`).
- **Push to Table Pile (`Pile & Go` / `+ To Pile`):** Throw selected renders directly to an auto-paused Table Pile desk, or `Shift+Click` (`+ To Pile`) to stage across folders before throwing the whole queue at full live scale.
- **Living-Photo Video Hover Audio & Root Disconnect Safety:** Video cards on Table Pile fade in audio after a `300ms` hover dwell (`M` to mute, auto-silenced on leave/drag/Lightbox). `Remove Root Folder` now warns about Perma-Pinned Table Pile images & videos from that root (`root_id` preserved) and prunes orphaned pins on confirm.
- **Formatted Markdown Patch Notes:** Added XSS-safe Markdown rendering inside **05 Updates**.

## [v0.9.1-beta] - 2026-11-22 — In-App Updater & Launch Showcase
### Added
- **In-App Release Tracker (`05 Updates`):** Added `backend/updater.py` and safe Git Sync / Portable ZIP updating while preserving `userdata/` and `python_runtime/`.
- **Launch Showcase:** Embedded the 60fps Atelier showcase video and portable ZIP release links in `README.md`.

## [v0.9.0-beta] - 2026-11-21 — Initial Public Beta Release
### Added
- Five spatial gallery modes (**Classic Grid**, **Conveyor Mode**, **Slideshow**, **2.5D Table Pile**, **Wall Architect**), **Folder Tree Sidebar** with Hold-to-Drag & Combos, **Purgatory Staging** with deletion FX, and hardware-accelerated **Lightbox**.
