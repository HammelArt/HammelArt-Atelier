/**
 * Auto Burst / Seed-Run Stacking helpers.
 *
 * Groups same-folder renders sharing the exact same non-empty normalized prompt
 * into a single collapsed cover tile with `_stackKey`, `_stackItems`, `_stackCount`,
 * and optional user-assigned `_stackName`.
 */

export const STACK_NAMES_STORAGE_KEY = "argon_cb_stack_names_v1";

function itemStableKey(it) {
  if (!it) return "";
  if (it.root_id && it.path) return `${it.root_id}::${it.path}`;
  const rel = `${it.subfolder || ""}/${it.filename || ""}`;
  if (it.root_id && it.root_id !== "root_1") return `${it.root_id}::${rel}`;
  return rel;
}

export function normFolder(sub) {
  const s = String(sub || "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  return s === "." || s === "(Root)" ? "" : s;
}

/**
 * Normalize a raw generation prompt for burst grouping.
 * Collapses whitespace and lowercases so identical multi-seed runs match cleanly.
 */
export function normalizePromptForStack(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Deterministic folder + normalized-prompt key for a render.
 * Returns "" when the render has no valid prompt (never grouped).
 */
export function getBurstStackKey(it) {
  const normPrompt = normalizePromptForStack(it?.raw_prompt);
  if (!normPrompt || normPrompt.length < 4) return "";
  const folderScope = `${it?.root_id || "root_1"}::${normFolder(it?.subfolder)}`;
  return `${folderScope}\u0000${normPrompt}`;
}

export function makeMovedStackKey(rootId, subfolder, rawPrompt) {
  const normPrompt = normalizePromptForStack(rawPrompt);
  if (!normPrompt || normPrompt.length < 4) return "";
  return `${rootId || "root_1"}::${normFolder(subfolder)}\u0000${normPrompt}`;
}

export function loadStackNames() {
  try {
    const raw = window.localStorage.getItem(STACK_NAMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveStackNames(map) {
  try {
    window.localStorage.setItem(STACK_NAMES_STORAGE_KEY, JSON.stringify(map || {}));
  } catch {}
}

/**
 * Migrates custom stack names when ALL items of a named stack move together
 * from one folder to another (leaving 0 members behind in the source folder).
 */
export function migrateMovedStackNames(prevNames, movedItems, targetRootId, targetSubfolder, allItems) {
  if (!prevNames || !Object.keys(prevNames).length || !Array.isArray(movedItems) || !movedItems.length) {
    return prevNames;
  }
  const movedKeys = new Set();
  const byOldStack = new Map();
  for (let i = 0; i < movedItems.length; i++) {
    const it = movedItems[i];
    const sk = getBurstStackKey(it);
    if (!sk) continue;
    movedKeys.add(itemStableKey(it));
    if (!byOldStack.has(sk)) byOldStack.set(sk, it.raw_prompt || "");
  }
  if (!byOldStack.size) return prevNames;

  // Count how many members of each touched stack stay behind in the source folder
  const remainingOldStacks = new Set();
  for (let i = 0; i < (allItems || []).length; i++) {
    const it = allItems[i];
    if (movedKeys.has(itemStableKey(it))) continue;
    const sk = getBurstStackKey(it);
    if (sk && byOldStack.has(sk)) {
      remainingOldStacks.add(sk);
    }
  }

  let changed = false;
  const next = { ...prevNames };
  for (const [oldSk, rawPrompt] of byOldStack.entries()) {
    const label = next[oldSk];
    if (!label || remainingOldStacks.has(oldSk)) continue;
    const newSk = makeMovedStackKey(targetRootId, targetSubfolder, rawPrompt);
    if (!newSk || newSk === oldSk) continue;
    if (!next[newSk]) {
      next[newSk] = label;
    }
    delete next[oldSk];
    changed = true;
  }
  return changed ? next : prevNames;
}

/**
 * Collapse same-folder renders with identical non-empty `raw_prompt`
 * into representative stack covers.
 *
 * Cover priority: Pinned (`pinSet`) > Favorited (`favSet`) > first item under current sort.
 * Preserves sort position by placing each stack at the first encountered member slot.
 */
export function collapseBurstStacks(items, { pinSet, favSet, stackNames } = {}) {
  if (!Array.isArray(items) || items.length < 2) return items || [];

  const groups = new Map();
  const entries = [];

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const groupKey = getBurstStackKey(it);
    if (!groupKey) {
      entries.push({ single: it });
      continue;
    }

    let grp = groups.get(groupKey);
    if (!grp) {
      grp = [];
      groups.set(groupKey, grp);
      entries.push({ groupKey });
    }
    grp.push(it);
  }

  const out = [];
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    if (e.single) {
      out.push(e.single);
      continue;
    }
    const grp = groups.get(e.groupKey);
    if (!grp || grp.length === 0) continue;
    if (grp.length === 1) {
      out.push(grp[0]);
      continue;
    }

    // Pick best representative cover: Pinned > Favorited > first item
    let cover = grp[0];
    let bestScore = -1;
    for (let j = 0; j < grp.length; j += 1) {
      const candidate = grp[j];
      const key = itemStableKey(candidate);
      const score = pinSet?.has(key) ? 2 : favSet?.has(key) ? 1 : 0;
      if (score > bestScore) {
        bestScore = score;
        cover = candidate;
        if (score === 2) break;
      }
    }

    out.push({
      ...cover,
      _stackKey: e.groupKey,
      _stackItems: grp,
      _stackCount: grp.length,
      _stackName: stackNames?.[e.groupKey] || "",
    });
  }

  return out;
}
