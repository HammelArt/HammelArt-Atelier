import { parseScopedFolderPath, toScopedPath } from "./folderTree";

export const FOLDER_RULES_KEY = "argon_cb_folder_rules_v1";
export const LEGACY_HIDDEN_FOLDERS_KEY = "argon_cb_hidden_folders_v1";

/**
 * Load persisted folder hide/mute rule maps from localStorage, migrating legacy hidden-folders list cleanly.
 * @returns {{ hide: Record<string, boolean>, mute: Record<string, boolean> }}
 */
export function loadFolderRules() {
  try {
    const raw = window.localStorage.getItem(FOLDER_RULES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const sanitizeMap = (m) => {
          const out = {};
          if (m && typeof m === "object") {
            for (const [k, v] of Object.entries(m)) {
              if (k && typeof v === "boolean") out[String(k)] = v;
            }
          }
          return out;
        };
        return {
          hide: sanitizeMap(parsed.hide),
          mute: sanitizeMap(parsed.mute),
        };
      }
    }
    const legacyRaw = window.localStorage.getItem(LEGACY_HIDDEN_FOLDERS_KEY);
    if (legacyRaw) {
      const arr = JSON.parse(legacyRaw);
      if (Array.isArray(arr)) {
        const hide = {};
        for (const k of arr) {
          if (k) hide[String(k)] = true;
        }
        return { hide, mute: {} };
      }
    }
  } catch {}
  return { hide: {}, mute: {} };
}

/**
 * Persist folder hide/mute rule maps to localStorage.
 * @param {{ hide?: Record<string, boolean>, mute?: Record<string, boolean> }} rules
 */
export function saveFolderRules(rules) {
  try {
    window.localStorage.setItem(
      FOLDER_RULES_KEY,
      JSON.stringify({
        hide: rules?.hide || {},
        mute: rules?.mute || {},
      })
    );
  } catch {}
}

/**
 * Walk from a scoped folder path up through its ancestors to resolve the deepest explicit rule.
 * @param {string} rawScopedPath
 * @param {Record<string, boolean>} ruleMap
 * @param {string} [defaultRootId="root_1"]
 * @returns {{ effective: boolean, owner: string | null, inherited: boolean, isExplicit: boolean }}
 */
export function resolveEffectiveRule(rawScopedPath, ruleMap, defaultRootId = "root_1") {
  if (!ruleMap || !rawScopedPath) {
    return { effective: false, owner: null, inherited: false, isExplicit: false };
  }
  const parsed = parseScopedFolderPath(rawScopedPath, defaultRootId);
  if (parsed.isRootAll || parsed.subfolder === "(Root)") {
    return { effective: false, owner: null, inherited: false, isExplicit: false };
  }
  const parts = parsed.subfolder.split("/").filter(Boolean);
  for (let i = parts.length; i >= 1; i -= 1) {
    const sub = parts.slice(0, i).join("/");
    const cand = `${parsed.rootId}::${sub}`;
    if (Object.prototype.hasOwnProperty.call(ruleMap, cand)) {
      const val = Boolean(ruleMap[cand]);
      const isSelf = i === parts.length;
      return {
        effective: val,
        owner: val ? cand : null,
        inherited: !isSelf,
        isExplicit: isSelf,
      };
    }
  }
  return { effective: false, owner: null, inherited: false, isExplicit: false };
}

function getParentScopedPath(scopedPath, defaultRootId = "root_1") {
  const parsed = parseScopedFolderPath(scopedPath, defaultRootId);
  const parts = parsed.subfolder.split("/").filter(Boolean);
  if (parts.length <= 1) return "";
  return `${parsed.rootId}::${parts.slice(0, -1).join("/")}`;
}

function updateSingleRuleMap(prevMap, scopedPath, targetBool, defaultRootId = "root_1") {
  const next = { ...(prevMap || {}) };
  const parentScoped = getParentScopedPath(scopedPath, defaultRootId);
  const parentEff = parentScoped
    ? resolveEffectiveRule(parentScoped, next, defaultRootId).effective
    : false;

  if (Boolean(targetBool) === Boolean(parentEff)) {
    delete next[scopedPath];
  } else {
    next[scopedPath] = Boolean(targetBool);
  }

  // Prune any child `false` overrides that are no longer needed once their parent becomes false,
  // or child `true` entries whose parent now enforces `true` cleanly unless needed beneath an override.
  const keys = Object.keys(next).sort((a, b) => a.length - b.length);
  for (const k of keys) {
    const p = getParentScopedPath(k, defaultRootId);
    const pEff = p ? resolveEffectiveRule(p, next, defaultRootId).effective : false;
    if (next[k] === false && !pEff) {
      delete next[k];
    }
  }
  return next;
}

/**
 * Update hide and/or mute rules on a scoped folder path with clean inheritance override semantics.
 * @param {{ hide?: Record<string, boolean>, mute?: Record<string, boolean> }} rules
 * @param {string} scopedPath
 * @param {{ hide?: boolean, mute?: boolean }} patch
 * @param {string} [defaultRootId="root_1"]
 * @returns {{ hide: Record<string, boolean>, mute: Record<string, boolean> }}
 */
export function updateFolderRulesForPath(rules, scopedPath, patch, defaultRootId = "root_1") {
  if (!scopedPath) return rules || { hide: {}, mute: {} };
  const nextHide =
    typeof patch?.hide === "boolean"
      ? updateSingleRuleMap(rules?.hide, scopedPath, patch.hide, defaultRootId)
      : { ...(rules?.hide || {}) };
  const nextMute =
    typeof patch?.mute === "boolean"
      ? updateSingleRuleMap(rules?.mute, scopedPath, patch.mute, defaultRootId)
      : { ...(rules?.mute || {}) };
  return { hide: nextHide, mute: nextMute };
}

/**
 * Remap or remove folder rules when a folder (and its subtree) is renamed or deleted.
 * @param {{ hide?: Record<string, boolean>, mute?: Record<string, boolean> }} rules
 * @param {string} oldScoped
 * @param {string | null} newScoped
 * @returns {{ hide: Record<string, boolean>, mute: Record<string, boolean> }}
 */
export function remapFolderRulesMap(rules, oldScoped, newScoped) {
  const remapOne = (prevMap) => {
    const next = {};
    const prefix = `${oldScoped}/`;
    for (const [k, v] of Object.entries(prevMap || {})) {
      if (k === oldScoped) {
        if (newScoped) next[newScoped] = v;
      } else if (k.startsWith(prefix)) {
        if (newScoped) next[`${newScoped}${k.slice(oldScoped.length)}`] = v;
      } else {
        next[k] = v;
      }
    }
    return next;
  };
  return {
    hide: remapOne(rules?.hide),
    mute: remapOne(rules?.mute),
  };
}

/**
 * Check whether an item is muted out of the current feed.
 * Muted folders block ALL content (including starred & pinned) from All, Favorites, Root(*),
 * Duplicates, Search All, Combos, Wall All/Parent feeds, and Screensaver.
 * ONLY clicking directly onto that muted folder (or an unmuted descendant inside it) opens it,
 * or toggling the temporary `bypassFolderRules` ("Show & Unmute") master switch.
 * @param {object} item
 * @param {string | object} folderSpec
 * @param {{ hide?: Record<string, boolean>, mute?: Record<string, boolean> } | null} folderRules
 * @param {{ bypassFolderRules?: boolean, searchAllFolders?: boolean, isPurgatory?: boolean }} [opts]
 * @returns {boolean}
 */
export function isItemMutedInView(item, folderSpec, folderRules, opts = {}) {
  const { bypassFolderRules = false, searchAllFolders = false, isPurgatory = false } = opts;
  if (bypassFolderRules || isPurgatory) return false;
  const muteMap = folderRules?.mute;
  if (!muteMap) return false;

  // Quick bailout if there are no active `true` mute rules at all
  let hasAnyMute = false;
  for (const v of Object.values(muteMap)) {
    if (v === true) {
      hasAnyMute = true;
      break;
    }
  }
  if (!hasAnyMute) return false;

  const rid = item?.root_id || "root_1";
  const sf = item?.subfolder || "(Root)";
  if (!sf || sf === "(Root)") return false;
  const itemScoped = `${rid}::${sf.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")}`;
  const eff = resolveEffectiveRule(itemScoped, muteMap, rid);
  if (!eff.effective || !eff.owner) return false;

  // Never allow multi-folder views, favorites, duplicates, combos, or Search All to leak muted content
  if (searchAllFolders || !folderSpec || typeof folderSpec !== "string") {
    return true;
  }
  if (
    folderSpec === "ALL" ||
    folderSpec === "__FAVORITES__" ||
    folderSpec === "__PURGATORY__" ||
    folderSpec === "__DUPLICATES__"
  ) {
    return true;
  }

  const parsedSpec = parseScopedFolderPath(folderSpec, "root_1");
  if (parsedSpec.isRootAll || parsedSpec.subfolder === "(Root)") {
    return true;
  }
  const specScoped = toScopedPath(folderSpec, "root_1");
  // Direct click on the muting owner OR on a subfolder inside that muted owner peeks cleanly!
  if (specScoped === eff.owner || specScoped.startsWith(`${eff.owner}/`)) {
    return false;
  }
  return true;
}

/**
 * Summarize active explicit hide & mute rules across both maps.
 * @param {{ hide?: Record<string, boolean>, mute?: Record<string, boolean> } | null} rules
 * @returns {{ hideCount: number, muteCount: number, totalCount: number, hasAny: boolean }}
 */
export function summarizeFolderRules(rules) {
  let hideCount = 0;
  let muteCount = 0;
  for (const v of Object.values(rules?.hide || {})) {
    if (v === true) hideCount += 1;
  }
  for (const v of Object.values(rules?.mute || {})) {
    if (v === true) muteCount += 1;
  }
  const combined = new Set();
  for (const [k, v] of Object.entries(rules?.hide || {})) if (v === true) combined.add(k);
  for (const [k, v] of Object.entries(rules?.mute || {})) if (v === true) combined.add(k);
  return {
    hideCount,
    muteCount,
    totalCount: combined.size,
    hasAny: hideCount > 0 || muteCount > 0,
  };
}
