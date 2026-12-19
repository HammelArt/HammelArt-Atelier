import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  ExternalLink,
  RefreshCw,
  RotateCw,
  Search,
  Workflow,
  FolderOpen,
  FolderSearch,
  Link2,
  Mic2,
  Power,
  ShieldCheck,
  Sparkles,
  Trash2,
  SlidersHorizontal,
  Bookmark,
  Globe,
  RotateCcw,
} from "lucide-react";
import { HAMMELART_CREST_PATH } from "../theme";
import {
  useComfyBridgeState,
  saveComfyCfg,
  requestComfyRefresh,
  installComfyBridgeRequest,
  uninstallComfyBridgeRequest,
  browseComfyFolderRequest,
  openComfyFolderRequest,
} from "../utils/comfyBridge";

function renderInlineMarkdown(text) {
  const parts = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let match;
  let k = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    const tok = match[0];
    if (tok.startsWith("`") && tok.endsWith("`")) {
      parts.push(
        <code key={`c_${k++}`} className="hm-md-code">
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("**") && tok.endsWith("**")) {
      parts.push(
        <strong key={`b_${k++}`} className="hm-md-strong">
          {renderInlineMarkdown(tok.slice(2, -2))}
        </strong>
      );
    } else if (tok.startsWith("[")) {
      const lm = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(tok);
      if (lm) {
        parts.push(
          <a
            key={`a_${k++}`}
            href={lm[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="hm-md-link"
          >
            {lm[1]}
          </a>
        );
      } else {
        parts.push(tok);
      }
    }
    last = match.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function renderPatchNotesMarkdown(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let listBuf = [];
  let k = 0;

  const flushList = () => {
    if (listBuf.length === 0) return;
    blocks.push(
      <ul key={`ul_${k++}`} className="hm-md-ul">
        {listBuf.map((item, idx) => (
          <li key={idx} className={`hm-md-li ${item.nested ? "is-nested" : ""}`}>
            {renderInlineMarkdown(item.text)}
          </li>
        ))}
      </ul>
    );
    listBuf = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      blocks.push(
        <h4 key={`h_${k++}`} className="hm-md-h">
          {renderInlineMarkdown(headingMatch[2])}
        </h4>
      );
      continue;
    }
    const bulletMatch = /^(\s*)[-*•]\s+(.+)$/.exec(rawLine);
    if (bulletMatch) {
      listBuf.push({
        nested: bulletMatch[1].length >= 2,
        text: bulletMatch[2].trim(),
      });
      continue;
    }
    flushList();
    blocks.push(
      <p key={`p_${k++}`} className="hm-md-p">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }
  flushList();
  return blocks;
}

const TABS = [
  { id: "welcome", num: "01", label: "Welcome" },
  { id: "root", num: "02", label: "First Root Folder" },
  { id: "modes", num: "03", label: "Mode Overview" },
  { id: "shortcuts", num: "04", label: "Shortcuts & Controls" },
  { id: "comfy", num: "05", label: "ComfyUI" },
  { id: "search", num: "06", label: "Search & Filters" },
  { id: "suno", num: "07", label: "Suno & Lyrics" },
  { id: "updates", num: "08", label: "Updates" },
];

const SHORTCUT_GROUPS = [
  {
    id: "browsing",
    badge: "Browsing",
    accent: "#a855f7",
    title: "Gallery Stage (Classic · Conveyor · Wall · Purgatory)",
    items: [
      { keys: ["Ctrl", "+", "Wheel"], desc: "Zoom card density (Columns / Lanes / hovered Wall Zone)" },
      { keys: ["Hold V"], desc: "Peek card filenames & metadata badges across all tiles" },
      { keys: ["F"], desc: "Toggle Favorite (selected cards or hovered card)" },
      { keys: ["Ctrl", "+", "A"], desc: "Select all visible cards (or active Wall Zone)" },
      { keys: ["X", "/", "Del"], desc: "Send to Purgatory (or Rescue when inside Purgatory)" },
      { keys: ["Shift", "+", "X", "/", "Del"], desc: "Permanently delete file from disk (bypass Purgatory)" },
      { keys: ["Right-Click"], desc: "Open Context Radial Wheel on card or stage" },
      { keys: ["Shift", "+", "Radial"], desc: "Live-morph wheel (+ To Pile quiet stage · Del Now! instant delete)" },
      { keys: ["Esc"], desc: "Clear multi-selection or close active modal" },
    ],
  },
  {
    id: "folders",
    badge: "Folders",
    accent: "#34d399",
    title: "Multi-Select, Hold-Drag & Folder Tree",
    items: [
      { keys: ["Ctrl", "+", "Click"], desc: "Add / remove individual card in multi-selection" },
      { keys: ["Shift", "+", "Click"], desc: "Range-select all cards between last click and current" },
      { keys: ["Hold Drag"], desc: "Hold on card to drag into Folder Tree or Purgatory (Esc cancels)" },
      { keys: ["Ctrl", "/", "Shift", "+", "Drop"], desc: "Force Copy (Ctrl) or Move (Shift) directly onto folder" },
      { keys: ["Click #/GB"], desc: "Switch sidebar readouts between render count & disk size" },
      { keys: ["Right-Click"], desc: "Folder menu: Subfolder, Rename, Explorer, Hide, Recycle Bin" },
      { keys: ["Dbl-Click Edge"], desc: "Reset Folder Sidebar width to 248px" },
    ],
  },
  {
    id: "lightbox",
    badge: "Lightbox",
    accent: "#38bdf8",
    title: "Lightbox Viewer (Images & Videos)",
    items: [
      { keys: ["←", "/", "→", "or", "A", "/", "D"], desc: "Previous / Next render" },
      { keys: ["Space", "or", "Click Video"], desc: "Play / Pause active video" },
      { keys: ["M"], desc: "Mute / Unmute video audio" },
      { keys: ["Wheel", "or", "Dbl-Click Image"], desc: "Zoom toward cursor + drag to pan when zoomed" },
      { keys: ["Dbl-Click Video"], desc: "Toggle native monitor Fullscreen" },
      { keys: ["0", "/", "1"], desc: "Fit to viewport (0) or crisp 1:1 native pixels (1)" },
      { keys: ["I", "/", "H"], desc: "Toggle Info & FX drawer (I) or Pure View hide HUD (H)" },
      { keys: ["Click Spec / Pill"], desc: "Copy exact value or bare filename (toggle fields in Lightbox FX)" },
      { keys: ["Wheel on Strip"], desc: "Scroll bottom thumbnail filmstrip left & right" },
      { keys: ["F", "/", "X", "/", "Del"], desc: "Favorite (F) · Purgatory (X/Del) · Delete (+ Shift)" },
      { keys: ["Right-Click"], desc: "Open Lightbox Radial Menu" },
      { keys: ["Esc", "or", "Backdrop"], desc: "Exit Fullscreen first, or close Lightbox" },
    ],
  },
  {
    id: "showcase",
    badge: "Table & Show",
    accent: "#f472b6",
    title: "Table Pile & Slideshow",
    items: [
      { keys: ["←", "/", "→", "or", "A", "/", "D"], desc: "Step Previous / Next card when hovered or active" },
      { keys: ["Space"], desc: "Pause / Resume automatic advancing" },
      { keys: ["Wheel ↑/↓"], desc: "Rotate Table Pile card tilt gently while hovering or dragging" },
      { keys: ["Hover Video (300ms)"], desc: "Fade in living-photo audio on Table Pile videos (leave silences)" },
      { keys: ["M"], desc: "Mute / Unmute Table Pile living-photo hover audio" },
      { keys: ["Grab & Fling"], desc: "Toss scattered photo prints; Radial Tape Pin locks position" },
      { keys: ["Maximize"], desc: "Enter distraction-free Fullscreen Showcase (Esc exits)" },
    ],
  },
  {
    id: "wall",
    badge: "Wall & Desktop",
    accent: "#fbbf24",
    title: "Wall Architect & Desktop App",
    items: [
      { keys: ["Ctrl", "+", "Wheel"], desc: "Zoom Columns / Lanes inside whichever Wall Zone you hover" },
      { keys: ["Click Zone"], desc: "Select individual Zone to tune when Edit Wall is open" },
      { keys: ["Drag Dividers"], desc: "Resize Zone split proportions live on the Wall" },
      { keys: ["Hover Edges"], desc: "Activate Blueprint Splits to Split, Swap, or Remove Zones" },
      { keys: ["F11"], desc: "Desktop Fullscreen (position, size & mode saved on exit)" },
    ],
  },
];

const MODE_CARDS = [
  {
    id: "classic",
    badge: "Classic",
    accent: "#a855f7",
    title: "Classic Grid",
    keywords: ["Folder Tree", "Fast Multi-Select", "Instant Scrubbing"],
    desc: "Clean structured tiles per folder with adjustable density, metadata badges, and instant drag-to-organize.",
  },
  {
    id: "conveyor",
    badge: "Conveyor",
    accent: "#22d3ee",
    title: "Conveyor Streams",
    keywords: ["Auto-Flow Lanes", "Vertical / Horizontal", "Stage FX"],
    desc: "Continuous flowing media belts with configurable direction, speed curves, lane sync, and focus pause.",
  },
  {
    id: "table",
    badge: "Table & Show",
    accent: "#f472b6",
    title: "Table Pile & Slideshow",
    keywords: ["Physics Scatter", "Cinema Stage", "Idle Screensaver"],
    desc: "Tactile scattered photo table you can fling and inspect, plus distraction-free timed slideshows.",
  },
  {
    id: "wall",
    badge: "Wall",
    accent: "#fbbf24",
    title: "Infinite Wall",
    keywords: ["Edge-to-Edge", "Zero Chrome", "Pure Inspiration"],
    desc: "Immersive borderless visual wall built for big monitors, mood-boarding, and effortless browsing.",
  },
  {
    id: "music",
    badge: "Music",
    accent: "#fb7185",
    title: "Music Vault & Studio Player",
    keywords: ["5-Band DSP", "VisualFX Live", "Track Studio & Queue"],
    desc: "Dedicated audio library with real-time waveforms, Big Player Studio DSP, audio-reactive VisualFX, playlists, and persistent mini-player.",
  },
  {
    id: "toolkit",
    badge: "Toolkit",
    accent: "#34d399",
    title: "Studio Shortcuts",
    keywords: ["Hold-to-Drag", "Purgatory Trash", "Metadata Peek"],
    desc: "Hold & drag items straight into folders, stage deletions safely in Purgatory, and inspect prompt & media metadata.",
  },
];

export default function WelcomeModal({
  isOpen,
  initialTab = "welcome",
  activeRootPath = "",
  roots = [],
  totalItems = 0,
  totalFolders = 0,
  welcomeDismissed = false,
  onToggleDismissed,
  updateInfo = null,
  checkingUpdates = false,
  applyingUpdate = false,
  updateActionResult = null,
  onCheckUpdates,
  onApplyUpdate,
  onRestartApp,
  onRootApplied,
  onClose,
  onStartTour,
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [pathInput, setPathInput] = useState(activeRootPath || "");
  const [browsing, setBrowsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null); // { type: 'ok' | 'err' | 'info', text: string }
  const [shortcutFilter, setShortcutFilter] = useState("all");
  const [shortcutQuery, setShortcutQuery] = useState("");
  const [selectedReleaseTab, setSelectedReleaseTab] = useState("auto");
  const [comfyBusy, setComfyBusy] = useState(false);
  const [comfyHubMsg, setComfyHubMsg] = useState(null);
  const comfySnap = useComfyBridgeState();
  const bodyRef = useRef(null);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeTab]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab || "welcome");
      setPathInput(activeRootPath || "");
      setStatusMsg(null);
      setShortcutQuery("");
      setSelectedReleaseTab("auto");
      setComfyHubMsg(null);
    }
  }, [isOpen, initialTab, activeRootPath, roots.length]);

  useEffect(() => {
    setSelectedReleaseTab("auto");
  }, [updateInfo?.latestTag]);

  const releaseHistory = useMemo(
    () => (Array.isArray(updateInfo?.releases) ? updateInfo.releases : []),
    [updateInfo?.releases]
  );
  const newerReleases = useMemo(
    () => releaseHistory.filter((r) => r.isNewer),
    [releaseHistory]
  );
  const activeReleaseView = useMemo(() => {
    const fallbackUrl = updateInfo?.releaseUrl || "https://github.com/HammelArt/HammelArt-Atelier/releases";
    if (releaseHistory.length === 0) {
      return {
        mode: "single",
        heading: updateInfo?.releaseName ? `Patch Notes · ${updateInfo.releaseName}` : "Release Patch Notes",
        publishedAt: updateInfo?.publishedAt || "",
        url: fallbackUrl,
        items: updateInfo?.patchNotes ? [{ tag: updateInfo?.latestTag || "latest", name: "", body: updateInfo.patchNotes, isNewer: false }] : [],
      };
    }

    const effectiveMode =
      selectedReleaseTab === "auto"
        ? newerReleases.length > 1
          ? "new"
          : releaseHistory[0]?.tag || "all"
        : selectedReleaseTab;

    if (effectiveMode === "new" && newerReleases.length > 0) {
      return {
        mode: "stack",
        activeTabKey: "new",
        heading: `What's New Since v${updateInfo?.currentVersion || "0.9.7-beta.10"} (${newerReleases.length} releases)`,
        publishedAt: newerReleases[0]?.publishedAt || "",
        url: newerReleases[0]?.url || fallbackUrl,
        items: newerReleases,
      };
    }

    if (effectiveMode === "all") {
      return {
        mode: "stack",
        activeTabKey: "all",
        heading: `Full Release History (${releaseHistory.length} releases)`,
        publishedAt: releaseHistory[0]?.publishedAt || "",
        url: fallbackUrl,
        items: releaseHistory,
      };
    }

    const picked = releaseHistory.find((r) => r.tag === effectiveMode) || releaseHistory[0];
    return {
      mode: "single",
      activeTabKey: picked?.tag || "",
      heading: picked?.name ? `Patch Notes · ${picked.name}` : `Patch Notes · ${picked?.tag || "Latest"}`,
      publishedAt: picked?.publishedAt || "",
      url: picked?.url || fallbackUrl,
      items: picked ? [picked] : [],
    };
  }, [releaseHistory, newerReleases, selectedReleaseTab, updateInfo]);

  const filteredShortcutGroups = useMemo(() => {
    const q = shortcutQuery.trim().toLowerCase();
    return SHORTCUT_GROUPS.filter((grp) => shortcutFilter === "all" || grp.id === shortcutFilter)
      .map((grp) => {
        if (!q) return grp;
        const matched = grp.items.filter(
          (item) =>
            item.desc.toLowerCase().includes(q) ||
            item.keys.some((k) => k.toLowerCase().includes(q)) ||
            grp.badge.toLowerCase().includes(q) ||
            grp.title.toLowerCase().includes(q)
        );
        return matched.length > 0 ? { ...grp, items: matched } : null;
      })
      .filter(Boolean);
  }, [shortcutFilter, shortcutQuery]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeIdx = TABS.findIndex((t) => t.id === activeTab);
  const isFirstTab = activeIdx <= 0;
  const isLastTab = activeIdx >= TABS.length - 1;

  const handleBrowse = async () => {
    setBrowsing(true);
    setStatusMsg({ type: "info", text: "Waiting for Windows folder picker…" });
    try {
      const res = await fetch("/api/roots/browse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initialDir: pathInput || activeRootPath || "" }),
      });
      const data = await res.json();
      if (data.ok && data.path) {
        setPathInput(data.path);
        setStatusMsg({ type: "info", text: "Folder selected — click Apply Root Folder to load your media." });
      } else if (data.cancelled) {
        setStatusMsg(null);
      } else {
        setStatusMsg({ type: "err", text: data.error || "Could not open folder picker — paste a path manually." });
      }
    } catch {
      setStatusMsg({ type: "err", text: "Failed to contact gallery backend." });
    } finally {
      setBrowsing(false);
    }
  };

  const handleApplyRoot = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const candidate = (pathInput || "").trim();
    if (!candidate) {
      setStatusMsg({ type: "err", text: "Please enter or browse to a valid folder path first." });
      return;
    }
    setApplying(true);
    setStatusMsg({ type: "info", text: "Scanning folder & updating library…" });
    try {
      const res = await fetch("/api/roots/set-first", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: candidate }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStatusMsg({ type: "err", text: data.error || "Failed to set root folder." });
        return;
      }
      setPathInput(data.activeRootPath || candidate);
      setStatusMsg({
        type: "ok",
        text: `Active root set to ${data.activeRootPath} · ${data.imageCount ?? 0} files across ${data.folderCount ?? 0} folders.`,
      });
      if (onRootApplied) {
        await onRootApplied(data);
      }
    } catch {
      setStatusMsg({ type: "err", text: "Could not apply root folder." });
    } finally {
      setApplying(false);
    }
  };

  const handlePrev = () => {
    if (activeIdx > 0) setActiveTab(TABS[activeIdx - 1].id);
  };

  const handleNext = () => {
    if (activeIdx < TABS.length - 1) setActiveTab(TABS[activeIdx + 1].id);
  };

  return (
    <div
      className="hm-welcome-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hm-welcome-heading"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hm-welcome-modal">
        <div className="hm-welcome-header">
          <div className="hm-welcome-brand-row">
            <div className="hm-welcome-crest" aria-hidden="true">
              <svg viewBox="0 0 1024 960" width="26" height="25" fill="currentColor">
                <path d={HAMMELART_CREST_PATH} />
              </svg>
            </div>
            <div>
              <div className="hm-welcome-eyebrow">HAMMELART ATELIER · DOCS, BRIDGES &amp; UPDATES</div>
              <h1 id="hm-welcome-heading" className="hm-welcome-title">
                The Atelier Handbook
              </h1>
            </div>
          </div>
          <button
            type="button"
            className="hm-welcome-close"
            onClick={onClose}
            title="Close welcome guide (Esc)"
            aria-label="Close welcome guide"
          >
            ✕
          </button>
        </div>

        <div className="hm-welcome-tabs" role="tablist" aria-label="Welcome guide sections">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            const needsRootWarn = tab.id === "root" && !activeRootPath;
            const hasUpdateDot = tab.id === "updates" && Boolean(updateInfo?.updateAvailable);
            const hasComfyDot = tab.id === "comfy" && comfySnap?.uiState === "connected";
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-tab-id={tab.id}
                className={`hm-welcome-tab ${active ? "is-active" : ""} ${needsRootWarn ? "is-warn" : ""} ${
                  hasUpdateDot ? "is-update" : ""
                }`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span className="hm-welcome-tab-num">{tab.num}</span>
                <span>{tab.label}</span>
                {hasUpdateDot ? (
                  <span className="hm-welcome-tab-dot is-update" title="Update available" />
                ) : hasComfyDot ? (
                  <span className="hm-welcome-tab-dot is-update" title="ComfyUI Connected" />
                ) : needsRootWarn ? (
                  <span className="hm-welcome-tab-dot" title="Folder setup needed" />
                ) : null}
              </button>
            );
          })}
        </div>

        <div ref={bodyRef} className="hm-welcome-body">
          {activeTab === "welcome" && (
            <div className="hm-welcome-pane" data-pane="welcome">
              <div className="hm-welcome-hero-card">
                <h2
                  style={{
                    margin: "0 0 8px",
                    fontSize: 16,
                    fontWeight: 700,
                    color: "var(--hm-accent-bright, #c084fc)",
                    letterSpacing: "-0.01em",
                  }}
                >
                  Welcome to HammelArt Atelier
                </h2>
                <p className="hm-welcome-lead">
                  This little pile of code is a lot more than a simple image browser. My intention was to build
                  something fast and focused that genuinely supports visual creative work — cutting out repetitive
                  sorting tasks and endless window-switching while still feeling sharp and fun to look at.
                </p>
                <p className="hm-welcome-copy">
                  Over time it grew into a compact studio toolkit that keeps your visuals, folders, embedded prompts,
                  and quick actions together in one place. This guide gives you a crisp overview of the essentials so
                  your first steps feel effortless — and from there, the real magic is sculpting a gallery layout that
                  matches exactly how you sort, compare, and curate your media.
                </p>
              </div>

              <div className="hm-welcome-quick-steps">
                <div className="hm-welcome-step-pill" onClick={() => setActiveTab("root")} role="button" tabIndex={0}>
                  <span className="hm-step-badge">Step 1</span>
                  <div>
                    <strong>Pick your First Root Folder</strong>
                    <span>Point HammelArt Atelier to your main renders or media folder.</span>
                  </div>
                </div>
                <div className="hm-welcome-step-pill" onClick={() => setActiveTab("modes")} role="button" tabIndex={0}>
                  <span className="hm-step-badge">Step 2</span>
                  <div>
                    <strong>Explore the Display Modes</strong>
                    <span>Switch live between Classic, Conveyor, Table Pile, Slideshow, Wall, and Music.</span>
                  </div>
                </div>
                <div className="hm-welcome-step-pill" onClick={onStartTour} role="button" tabIndex={0}>
                  <span className="hm-step-badge">Step 3</span>
                  <div>
                    <strong>Take the Un-Blur UI Spotlight Tour</strong>
                    <span>We spotlight each real button right on your live screen with arrows.</span>
                  </div>
                </div>
                <div className="hm-welcome-step-pill" onClick={() => setActiveTab("shortcuts")} role="button" tabIndex={0}>
                  <span className="hm-step-badge">Step 4</span>
                  <div>
                    <strong>Keyboard &amp; Mouse Cheat Sheet</strong>
                    <span>Browse every shortcut &amp; gesture sorted cleanly by mode.</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "root" && (
            <div className="hm-welcome-pane" data-pane="root">
              <div className="hm-welcome-root-status">
                <div>
                  <div className="hm-root-label">CURRENT PRIMARY ROOT</div>
                  <div className="hm-root-path">
                    {activeRootPath ? activeRootPath : "No folder configured yet — choose one below"}
                  </div>
                </div>
                <div className="hm-root-counts">
                  <span>{totalItems} files</span>
                  <span>·</span>
                  <span>{totalFolders} folders</span>
                </div>
              </div>

              <form className="hm-welcome-root-form" onSubmit={handleApplyRoot}>
                <label htmlFor="hm-first-root-input" className="hm-root-input-label">
                  First Root Directory
                </label>
                <div className="hm-root-input-row">
                  <input
                    id="hm-first-root-input"
                    type="text"
                    className="hm-root-input"
                    value={pathInput}
                    onChange={(e) => setPathInput(e.target.value)}
                    placeholder="e.g. E:\Photography or D:\Renders"
                  />
                  <button
                    type="button"
                    className="hm-root-browse-btn"
                    onClick={handleBrowse}
                    disabled={browsing || applying}
                  >
                    {browsing ? "Picking…" : "Browse Folder…"}
                  </button>
                  <button
                    type="submit"
                    className="hm-root-apply-btn"
                    disabled={applying || !pathInput.trim()}
                  >
                    {applying ? "Scanning…" : "Apply Folder"}
                  </button>
                </div>
              </form>

              {statusMsg && (
                <div className={`hm-welcome-status is-${statusMsg.type}`}>{statusMsg.text}</div>
              )}

              <div className="hm-welcome-callout">
                <div className="hm-callout-icon" aria-hidden="true">✦</div>
                <div>
                  <strong>Want multiple drives or folders too?</strong>
                  <p>
                    This first folder gets you rolling right away. You can mount additional root folders across
                    any SSD anytime via <strong>Mount Root Folder…</strong> at the bottom of the{" "}
                    <strong>Folders</strong> sidebar or inside <strong>Customize → Mounted Root Libraries</strong>.
                  </p>
                </div>
              </div>

              <div className="hm-root-tips-grid">
                <div className="hm-root-tip-card">
                  <strong>Non-Destructive Library Indexing</strong>
                  <p>
                    Atelier indexes folders directly in-place — browsing, tagging, and themes never duplicate or
                    alter your source files unless you explicitly move or purge them.
                  </p>
                </div>
                <div className="hm-root-tip-card">
                  <strong>Images, Video &amp; AI Prompt Telemetry</strong>
                  <p>
                    Native playback &amp; fast thumbnails for PNG, JPG, WebP, AVIF, GIF, MP4, and WebM — with
                    automatic ComfyUI &amp; A1111 prompt inspection.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === "modes" && (
            <div className="hm-welcome-pane" data-pane="modes">
              <div className="hm-welcome-modes-grid">
                {MODE_CARDS.map((card) => (
                  <div key={card.id} className="hm-mode-card" style={{ "--mode-accent": card.accent }}>
                    <div className="hm-mode-card-head">
                      <span className="hm-welcome-mode-pill">{card.badge}</span>
                      <h3>{card.title}</h3>
                    </div>
                    <div className="hm-mode-keywords">
                      {card.keywords.map((kw) => (
                        <span key={kw} className="hm-mode-kw">
                          {kw}
                        </span>
                      ))}
                    </div>
                    <p>{card.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === "shortcuts" && (
            <div className="hm-welcome-pane" data-pane="shortcuts">
              <div className="hm-sc-toolbar">
                <div className="hm-sc-pills" role="group" aria-label="Filter shortcuts by mode">
                  <button
                    type="button"
                    className={`hm-sc-pill ${shortcutFilter === "all" ? "is-active" : ""}`}
                    onClick={() => setShortcutFilter("all")}
                  >
                    All Modes
                  </button>
                  {SHORTCUT_GROUPS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className={`hm-sc-pill ${shortcutFilter === g.id ? "is-active" : ""}`}
                      onClick={() => setShortcutFilter(g.id)}
                    >
                      {g.badge}
                    </button>
                  ))}
                </div>

                <div className="hm-sc-search">
                  <Search size={12} style={{ opacity: 0.7, flexShrink: 0 }} />
                  <input
                    type="text"
                    value={shortcutQuery}
                    onChange={(e) => setShortcutQuery(e.target.value)}
                    placeholder="Filter shortcuts…"
                    aria-label="Filter keyboard and mouse shortcuts"
                  />
                  {shortcutQuery && (
                    <button
                      type="button"
                      className="hm-sc-search-clr"
                      onClick={() => setShortcutQuery("")}
                      title="Clear search"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              <div className="hm-sc-grid">
                {filteredShortcutGroups.length === 0 ? (
                  <div className="hm-sc-empty">
                    No shortcuts matched “{shortcutQuery.trim()}”. Try “wheel”, “zoom”, “drag”, or “video”.
                  </div>
                ) : (
                  filteredShortcutGroups.map((grp) => (
                    <section
                      key={grp.id}
                      className="hm-sc-card"
                      style={{ "--sc-accent": grp.accent }}
                    >
                      <div className="hm-sc-card-head">
                        <div className="hm-sc-card-title">
                          <span className="hm-welcome-mode-pill" style={{ "--mode-accent": grp.accent }}>
                            {grp.badge}
                          </span>
                          <h3>{grp.title}</h3>
                        </div>
                        <span className="hm-sc-count">{grp.items.length}</span>
                      </div>

                      <div className="hm-sc-list">
                        {grp.items.map((item, idx) => (
                          <div key={`${grp.id}-${idx}`} className="hm-sc-row">
                            <div className="hm-sc-keys">
                              {item.keys.map((token, kIdx) =>
                                token === "+" || token === "/" || token === "or" ? (
                                  <span key={kIdx} className="hm-sc-sep">
                                    {token}
                                  </span>
                                ) : (
                                  <kbd key={kIdx} className="hm-sc-kbd">
                                    {token}
                                  </kbd>
                                )
                              )}
                            </div>
                            <span className="hm-sc-desc">{item.desc}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === "comfy" && (() => {
            const cCfg = comfySnap?.cfg || { enabled: false, url: "auto", focusOnOpen: true };
            const cSt = comfySnap?.status || {};
            const uiState = comfySnap?.uiState || "off";
            const activeRoot = cSt.rootPath || cCfg.rootPath || "";
            const activeCn = cSt.customNodesPath || cCfg.customNodesPath || "";
            const canTorpedoInstall = Boolean(activeCn || activeRoot);

            const handleBrowseComfy = async () => {
              setComfyBusy(true);
              setComfyHubMsg({ type: "info", text: "Waiting for Windows folder picker…" });
              try {
                const res = await browseComfyFolderRequest(activeRoot || "");
                if (res?.ok && !res.cancelled && res.rootPath) {
                  saveComfyCfg({
                    rootPath: res.rootPath,
                    customNodesPath: res.customNodesPath || "",
                    workflowsPath: res.workflowsPath || "",
                  });
                  requestComfyRefresh();
                  setComfyHubMsg({
                    type: "ok",
                    text: res.customNodesPath
                      ? `Locked ComfyUI folder: ${res.rootPath}`
                      : `Selected ${res.rootPath} (no custom_nodes subfolder found there yet).`,
                  });
                } else if (res?.cancelled) {
                  setComfyHubMsg(null);
                } else {
                  setComfyHubMsg({ type: "err", text: res?.error || "Could not open folder picker." });
                }
              } finally {
                setComfyBusy(false);
              }
            };

            const handleInstallBridge = async () => {
              setComfyBusy(true);
              setComfyHubMsg(null);
              try {
                const res = await installComfyBridgeRequest({
                  customNodesPath: activeCn,
                  rootPath: activeRoot,
                });
                if (res?.ok) {
                  saveComfyCfg({
                    enabled: true,
                    customNodesPath: res.customNodesPath || activeCn,
                  });
                  requestComfyRefresh();
                  window.dispatchEvent(
                    new CustomEvent("hm:comfy-toast", {
                      detail: {
                        tone: "ok",
                        text: "✓ Bridge Installed — Restart ComfyUI once!",
                        durationMs: 4200,
                      },
                    })
                  );
                  setComfyHubMsg({
                    type: "ok",
                    text: `✓ Done! Installed ComfyUI-Atelier-Bridge (v${res.bridge_version || "0.9.6.1"}) into ${res.customNodesPath}. Step 2: Restart ComfyUI once (no Atelier restart needed)!`,
                  });
                } else {
                  setComfyHubMsg({ type: "err", text: res?.error || "Install failed." });
                }
              } finally {
                setComfyBusy(false);
              }
            };

            const handleUninstallBridge = async () => {
              setComfyBusy(true);
              setComfyHubMsg(null);
              try {
                const res = await uninstallComfyBridgeRequest({
                  customNodesPath: activeCn,
                  rootPath: activeRoot,
                });
                if (res?.ok) {
                  requestComfyRefresh();
                  setComfyHubMsg({
                    type: "info",
                    text: res.removed
                      ? "Removed ComfyUI-Atelier-Bridge from custom_nodes."
                      : "Bridge folder was not present.",
                  });
                } else {
                  setComfyHubMsg({ type: "err", text: res?.error || "Could not remove bridge." });
                }
              } finally {
                setComfyBusy(false);
              }
            };

            return (
              <div className="hm-welcome-pane" data-pane="comfy">
                <div className="hm-comfy-hub-hero">
                  <div className="hm-update-head-info">
                    <div className="hm-root-label">COMFYUI BRIDGE &amp; WORKFLOW LINK</div>
                    <div className="hm-update-title-row">
                      <span className="hm-update-ver-pill">
                        <span
                          className={`hm-comfy-dot is-${uiState}`}
                          style={{ display: "inline-block", marginRight: 6 }}
                          aria-hidden="true"
                        />
                        {uiState === "connected"
                          ? `Connected (${cSt.url || "local"} · ${cSt.clients || 0} tab${
                              (cSt.clients || 0) === 1 ? "" : "s"
                            })`
                          : uiState === "sleeping"
                          ? "Sleeping (ComfyUI Closed)"
                          : uiState === "detected"
                          ? `Bridge Detected (${cSt.url || "local"})`
                          : uiState === "needs_bridge"
                          ? cSt.restart_needed
                            ? "Bridge Installed — Restart ComfyUI Once"
                            : `ComfyUI Running (${cSt.url}) — Bridge Missing`
                          : "ComfyUI Link Off"}
                      </span>
                      {cSt.bridge_version && (
                        <span className="hm-update-mode-pill">Bridge v{cSt.bridge_version}</span>
                      )}
                      {cSt.update_available && (
                        <span className="hm-update-state-pill is-available">
                          Bridge Update Ready · v{cSt.bundled_version}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="hm-welcome-copy" style={{ margin: 0 }}>
                    Zero-node magic: <strong>ComfyUI-Atelier-Bridge</strong> runs silently across
                    every ComfyUI tab (Browser, Portable, Desktop Electron, EzI/Tauri) — you never
                    need to drop a tracker node onto workflows.
                  </p>

                  <div className="hm-comfy-hub-actions">
                    <button
                      type="button"
                      className="hm-root-browse-btn"
                      onClick={() => requestComfyRefresh()}
                      disabled={comfyBusy}
                    >
                      <RefreshCw size={13} />
                      <span>Re-scan Ports</span>
                    </button>

                    <button
                      type="button"
                      className={`hm-root-apply-btn ${!cCfg.enabled ? "is-ready" : ""}`}
                      onClick={() => {
                        saveComfyCfg({ enabled: !cCfg.enabled });
                        requestComfyRefresh();
                      }}
                    >
                      <Power size={13} />
                      <span>
                        {cCfg.enabled ? "Disconnect ComfyUI Link" : "Connect ComfyUI Link"}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="hm-comfy-hub-card">
                  <div className="hm-root-label">1-CLICK TORPEDO BRIDGE INSTALLER</div>
                  <div className="hm-comfy-hub-path-row">
                    <span>ComfyUI Folder:</span>
                    <code title={activeRoot || "Not detected yet"}>
                      {activeRoot || "Not detected yet — start ComfyUI once or browse below"}
                    </code>
                  </div>

                  <div className="hm-comfy-hub-actions">
                    <button
                      type="button"
                      className="hm-root-browse-btn"
                      onClick={handleBrowseComfy}
                      disabled={comfyBusy}
                    >
                      <FolderSearch size={13} />
                      <span>Browse ComfyUI Folder…</span>
                    </button>

                    <button
                      type="button"
                      className="hm-root-apply-btn is-ready"
                      onClick={handleInstallBridge}
                      disabled={comfyBusy || !canTorpedoInstall}
                      title={
                        canTorpedoInstall
                          ? `Install ComfyUI-Atelier-Bridge into ${activeCn || activeRoot}`
                          : "Start ComfyUI or pick your ComfyUI folder first"
                      }
                    >
                      <Workflow size={13} />
                      <span>
                        {cSt.update_available
                          ? `Update Bridge → v${cSt.bundled_version}`
                          : cSt.installed_on_disk
                          ? "Reinstall Bridge"
                          : "Install Atelier Bridge (1 Click)"}
                      </span>
                    </button>

                    {cSt.installed_on_disk && (
                      <button
                        type="button"
                        className="hm-root-browse-btn"
                        onClick={handleUninstallBridge}
                        disabled={comfyBusy}
                        title="Remove ComfyUI-Atelier-Bridge from custom_nodes"
                      >
                        <Trash2 size={13} />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>

                  {comfyHubMsg?.text && (
                    <div
                      className={`hm-welcome-status ${
                        comfyHubMsg.type === "ok"
                          ? "is-ok"
                          : comfyHubMsg.type === "err"
                          ? "is-err"
                          : "is-info"
                      }`}
                    >
                      {comfyHubMsg.text}
                    </div>
                  )}
                </div>

                {activeRoot && (
                  <div className="hm-comfy-hub-card">
                    <div className="hm-root-label">QUICK-OPEN COMFYUI FOLDERS (WINDOWS EXPLORER)</div>
                    <div className="hm-comfy-folder-grid-wide">
                      {[
                        { id: "workflows", label: "Workflows" },
                        { id: "output", label: "Output" },
                        { id: "input", label: "Input" },
                        { id: "custom_nodes", label: "Custom Nodes" },
                        { id: "models", label: "Models" },
                      ].map((f) => {
                        const fInfo = cSt.folders?.[f.id];
                        const canOpen = fInfo ? fInfo.openable : true;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            className="hm-comfy-folder-chip"
                            disabled={!canOpen}
                            onClick={async () => {
                              const r = await openComfyFolderRequest(f.id, {
                                ...cCfg,
                                rootPath: activeRoot,
                                customNodesPath: activeCn,
                              });
                              if (!r?.ok) {
                                setComfyHubMsg({ type: "err", text: r?.error || `Could not open ${f.label}` });
                              }
                            }}
                            title={fInfo?.path || `Open ComfyUI ${f.label} folder`}
                          >
                            <FolderOpen size={11} />
                            <span>{f.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="hm-welcome-quick-steps hm-comfy-guide-grid">
                  <div className="hm-welcome-step-pill is-static">
                    <span className="hm-step-badge">1-Click Open</span>
                    <div>
                      <strong>New Workflow Tab + Window Focus</strong>
                      <span>
                        Right-click → <code>Open ▸ ComfyUI</code> or click{" "}
                        <code>Open in ComfyUI</code> in Lightbox. Opens in a fresh tab without
                        overwriting your current workflow.
                      </span>
                    </div>
                  </div>
                  <div className="hm-welcome-step-pill is-static">
                    <span className="hm-step-badge">Auto-Wake</span>
                    <div>
                      <strong>Smart Sleeping Mode</strong>
                      <span>
                        When linked and ComfyUI is closed, Comfy actions dim quietly into Sleeping
                        mode and wake automatically the moment ComfyUI boots.
                      </span>
                    </div>
                  </div>
                  <div className="hm-welcome-step-pill is-static">
                    <span className="hm-step-badge">Clean JSON</span>
                    <div>
                      <strong>Save Workflow (.json)</strong>
                      <span>
                        Opens Windows Save As pre-pointed right at{" "}
                        <code>user/default/workflows</code> (and sanitizes non-standard node JSON).
                      </span>
                    </div>
                  </div>
                  <div className="hm-welcome-step-pill is-static is-accent-card">
                    <span className="hm-step-badge">Phase 2 · Next</span>
                    <div>
                      <strong>Hammelart Studio Nodes</strong>
                      <span>
                        Sniper-precision <code>Send Prompt (+ Autostart)</code> &amp;{" "}
                        <code>Send Reference Image</code> targeting exact named nodes reliably.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {activeTab === "search" && (
            <div className="hm-welcome-pane" data-pane="search">
              <div className="hm-sc-grid hm-search-guide-grid">
                <section className="hm-sc-card" style={{ "--sc-accent": "#a855f7" }}>
                  <div className="hm-sc-card-head">
                    <div className="hm-sc-card-title">
                      <span className="hm-welcome-mode-pill" style={{ "--mode-accent": "#a855f7" }}>
                        Query Syntax
                      </span>
                      <h3>Multi-Keyword Search Engine</h3>
                    </div>
                    <span className="hm-sc-count">4 rules</span>
                  </div>
                  <div className="hm-sc-list">
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">woman blonde Flux</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Space or comma (<code>woman, blonde, Flux</code>) requires ALL words anywhere
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">&quot;dark orchestral&quot;</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Double quotes match exact contiguous words &amp; spaces
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">-cartoon</kbd>
                        <kbd className="hm-sc-kbd">-&quot;low quality&quot;</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Prefix with minus to exclude unwanted words or phrases
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">woman/skirt</kbd>
                        <kbd className="hm-sc-kbd">flux | sdxl</kbd>
                        <kbd className="hm-sc-kbd">OR</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Slash, pipe, or uppercase <code>OR</code> matches either term (ratios like <code>16/9</code> &amp; quotes stay literal)
                      </span>
                    </div>
                  </div>
                </section>

                <section className="hm-sc-card" style={{ "--sc-accent": "#22d3ee" }}>
                  <div className="hm-sc-card-head">
                    <div className="hm-sc-card-title">
                      <span className="hm-welcome-mode-pill" style={{ "--mode-accent": "#22d3ee" }}>
                        Indexed Fields
                      </span>
                      <h3>What Search Looks Inside</h3>
                    </div>
                    <span className="hm-sc-count">2 worlds</span>
                  </div>
                  <div className="hm-sc-list">
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">Visual Media</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Filename, subfolder, full prompt, model, LoRAs, sampler, scheduler, VAE, seed &amp; your Notes
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">Music Tracks</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Filename, subfolder, title, artist, album, genre, style prompt, lyrics, format &amp; your Notes
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">Purgatory</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Full multi-keyword filtering works live inside both Visual and Music Purgatory tabs
                      </span>
                    </div>
                  </div>
                </section>

                <section className="hm-sc-card" style={{ "--sc-accent": "#38bdf8" }}>
                  <div className="hm-sc-card-head">
                    <div className="hm-sc-card-title">
                      <span className="hm-welcome-mode-pill" style={{ "--mode-accent": "#38bdf8" }}>
                        Topbar Bubble
                      </span>
                      <h3>The 5 Filter Buttons</h3>
                    </div>
                    <span className="hm-sc-count">Static</span>
                  </div>
                  <div className="hm-sc-list">
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">★</kbd>
                        <kbd className="hm-sc-kbd"><Globe size={11} /></kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Filter to Favorites Only (★) or expand search across ALL mounted folders (<Globe size={10} />)
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd"><SlidersHorizontal size={11} /></kbd>
                        <kbd className="hm-sc-kbd"><Bookmark size={11} /></kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Detailed Filters modal (MP, aspect, date, model, workflow) &amp; pull-down Saved Presets Drawer
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd"><RotateCcw size={11} /></kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Reset All — glows whenever any filter is active and clears everything cleanly back to idle
                      </span>
                    </div>
                  </div>
                </section>

                <section className="hm-sc-card" style={{ "--sc-accent": "#f472b6" }}>
                  <div className="hm-sc-card-head">
                    <div className="hm-sc-card-title">
                      <span className="hm-welcome-mode-pill" style={{ "--mode-accent": "#f472b6" }}>
                        Filter Drawer
                      </span>
                      <h3>Pull-Tab Ribbon &amp; Presets</h3>
                    </div>
                    <span className="hm-sc-count">Live</span>
                  </div>
                  <div className="hm-sc-list">
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">▼ / ▲ Ribbon</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Click the subtle ribbon under the Search bubble (or Bookmark) to pin open the Filter Drawer
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">Single Pill ×</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Remove individual criteria without resetting the rest; presets fall back to None cleanly
                      </span>
                    </div>
                    <div className="hm-sc-row">
                      <div className="hm-sc-keys">
                        <kbd className="hm-sc-kbd">Clear Text ×</kbd>
                      </div>
                      <span className="hm-sc-desc">
                        Tiny × inside the input clears only typed text while leaving toggle &amp; preset filters intact
                      </span>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {activeTab === "suno" && (
            <div className="hm-welcome-pane" data-pane="suno">
              <div className="hm-comfy-hub-hero">
                <div className="hm-update-head-info">
                  <div className="hm-root-label">SUNO COMPLETE &amp; WORD-SYNC (.LRC) GUIDE</div>
                  <div className="hm-update-title-row">
                    <span className="hm-update-ver-pill">
                      <Sparkles size={12} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                      Suno Complete · No Login
                    </span>
                    <span className="hm-update-mode-pill">
                      <Mic2 size={12} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                      Word-Sync Fetch · Valid Link + Connect Suno
                    </span>
                    <span className="hm-update-ver-pill">
                      <Link2 size={12} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                      Manual .lrc · Offline Always
                    </span>
                  </div>
                </div>

                <p className="hm-welcome-copy" style={{ margin: 0 }}>
                  Track Studio separates <strong>public metadata fetching</strong> from{" "}
                  <strong>word-timed karaoke lyrics</strong>. Understanding when a Suno song link and sign-in
                  are needed ensures every feature works smoothly on the first click.
                </p>
              </div>

              <div className="hm-welcome-quick-steps hm-comfy-guide-grid">
                <div className="hm-welcome-step-pill is-static">
                  <span className="hm-step-badge">1 · Song Links</span>
                  <div>
                    <strong>Official vs. Unofficial Downloads</strong>
                    <span>
                      Official downloads from <code>suno.com</code> embed the track&apos;s URL right inside the
                      audio tags, so Atelier picks it up automatically. Non-official or older downloads don&apos;t
                      contain that link — paste a valid <code>suno.com/song/…</code> URL manually into{" "}
                      <strong>Source URL</strong> or <strong>Suno Complete</strong> (copy it from your library,
                      find a public track on Suno, or ask the creator if it&apos;s private).
                    </span>
                  </div>
                </div>

                <div className="hm-welcome-step-pill is-static">
                  <span className="hm-step-badge">2 · Suno Complete</span>
                  <div>
                    <strong>Covers, Style &amp; Lyrics (No Login Needed)</strong>
                    <span>
                      Works out of the box without signing in whenever a valid <code>suno.com</code> link or
                      Song UUID is present. Pick <code>Overwrite All</code>, <code>Fill Missing</code>, or{" "}
                      <code>Lyrics &amp; Style</code>, click <strong>Fetch &amp; Apply</strong>, then{" "}
                      <strong>Save Track</strong>.
                    </span>
                  </div>
                </div>

                <div className="hm-welcome-step-pill is-static">
                  <span className="hm-step-badge">3 · Fetch Word-Sync</span>
                  <div>
                    <strong>Why Link + Connect Suno Are Required</strong>
                    <span>
                      Enable <strong>Advanced</strong> in Track Studio to reveal{" "}
                      <code>Suno Word-Sync (.lrc)</code>. Fetching exact word-by-word{" "}
                      <code>&lt;mm:ss.xx&gt;</code> timings needs <strong>both</strong> a valid Suno link in{" "}
                      <strong>Source URL</strong> (so Atelier knows which song on Suno to query) and{" "}
                      <strong>Connect Suno</strong> sign-in. Without a valid link, <em>Fetch Word-Sync</em>{" "}
                      stays disabled so you never click blindly.
                    </span>
                  </div>
                </div>

                <div className="hm-welcome-step-pill is-static is-accent-card">
                  <span className="hm-step-badge">4 · Manual .lrc (Offline)</span>
                  <div>
                    <strong>Import Button OR Folder Drop — Both Work</strong>
                    <span>
                      <strong>In-App Import:</strong> Click <code>Import .lrc</code> and pick <em>any</em>{" "}
                      <code>.lrc</code>, <code>.txt</code>, or Suno alignment <code>.json</code> from anywhere
                      — Atelier formats it to Enhanced LRC, <strong>auto-renames</strong> it to match your
                      song, and saves it right next to the audio file.{" "}
                      <strong>Direct Folder Copy:</strong> Prefer Explorer? Just drop{" "}
                      <code>&lt;exact-song-filename&gt;.lrc</code> next to the track in the same folder.
                    </span>
                  </div>
                </div>
              </div>

              <div className="hm-welcome-callout">
                <div className="hm-callout-icon" aria-hidden="true">
                  <ShieldCheck size={16} />
                </div>
                <div>
                  <strong>* Safe &amp; Honest Privacy Note on Connect Suno</strong>
                  <p>
                    Clicking <strong>Connect Suno</strong> opens the official <code>https://suno.com</code>{" "}
                    sign-in page inside an isolated local Edge WebView2 profile (
                    <code>suno_webview_profile</code>) and keeps the session strictly on your PC (
                    <code>suno_session.json</code>). Atelier never sees or stores passwords, nothing is sent
                    to any third-party server, and signing in is 100% optional — <strong>Suno Complete</strong>{" "}
                    and manual <strong>.lrc</strong> files work without it.
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === "updates" && (
            <div className="hm-welcome-pane" data-pane="updates">
              <div className="hm-update-status-card">
                <div className="hm-update-head-info">
                  <div className="hm-root-label">HAMMELART ATELIER RELEASE TRACKER</div>
                  <div className="hm-update-title-row">
                    <span className="hm-update-ver-pill">
                      Installed: v{updateInfo?.currentVersion || "0.9.7-beta.10"}
                    </span>
                    <span className="hm-update-mode-pill">
                      {updateInfo?.installMode === "git" ? "Git Sync Install" : "Portable ZIP Install"}
                    </span>
                    {updateInfo?.updateAvailable ? (
                      <span className="hm-update-state-pill is-available">
                        Update Available · v{updateInfo.latestVersion}
                      </span>
                    ) : updateInfo?.unreachable ? (
                      <span className="hm-update-state-pill is-muted">Offline / Private Repo</span>
                    ) : (
                      <span className="hm-update-state-pill is-current">Up to Date ✓</span>
                    )}
                  </div>
                </div>
                <a
                  className="hm-update-gh-link"
                  href={activeReleaseView.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open release page on GitHub"
                >
                  <span>Open on GitHub</span>
                  <ExternalLink size={13} />
                </a>
              </div>

              <div className="hm-update-notes-wrap">
                <div className="hm-update-notes-head">
                  <span>{activeReleaseView.heading}</span>
                  {activeReleaseView.publishedAt && (
                    <span className="hm-update-pub-date">
                      {new Date(activeReleaseView.publishedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
                {releaseHistory.length > 1 && (
                  <div className="hm-update-ver-tabs" role="tablist" aria-label="Select release patch notes">
                    {newerReleases.length > 1 && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeReleaseView.activeTabKey === "new"}
                        className={`hm-update-ver-tab is-new ${
                          activeReleaseView.activeTabKey === "new" ? "active" : ""
                        }`}
                        onClick={() => setSelectedReleaseTab("new")}
                      >
                        All New ({newerReleases.length})
                      </button>
                    )}
                    {releaseHistory.slice(0, 6).map((rel) => {
                      const isAct = activeReleaseView.activeTabKey === rel.tag;
                      return (
                        <button
                          key={rel.tag}
                          type="button"
                          role="tab"
                          aria-selected={isAct}
                          className={`hm-update-ver-tab ${isAct ? "active" : ""} ${
                            rel.isNewer ? "is-newer" : ""
                          }`}
                          onClick={() => setSelectedReleaseTab(rel.tag)}
                        >
                          {rel.tag}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeReleaseView.activeTabKey === "all"}
                      className={`hm-update-ver-tab ${
                        activeReleaseView.activeTabKey === "all" ? "active" : ""
                      }`}
                      onClick={() => setSelectedReleaseTab("all")}
                    >
                      All History
                    </button>
                  </div>
                )}
                <div className="hm-update-notes-box">
                  {activeReleaseView.items.length > 0 ? (
                    activeReleaseView.items.map((rel, idx) => (
                      <div
                        key={rel.tag || idx}
                        className={`hm-update-rel-block ${
                          activeReleaseView.mode === "stack" && idx > 0 ? "has-divider" : ""
                        }`}
                      >
                        {activeReleaseView.mode === "stack" && (
                          <div className="hm-update-rel-banner">
                            <span className="hm-update-rel-tag">{rel.tag}</span>
                            {rel.publishedAt && (
                              <span className="hm-update-rel-date">
                                {new Date(rel.publishedAt).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                        )}
                        {rel.body ? (
                          renderPatchNotesMarkdown(rel.body)
                        ) : (
                          <p className="hm-md-p is-empty">No detailed notes written for {rel.tag}.</p>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="hm-md-p is-empty">
                      No release notes loaded yet. Click “Check for Updates” or view releases on GitHub.
                    </p>
                  )}
                </div>
              </div>

              {updateActionResult?.message ? (
                <div className={`hm-welcome-status ${updateActionResult.ok ? "is-ok" : "is-err"}`}>
                  {updateActionResult.message}
                </div>
              ) : updateInfo?.statusNote ? (
                <div className="hm-welcome-status is-info">{updateInfo.statusNote}</div>
              ) : null}

              <div className="hm-update-actions-row">
                <button
                  type="button"
                  className="hm-root-browse-btn hm-update-btn"
                  onClick={onCheckUpdates}
                  disabled={checkingUpdates || applyingUpdate}
                >
                  <RefreshCw size={14} className={checkingUpdates ? "hm-spin" : ""} />
                  <span>{checkingUpdates ? "Checking…" : "Check for Updates"}</span>
                </button>

                {updateActionResult?.restartRequired && updateActionResult?.ok ? (
                  <button
                    type="button"
                    className="hm-root-apply-btn hm-update-btn is-restart"
                    onClick={onRestartApp}
                    disabled={updateActionResult?.restarting}
                  >
                    <RotateCw size={14} className={updateActionResult?.restarting ? "hm-spin" : ""} />
                    <span>{updateActionResult?.restarting ? "Restarting…" : "Restart Atelier"}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`hm-root-apply-btn hm-update-btn ${
                      updateInfo?.updateAvailable ? "is-ready" : ""
                    }`}
                    onClick={onApplyUpdate}
                    disabled={applyingUpdate || checkingUpdates}
                    title={
                      updateInfo?.installMode === "git"
                        ? "Runs safe git pull --ff-only while preserving your userdata/ folder"
                        : "Downloads & extracts latest GitHub ZIP while preserving userdata/ & python_runtime/"
                    }
                  >
                    <Download size={14} />
                    <span>{applyingUpdate ? "Updating…" : "Run Update"}</span>
                  </button>
                )}
              </div>

              <div className="hm-welcome-callout">
                <div className="hm-callout-icon" aria-hidden="true">✦</div>
                <div>
                  <strong>Safe, non-destructive updates</strong>
                  <p>
                    Your <code>userdata/</code> folder (mounted roots, themes, taped trophies &amp; notes)
                    stays untouched — works cleanly for both Git clones and Portable ZIP installs.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="hm-welcome-footer">
          <label className="hm-welcome-checkbox">
            <input
              type="checkbox"
              checked={welcomeDismissed}
              onChange={(e) => onToggleDismissed && onToggleDismissed(e.target.checked)}
            />
            <span>Don’t show this guide on future launches</span>
          </label>

          <div className="hm-welcome-actions">
            {!isFirstTab && (
              <button type="button" className="hm-welcome-btn-ghost" onClick={handlePrev}>
                ← Back
              </button>
            )}
            {!isLastTab ? (
              <button type="button" className="hm-welcome-btn-secondary" onClick={handleNext}>
                Next →
              </button>
            ) : null}
            <button
              type="button"
              className="hm-welcome-btn-tour"
              onClick={onStartTour}
              title="Blur the screen except key UI elements with an interactive pointer tour"
            >
              Start Un-Blur Tour →
            </button>
            <button type="button" className="hm-welcome-btn-primary" onClick={onClose}>
              Enter Atelier
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
