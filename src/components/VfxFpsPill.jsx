import React from "react";
import { useVfxPerfMonitor } from "../utils/vfxPerfMonitor";

export const VfxFpsPill = React.memo(function VfxFpsPill() {
  const perf = useVfxPerfMonitor();
  if (!perf.enabled) return null;

  const fps = perf.fps || 0;
  const healthCls = fps === 0 ? "" : fps >= 50 ? "is-good" : fps >= 35 ? "is-warn" : "is-low";

  return (
    <div
      className={`hm-vfx-fps-pill ${healthCls}`}
      title={`Live Frame Rate: ${fps} FPS (${perf.frameMs.toFixed(1)} ms/frame, ${perf.tiles} visible tiles, ${perf.logCount} log entries)`}
      aria-live="off"
    >
      <span className="hm-vfx-fps-dot" />
      <span className="hm-vfx-fps-num">{fps || "--"}</span>
      <span className="hm-vfx-fps-unit">FPS</span>
      <span className="hm-vfx-fps-sep">·</span>
      <span className="hm-vfx-fps-tiles">{perf.tiles}t</span>
    </div>
  );
});
