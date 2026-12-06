// Lightweight in-memory ring-buffer breadcrumb logger + crash report builder.
// Zero disk/localStorage writes during normal operation; only serializes on an actual error.

const MAX_BREADCRUMBS = 80;
const CRASH_STORAGE_KEY = "hm_last_crash_v1";
const _ring = [];
let _hooksInstalled = false;

function _nowTime() {
  try {
    return new Date().toISOString().slice(11, 23);
  } catch {
    return "";
  }
}

export function logBreadcrumb(tag, detail = "") {
  try {
    _ring.push({
      t: _nowTime(),
      tag: String(tag || "evt"),
      detail: detail ? String(detail).slice(0, 140) : "",
    });
    if (_ring.length > MAX_BREADCRUMBS) {
      _ring.splice(0, _ring.length - MAX_BREADCRUMBS);
    }
  } catch {
    // Never let diagnostics throw
  }
}

export function getBreadcrumbs(limit = 30) {
  return _ring.slice(-Math.max(1, limit));
}

export function recordCrash(error, info = null, source = "react") {
  const errObj =
    error instanceof Error
      ? error
      : new Error(typeof error === "string" ? error : String(error || "Unknown error"));
  const payload = {
    at: new Date().toISOString(),
    source,
    name: errObj.name || "Error",
    message: errObj.message || String(error || "Unknown error"),
    stack: String(errObj.stack || "").slice(0, 4000),
    componentStack: String(info?.componentStack || "").slice(0, 2500),
    viewport:
      typeof window !== "undefined"
        ? `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio || 1}x`
        : "unknown",
    desktop: typeof window !== "undefined" && Boolean(window.pywebview),
    breadcrumbs: getBreadcrumbs(30),
  };
  try {
    window.localStorage.setItem(CRASH_STORAGE_KEY, JSON.stringify(payload));
  } catch {}
  try {
    console.error("[HammelArt Crash]", payload);
  } catch {}
  return payload;
}

export function formatCrashReport(crash) {
  if (!crash) return "";
  const lines = [
    `HammelArt Atelier Crash Report (${crash.at || ""})`,
    `Source: ${crash.source || "react"} | Desktop: ${crash.desktop ? "yes" : "no"} | Viewport: ${crash.viewport || "?"}`,
    `Error: ${crash.name || "Error"}: ${crash.message || ""}`,
  ];
  if (crash.stack) {
    lines.push("", "Stack:", crash.stack);
  }
  if (crash.componentStack) {
    lines.push("", "Component Stack:", crash.componentStack);
  }
  if (Array.isArray(crash.breadcrumbs) && crash.breadcrumbs.length > 0) {
    lines.push("", "Recent Breadcrumbs:");
    for (const b of crash.breadcrumbs) {
      lines.push(`  [${b.t}] ${b.tag}${b.detail ? `: ${b.detail}` : ""}`);
    }
  }
  return lines.join("\n");
}

export function installGlobalErrorHooks() {
  if (_hooksInstalled || typeof window === "undefined") return;
  _hooksInstalled = true;
  window.addEventListener("error", (ev) => {
    const err = ev?.error || ev?.message || "Uncaught window error";
    logBreadcrumb("window.error", typeof err === "string" ? err : err?.message || "");
    recordCrash(err, null, "window.error");
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const reason = ev?.reason || "Unhandled promise rejection";
    logBreadcrumb("unhandledrejection", typeof reason === "string" ? reason : reason?.message || "");
    recordCrash(reason, null, "unhandledrejection");
  });
}
