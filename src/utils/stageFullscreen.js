import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Coordinates true borderless monitor fullscreen across Browser (`requestFullscreen`)
 * and Standalone Desktop (`pywebview` + `/api/desktop-fullscreen` Win32 bridge)
 * so Slideshow, Table Pile, and Screensaver hide window chrome and Windows taskbar.
 */
export function useStageFullscreen(stageRef, { escapeDisabled = false } = {}) {
  const [nativeFs, setNativeFs] = useState(false);
  const [desktopFs, setDesktopFs] = useState(false);
  const desktopFsOwnedRef = useRef(false);

  const isFullscreen = nativeFs || desktopFs;

  const getFsTarget = useCallback(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return null;
    return stageEl.parentElement?.classList?.contains("cb-stage-frame")
      ? stageEl.parentElement
      : stageEl;
  }, [stageRef]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const stageEl = stageRef.current;
    const frameEl =
      stageEl?.parentElement?.classList?.contains("cb-stage-frame")
        ? stageEl.parentElement
        : null;
    if (frameEl) frameEl.classList.toggle("is-true-fs-host", isFullscreen);
    document.documentElement.classList.toggle("hm-stage-true-fs", isFullscreen);
    return () => {
      frameEl?.classList?.remove("is-true-fs-host");
      document.documentElement.classList.remove("hm-stage-true-fs");
    };
  }, [stageRef, isFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      const fsTarget = getFsTarget();
      setNativeFs(Boolean(fsTarget && document.fullscreenElement === fsTarget));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      if (desktopFsOwnedRef.current) {
        desktopFsOwnedRef.current = false;
        fetch("/api/desktop-fullscreen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fullscreen: false }),
        }).catch(() => {});
      }
    };
  }, [getFsTarget]);

  const exitFullscreen = useCallback(async () => {
    setDesktopFs(false);
    const fsTarget = getFsTarget();
    if (fsTarget && document.fullscreenElement === fsTarget) {
      try {
        await document.exitFullscreen?.();
      } catch {}
    }
    if (desktopFsOwnedRef.current) {
      desktopFsOwnedRef.current = false;
      fetch("/api/desktop-fullscreen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullscreen: false }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.ok) window.dispatchEvent(new CustomEvent("hm:desktop-fs-sync", { detail: Boolean(d.fullscreen) }));
        })
        .catch(() => {});
    }
  }, [getFsTarget]);

  const enterFullscreen = useCallback(async () => {
    const el = stageRef.current;
    const fsTarget = getFsTarget();
    if (!el || !fsTarget) return;

    if (typeof window !== "undefined" && window.pywebview) {
      setDesktopFs(true);
      desktopFsOwnedRef.current = true;
      try {
        const res = await fetch("/api/desktop-fullscreen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fullscreen: true }),
        });
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (data?.ok) {
          desktopFsOwnedRef.current = !data.already_fullscreen;
          window.dispatchEvent(new CustomEvent("hm:desktop-fs-sync", { detail: Boolean(data.fullscreen) }));
          return;
        }
      } catch {}
      desktopFsOwnedRef.current = false;
    }

    const alreadyFillingScreen =
      typeof window !== "undefined" &&
      window.screen?.width > 0 &&
      window.innerWidth >= window.screen.width - 2 &&
      window.innerHeight >= window.screen.height - 2;

    if (alreadyFillingScreen) {
      setDesktopFs(true);
      return;
    }

    try {
      await fsTarget.requestFullscreen?.();
    } catch {
      setDesktopFs(true);
    }
  }, [stageRef, getFsTarget]);

  const toggleFullscreen = useCallback(async () => {
    if (isFullscreen) {
      await exitFullscreen();
    } else {
      await enterFullscreen();
    }
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  // Allow Esc to exit pure Desktop/overlay fullscreen cleanly when no modal/menu sits above it
  useEffect(() => {
    if (!desktopFs || escapeDisabled) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[data-radial-root="true"], .lb-root, [role="dialog"], .hm-note-popover, .hm-note-backdrop, .hm-wm-backdrop, .hm-rb-root, .hm-purg-confirm-backdrop, .hm-unsaved-backdrop, .hm-themed-menu')) return;
      e.preventDefault();
      e.stopPropagation();
      exitFullscreen();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [desktopFs, escapeDisabled, exitFullscreen]);

  return {
    isFullscreen,
    toggleFullscreen,
    enterFullscreen,
    exitFullscreen,
  };
}
