import React, { useEffect } from "react";
import { Activity, AlertTriangle, Globe, Palette, Power, RotateCcw, Shield, SlidersHorizontal, Sparkles, Trash2, Zap } from "lucide-react";
import {
  getRotationSecsPerTheme,
  matchVfxQuickPreset,
  PIPE_OPTIONS,
  rhythmBrain,
  useRhythmBrainConfig,
  VFX_QUICK_PRESETS,
  VFX_STAGE_MODES,
  VFX_TARGET_DEFS,
} from "../utils/rhythmBrain";
import { useVfxPerfMonitor, vfxPerfMonitor } from "../utils/vfxPerfMonitor";
import ThemedSelect from "./ThemedSelect";

const VfxPerfFooter = React.memo(function VfxPerfFooter() {
  const perf = useVfxPerfMonitor();
  useEffect(() => {
    vfxPerfMonitor.refreshCount();
  }, []);

  return (
    <div className="hm-vfx-perf-footer">
      <div className="hm-vfx-perf-left">
        <Activity size={12} />
        <div className="hm-vfx-perf-text">
          <span>FPS &amp; Perf Log</span>
          <small>
            {perf.enabled
              ? `Stage HUD live · ${perf.logCount} logged`
              : `${perf.logCount} logged entries`}
          </small>
        </div>
      </div>
      <div className="hm-vfx-perf-actions">
        <button
          type="button"
          className="hm-wm-btn is-danger"
          disabled={perf.logCount === 0}
          onClick={() => vfxPerfMonitor.clearLog()}
          title="Delete saved VisualFX performance log"
        >
          <Trash2 size={11} />
          <span>Clear{perf.logCount > 0 ? ` (${perf.logCount})` : ""}</span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={perf.enabled}
          aria-label="FPS Monitor and Performance Log enabled"
          className={`hm-wm-switch ${perf.enabled ? "is-on" : ""}`}
          onClick={() => vfxPerfMonitor.setEnabled(!perf.enabled)}
          title="Show top-left FPS pill and record performance timeline"
        >
          <span />
        </button>
      </div>
    </div>
  );
});

export function VisualFxPatchPanel({ compact = false, singleColumn = false, dense = false }) {
  const { masterPower, velvetGuard, velvetAmount = 0.7, patch, patchStore, activeStageMode, isCustom } = useRhythmBrainConfig();
  const modeMeta = VFX_STAGE_MODES.find((m) => m.id === activeStageMode) || VFX_STAGE_MODES[0];
  const visualsLive = Boolean(masterPower && patch.enabled);
  const rot = patch.themeRotation || { enabled: false, speed: 0.35 };
  const rotSecsPerTheme = getRotationSecsPerTheme(rot.speed ?? 0.35);
  const activeQuickPresetId = matchVfxQuickPreset(patch);

  return (
    <div
      className={`hm-vfx-patch-wrap ${compact ? "is-compact" : ""} ${
        singleColumn ? "is-single-col" : ""
      } ${dense ? "is-dense" : ""}`}
    >
      <div className="hm-vfx-patch-head">
        <div className="hm-vfx-patch-title">
          <Sparkles size={13} />
          <span>VisualFX</span>
        </div>

        {dense ? (
          <div className="hm-vfx-scope-seg is-inline" role="group" aria-label="VisualFX mode profile scope">
            <button
              type="button"
              className={`hm-vfx-scope-btn ${!isCustom ? "is-active" : ""}`}
              onClick={() => rhythmBrain.setModeCustom(activeStageMode, false)}
              title="Link this mode to the shared Global profile"
            >
              <Globe size={11} />
              <span>Global</span>
            </button>
            <button
              type="button"
              className={`hm-vfx-scope-btn ${isCustom ? "is-active" : ""}`}
              onClick={() => rhythmBrain.setModeCustom(activeStageMode, true)}
              title={`Decouple ${modeMeta.label} into its own independent VisualFX settings`}
            >
              <SlidersHorizontal size={11} />
              <span>Custom · {modeMeta.label}</span>
            </button>
          </div>
        ) : null}

        <div className="hm-vfx-patch-head-actions">
          <button
            type="button"
            className="hm-wm-btn"
            onClick={() => rhythmBrain.resetPatch(activeStageMode)}
            title={
              isCustom
                ? `Reset ${modeMeta.label} custom targets to defaults`
                : "Reset Global shared targets to defaults"
            }
          >
            <RotateCcw size={11} />
            <span>Reset</span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={patch.enabled}
            aria-label="Master VisualFX enabled"
            className={`hm-wm-switch ${patch.enabled ? "is-on" : ""}`}
            onClick={() => rhythmBrain.setMasterEnabled(!patch.enabled, activeStageMode)}
            title={
              patch.enabled
                ? `Mute Music-Reactive Visuals (${isCustom ? modeMeta.label : "Global"})`
                : `Enable Music-Reactive Visuals (${isCustom ? modeMeta.label : "Global"})`
            }
          >
            <span />
          </button>
        </div>
      </div>

      {/* Mode Scope Switcher: Global (Shared) vs Custom (<Active Mode>) */}
      {!dense ? (
        <div className="hm-vfx-scope-bar">
          <div className="hm-vfx-scope-top">
            <div className="hm-vfx-scope-seg" role="group" aria-label="VisualFX mode profile scope">
              <button
                type="button"
                className={`hm-vfx-scope-btn ${!isCustom ? "is-active" : ""}`}
                onClick={() => rhythmBrain.setModeCustom(activeStageMode, false)}
                title="Link this mode to the shared Global profile"
              >
                <Globe size={11} />
                <span>Global</span>
              </button>
              <button
                type="button"
                className={`hm-vfx-scope-btn ${isCustom ? "is-active" : ""}`}
                onClick={() => rhythmBrain.setModeCustom(activeStageMode, true)}
                title={`Decouple ${modeMeta.label} into its own independent VisualFX settings`}
              >
                <SlidersHorizontal size={11} />
                <span>Custom · {modeMeta.label}</span>
              </button>
            </div>
            {!compact ? (
              <span className={`hm-vfx-scope-note ${isCustom ? "is-custom" : ""}`}>
                {isCustom ? `Isolated to ${modeMeta.label}` : "Shared across Global modes"}
              </span>
            ) : null}
          </div>

          <div className="hm-vfx-scope-chips" aria-label="Mode linkage status">
            {VFX_STAGE_MODES.map((m) => {
              const hasOverride = Boolean(patchStore?.overrides?.[m.id]);
              const isCurrent = m.id === activeStageMode;
              return (
                <span
                  key={m.id}
                  className={`hm-vfx-scope-chip ${hasOverride ? "is-custom" : "is-global"} ${
                    isCurrent ? "is-current" : ""
                  }`}
                  title={`${m.label}: ${hasOverride ? "Custom Override" : "Linked to Global"}${
                    isCurrent ? " (Active)" : ""
                  }`}
                >
                  <span className="hm-vfx-scope-dot" />
                  <span>{m.short}</span>
                </span>
              );
            })}
          </div>
        </div>
      ) : null}

      {!masterPower ? (
        <div className="hm-vfx-master-muted-banner">
          <span>
            <Power size={11} /> Master Power Off — All modes &amp; color rotation muted
          </span>
          <button
            type="button"
            className="hm-wm-btn is-primary"
            onClick={() => rhythmBrain.setMasterPower(true)}
          >
            Turn All On
          </button>
        </div>
      ) : null}

      {/* Quick Presets (Eco -> Full Studio) */}
      <div className={`hm-vfx-presets-card ${!visualsLive ? "is-muted" : ""}`}>
        <div className="hm-vfx-presets-head">
          <span className="hm-vfx-presets-title">
            <Zap size={11} />
            <strong>Quick Presets</strong>
          </span>
          <span className="hm-vfx-presets-sub">
            {activeQuickPresetId === "custom" ? "Custom mix" : isCustom ? modeMeta.label : "Global"}
          </span>
        </div>
        <div className="hm-vfx-presets-grid" role="group" aria-label="VisualFX quick presets">
          {VFX_QUICK_PRESETS.map((preset) => {
            const isActivePreset = activeQuickPresetId === preset.id;
            const isHeavy = preset.tier === "heavy";
            return (
              <button
                key={preset.id}
                type="button"
                className={`hm-vfx-preset-btn is-${preset.tier} ${isActivePreset ? "is-active" : ""}`}
                onClick={() => rhythmBrain.applyQuickPreset(preset.id, activeStageMode)}
                title={preset.hint}
              >
                <span className="hm-vfx-preset-name">{preset.label}</span>
                <span className="hm-vfx-preset-badge">
                  {isHeavy ? <AlertTriangle size={9} /> : null}
                  {preset.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Transient Feel: Raw Club Punch vs Velvet Smoothing + Depth */}
      <div className={`hm-vfx-feel-card ${velvetGuard ? "is-velvet" : ""} ${!visualsLive ? "is-muted" : ""}`}>
        <div className="hm-vfx-feel-top">
          <div className="hm-vfx-rotation-label">
            {velvetGuard ? <Shield size={12} /> : <Zap size={12} />}
            <div>
              <strong>Transient Feel</strong>
              {!compact && !dense ? (
                <span>
                  {velvetGuard
                    ? "Velvet cushions sharp beat spikes & keeps a soft resting glow"
                    : "Raw reacts instantaneously to every kick & snare transient"}
                </span>
              ) : null}
            </div>
          </div>
          <div className="hm-vfx-feel-seg" role="group" aria-label="VisualFX transient feel">
            <button
              type="button"
              className={`hm-vfx-feel-btn ${!velvetGuard ? "is-active" : ""}`}
              onClick={() => rhythmBrain.setVelvetGuard(false)}
              title="Raw Punch: Instantaneous beat response with fast falloff"
            >
              <Zap size={10} />
              <span>Raw</span>
            </button>
            <button
              type="button"
              className={`hm-vfx-feel-btn ${velvetGuard ? "is-active" : ""}`}
              onClick={() => rhythmBrain.setVelvetGuard(true)}
              title="Velvet Smoothing: Soft slew-rate limiting & warm resting floor"
            >
              <Shield size={10} />
              <span>Velvet</span>
            </button>
          </div>
        </div>

        <label className="hm-vfx-slider">
          <span className="hm-vfx-slider-top">
            <span>Velvet Smoothing</span>
            <strong>
              {velvetGuard ? `${Math.round(velvetAmount * 100)}%` : "Bypassed (Raw)"}
            </strong>
          </span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            disabled={!velvetGuard}
            value={velvetAmount}
            onChange={(e) => rhythmBrain.setVelvetAmount(parseFloat(e.target.value))}
          />
        </label>
      </div>

      {/* Theme Color Rotation: Smooth OKLab cycling across all Atelier color themes */}
      <div className={`hm-vfx-rotation-card ${rot.enabled ? "is-on" : ""} ${!visualsLive ? "is-muted" : ""}`}>
        <div className="hm-vfx-rotation-top">
          <div className="hm-vfx-rotation-label">
            <Palette size={12} />
            <div>
              <strong>Theme Color Rotation</strong>
              {!compact && !dense ? (
                <span>Smoothly grades through all Atelier accent themes while playing</span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(rot.enabled)}
            aria-label="Theme Color Rotation enabled"
            className={`hm-wm-switch ${rot.enabled ? "is-on" : ""}`}
            onClick={() =>
              rhythmBrain.setThemeRotation({ enabled: !rot.enabled }, activeStageMode)
            }
            title="Continuously morph between all Atelier color themes while VisualFX are active (heavy on dense grids)"
          >
            <span />
          </button>
        </div>

        <label className="hm-vfx-slider">
          <span className="hm-vfx-slider-top">
            <span>Cycle Speed</span>
            <strong>
              {Math.round((rot.speed ?? 0.35) * 100)}% · ~{rotSecsPerTheme}s/theme
            </strong>
          </span>
          <input
            type="range"
            min={0.05}
            max={1}
            step={0.05}
            disabled={!rot.enabled}
            value={rot.speed ?? 0.35}
            onChange={(e) =>
              rhythmBrain.setThemeRotation(
                { speed: parseFloat(e.target.value) },
                activeStageMode
              )
            }
          />
        </label>
      </div>

      <div className={`hm-vfx-patch-grid ${!visualsLive ? "is-muted" : ""}`}>
        {VFX_TARGET_DEFS.map((def) => {
          const cfg = patch.targets?.[def.id];
          if (!cfg) return null;
          return (
            <div
              key={def.id}
              className={`hm-vfx-patch-card ${cfg.enabled ? "is-on" : ""}`}
              title={def.hint}
            >
              <div className="hm-vfx-patch-card-top">
                <div className="hm-vfx-patch-card-name">
                  <strong>{def.label}</strong>
                  {!compact && !dense ? <span>{def.hint}</span> : null}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.enabled}
                  aria-label={`${def.label} enabled`}
                  className={`hm-wm-switch ${cfg.enabled ? "is-on" : ""}`}
                  onClick={() =>
                    rhythmBrain.updateTarget(def.id, { enabled: !cfg.enabled }, activeStageMode)
                  }
                >
                  <span />
                </button>
              </div>

              <div className="hm-vfx-pipe-pills" role="group" aria-label={`${def.label} source pipe`}>
                {PIPE_OPTIONS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!cfg.enabled}
                    className={`hm-wm-btn hm-vfx-pipe-btn ${cfg.pipe === p.id ? "is-primary" : ""}`}
                    onClick={() =>
                      rhythmBrain.updateTarget(def.id, { pipe: p.id }, activeStageMode)
                    }
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {def.options?.length ? (
                <div className="hm-vfx-variant-row">
                  <ThemedSelect
                    value={cfg.variant || def.options[0].value}
                    options={def.options}
                    disabled={!cfg.enabled}
                    className={`hm-vfx-variant-select ${!cfg.enabled ? "is-disabled" : ""}`}
                    onChange={(nextVal) =>
                      rhythmBrain.updateTarget(def.id, { variant: nextVal }, activeStageMode)
                    }
                  />
                </div>
              ) : null}

              <div className="hm-vfx-patch-sliders">
                <label className="hm-vfx-slider">
                  <span className="hm-vfx-slider-top">
                    <span>Intensity</span>
                    <strong>{Math.round((cfg.intensity || 0) * 100)}%</strong>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    disabled={!cfg.enabled}
                    value={cfg.intensity ?? 0.5}
                    onChange={(e) =>
                      rhythmBrain.updateTarget(
                        def.id,
                        { intensity: parseFloat(e.target.value) },
                        activeStageMode
                      )
                    }
                  />
                </label>

                {def.secondary ? (
                  <label className="hm-vfx-slider">
                    <span className="hm-vfx-slider-top">
                      <span>{def.secondary.label}</span>
                      <strong>{def.secondary.fmt(cfg[def.secondary.key])}</strong>
                    </span>
                    <input
                      type="range"
                      min={def.secondary.min}
                      max={def.secondary.max}
                      step={def.secondary.step}
                      disabled={!cfg.enabled}
                      value={cfg[def.secondary.key]}
                      onChange={(e) =>
                        rhythmBrain.updateTarget(
                          def.id,
                          {
                            [def.secondary.key]: parseFloat(e.target.value),
                          },
                          activeStageMode
                        )
                      }
                    />
                  </label>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {!dense ? <VfxPerfFooter /> : null}
    </div>
  );
}
