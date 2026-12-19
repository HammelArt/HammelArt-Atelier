import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  ChevronRight,
  ChevronDown,
  Search,
  Sparkles,
  Flame,
  Pin,
  PinOff,
  RefreshCw,
  X,
  SlidersHorizontal,
  HardDrive,
  Plus,
  Pencil,
  Trash2,
  ExternalLink,
  Check,
  AlertTriangle,
  Eye,
  EyeOff,
  Ban,
  ShieldOff,
  Image as ImageIcon,
  Music2,
  Copy,
} from "lucide-react";
import {
  buildMultiRootTrees,
  formatCompactFolderSize,
  normalizeRootKind,
  parseScopedFolderPath,
  rootSupportsWorld,
  toScopedPath,
} from "../utils/folderTree";
import {
  isItemMutedInView,
  resolveEffectiveRule,
  summarizeFolderRules,
} from "../utils/folderRules";
import { itemKey } from "../utils/lightboxFlight";
import { FavMark, useCuration } from "../utils/curation";

function MetricToggleChip({
  metricMode,
  count,
  sizeMb,
  mutedCount = 0,
  mutedSizeMb = 0,
  onToggle,
}) {
  const hasMuted = mutedCount > 0;
  const countTooltip = hasMuted
    ? `${count} active • ${mutedCount} muted (${formatCompactFolderSize(sizeMb)} active • ${formatCompactFolderSize(mutedSizeMb)} muted) — click to toggle`
    : `${count} renders (${formatCompactFolderSize(sizeMb)}) — click to show disk size`;
  const sizeTooltip = hasMuted
    ? `${formatCompactFolderSize(sizeMb)} active • ${formatCompactFolderSize(mutedSizeMb)} muted (${count} active • ${mutedCount} muted) — click to toggle`
    : `${formatCompactFolderSize(sizeMb)} (${count} renders) — click to show count (#)`;

  return (
    <button
      type="button"
      className={`hm-sb-count is-interactive ${metricMode === "size" ? "is-size" : ""} ${
        hasMuted ? "has-muted-extra" : ""
      }`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle?.();
      }}
      title={metricMode === "size" ? sizeTooltip : countTooltip}
      aria-label="Toggle between folder render count and disk size"
    >
      {metricMode === "size" ? (
        hasMuted ? (
          <>
            {formatCompactFolderSize(sizeMb)}
            <span className="hm-sb-muted-count"> ({formatCompactFolderSize(mutedSizeMb)})</span>
          </>
        ) : (
          formatCompactFolderSize(sizeMb)
        )
      ) : hasMuted ? (
        <>
          {count}
          <span className="hm-sb-muted-count"> ({mutedCount})</span>
        </>
      ) : (
        count
      )}
    </button>
  );
}

function countHiddenNodes(nodes = [], hideMap, rootId = "root_1") {
  if (!hideMap || !nodes?.length) return 0;
  let total = 0;
  for (const n of nodes) {
    const key = n.scopedPath || n.path;
    if (resolveEffectiveRule(key, hideMap, n.rootId || rootId).effective) total += 1;
    if (n.children?.length) total += countHiddenNodes(n.children, hideMap, rootId);
  }
  return total;
}

function subtreeHasVisibleBranch(node, hideMap, showHidden, q = "", rootId = "root_1") {
  if (!node) return false;
  const key = node.scopedPath || node.path;
  const rid = node.rootId || rootId;
  const effHide = resolveEffectiveRule(key, hideMap, rid).effective;
  const nodeVisibleByHide = showHidden || !effHide;
  const matchesQ =
    !q ||
    node.name.toLowerCase().includes(q) ||
    node.path.toLowerCase().includes(q);
  if (nodeVisibleByHide && matchesQ) return true;
  if (Array.isArray(node.children)) {
    return node.children.some((c) => subtreeHasVisibleBranch(c, hideMap, showHidden, q, rid));
  }
  return false;
}

function annotateMuteMetricsOnTree(rootNode, muteMap, bypassFolderRules, rootId = "root_1") {
  const walk = (n) => {
    let activeC = 0;
    let activeMb = 0;
    let mutedC = 0;
    let mutedMb = 0;
    const isMutedSelf =
      !bypassFolderRules &&
      !n.isVirtualRoot &&
      resolveEffectiveRule(n.scopedPath || n.path, muteMap, n.rootId || rootId).effective;
    if (isMutedSelf) {
      mutedC += n.directCount || 0;
      mutedMb += n.directSizeMb || 0;
    } else {
      activeC += n.directCount || 0;
      activeMb += n.directSizeMb || 0;
    }
    if (Array.isArray(n.children)) {
      for (const ch of n.children) {
        const res = walk(ch);
        activeC += res.activeCount;
        activeMb += res.activeSizeMb;
        mutedC += res.mutedCount;
        mutedMb += res.mutedSizeMb;
      }
    }
    n.activeCount = activeC;
    n.activeSizeMb = activeMb;
    n.mutedCount = mutedC;
    n.mutedSizeMb = mutedMb;
    return { activeCount: activeC, activeSizeMb: activeMb, mutedCount: mutedC, mutedSizeMb: mutedMb };
  };
  return walk(rootNode);
}

function SidebarTreeNode({
  node,
  depth,
  metricMode = "count",
  onToggleMetricMode,
  activeScopedSpec,
  expandedSet,
  filterText,
  staticDroppable,
  dropAllowed = true,
  isDraggingFiles,
  dragHoverTarget,
  hoverGlowKeys = null,
  onToggleExpand,
  onSelectFolder,
  onDoubleClickFolder,
  createTarget = null,
  renderCreateForm,
  renamingNode = null,
  renameValue = "",
  onChangeRenameValue,
  onCommitRename,
  onCancelRename,
  ctxTargetKey = "",
  onOpenContextMenu,
  folderRules = null,
  showHidden = false,
  bypassFolderRules = false,
}) {
  const nodeKey = node.scopedPath || node.path;
  const hideMap = folderRules?.hide || {};
  const muteMap = folderRules?.mute || {};
  const effHide = resolveEffectiveRule(nodeKey, hideMap, node.rootId);
  const effMute = resolveEffectiveRule(nodeKey, muteMap, node.rootId);
  const isHiddenNode = effHide.effective;
  const isMutedNode = effMute.effective;
  const revealHidden = Boolean(showHidden || bypassFolderRules);

  const hasChildren = Boolean(node.children && node.children.length > 0);
  const q = filterText.trim().toLowerCase();

  const childHasVisibleDescendant = useMemo(() => {
    if (!hasChildren) return false;
    return node.children.some((c) => subtreeHasVisibleBranch(c, hideMap, revealHidden, q, node.rootId));
  }, [hasChildren, node.children, node.rootId, hideMap, revealHidden, q]);

  const isBridgeOnly = Boolean(isHiddenNode && !revealHidden && childHasVisibleDescendant);
  const isExpanded = expandedSet.has(nodeKey) || Boolean(q) || isBridgeOnly;
  const isExactActive = activeScopedSpec === nodeKey;
  const isHoverOwner = Boolean(hoverGlowKeys && hoverGlowKeys.has(nodeKey));
  const isDropHot = staticDroppable && dropAllowed && isDraggingFiles && dragHoverTarget === nodeKey;
  const isCreatingChildHere =
    Boolean(createTarget) &&
    createTarget.rootId === node.rootId &&
    createTarget.parentSub === node.path;
  const isRenamingThis =
    Boolean(renamingNode) &&
    renamingNode.rootId === node.rootId &&
    renamingNode.path === node.path;
  const isCtxTarget = ctxTargetKey === nodeKey;

  const visible = useMemo(() => {
    if (isHiddenNode && !revealHidden) {
      return childHasVisibleDescendant;
    }
    if (!q) return true;
    return subtreeHasVisibleBranch(node, hideMap, revealHidden, q, node.rootId);
  }, [node, q, isHiddenNode, revealHidden, hideMap, childHasVisibleDescendant]);

  if (!visible) return null;

  return (
    <div className="hm-sb-branch">
      <div
        className={`hm-sb-row ${isExactActive ? "active" : ""} ${
          isHoverOwner ? "is-hover-owner" : ""
        } ${
          isDropHot ? "is-drop-hot" : ""
        } ${staticDroppable && isDraggingFiles && !dropAllowed ? "is-drop-disabled" : ""} ${
          isCtxTarget ? "is-ctx-target" : ""
        } ${isHiddenNode ? "is-hidden-folder" : ""} ${
          isMutedNode ? "is-muted-folder" : ""
        } ${isBridgeOnly ? "is-hidden-bridge" : ""}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        data-drop-folder={staticDroppable && dropAllowed ? nodeKey : undefined}
        onContextMenu={(e) => {
          if (!onOpenContextMenu) return;
          e.preventDefault();
          e.stopPropagation();
          onOpenContextMenu(e.clientX, e.clientY, node);
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="hm-sb-chevron"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(nodeKey);
            }}
            title={isExpanded ? "Collapse subfolders" : "Expand subfolders"}
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className="hm-sb-chevron-gap" />
        )}

        {isRenamingThis ? (
          <form
            className="hm-sb-rename-form"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onCommitRename?.();
            }}
          >
            <Folder size={13} className="hm-sb-ficon" />
            <input
              type="text"
              autoFocus
              value={renameValue}
              onFocus={(e) => e.target.select()}
              onChange={(e) => onChangeRenameValue?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  onCancelRename?.();
                }
              }}
              aria-label={`Rename folder ${node.name}`}
            />
            <button type="submit" className="hm-sb-rename-btn ok" title="Save folder name (Enter)">
              <Check size={11} />
            </button>
            <button
              type="button"
              className="hm-sb-rename-btn"
              onClick={(e) => {
                e.stopPropagation();
                onCancelRename?.();
              }}
              title="Cancel rename (Esc)"
            >
              <X size={11} />
            </button>
          </form>
        ) : (
          <>
            <button
              type="button"
              className="hm-sb-row-btn"
              onClick={(e) => onSelectFolder(nodeKey, e)}
              onDoubleClick={(e) => onDoubleClickFolder?.(nodeKey, e)}
              title={`${node.path} (${node.totalCount} items • ${formatCompactFolderSize(node.totalSizeMb)})`}
            >
              {isExpanded && hasChildren ? (
                <FolderOpen size={13} className="hm-sb-ficon" />
              ) : (
                <Folder size={13} className="hm-sb-ficon" />
              )}
              <span className="hm-sb-name">{node.name}</span>
              {isMutedNode && (
                <Ban
                  size={10}
                  className={`hm-sb-muted-mark ${effMute.inherited ? "is-inherited" : ""}`}
                  title={
                    effMute.inherited
                      ? "Muted from feed (inherited — click folder to peek or right-click to unmute)"
                      : "Muted from feed (click folder to peek)"
                  }
                />
              )}
              {isHiddenNode && (revealHidden || isBridgeOnly) && (
                <EyeOff
                  size={10}
                  className={`hm-sb-hidden-mark ${effHide.inherited ? "is-inherited" : ""}`}
                  title={effHide.inherited ? "Hidden in tree (inherited)" : "Hidden in tree"}
                />
              )}
            </button>

            <MetricToggleChip
              metricMode={metricMode}
              count={node.activeCount ?? node.totalCount}
              sizeMb={node.activeSizeMb ?? node.totalSizeMb}
              mutedCount={node.mutedCount || 0}
              mutedSizeMb={node.mutedSizeMb || 0}
              onToggle={onToggleMetricMode}
            />
          </>
        )}
      </div>

      {(isCreatingChildHere || (hasChildren && isExpanded)) && (
        <div className="hm-sb-children">
          {isCreatingChildHere && renderCreateForm?.(depth + 1)}
          {hasChildren &&
            isExpanded &&
            node.children.map((child) => (
              <SidebarTreeNode
                key={child.scopedPath || child.path}
                node={child}
                depth={depth + 1}
                metricMode={metricMode}
                onToggleMetricMode={onToggleMetricMode}
                activeScopedSpec={activeScopedSpec}
                expandedSet={expandedSet}
                filterText={filterText}
                staticDroppable={staticDroppable}
                dropAllowed={dropAllowed}
                isDraggingFiles={isDraggingFiles}
                dragHoverTarget={dragHoverTarget}
                hoverGlowKeys={hoverGlowKeys}
                onToggleExpand={onToggleExpand}
                onSelectFolder={onSelectFolder}
                onDoubleClickFolder={onDoubleClickFolder}
                createTarget={createTarget}
                renderCreateForm={renderCreateForm}
                renamingNode={renamingNode}
                renameValue={renameValue}
                onChangeRenameValue={onChangeRenameValue}
                onCommitRename={onCommitRename}
                onCancelRename={onCancelRename}
                ctxTargetKey={ctxTargetKey}
                onOpenContextMenu={onOpenContextMenu}
                folderRules={folderRules}
                showHidden={showHidden}
                bypassFolderRules={bypassFolderRules}
              />
            ))}
        </div>
      )}
    </div>
  );
}

const SB_WIDTH_KEY = "argon_cb_folder_sb_width_v1";
const SB_METRIC_KEY = "argon_cb_folder_sb_metric_v1";
const SB_COLLAPSED_ROOTS_KEY = "argon_cb_sb_collapsed_roots_v1";
const SB_EXPANDED_KEY = "argon_cb_sb_expanded_folders_v1";
const SB_DEFAULT_W = 248;
const SB_MIN_W = 190;
const SB_MAX_W = 420;

function loadStoredStringSet(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

export default function FolderSidebar({
  mode = "off", // "off" | "hover" | "static"
  side = "left", // "left" | "right"
  hidden = false,
  appMode = "classic",
  purgatoryOpen = false,
  purgatoryTab = "visual",
  duplicatesOpen = false,
  duplicatesTab = "visual",
  duplicateCount = null,
  rawItems = [],
  audioTracks = [],
  roots = [],
  extraFoldersByRoot = {},
  audioFoldersByRoot = {},
  singleFolderSpec = "ALL",
  zones = [],
  activeZoneId = null,
  folderCombos = [],
  purgatoryCount = 0,
  isDraggingFiles = false,
  dragMediaFamily = "visual",
  dragHoverTarget = null,
  hoverOwnerTargets = null,
  onSelectSpec,
  onCrossModeSelect,
  onSelectZone,
  onHoverZone,
  onToggleMode,
  onOpenTreeModal,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onOpenFolderExplorer,
  onWatermarkFolder,
  onRefresh,
  refreshing = false,
  activeRootPath = "",
  onOpenAddRootModal,
  onRequestRemoveRoot,
  onChangeRootKind,
}) {
  const curation = useCuration();
  const favSet = curation?.favSet;
  const purgatorySet = curation?.purgatorySet;
  const favIcon = curation?.favIcon || "star";

  const [hoverOpen, setHoverOpen] = useState(false);
  const [metricMode, setMetricMode] = useState(() => {
    try {
      return localStorage.getItem(SB_METRIC_KEY) === "size" ? "size" : "count";
    } catch {
      return "count";
    }
  });
  const [sbWidth, setSbWidth] = useState(() => {
    try {
      const raw = localStorage.getItem(SB_WIDTH_KEY);
      if (!raw) return SB_DEFAULT_W;
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? Math.max(SB_MIN_W, Math.min(SB_MAX_W, n)) : SB_DEFAULT_W;
    } catch {
      return SB_DEFAULT_W;
    }
  });
  const [resizing, setResizing] = useState(false);
  const resizeCleanupRef = useRef(null);
  const [filterText, setFilterText] = useState("");
  const [expandedSet, setExpandedSet] = useState(() => loadStoredStringSet(SB_EXPANDED_KEY));
  const [collapsedRoots, setCollapsedRoots] = useState(() =>
    loadStoredStringSet(SB_COLLAPSED_ROOTS_KEY)
  );
  const folderRules = curation?.folderRules || { hide: {}, mute: {} };
  const bypassFolderRules = Boolean(curation?.bypassFolderRules);
  const rulesSummary = useMemo(() => summarizeFolderRules(folderRules), [folderRules]);
  const [showHiddenRoots, setShowHiddenRoots] = useState(() => new Set());
  const [createTarget, setCreateTarget] = useState(null); // { rootId, parentSub }
  const [newFolderName, setNewFolderName] = useState("");
  const newFolderFormRef = useRef(null);
  const [ctxMenu, setCtxMenu] = useState(null); // { x, y, node }
  const [renamingNode, setRenamingNode] = useState(null); // { rootId, path, origName }
  const [renameValue, setRenameValue] = useState("");
  const [pendingDeleteNode, setPendingDeleteNode] = useState(null); // { node, entryCount }
  const [deletingFolder, setDeletingFolder] = useState(false);
  const ctxMenuRef = useRef(null);
  const hoverLockRef = useRef(false);
  hoverLockRef.current = Boolean(ctxMenu || renamingNode || pendingDeleteNode || createTarget);
  const hoverTimerRef = useRef(null);
  const expandTimerRef = useRef(null);
  const asideRef = useRef(null);
  const sensorRef = useRef(null);
  const hoverOpenRef = useRef(false);
  hoverOpenRef.current = hoverOpen;

  const isStatic = mode === "static";
  const isHover = mode === "hover";
  const isWall = !purgatoryOpen && !duplicatesOpen && appMode === "wall";
  const selectedZone = zones.find((z) => z.id === activeZoneId) || zones[0];
  const activeZoneNum = Math.max(1, zones.findIndex((z) => z.id === selectedZone?.id) + 1);
  const activeWorld = duplicatesOpen
    ? duplicatesTab === "music"
      ? "music"
      : "visual"
    : purgatoryOpen
    ? purgatoryTab === "music"
      ? "music"
      : "visual"
    : appMode === "music"
    ? "music"
    : isWall && selectedZone?.engineMode === "music"
    ? "music"
    : "visual";
  const activeSpec = duplicatesOpen
    ? "__DUPLICATES__"
    : purgatoryOpen
    ? "__PURGATORY__"
    : isWall
    ? selectedZone?.folderFilter || "ALL"
    : singleFolderSpec || "ALL";

  const worldSourceItems = activeWorld === "music" ? audioTracks : rawItems;

  const liveItems = useMemo(() => {
    if (!purgatorySet || purgatorySet.size === 0) return worldSourceItems;
    return worldSourceItems.filter((it) => !purgatorySet.has(itemKey(it)));
  }, [worldSourceItems, purgatorySet]);

  const {
    favCount,
    favMutedCount,
    favSizeMb,
    favMutedSizeMb,
    liveActiveCount,
    liveMutedCount,
    liveActiveSizeMb,
    liveMutedSizeMb,
    purgatorySizeMb,
  } = useMemo(() => {
    let lActiveC = 0;
    let lMutedC = 0;
    let lActiveSize = 0;
    let lMutedSize = 0;
    let fActiveC = 0;
    let fMutedC = 0;
    let fActiveSize = 0;
    let fMutedSize = 0;
    for (const it of liveItems) {
      const sz = Number(it?.file_size_mb) || 0;
      const muted = isItemMutedInView(it, "ALL", folderRules, { bypassFolderRules });
      if (muted) {
        lMutedC += 1;
        lMutedSize += sz;
      } else {
        lActiveC += 1;
        lActiveSize += sz;
      }
      if (favSet && favSet.has(itemKey(it))) {
        if (muted) {
          fMutedC += 1;
          fMutedSize += sz;
        } else {
          fActiveC += 1;
          fActiveSize += sz;
        }
      }
    }
    let pSize = 0;
    if (purgatorySet && purgatorySet.size > 0) {
      for (const it of worldSourceItems) {
        if (purgatorySet.has(itemKey(it))) {
          pSize += Number(it?.file_size_mb) || 0;
        }
      }
    }
    return {
      favCount: fActiveC,
      favMutedCount: fMutedC,
      favSizeMb: fActiveSize,
      favMutedSizeMb: fMutedSize,
      liveActiveCount: lActiveC,
      liveMutedCount: lMutedC,
      liveActiveSizeMb: lActiveSize,
      liveMutedSizeMb: lMutedSize,
      purgatorySizeMb: pSize,
    };
  }, [liveItems, worldSourceItems, favSet, purgatorySet, folderRules, bypassFolderRules]);

  const rootSections = useMemo(() => {
    const vLive =
      purgatorySet && purgatorySet.size > 0
        ? rawItems.filter((it) => !purgatorySet.has(itemKey(it)))
        : rawItems;
    const aLive =
      purgatorySet && purgatorySet.size > 0
        ? audioTracks.filter((it) => !purgatorySet.has(itemKey(it)))
        : audioTracks;
    const effectiveRoots =
      Array.isArray(roots) && roots.length > 0
        ? roots
        : vLive.length > 0
        ? [{ id: "root_1", label: "Output", path: "", kind: "visual" }]
        : [];
    const out = [];
    for (const r of effectiveRoots) {
      const kind = normalizeRootKind(r?.kind);
      const useAudio = kind === "music" || (kind === "hybrid" && activeWorld === "music");
      const baseItems = (useAudio ? aLive : vLive).filter(
        (it) => (it?.root_id || effectiveRoots[0]?.id) === r.id
      );
      const extras = (useAudio ? audioFoldersByRoot?.[r.id] : extraFoldersByRoot?.[r.id]) || [];
      const built = buildMultiRootTrees(baseItems, [{ ...r, kind }], { [r.id]: extras });
      if (built[0]) {
        const metrics = annotateMuteMetricsOnTree(
          built[0].tree.rootNode,
          folderRules?.mute,
          bypassFolderRules,
          r.id
        );
        built[0].activeCount = metrics.activeCount;
        built[0].activeSizeMb = metrics.activeSizeMb;
        built[0].mutedCount = metrics.mutedCount;
        built[0].mutedSizeMb = metrics.mutedSizeMb;
        out.push(built[0]);
      }
    }
    return out;
  }, [
    roots,
    rawItems,
    audioTracks,
    extraFoldersByRoot,
    audioFoldersByRoot,
    purgatorySet,
    activeWorld,
    folderRules,
    bypassFolderRules,
  ]);

  const defaultRootId = roots[0]?.id || rootSections[0]?.root?.id || "root_1";

  useEffect(() => {
    try {
      localStorage.setItem(SB_COLLAPSED_ROOTS_KEY, JSON.stringify(Array.from(collapsedRoots)));
    } catch {}
  }, [collapsedRoots]);

  useEffect(() => {
    try {
      localStorage.setItem(SB_EXPANDED_KEY, JSON.stringify(Array.from(expandedSet)));
    } catch {}
  }, [expandedSet]);

  const hoverGlowSets = useMemo(() => {
    const glowRootIds = new Set();
    const glowScopedKeys = new Set();
    if (!Array.isArray(hoverOwnerTargets) || hoverOwnerTargets.length === 0) {
      return { glowRootIds, glowScopedKeys };
    }
    const secMap = new Map(rootSections.map((s) => [s.root.id, s]));
    const hasSearch = Boolean(filterText.trim());
    for (const tgt of hoverOwnerTargets) {
      if (!tgt) continue;
      const rid = tgt.rootId || defaultRootId;
      const sec = secMap.get(rid);
      if (!sec) continue;
      const rootCollapsed = collapsedRoots.has(rid) && !hasSearch;
      if (rootCollapsed) {
        glowRootIds.add(rid);
        continue;
      }
      const rawSub = String(tgt.subfolder || "")
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, "");
      if (!rawSub || rawSub === "(Root)") {
        if (sec.tree.rootNode.directCount > 0 || isStatic) {
          glowScopedKeys.add(`${rid}::(Root)`);
        } else {
          glowRootIds.add(rid);
        }
        continue;
      }
      const parts = rawSub.split("/").filter(Boolean);
      let visibleKey = null;
      let acc = "";
      for (let idx = 0; idx < parts.length; idx += 1) {
        acc = acc ? `${acc}/${parts[idx]}` : parts[idx];
        const scoped = toScopedPath(acc, rid);
        visibleKey = scoped;
        if (!hasSearch && !expandedSet.has(scoped)) break;
      }
      if (visibleKey) glowScopedKeys.add(visibleKey);
    }
    return { glowRootIds, glowScopedKeys };
  }, [hoverOwnerTargets, rootSections, collapsedRoots, expandedSet, filterText, defaultRootId, isStatic]);

  const scrollerRef = useRef(null);
  const [offscreenGlow, setOffscreenGlow] = useState({ above: null, below: null });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    const hasTargets =
      hoverGlowSets.glowScopedKeys.size > 0 || hoverGlowSets.glowRootIds.size > 0;
    if (!hasTargets) {
      setOffscreenGlow((prev) => (prev.above || prev.below ? { above: null, below: null } : prev));
      return undefined;
    }

    const measure = () => {
      const box = scroller.getBoundingClientRect();
      if (box.height <= 0) return;
      const owners = scroller.querySelectorAll(
        ".hm-sb-row.is-hover-owner, .hm-sb-root-head.is-hover-owner"
      );
      let nextAbove = null;
      let nextBelow = null;
      for (let i = 0; i < owners.length; i += 1) {
        const el = owners[i];
        const r = el.getBoundingClientRect();
        const label =
          el.querySelector(".hm-sb-name, .hm-sb-root-label")?.textContent?.trim() ||
          "Matching folder";
        if (r.bottom <= box.top + 8) {
          if (!nextAbove) nextAbove = { label, idx: i };
          else nextAbove = { ...nextAbove, count: (nextAbove.count || 1) + 1 };
        } else if (r.top >= box.bottom - 8) {
          if (!nextBelow) nextBelow = { label, idx: i };
          else nextBelow = { ...nextBelow, count: (nextBelow.count || 1) + 1 };
        }
      }
      setOffscreenGlow((prev) => {
        const sameAbove =
          prev.above?.label === nextAbove?.label && prev.above?.count === nextAbove?.count;
        const sameBelow =
          prev.below?.label === nextBelow?.label && prev.below?.count === nextBelow?.count;
        if (sameAbove && sameBelow) return prev;
        return { above: nextAbove, below: nextBelow };
      });
    };

    const raf = requestAnimationFrame(measure);
    scroller.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measure()) : null;
    ro?.observe?.(scroller);
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      ro?.disconnect?.();
    };
  }, [hoverGlowSets, collapsedRoots, expandedSet, filterText]);

  const scrollToOffscreenGlow = (direction) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    const owners = scroller.querySelectorAll(
      ".hm-sb-row.is-hover-owner, .hm-sb-root-head.is-hover-owner"
    );
    for (let i = 0; i < owners.length; i += 1) {
      const el = owners[i];
      const r = el.getBoundingClientRect();
      if (direction === "above" && r.bottom <= box.top + 8) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (direction === "below" && r.top >= box.bottom - 8) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
  };

  const activeScopedSpec = useMemo(() => {
    if (typeof activeSpec !== "string") return "";
    if (
      activeSpec === "ALL" ||
      activeSpec === "__FAVORITES__" ||
      activeSpec === "__PURGATORY__" ||
      activeSpec === "__DUPLICATES__"
    ) {
      return activeSpec;
    }
    return toScopedPath(activeSpec, defaultRootId);
  }, [activeSpec, defaultRootId]);

  useEffect(() => {
    try {
      localStorage.setItem(SB_WIDTH_KEY, String(sbWidth));
    } catch {}
  }, [sbWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(SB_METRIC_KEY, metricMode);
    } catch {}
  }, [metricMode]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (expandTimerRef.current) clearTimeout(expandTimerRef.current);
      resizeCleanupRef.current?.();
    };
  }, []);

  // Auto-expand collapsed parent folder / root if hovering while holding dragged prints in Static mode
  useEffect(() => {
    if (expandTimerRef.current) {
      clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
    if (!isStatic || !isDraggingFiles || !dragHoverTarget) return;
    if (dragHoverTarget === "__PURGATORY__") return;
    const parsed = parseScopedFolderPath(dragHoverTarget, defaultRootId);
    if (collapsedRoots.has(parsed.rootId)) {
      expandTimerRef.current = setTimeout(() => {
        setCollapsedRoots((prev) => {
          const next = new Set(prev);
          next.delete(parsed.rootId);
          return next;
        });
      }, 360);
      return;
    }
    if (parsed.subfolder === "(Root)" || parsed.isRootAll) return;
    if (expandedSet.has(dragHoverTarget)) return;
    const sec = rootSections.find((s) => s.root.id === parsed.rootId);
    const node = sec?.tree?.nodesByPath?.get(parsed.subfolder);
    if (!node || !node.children?.length) return;
    expandTimerRef.current = setTimeout(() => {
      setExpandedSet((prev) => {
        const next = new Set(prev);
        next.add(dragHoverTarget);
        return next;
      });
    }, 420);
  }, [isStatic, isDraggingFiles, dragHoverTarget, rootSections, expandedSet, collapsedRoots, defaultRootId]);

  // Reset hover/create state cleanly whenever mode changes
  useEffect(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (mode !== "hover") setHoverOpen(false);
    if (mode !== "static") setCreateTarget(null);
  }, [mode]);

  // Hover-Edge geometry tracker
  useEffect(() => {
    if (mode !== "hover" || hidden) return undefined;

    const clearTimer = () => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
    };

    const scheduleClose = (delay = 160) => {
      if (hoverTimerRef.current) return;
      hoverTimerRef.current = setTimeout(() => {
        hoverTimerRef.current = null;
        setHoverOpen(false);
      }, delay);
    };

    const onPointerMove = (e) => {
      const cx = e.clientX;
      const cy = e.clientY;
      const sensorRect = sensorRef.current?.getBoundingClientRect();
      const asideRect = asideRef.current?.getBoundingClientRect();

      const inSensor = sensorRect
        ? cx >= sensorRect.left - 4 &&
          cx <= sensorRect.right + 4 &&
          cy >= sensorRect.top &&
          cy <= sensorRect.bottom
        : false;

      if (!hoverOpenRef.current) {
        if (inSensor) {
          clearTimer();
          setHoverOpen(true);
        }
        return;
      }

      const inAside = asideRect
        ? (side === "left" ? cx <= asideRect.right + 14 : cx >= asideRect.left - 14) &&
          cy >= asideRect.top - 10 &&
          cy <= asideRect.bottom + 10
        : false;

      if (inAside || inSensor || hoverLockRef.current) {
        clearTimer();
      } else {
        scheduleClose(160);
      }
    };

    const onPointerDown = (e) => {
      if (!hoverOpenRef.current || hoverLockRef.current) return;
      if (
        asideRef.current?.contains(e.target) ||
        sensorRef.current?.contains(e.target) ||
        ctxMenuRef.current?.contains(e.target)
      ) {
        return;
      }
      clearTimer();
      setHoverOpen(false);
    };

    const onDocLeave = () => {
      if (hoverOpenRef.current && !hoverLockRef.current) scheduleClose(220);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("mouseleave", onDocLeave);
    return () => {
      clearTimer();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("mouseleave", onDocLeave);
    };
  }, [mode, side, hidden]);

  useEffect(() => {
    if (!ctxMenu) return undefined;
    const onDown = (e) => {
      if (ctxMenuRef.current?.contains(e.target)) return;
      setCtxMenu(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setCtxMenu(null);
      }
    };
    const onClose = () => setCtxMenu(null);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onClose);
    };
  }, [ctxMenu]);

  useEffect(() => {
    if (!pendingDeleteNode) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !deletingFolder) {
        e.stopPropagation();
        setPendingDeleteNode(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pendingDeleteNode, deletingFolder]);

  useEffect(() => {
    if (!createTarget) return;
    const id = requestAnimationFrame(() => {
      newFolderFormRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [createTarget]);

  if (mode === "off" || hidden) return null;

  const scheduleHoverOpen = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverOpen(true);
  };

  const scheduleHoverClose = () => {
    if (hoverLockRef.current) return;
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      if (!hoverLockRef.current) setHoverOpen(false);
    }, 160);
  };

  const openContextMenu = (clientX, clientY, node) => {
    const menuW = 204;
    const menuH = 224;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    const x = Math.max(8, Math.min(clientX, vw - menuW - 8));
    const y = Math.max(8, Math.min(clientY, vh - menuH - 8));
    setCtxMenu({ x, y, node });
  };

  const handleStartRename = (node) => {
    setCtxMenu(null);
    setCreateTarget(null);
    setRenamingNode({ rootId: node.rootId, path: node.path, origName: node.name });
    setRenameValue(node.name);
  };

  const remapScopedSet = (prevSet, oldScoped, newScopedOrNull) => {
    if (!prevSet || prevSet.size === 0 || !oldScoped) return prevSet;
    let changed = false;
    const next = new Set();
    prevSet.forEach((p) => {
      if (p === oldScoped || p.startsWith(`${oldScoped}/`)) {
        changed = true;
        if (newScopedOrNull) {
          next.add(`${newScopedOrNull}${p.slice(oldScoped.length)}`);
        }
      } else {
        next.add(p);
      }
    });
    return changed ? next : prevSet;
  };

  const handleCommitRename = async () => {
    if (!renamingNode) return;
    const clean = renameValue.trim();
    if (!clean || clean === renamingNode.origName) {
      setRenamingNode(null);
      return;
    }
    const res = await onRenameFolder?.(renamingNode.path, clean, renamingNode.rootId);
    if (res?.ok) {
      if (res.oldScoped && res.newScoped) {
        setExpandedSet((prev) => remapScopedSet(prev, res.oldScoped, res.newScoped));
        curation?.remapFolderRules?.(res.oldScoped, res.newScoped);
      }
      setRenamingNode(null);
    }
  };

  const toggleMetricMode = () => {
    setMetricMode((cur) => (cur === "size" ? "count" : "size"));
  };

  const toggleShowHiddenRoot = (rootId) => {
    setShowHiddenRoots((prev) => {
      const next = new Set(prev);
      if (next.has(rootId)) next.delete(rootId);
      else next.add(rootId);
      return next;
    });
  };

  const applyFolderRuleAction = (node, patch, toastText) => {
    setCtxMenu(null);
    if (!node || node.isVirtualRoot) return;
    const key = node.scopedPath || `${node.rootId}::${node.path}`;
    curation?.updateFolderRules?.(key, patch, node.rootId || defaultRootId);
    if (toastText) curation?.showToast?.(toastText);
  };

  const handleRequestDeleteFolder = async (node) => {
    setCtxMenu(null);
    if (!node || !onDeleteFolder) return;
    if (node.totalCount > 0) {
      setPendingDeleteNode({ node, entryCount: node.totalCount });
      return;
    }
    const res = await onDeleteFolder(node.path, node.rootId, false);
    if (res?.ok) {
      const scoped = node.scopedPath || `${node.rootId}::${node.path}`;
      curation?.remapFolderRules?.(scoped, null);
    } else if (res?.needsConfirm) {
      setPendingDeleteNode({
        node,
        entryCount: res.entryCount || 0,
        dirCount: res.dirCount || 0,
        fileCount: res.fileCount || 0,
        sampleEntries: res.sampleEntries || [],
      });
    }
  };

  const handleConfirmDeleteFolder = async () => {
    if (!pendingDeleteNode?.node || !onDeleteFolder || deletingFolder) return;
    setDeletingFolder(true);
    try {
      const targetNode = pendingDeleteNode.node;
      const res = await onDeleteFolder(targetNode.path, targetNode.rootId, true);
      if (res?.ok) {
        const scoped = targetNode.scopedPath || `${targetNode.rootId}::${targetNode.path}`;
        curation?.remapFolderRules?.(scoped, null);
        setPendingDeleteNode(null);
      }
    } finally {
      setDeletingFolder(false);
    }
  };

  const toggleExpand = (scopedPath) => {
    setExpandedSet((prev) => {
      const next = new Set(prev);
      if (next.has(scopedPath)) next.delete(scopedPath);
      else next.add(scopedPath);
      return next;
    });
  };

  const toggleRootCollapse = (rootId) => {
    setCollapsedRoots((prev) => {
      const next = new Set(prev);
      if (next.has(rootId)) next.delete(rootId);
      else next.add(rootId);
      return next;
    });
  };

  const resolveHeaderCreateTarget = () => {
    if (
      activeScopedSpec &&
      activeScopedSpec.includes("::") &&
      rootSections.some((s) => activeScopedSpec.startsWith(`${s.root.id}::`))
    ) {
      const rid = activeScopedSpec.slice(0, activeScopedSpec.indexOf("::"));
      const parsed = parseScopedFolderPath(activeScopedSpec, rid);
      return {
        rootId: rid,
        parentSub: !parsed.isRootAll && parsed.subfolder !== "(Root)" ? parsed.subfolder : "",
      };
    }
    return { rootId: defaultRootId, parentSub: "" };
  };

  const toggleCreateTarget = (rootId, parentSub = "") => {
    if (!rootId) return;
    if (createTarget && createTarget.rootId === rootId && createTarget.parentSub === parentSub) {
      setCreateTarget(null);
      setNewFolderName("");
      return;
    }
    setCollapsedRoots((prev) => {
      if (!prev.has(rootId)) return prev;
      const next = new Set(prev);
      next.delete(rootId);
      return next;
    });
    if (parentSub) {
      setExpandedSet((prev) => {
        const next = new Set(prev);
        const parts = parentSub.split("/").filter(Boolean);
        let acc = "";
        for (const p of parts) {
          acc = acc ? `${acc}/${p}` : p;
          next.add(`${rootId}::${acc}`);
        }
        return next;
      });
    }
    setNewFolderName("");
    setCreateTarget({ rootId, parentSub });
  };

  const handleSubmitNewFolder = async (e) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean || !createTarget?.rootId) return;

    const { rootId, parentSub } = createTarget;
    const createdScoped = await onCreateFolder?.(parentSub, clean, rootId);
    if (createdScoped) {
      setCollapsedRoots((prev) => {
        const next = new Set(prev);
        next.delete(rootId);
        return next;
      });
      if (parentSub) {
        setExpandedSet((prev) => new Set([...prev, `${rootId}::${parentSub}`]));
      }
      setNewFolderName("");
      setCreateTarget(null);
    }
  };

  const activeComboId =
    activeSpec && typeof activeSpec === "object" && activeSpec.type === "combo"
      ? activeSpec.comboId
      : "";

  const startWidthResize = (e) => {
    if (!isStatic || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    resizeCleanupRef.current?.();
    const startX = e.clientX;
    const startW = sbWidth;
    setResizing(true);
    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "ew-resize";

    const onMove = (ev) => {
      const dx = side === "left" ? ev.clientX - startX : startX - ev.clientX;
      const next = Math.round(Math.max(SB_MIN_W, Math.min(SB_MAX_W, startW + dx)));
      setSbWidth(next);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      setResizing(false);
      resizeCleanupRef.current = null;
    };
    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };

  const multiRoot = rootSections.length > 1;
  const headerCreateTarget = resolveHeaderCreateTarget();
  const headerCreateRootPath =
    rootSections.find((s) => s.root.id === headerCreateTarget.rootId)?.root?.path ||
    rootSections.find((s) => s.root.id === headerCreateTarget.rootId)?.root?.label ||
    activeRootPath ||
    "active root";
  const creatingRootLabel =
    rootSections.find((s) => s.root.id === createTarget?.rootId)?.root?.label || "";

  const renderInlineCreateForm = (depth = 0) => {
    if (!createTarget) return null;
    const parentLeaf = createTarget.parentSub
      ? createTarget.parentSub.split("/").pop()
      : creatingRootLabel || "root";
    const fullTarget = createTarget.parentSub
      ? `${creatingRootLabel || "root"}/${createTarget.parentSub}`
      : creatingRootLabel || "root";
    return (
      <form
        ref={newFolderFormRef}
        className="hm-sb-newfolder"
        style={depth > 0 ? { marginLeft: `${8 + depth * 14}px` } : undefined}
        onSubmit={handleSubmitNewFolder}
      >
        <FolderPlus size={12} className="hm-sb-newfolder-icon" />
        <input
          type="text"
          autoFocus
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setCreateTarget(null);
              setNewFolderName("");
            }
          }}
          placeholder={`New in ${parentLeaf}...`}
          title={`Creating subfolder inside ${fullTarget}`}
        />
        <button type="submit" className="hm-btn hm-sb-newfolder-add">
          Add
        </button>
        <button
          type="button"
          className="hm-sb-newfolder-cancel"
          onClick={() => {
            setCreateTarget(null);
            setNewFolderName("");
          }}
          title="Cancel (Esc)"
          aria-label="Cancel folder creation"
        >
          <X size={11} />
        </button>
      </form>
    );
  };

  const panelBody = (
    <aside
      ref={asideRef}
      className={`hm-folder-sidebar side-${side} ${isStatic ? "is-static" : "is-hover"} ${
        isHover && hoverOpen ? "is-open" : ""
      } ${isDraggingFiles && isStatic ? "is-drag-active" : ""} ${resizing ? "is-resizing" : ""}`}
      style={isStatic ? { width: sbWidth, flex: `0 0 ${sbWidth}px` } : { width: sbWidth }}
      aria-label="Folder Tree Sidebar"
      onMouseEnter={isHover ? scheduleHoverOpen : undefined}
      onMouseLeave={isHover ? scheduleHoverClose : undefined}
    >
      <div className="hm-vfx-drawer-bg" aria-hidden="true">
        <canvas className="hm-vfx-drawer-canvas" />
      </div>
      {isStatic && (
        <div
          className="hm-sb-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize Folder Sidebar Width"
          onPointerDown={startWidthResize}
          onDoubleClick={() => setSbWidth(SB_DEFAULT_W)}
          title="Drag edge to resize width (double-click to reset to 248px)"
        />
      )}

      {/* Header */}
      <div className="hm-sb-head">
        <div className="hm-sb-title-wrap">
          <FolderTree size={14} style={{ color: "var(--hm-accent-bright)", flexShrink: 0 }} />
          <span className="hm-sb-title">Folders</span>
          {isWall && zones.length <= 1 && (
            <span className="hm-sb-zbadge">Z{activeZoneNum}</span>
          )}
        </div>

        <div className="hm-sb-head-actions">
          <button
            type="button"
            className={`hm-sb-metric-btn ${metricMode === "size" ? "is-size" : ""}`}
            onClick={() => setMetricMode((cur) => (cur === "size" ? "count" : "size"))}
            title={
              metricMode === "size"
                ? "Showing folder disk size (click to show render count #)"
                : "Showing render count # (click to show folder disk size)"
            }
            aria-label="Toggle folder metric between count and size"
          >
            {metricMode === "size" ? "GB" : "#"}
          </button>
          {isStatic && onCreateFolder && (
            <button
              type="button"
              className={`hm-icon-btn sm ${createTarget ? "active" : ""}`}
              onClick={() =>
                toggleCreateTarget(headerCreateTarget.rootId, headerCreateTarget.parentSub)
              }
              title={`Create new folder inside ${headerCreateRootPath}${
                headerCreateTarget.parentSub ? `/${headerCreateTarget.parentSub}` : ""
              }`}
            >
              <FolderPlus size={13} />
            </button>
          )}
          {onRefresh && (
            <button
              type="button"
              className={`hm-icon-btn sm ${refreshing ? "spinning" : ""}`}
              onClick={() => onRefresh?.()}
              disabled={refreshing}
              title="Rescan all mounted folders & outputs from disk"
            >
              <RefreshCw size={13} />
            </button>
          )}
          <button
            type="button"
            className={`hm-icon-btn sm ${isStatic ? "active" : ""}`}
            onClick={() => onToggleMode?.(isStatic ? "hover" : "static")}
            title={
              isStatic
                ? "Unpin to Hover Edge overlay (stops resizing grid)"
                : "Pin Static beside grid (unlocks Hold-to-Drag into folders)"
            }
          >
            {isStatic ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button
            type="button"
            className="hm-icon-btn sm"
            onClick={() => onToggleMode?.("off")}
            title="Hide Folder Sidebar"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Multi-zone Wall switcher bar */}
      {isWall && zones.length > 1 && (
        <div className="hm-sb-zones-bar" role="tablist" aria-label="Target Wall Zone">
          <span className="hm-sb-zones-label">Zone</span>
          <div className="hm-sb-zones-pills">
            {zones.map((z, idx) => {
              const active = z.id === selectedZone?.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`hm-sb-zone-pill ${active ? "active" : ""}`}
                  onMouseEnter={() => onHoverZone?.(z.id)}
                  onMouseLeave={() => onHoverZone?.(null)}
                  onClick={() => onSelectZone?.(z.id)}
                  title={`Switch Folders target to Zone ${idx + 1}`}
                >
                  Z{idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Filter Search */}
      <div className="hm-sb-search">
        <Search size={12} style={{ color: "var(--stage-text-muted)", flexShrink: 0 }} />
        <input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter folders..."
        />
        {filterText && (
          <button
            type="button"
            className="hm-sb-search-clr"
            onClick={() => setFilterText("")}
          >
            <X size={11} />
          </button>
        )}
      </div>

      {/* Scrollable Tree with Off-Screen Glow Indicators */}
      <div className="hm-sb-scroll-wrap">
        {offscreenGlow.above && (
          <button
            type="button"
            className="hm-sb-glow-edge is-above"
            onClick={() => scrollToOffscreenGlow("above")}
            title={`Jump to glowing folder above (${offscreenGlow.above.label})`}
          >
            <span className="hm-sb-glow-arrow" aria-hidden="true">▲</span>
            <span className="hm-sb-glow-lbl">
              {offscreenGlow.above.label}
              {offscreenGlow.above.count > 1 ? ` (+${offscreenGlow.above.count - 1})` : ""}
            </span>
          </button>
        )}

      <div className="hm-sb-scroll" ref={scrollerRef}>
        {/* Sticky Quick Entries */}
        <div className="hm-sb-section">
          <div className={`hm-sb-quick-row ${activeSpec === "__FAVORITES__" ? "active" : ""}`}>
            <button
              type="button"
              className="hm-sb-row-btn"
              onClick={() => onSelectSpec("__FAVORITES__")}
              title={`Favorited renders (${favCount} renders • ${formatCompactFolderSize(favSizeMb)})`}
            >
              <FavMark favIcon={favIcon} filled size={12} style={{ color: "var(--hm-accent-bright)" }} />
              <span className="hm-sb-name">Favorites</span>
            </button>
            <MetricToggleChip
              metricMode={metricMode}
              count={favCount}
              sizeMb={favSizeMb}
              mutedCount={favMutedCount}
              mutedSizeMb={favMutedSizeMb}
              onToggle={toggleMetricMode}
            />
          </div>

          {!isWall && (
            <div
              className={`hm-sb-quick-row is-purg ${
                activeSpec === "__PURGATORY__" ? "active" : ""
              } ${
                isStatic && isDraggingFiles && dragHoverTarget === "__PURGATORY__"
                  ? "is-drop-hot"
                  : ""
              }`}
              data-drop-folder={isStatic ? "__PURGATORY__" : undefined}
            >
              <button
                type="button"
                className="hm-sb-row-btn"
                onClick={() => onSelectSpec("__PURGATORY__")}
                title={`Purgatory staging tray (${purgatoryCount} staged • ${formatCompactFolderSize(purgatorySizeMb)})`}
              >
                <Flame size={12} style={{ color: "#fb923c" }} />
                <span className="hm-sb-name">Purgatory</span>
              </button>
              <MetricToggleChip
                metricMode={metricMode}
                count={purgatoryCount}
                sizeMb={purgatorySizeMb}
                onToggle={toggleMetricMode}
              />
            </div>
          )}

          <div className={`hm-sb-quick-row is-dup ${activeSpec === "__DUPLICATES__" ? "active" : ""}`}>
            <button
              type="button"
              className="hm-sb-row-btn"
              onClick={() => onSelectSpec("__DUPLICATES__")}
              title="Scan mounted libraries for exact SHA-256 duplicates"
            >
              <Copy size={12} style={{ color: "var(--hm-accent-bright)" }} />
              <span className="hm-sb-name">Duplicates</span>
            </button>
            {duplicateCount !== null && duplicateCount !== undefined && (
              <span
                className={`hm-sb-count ${duplicateCount > 0 ? "is-dup-nonzero" : ""}`}
                title={`${duplicateCount} exact duplicate group${duplicateCount === 1 ? "" : "s"}`}
              >
                {duplicateCount}
              </span>
            )}
          </div>

          <div className={`hm-sb-quick-row ${activeSpec === "ALL" ? "active" : ""}`}>
            <button
              type="button"
              className="hm-sb-row-btn"
              onClick={() => onSelectSpec("ALL")}
              title={
                multiRoot
                  ? `Show renders across all ${rootSections.length} mounted root folders combined (${liveActiveCount} active • ${formatCompactFolderSize(liveActiveSizeMb)})`
                  : `Show all renders in library (${liveActiveCount} active • ${formatCompactFolderSize(liveActiveSizeMb)})`
              }
            >
              <Folder size={12} style={{ color: "var(--hm-accent-bright)" }} />
              <span className="hm-sb-name">
                All Folders {multiRoot ? <em className="hm-sb-all-tag">All Roots</em> : null}
              </span>
            </button>
            <MetricToggleChip
              metricMode={metricMode}
              count={liveActiveCount}
              sizeMb={liveActiveSizeMb}
              mutedCount={liveMutedCount}
              mutedSizeMb={liveMutedSizeMb}
              onToggle={toggleMetricMode}
            />
          </div>
        </div>

        {/* Temporary Show & Unmute Master Bypass Toggle (visible whenever any folder is hidden or muted) */}
        {rulesSummary.hasAny && (
          <div className="hm-sb-bypass-bar">
            <button
              type="button"
              className={`hm-sb-bypass-btn ${bypassFolderRules ? "is-active" : ""}`}
              onClick={() => curation?.toggleBypassFolderRules?.()}
              title={
                bypassFolderRules
                  ? "Re-apply all saved Hide & Mute folder rules"
                  : "Temporarily reveal all hidden folders and unmute all muted folders without erasing your rules"
              }
            >
              {bypassFolderRules ? <EyeOff size={12} /> : <Eye size={12} />}
              <span>{bypassFolderRules ? "Hide & Mute Again" : "Show & Unmute"}</span>
              <span className="hm-sb-bypass-badge">{rulesSummary.totalCount}</span>
            </button>
          </div>
        )}

        {/* Hierarchical Disk Folders grouped visually by Root */}
        <div className="hm-sb-sec-label">
          <span>{multiRoot ? `Root Libraries (${rootSections.length})` : "Folders"}</span>
          {isStatic && (
            <span className="hm-sb-drag-hint">
              {isDraggingFiles ? "Drop to Move / Copy" : "Hold card to drag"}
            </span>
          )}
        </div>

        <div className={`hm-sb-roots-stack ${multiRoot ? "is-multi" : ""}`}>
          {rootSections.map((sec) => {
            const rid = sec.root.id;
            const rootKind = normalizeRootKind(sec.root.kind);
            const isMatchingWorld = rootSupportsWorld(rootKind, activeWorld);
            const canDropHere = !isDraggingFiles || rootSupportsWorld(rootKind, dragMediaFamily);
            const rootAllSpec = `${rid}::*`;
            const rootTopSpec = `${rid}::(Root)`;
            const isRootCollapsed = collapsedRoots.has(rid) && !filterText.trim();
            const isRootAllActive = activeScopedSpec === rootAllSpec;
            const isRootDropHot = isStatic && canDropHere && isDraggingFiles && dragHoverTarget === rootTopSpec;
            const hiddenCountInRoot = countHiddenNodes(
              sec.tree.rootNode.children,
              folderRules?.hide,
              rid
            );
            const showHidden = showHiddenRoots.has(rid) || bypassFolderRules;

            const handlePickInRoot = (spec, labelText, immediate = false, ev = null) => {
              if (isMatchingWorld || !onCrossModeSelect) {
                onSelectSpec(spec);
                return;
              }
              let px = ev?.clientX;
              let py = ev?.clientY;
              if ((!px && !py) && ev?.currentTarget?.getBoundingClientRect) {
                const r = ev.currentTarget.getBoundingClientRect();
                px = Math.round(r.left + r.width * 0.5);
                py = Math.round(r.top + r.height * 0.5);
              }
              onCrossModeSelect({
                targetWorld: rootKind === "music" ? "music" : "visual",
                spec,
                rootLabel: sec.root.label,
                folderLabel: labelText || sec.root.label,
                immediate,
                x: px,
                y: py,
              });
            };

            return (
              <section
                key={rid}
                className={`hm-sb-root-card is-kind-${rootKind} ${
                  !isMatchingWorld ? "is-cross-world" : ""
                } ${isStatic && isDraggingFiles && !canDropHere ? "is-drop-disabled" : ""} ${
                  isRootAllActive ? "is-root-active" : ""
                }`}
                aria-label={`Root folder ${sec.root.label} (${rootKind})`}
              >
                <div
                  className={`hm-sb-root-head ${isRootAllActive ? "active" : ""} ${
                    hoverGlowSets.glowRootIds.has(rid) ? "is-hover-owner" : ""
                  } ${
                    isRootDropHot ? "is-drop-hot" : ""
                  }`}
                  data-drop-folder={isStatic && canDropHere ? rootTopSpec : undefined}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openContextMenu(e.clientX, e.clientY, {
                      isRootHeader: true,
                      isVirtualRoot: true,
                      rootId: rid,
                      rootKind,
                      path: "(Root)",
                      scopedPath: rootTopSpec,
                      name: sec.root.label,
                      totalCount: sec.totalCount,
                      totalSizeMb: sec.totalSizeMb,
                    });
                  }}
                >
                  <button
                    type="button"
                    className="hm-sb-chevron"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleRootCollapse(rid);
                    }}
                    title={isRootCollapsed ? "Expand root folders" : "Collapse root folders"}
                  >
                    {isRootCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>

                  <button
                    type="button"
                    className="hm-sb-root-title-btn"
                    onClick={(e) => handlePickInRoot(rootAllSpec, sec.root.label, false, e)}
                    onDoubleClick={(e) => handlePickInRoot(rootAllSpec, sec.root.label, true, e)}
                    title={`${sec.root.path || sec.root.label} (${rootKind.toUpperCase()} • ${sec.totalCount} items • ${formatCompactFolderSize(sec.totalSizeMb)})`}
                  >
                    {rootKind === "music" ? (
                      <Music2 size={12} className="hm-sb-drive-icon is-music" />
                    ) : rootKind === "hybrid" ? (
                      <span className="hm-sb-hybrid-ico" title="Hybrid Root (Visual + Music)">
                        <ImageIcon size={10} className="hm-sb-drive-icon is-visual" />
                        <Music2 size={10} className="hm-sb-drive-icon is-music" />
                      </span>
                    ) : (
                      <ImageIcon size={12} className="hm-sb-drive-icon is-visual" />
                    )}
                    <span className="hm-sb-root-label">{sec.root.label}</span>
                  </button>

                  <MetricToggleChip
                    metricMode={metricMode}
                    count={sec.activeCount ?? sec.totalCount}
                    sizeMb={sec.activeSizeMb ?? sec.totalSizeMb}
                    mutedCount={sec.mutedCount || 0}
                    mutedSizeMb={sec.mutedSizeMb || 0}
                    onToggle={toggleMetricMode}
                  />

                  <div className="hm-sb-root-actions">
                    {hiddenCountInRoot > 0 && (
                      <button
                        type="button"
                        className={`hm-sb-root-act hm-sb-root-eye ${showHidden ? "active" : ""}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleShowHiddenRoot(rid);
                        }}
                        title={
                          showHidden
                            ? `Hide ${hiddenCountInRoot} hidden folder${hiddenCountInRoot === 1 ? "" : "s"}`
                            : `Show ${hiddenCountInRoot} hidden folder${hiddenCountInRoot === 1 ? "" : "s"}`
                        }
                        aria-label={showHidden ? "Hide hidden folders" : "Show hidden folders"}
                      >
                        {showHidden ? <Eye size={11} /> : <EyeOff size={11} />}
                      </button>
                    )}
                    {isStatic && onCreateFolder && (
                      <button
                        type="button"
                        className={`hm-sb-root-act ${
                          createTarget && createTarget.rootId === rid && !createTarget.parentSub
                            ? "active"
                            : ""
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCreateTarget(rid, "");
                        }}
                        title={`Create new top-level folder inside ${sec.root.path || sec.root.label}`}
                      >
                        <FolderPlus size={11} />
                      </button>
                    )}
                    {onRequestRemoveRoot && (
                      <button
                        type="button"
                        className="hm-sb-root-remove"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestRemoveRoot(sec.root);
                        }}
                        title={`Remove "${sec.root.label}" from gallery (does NOT delete files on disk)`}
                        aria-label={`Remove root folder ${sec.root.label}`}
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                </div>

                {!isRootCollapsed && (
                  <div className="hm-sb-tree">
                    {onCreateFolder &&
                      createTarget &&
                      createTarget.rootId === rid &&
                      !createTarget.parentSub &&
                      renderInlineCreateForm(0)}
                    {(sec.tree.rootNode.directCount > 0 || isStatic) && (
                      <div
                        className={`hm-sb-row ${activeScopedSpec === rootTopSpec ? "active" : ""} ${
                          hoverGlowSets.glowScopedKeys.has(rootTopSpec) ? "is-hover-owner" : ""
                        } ${
                          isStatic && canDropHere && isDraggingFiles && dragHoverTarget === rootTopSpec
                            ? "is-drop-hot"
                            : ""
                        } ${isStatic && isDraggingFiles && !canDropHere ? "is-drop-disabled" : ""} ${
                          ctxMenu?.node?.scopedPath === rootTopSpec ? "is-ctx-target" : ""
                        }`}
                        style={{ paddingLeft: "8px" }}
                        data-drop-folder={isStatic && canDropHere ? rootTopSpec : undefined}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openContextMenu(e.clientX, e.clientY, {
                            isVirtualRoot: true,
                            rootId: rid,
                            path: "(Root)",
                            scopedPath: rootTopSpec,
                            name: `${sec.root.label} (Root)`,
                            totalCount: sec.tree.rootNode.directCount,
                            totalSizeMb: sec.tree.rootNode.directSizeMb,
                          });
                        }}
                      >
                        <span className="hm-sb-chevron-gap" />
                        <button
                          type="button"
                          className="hm-sb-row-btn"
                          onClick={(e) => handlePickInRoot(rootTopSpec, `${sec.root.label} · (Root)`, false, e)}
                          onDoubleClick={(e) =>
                            handlePickInRoot(rootTopSpec, `${sec.root.label} · (Root)`, true, e)
                          }
                          title={`Loose items sitting directly inside ${sec.root.path || sec.root.label} (${sec.tree.rootNode.directCount} • ${formatCompactFolderSize(sec.tree.rootNode.directSizeMb)})`}
                        >
                          <Folder size={13} className="hm-sb-ficon" />
                          <span className="hm-sb-name">(Root)</span>
                        </button>
                        <MetricToggleChip
                          metricMode={metricMode}
                          count={sec.tree.rootNode.directCount}
                          sizeMb={sec.tree.rootNode.directSizeMb}
                          onToggle={toggleMetricMode}
                        />
                      </div>
                    )}

                    {sec.tree.rootNode.children.map((node) => (
                      <SidebarTreeNode
                        key={node.scopedPath || node.path}
                        node={node}
                        depth={0}
                        metricMode={metricMode}
                        onToggleMetricMode={toggleMetricMode}
                        activeScopedSpec={activeScopedSpec}
                        expandedSet={expandedSet}
                        filterText={filterText}
                        staticDroppable={isStatic}
                        dropAllowed={canDropHere}
                        isDraggingFiles={isDraggingFiles}
                        dragHoverTarget={dragHoverTarget}
                        hoverGlowKeys={hoverGlowSets.glowScopedKeys}
                        onToggleExpand={toggleExpand}
                        onSelectFolder={(sp, ev) => {
                          const sub = sp.includes("::") ? sp.split("::").slice(1).join("::") : sp;
                          handlePickInRoot(sp, `${sec.root.label} · ${sub}`, false, ev);
                        }}
                        onDoubleClickFolder={(sp, ev) => {
                          const sub = sp.includes("::") ? sp.split("::").slice(1).join("::") : sp;
                          handlePickInRoot(sp, `${sec.root.label} · ${sub}`, true, ev);
                        }}
                        createTarget={createTarget}
                        renderCreateForm={renderInlineCreateForm}
                        renamingNode={renamingNode}
                        renameValue={renameValue}
                        onChangeRenameValue={setRenameValue}
                        onCommitRename={handleCommitRename}
                        onCancelRename={() => setRenamingNode(null)}
                        ctxTargetKey={
                          ctxMenu?.node ? ctxMenu.node.scopedPath || ctxMenu.node.path : ""
                        }
                        onOpenContextMenu={openContextMenu}
                        folderRules={folderRules}
                        showHidden={showHidden}
                        bypassFolderRules={bypassFolderRules}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}

          {onOpenAddRootModal && (
            <button
              type="button"
              className="hm-sb-add-root-btn"
              onClick={onOpenAddRootModal}
              title="Mount another media folder or SSD drive into HammelArt Atelier"
            >
              <Plus size={13} />
              <span>Mount Root Folder…</span>
            </button>
          )}
        </div>

        {/* Folder Combos */}
        <div className="hm-sb-sec-label" style={{ marginTop: 10 }}>
          <span>Folder Combos</span>
          <Sparkles size={10} style={{ color: "var(--hm-accent-bright)" }} />
        </div>

        {folderCombos.length > 0 ? (
          <div className="hm-sb-section">
            {folderCombos.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`hm-sb-quick-row ${activeComboId === c.id ? "active" : ""}`}
                onClick={() => onSelectSpec({ type: "combo", comboId: c.id })}
                title={`${c.label} (${c.paths?.length || 0} folders)`}
              >
                {c.favoritesOnly ? (
                  <FavMark
                    favIcon={favIcon}
                    filled
                    size={11}
                    style={{ color: "var(--hm-accent-bright)" }}
                  />
                ) : (
                  <Sparkles size={11} style={{ color: "var(--hm-accent-bright)" }} />
                )}
                <span className="hm-sb-name">{c.label}</span>
                <span className="hm-sb-count">{c.paths?.length || 0}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="hm-sb-empty-combos">No Combos saved yet</div>
        )}
      </div>

        {offscreenGlow.below && (
          <button
            type="button"
            className="hm-sb-glow-edge is-below"
            onClick={() => scrollToOffscreenGlow("below")}
            title={`Jump to glowing folder below (${offscreenGlow.below.label})`}
          >
            <span className="hm-sb-glow-arrow" aria-hidden="true">▼</span>
            <span className="hm-sb-glow-lbl">
              {offscreenGlow.below.label}
              {offscreenGlow.below.count > 1 ? ` (+${offscreenGlow.below.count - 1})` : ""}
            </span>
          </button>
        )}
      </div>

      {/* Footer Launcher for Multi-Branch Combo Builder */}
      <div className="hm-sb-foot">
        <button
          type="button"
          className="hm-btn hm-sb-modal-btn"
          onClick={onOpenTreeModal}
          title="Open Master Folder Tree to mix multi-branch & multi-root Combos"
        >
          <SlidersHorizontal size={12} />
          <span>Mix &amp; Save Combos…</span>
        </button>
      </div>
    </aside>
  );

  const overlays =
    typeof document !== "undefined"
      ? createPortal(
          <>
            {ctxMenu?.node && (
              <div
                ref={ctxMenuRef}
                className="hm-sb-ctx-menu"
                role="menu"
                aria-label={`Folder actions for ${ctxMenu.node.name}`}
                style={{ left: ctxMenu.x, top: ctxMenu.y }}
                onContextMenu={(e) => e.preventDefault()}
              >
                <div className="hm-sb-ctx-head">
                  <span title={ctxMenu.node.path}>{ctxMenu.node.name}</span>
                  <span className="hm-sb-ctx-meta">
                    {ctxMenu.node.totalCount} · {formatCompactFolderSize(ctxMenu.node.totalSizeMb)}
                  </span>
                </div>

                {ctxMenu.node.isRootHeader && onChangeRootKind && (
                  <div className="hm-sb-ctx-kind-block">
                    <div className="hm-sb-ctx-kind-label">Library Type</div>
                    <div className="hm-sb-ctx-kind-row">
                      {["visual", "music", "hybrid"].map((k) => (
                        <button
                          key={k}
                          type="button"
                          className={`hm-sb-ctx-kind-pill ${ctxMenu.node.rootKind === k ? "active" : ""}`}
                          onClick={() => {
                            const rId = ctxMenu.node.rootId;
                            setCtxMenu(null);
                            onChangeRootKind(rId, k);
                          }}
                        >
                          {k === "visual" ? "Visual" : k === "music" ? "Music" : "Hybrid"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onCreateFolder && (
                  <button
                    type="button"
                    role="menuitem"
                    className="hm-sb-ctx-item"
                    onClick={() => {
                      const target = ctxMenu.node;
                      setCtxMenu(null);
                      toggleCreateTarget(target.rootId, target.isVirtualRoot ? "" : target.path);
                    }}
                  >
                    <FolderPlus size={13} />
                    <span>
                      {ctxMenu.node.isVirtualRoot ? "New Top-Level Folder…" : "New Subfolder…"}
                    </span>
                  </button>
                )}

                {!ctxMenu.node.isVirtualRoot && onRenameFolder && (
                  <button
                    type="button"
                    role="menuitem"
                    className="hm-sb-ctx-item"
                    onClick={() => handleStartRename(ctxMenu.node)}
                  >
                    <Pencil size={13} />
                    <span>Rename…</span>
                  </button>
                )}

                {onOpenFolderExplorer && (
                  <button
                    type="button"
                    role="menuitem"
                    className="hm-sb-ctx-item"
                    onClick={() => {
                      const target = ctxMenu.node;
                      setCtxMenu(null);
                      onOpenFolderExplorer(target.isVirtualRoot ? "" : target.path, target.rootId);
                    }}
                  >
                    <ExternalLink size={13} />
                    <span>Open in Explorer</span>
                  </button>
                )}

                {onWatermarkFolder && ctxMenu.node.rootKind !== "music" && appMode !== "music" && (
                  <button
                    type="button"
                    role="menuitem"
                    className="hm-sb-ctx-item"
                    onClick={() => {
                      const target = ctxMenu.node;
                      setCtxMenu(null);
                      onWatermarkFolder({
                        rootId: target.rootId,
                        subfolder: target.isVirtualRoot ? "" : target.path,
                        name: target.name,
                      });
                    }}
                  >
                    <Sparkles size={13} />
                    <span>Watermark this Folder…</span>
                  </button>
                )}

                {!ctxMenu.node.isVirtualRoot && (() => {
                  const targetKey =
                    ctxMenu.node.scopedPath || `${ctxMenu.node.rootId}::${ctxMenu.node.path}`;
                  const isHidden = resolveEffectiveRule(
                    targetKey,
                    folderRules?.hide,
                    ctxMenu.node.rootId
                  ).effective;
                  const isMuted = resolveEffectiveRule(
                    targetKey,
                    folderRules?.mute,
                    ctxMenu.node.rootId
                  ).effective;
                  const bothActive = isHidden && isMuted;
                  return (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className="hm-sb-ctx-item"
                        onClick={() =>
                          applyFolderRuleAction(
                            ctxMenu.node,
                            { hide: !isHidden },
                            isHidden
                              ? `Unhid "${ctxMenu.node.name}" in tree`
                              : `Hid "${ctxMenu.node.name}" from tree`
                          )
                        }
                      >
                        {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                        <span>{isHidden ? "Unhide in Tree" : "Hide from Tree"}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="hm-sb-ctx-item"
                        onClick={() =>
                          applyFolderRuleAction(
                            ctxMenu.node,
                            { mute: !isMuted },
                            isMuted
                              ? `Unmuted "${ctxMenu.node.name}" in feed`
                              : `Muted "${ctxMenu.node.name}" from feed`
                          )
                        }
                      >
                        <Ban size={13} />
                        <span>{isMuted ? "Unmute from Feed" : "Mute from Feed"}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="hm-sb-ctx-item"
                        onClick={() =>
                          applyFolderRuleAction(
                            ctxMenu.node,
                            bothActive ? { hide: false, mute: false } : { hide: true, mute: true },
                            bothActive
                              ? `Unmuted & unhid "${ctxMenu.node.name}"`
                              : `Muted & hid "${ctxMenu.node.name}"`
                          )
                        }
                      >
                        {bothActive ? <Eye size={13} /> : <ShieldOff size={13} />}
                        <span>{bothActive ? "Unmute & Unhide" : "Mute & Hide"}</span>
                      </button>
                    </>
                  );
                })()}

                {!ctxMenu.node.isVirtualRoot && onDeleteFolder && (
                  <>
                    <div className="hm-sb-ctx-sep" />
                    <button
                      type="button"
                      role="menuitem"
                      className="hm-sb-ctx-item is-danger"
                      onClick={() => handleRequestDeleteFolder(ctxMenu.node)}
                    >
                      <Trash2 size={13} />
                      <span>
                        {ctxMenu.node.totalCount > 0
                          ? "Send Folder to Recycle Bin…"
                          : (ctxMenu.node.children?.length || 0) > 0
                          ? "Delete Folder…"
                          : "Delete Empty Folder"}
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}

            {pendingDeleteNode?.node && (
              <div
                className="hm-unsaved-backdrop"
                role="dialog"
                aria-modal="true"
                aria-labelledby="hm-del-folder-title"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget && !deletingFolder) {
                    setPendingDeleteNode(null);
                  }
                }}
              >
                <div className="hm-root-modal is-warn" onClick={(e) => e.stopPropagation()}>
                  <div className="hm-root-modal-head">
                    <div className="hm-root-modal-title-wrap">
                      <div className="hm-unsaved-icon">
                        <AlertTriangle size={16} />
                      </div>
                      <div>
                        <h3 id="hm-del-folder-title">Send Folder to Recycle Bin?</h3>
                        <p>
                          <Folder size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
                          <strong>{pendingDeleteNode.node.path}</strong>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="hm-icon-btn sm"
                      disabled={deletingFolder}
                      onClick={() => setPendingDeleteNode(null)}
                      aria-label="Cancel"
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="hm-root-modal-body">
                    <div className="hm-remove-safe-note">
                      {pendingDeleteNode.node.totalCount > 0 ? (
                        <>
                          This folder contains{" "}
                          <strong>
                            {pendingDeleteNode.node.totalCount} renders (
                            {formatCompactFolderSize(pendingDeleteNode.node.totalSizeMb)})
                          </strong>
                        </>
                      ) : (
                        <>
                          This folder has 0 gallery renders, but isn&apos;t empty on disk — it
                          contains{" "}
                          <strong>
                            {(() => {
                              const parts = [];
                              if (pendingDeleteNode.dirCount > 0) {
                                parts.push(
                                  `${pendingDeleteNode.dirCount} subfolder${
                                    pendingDeleteNode.dirCount === 1 ? "" : "s"
                                  }`
                                );
                              }
                              if (pendingDeleteNode.fileCount > 0) {
                                parts.push(
                                  `${pendingDeleteNode.fileCount} non-gallery file${
                                    pendingDeleteNode.fileCount === 1 ? "" : "s"
                                  }`
                                );
                              }
                              const head =
                                parts.length > 0
                                  ? parts.join(", ")
                                  : `${pendingDeleteNode.entryCount || "some"} item(s)`;
                              const sample =
                                pendingDeleteNode.sampleEntries?.length > 0
                                  ? ` (${pendingDeleteNode.sampleEntries.join(", ")})`
                                  : "";
                              return `${head}${sample}`;
                            })()}
                          </strong>
                        </>
                      )}
                      . It will be moved cleanly to the <strong>Windows Recycle Bin</strong> (not
                      permanently erased), so you can restore it anytime.
                    </div>
                  </div>

                  <div className="hm-unsaved-actions" style={{ padding: "0 18px 16px" }}>
                    <button
                      type="button"
                      className="hm-btn"
                      disabled={deletingFolder}
                      onClick={() => setPendingDeleteNode(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="hm-btn hm-btn-discard"
                      disabled={deletingFolder}
                      onClick={handleConfirmDeleteFolder}
                      autoFocus
                    >
                      <Trash2 size={13} />{" "}
                      {deletingFolder ? "Moving to Recycle Bin…" : "Send to Recycle Bin"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>,
          document.body
        )
      : null;

  if (isStatic) {
    return (
      <>
        {panelBody}
        {overlays}
      </>
    );
  }

  return (
    <>
      <div
        ref={sensorRef}
        className={`hm-sb-edge-sensor side-${side}`}
        onMouseEnter={scheduleHoverOpen}
        onMouseLeave={scheduleHoverClose}
        title="Hover to open Folder Tree"
      >
        <div className="hm-sb-edge-pill" />
      </div>
      {panelBody}
      {overlays}
    </>
  );
}
