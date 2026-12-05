import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Copy,
  Headphones,
  Lock,
  Minus,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  audioController,
  CROSSFADE_OPTIONS,
  EQ_BANDS,
  EQ_PRESETS,
  PLAYBACK_RATES,
} from "../utils/audioPlayer";
import {
  DEFAULT_VFX_TUNING,
  PIPE_META,
  rhythmBrain,
  sanitizeVfxTuning,
  updatePctTextNode,
  useRhythmBrainConfig,
} from "../utils/rhythmBrain";
import ThemedSelect from "./ThemedSelect";
import { VisualFxPatchPanel } from "./VisualFxPatchPanel";

const RACK_TAB_KEY = "hm_bp_rack_tab_v1";

function readStoredRackTab() {
  try {
    const v = window.localStorage.getItem(RACK_TAB_KEY);
    return v === "visualfx" ? "visualfx" : "dsp";
  } catch {
    return "dsp";
  }
}

function formatDb(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.05) return "0.0";
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}`;
}

function formatBalance(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) < 0.04) return "Center";
  const pct = Math.round(Math.abs(n) * 100);
  return n < 0 ? `L ${pct}%` : `R ${pct}%`;
}

function formatRate(rate) {
  const r = Number(rate) || 1;
  return `${r.toFixed(2).replace(/\.00$/, ".0").replace(/(\.\d)0$/, "$1")}×`;
}

function formatRemainingMmSs(msLeft) {
  const totalSec = Math.max(0, Math.ceil(msLeft / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

const SLEEP_OPTIONS = [
  { label: "Off", value: "off" },
  { label: "End", value: "end_of_track" },
  { label: "15m", value: 15 },
  { label: "30m", value: 30 },
  { label: "60m", value: 60 },
];

function areDspRackPropsEqual(prev, next) {
  const pp = prev.player || {};
  const np = next.player || {};
  return (
    Boolean(pp.isPlaying) === Boolean(np.isPlaying) &&
    Boolean(pp.eqEnabled) === Boolean(np.eqEnabled) &&
    pp.eqPreset === np.eqPreset &&
    pp.eqGains === np.eqGains &&
    pp.balance === np.balance &&
    pp.playbackRate === np.playbackRate &&
    pp.crossfadeSec === np.crossfadeSec &&
    Boolean(pp.monoMode) === Boolean(np.monoMode) &&
    Boolean(pp.limiterEnabled) === Boolean(np.limiterEnabled) &&
    Boolean(pp.preservesPitch) === Boolean(np.preservesPitch) &&
    pp.sleepTimerMode === np.sleepTimerMode &&
    pp.sleepTimerEndsAt === np.sleepTimerEndsAt
  );
}

export const StudioDspRack = React.memo(function StudioDspRack({ player }) {
  const [activeTab, setActiveTab] = useState(readStoredRackTab);
  const [vfxSubTab, setVfxSubTab] = useState("tuning"); // "tuning" | "patch"
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [sleepDurationMin, setSleepDurationMin] = useState(null);
  const vfxConfig = useRhythmBrainConfig();
  const vfxLedRef = useRef(null);
  const vfxBarRefs = useRef({});
  const vfxValRefs = useRef({});
  const [vfxPresetId, setVfxPresetId] = useState("");
  const [vfxNameDraft, setVfxNameDraft] = useState("");
  const [vfxRenaming, setVfxRenaming] = useState(false);
  const [vfxDirty, setVfxDirty] = useState(false);
  const [vfxBusy, setVfxBusy] = useState(false);
  const [vfxConfirmDel, setVfxConfirmDel] = useState(false);

  const switchTab = (tab) => {
    setActiveTab(tab);
    try {
      window.localStorage.setItem(RACK_TAB_KEY, tab);
    } catch {}
  };

  useEffect(() => {
    rhythmBrain.loadPresetsFromServer();
  }, []);

  useEffect(() => {
    const store = vfxConfig.store;
    if (!store?.presets?.length) return;
    if (!vfxPresetId || !store.presets.some((p) => p.id === vfxPresetId)) {
      const aid = store.active_id || store.presets[0].id;
      const found = store.presets.find((p) => p.id === aid) || store.presets[0];
      setVfxPresetId(found.id);
      setVfxNameDraft(found.name);
      setVfxDirty(false);
    }
  }, [vfxConfig.store, vfxPresetId]);

  const handleSelectVfxPreset = useCallback(
    async (id) => {
      const found = vfxConfig.store?.presets?.find((p) => p.id === id);
      if (!found) return;
      setVfxPresetId(found.id);
      setVfxNameDraft(found.name);
      setVfxDirty(false);
      setVfxRenaming(false);
      setVfxConfirmDel(false);
      rhythmBrain.setTuning(found.tuning);
      try {
        const res = await fetch("/api/visualfx/active", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: found.id }),
        });
        const data = await res.json().catch(() => null);
        if (data?.ok && data?.store) rhythmBrain.setPresetStore(data.store, false);
      } catch {}
    },
    [vfxConfig.store]
  );

  const handleTweakTuning = useCallback((key, val) => {
    rhythmBrain.setTuning({ [key]: val });
    setVfxDirty(true);
  }, []);

  const handleSaveVfxPreset = useCallback(async () => {
    if (!vfxPresetId || vfxBusy) return;
    setVfxBusy(true);
    try {
      const res = await fetch(`/api/visualfx/presets/${encodeURIComponent(vfxPresetId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: (vfxNameDraft || "").trim() || "Custom Reactivity",
          tuning: rhythmBrain.getTuning(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data?.store) {
        rhythmBrain.setPresetStore(data.store, false);
        setVfxNameDraft(data.preset?.name || vfxNameDraft);
        setVfxDirty(false);
        setVfxRenaming(false);
      }
    } finally {
      setVfxBusy(false);
    }
  }, [vfxBusy, vfxNameDraft, vfxPresetId]);

  const handleCloneVfxPreset = useCallback(async () => {
    if (vfxBusy) return;
    setVfxBusy(true);
    try {
      const baseName = (vfxNameDraft || "Custom Reactivity").replace(/\s+copy$/i, "");
      const res = await fetch("/api/visualfx/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${baseName} Copy`,
          tuning: rhythmBrain.getTuning(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data?.store && data?.preset) {
        rhythmBrain.setPresetStore(data.store, true);
        setVfxPresetId(data.preset.id);
        setVfxNameDraft(data.preset.name);
        setVfxDirty(false);
        setVfxRenaming(false);
      }
    } finally {
      setVfxBusy(false);
    }
  }, [vfxBusy, vfxNameDraft]);

  const handleRevertVfxPreset = useCallback(() => {
    const found = vfxConfig.store?.presets?.find((p) => p.id === vfxPresetId);
    if (!found) return;
    rhythmBrain.setTuning(found.tuning);
    setVfxNameDraft(found.name);
    setVfxDirty(false);
    setVfxRenaming(false);
  }, [vfxConfig.store, vfxPresetId]);

  const handleDeleteVfxPreset = useCallback(async () => {
    const list = vfxConfig.store?.presets || [];
    if (!vfxPresetId || list.length <= 1 || vfxBusy) return;
    if (!vfxConfirmDel) {
      setVfxConfirmDel(true);
      setTimeout(() => setVfxConfirmDel(false), 3000);
      return;
    }
    setVfxConfirmDel(false);
    setVfxBusy(true);
    try {
      const res = await fetch(`/api/visualfx/presets/${encodeURIComponent(vfxPresetId)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => null);
      if (data?.ok && data?.store) {
        rhythmBrain.setPresetStore(data.store, true);
        const nextId = data.store.active_id || data.store.presets[0]?.id || "";
        const nextP = data.store.presets.find((p) => p.id === nextId) || data.store.presets[0];
        if (nextP) {
          setVfxPresetId(nextP.id);
          setVfxNameDraft(nextP.name);
          setVfxDirty(false);
        }
      }
    } finally {
      setVfxBusy(false);
    }
  }, [vfxBusy, vfxConfirmDel, vfxConfig.store, vfxPresetId]);

  // Update 1s countdown ONLY when a timed sleep timer is active
  useEffect(() => {
    if (player.sleepTimerMode !== "timer" || !(player.sleepTimerEndsAt > Date.now())) {
      return undefined;
    }
    setNowTick(Date.now());
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [player.sleepTimerMode, player.sleepTimerEndsAt]);

  // Clear local duration selection highlight if timer turned off or switched
  useEffect(() => {
    if (player.sleepTimerMode !== "timer") {
      setSleepDurationMin(null);
    }
  }, [player.sleepTimerMode]);

  // Update Rhythm Brain VisualFX pipe meters directly via GPU scaleX refs (zero React re-renders)
  useEffect(() => {
    if (activeTab !== "visualfx" || vfxSubTab !== "tuning") return undefined;
    let rafId = 0;
    let lastSync = 0;
    let lastLedHit = false;

    const tick = (nowTs) => {
      const updateText = nowTs - lastSync >= 32;
      if (updateText) lastSync = nowTs;
      const p = rhythmBrain.step(nowTs);
      const kickPct = Math.round((p.kick || 0) * 100);
      const nextLedHit = kickPct >= 45;
      if (vfxLedRef.current && nextLedHit !== lastLedHit) {
        lastLedHit = nextLedHit;
        vfxLedRef.current.classList.toggle("is-hit", nextLedHit);
      }
      let anyLive = false;
      for (const id of ["kick", "bass", "mid", "high", "energy"]) {
        const raw = Math.max(0, Math.min(1, p[id] || 0));
        if (raw > 0.005) anyLive = true;
        const bar = vfxBarRefs.current[id];
        if (bar) {
          bar.style.transform = `scaleX(${Math.max(0.02, raw).toFixed(3)})`;
        }
        if (updateText) {
          updatePctTextNode(vfxValRefs.current[id], Math.round(raw * 100));
        }
      }
      if (player.isPlaying || anyLive) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [activeTab, vfxSubTab, player.isPlaying]);

  const eqGains = Array.isArray(player.eqGains) ? player.eqGains : [0, 0, 0, 0, 0];
  const isFlat =
    player.eqEnabled &&
    player.eqPreset === "flat" &&
    eqGains.every((g) => Math.abs(Number(g) || 0) < 0.01);

  const balance = Number(player.balance) || 0;
  const playbackRate = Number(player.playbackRate) || 1.0;
  const crossfadeSec = Number(player.crossfadeSec) || 0;
  const msLeft =
    player.sleepTimerMode === "timer" && player.sleepTimerEndsAt > nowTick
      ? player.sleepTimerEndsAt - nowTick
      : 0;

  const stepPlaybackRate = (dir) => {
    const idx = PLAYBACK_RATES.findIndex((r) => Math.abs(r - playbackRate) < 0.01);
    if (idx >= 0) {
      const nextIdx = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, idx + dir));
      audioController.setPlaybackRate(PLAYBACK_RATES[nextIdx]);
      return;
    }
    const nextRate =
      dir > 0
        ? PLAYBACK_RATES.find((r) => r > playbackRate + 0.01) ?? PLAYBACK_RATES[PLAYBACK_RATES.length - 1]
        : [...PLAYBACK_RATES].reverse().find((r) => r < playbackRate - 0.01) ?? PLAYBACK_RATES[0];
    audioController.setPlaybackRate(nextRate);
  };

  return (
    <section className="hm-bp-rack-drawer" aria-label="Studio DSP Cockpit">
      <div className="hm-dsp-head">
        <div className="hm-dsp-tabs" role="tablist" aria-label="Studio Rack Mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "dsp"}
            className={`hm-dsp-tab ${activeTab === "dsp" ? "is-active" : ""}`}
            onClick={() => switchTab("dsp")}
          >
            <SlidersHorizontal size={12} />
            <span>EQ &amp; Studio DSP</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "visualfx"}
            className={`hm-dsp-tab ${activeTab === "visualfx" ? "is-active" : ""}`}
            onClick={() => switchTab("visualfx")}
          >
            <Sparkles size={12} />
            <span>VisualFX</span>
            <span className="hm-dsp-tab-badge">{vfxConfig.patch?.enabled ? "Live" : "Muted"}</span>
          </button>
        </div>

        <div className="hm-dsp-head-actions">
          {activeTab === "dsp" ? (
            <>
              <button
                type="button"
                data-testid="dsp-eq-toggle"
                className={`hm-dsp-head-btn ${player.eqEnabled ? "is-on" : "is-bypassed"}`}
                onClick={() => audioController.setEqEnabled(!player.eqEnabled)}
                title={player.eqEnabled ? "Bypass 5-Band EQ" : "Enable 5-Band EQ"}
              >
                <Power size={12} />
                <span>{player.eqEnabled ? "EQ On" : "EQ Bypass"}</span>
              </button>

              <button
                type="button"
                data-testid="dsp-eq-reset"
                className="hm-dsp-head-btn"
                disabled={isFlat}
                onClick={() => audioController.resetEq()}
                title="Reset 5-Band EQ to Flat (0 dB)"
              >
                <RotateCcw size={12} />
                <span>Reset Flat</span>
              </button>
            </>
          ) : (
            <>
              <div className="hm-wm-seg" role="tablist" aria-label="VisualFX View">
                <button
                  type="button"
                  role="tab"
                  aria-selected={vfxSubTab === "tuning"}
                  className={vfxSubTab === "tuning" ? "is-on" : ""}
                  onClick={() => setVfxSubTab("tuning")}
                >
                  Pipes &amp; Tuning
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={vfxSubTab === "patch"}
                  className={vfxSubTab === "patch" ? "is-on" : ""}
                  onClick={() => setVfxSubTab("patch")}
                >
                  Patch Matrix
                </button>
              </div>
              <button
                type="button"
                className={`hm-dsp-head-btn ${vfxConfig.masterPower ? "is-on" : "is-bypassed"}`}
                onClick={() => rhythmBrain.setMasterPower(!vfxConfig.masterPower)}
                title={
                  vfxConfig.masterPower
                    ? "Master Power: Turn OFF all Music-Reactive Visuals across every mode"
                    : "Master Power Off — Click to re-enable Music-Reactive Visuals everywhere"
                }
              >
                <Power size={12} />
                <span>{vfxConfig.masterPower ? "All VFX On" : "All VFX Off"}</span>
              </button>
              <span className={`hm-dsp-status-pill ${player?.isPlaying ? "is-live" : ""}`}>
                {player?.isPlaying ? "Live" : "Idle"}
              </span>
            </>
          )}
        </div>
      </div>

      {activeTab === "dsp" ? (
        <div className="hm-dsp-console">
          {/* Zone 1: EQ Presets */}
          <div className="hm-dsp-zone is-presets">
            <div className="hm-dsp-zone-head">
              <span className="hm-dsp-zone-title">Presets</span>
              {player.eqEnabled && player.eqPreset === "custom" && (
                <span className="hm-dsp-mini-tag is-custom">Custom</span>
              )}
            </div>

            <div className="hm-dsp-preset-list">
              {EQ_PRESETS.map((preset) => {
                const isActive = player.eqEnabled && player.eqPreset === preset.id;
                const summary = EQ_BANDS.map(
                  (b, i) => `${b.short} ${formatDb(preset.gains[i])}`
                ).join(" · ");
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-eq-preset={preset.id}
                    className={`hm-dsp-preset-btn ${isActive ? "is-active" : ""}`}
                    onClick={() => audioController.setEqPreset(preset.id)}
                    title={`${summary} dB`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Zone 2: 5-Band Equalizer */}
          <div className={`hm-dsp-zone is-eq ${!player.eqEnabled ? "is-bypassed" : ""}`}>
            <div className="hm-dsp-zone-head">
              <span className="hm-dsp-zone-title">5-Band Equalizer</span>
              {!player.eqEnabled ? (
                <span className="hm-dsp-mini-tag is-warn">Bypassed</span>
              ) : (
                <span className="hm-dsp-zone-hint">Dbl-click resets band</span>
              )}
            </div>

            <div className="hm-dsp-eq-grid">
              {EQ_BANDS.map((band, idx) => {
                const gain = Number(eqGains[idx]) || 0;
                const valClass = gain > 0.05 ? "is-pos" : gain < -0.05 ? "is-neg" : "";
                return (
                  <div key={band.id} className="hm-dsp-fader-col">
                    <span className={`hm-dsp-fader-val ${valClass}`}>{formatDb(gain)}</span>
                    <div className="hm-dsp-fader-well">
                      <span className="hm-dsp-zero-line" aria-hidden="true" />
                      <input
                        type="range"
                        className="hm-dsp-vslider"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={gain}
                        data-eq-band={band.id}
                        aria-label={`${band.short} ${band.label} EQ gain`}
                        aria-valuetext={`${formatDb(gain)} dB`}
                        onChange={(e) => audioController.setEqBand(idx, parseFloat(e.target.value))}
                        onDoubleClick={() => audioController.setEqBand(idx, 0)}
                      />
                    </div>
                    <span className="hm-dsp-fader-short">{band.short}</span>
                    <span className="hm-dsp-fader-freq">{band.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Zone 3: Stereo & Playback Console */}
          <div className="hm-dsp-zone is-console">
            <div className="hm-dsp-zone-head">
              <span className="hm-dsp-zone-title">Stereo &amp; Playback</span>
            </div>

            <div className="hm-dsp-console-rows">
              {/* Stereo Balance */}
              <div className="hm-dsp-bal-block">
                <div className="hm-dsp-bal-top">
                  <span className="hm-dsp-ctrl-label">Stereo Balance</span>
                  <div className="hm-dsp-bal-right">
                    <span className="hm-dsp-bal-val">{formatBalance(balance)}</span>
                    <button
                      type="button"
                      className="hm-dsp-center-btn"
                      disabled={Math.abs(balance) < 0.01}
                      onClick={() => audioController.setBalance(0)}
                      title="Snap Stereo Balance to Center"
                    >
                      C
                    </button>
                  </div>
                </div>
                <div className="hm-dsp-bal-track-row">
                  <span className="hm-dsp-lr-tag">L</span>
                  <div className="hm-dsp-bal-wrap">
                    <span className="hm-dsp-bal-notch" aria-hidden="true" />
                    <input
                      type="range"
                      className="hm-dsp-bal-slider"
                      min={-1}
                      max={1}
                      step={0.05}
                      value={balance}
                      aria-label="Stereo Balance"
                      aria-valuetext={formatBalance(balance)}
                      onChange={(e) => audioController.setBalance(parseFloat(e.target.value))}
                      onDoubleClick={() => audioController.setBalance(0)}
                    />
                  </div>
                  <span className="hm-dsp-lr-tag">R</span>
                </div>
              </div>

              {/* Mono & Limiter Toggles */}
              <div className="hm-dsp-toggle-row">
                <button
                  type="button"
                  data-testid="dsp-mono-toggle"
                  className={`hm-dsp-toggle-btn ${player.monoMode ? "is-on" : ""}`}
                  onClick={() => audioController.setMonoMode(!player.monoMode)}
                  title="Sum Left/Right stereo channels to Mono check"
                >
                  <Headphones size={12} />
                  <span>{player.monoMode ? "Mono" : "Stereo"}</span>
                </button>

                <button
                  type="button"
                  data-testid="dsp-limiter-toggle"
                  className={`hm-dsp-toggle-btn ${player.limiterEnabled ? "is-on" : ""}`}
                  onClick={() => audioController.setLimiterEnabled(!player.limiterEnabled)}
                  title="Soft master limiter to prevent EQ boost clipping"
                >
                  <ShieldCheck size={12} />
                  <span>{player.limiterEnabled ? "Limiter: On" : "Limiter: Off"}</span>
                </button>
              </div>

              {/* Speed & Pitch Lock */}
              <div className="hm-dsp-speed-row">
                <span className="hm-dsp-ctrl-label">Speed</span>
                <div className="hm-dsp-speed-controls">
                  <div className="hm-dsp-stepper">
                    <button
                      type="button"
                      className="hm-dsp-step-btn"
                      disabled={playbackRate <= PLAYBACK_RATES[0] + 0.005}
                      onClick={() => stepPlaybackRate(-1)}
                      title="Decrease Playback Speed"
                      aria-label="Decrease Playback Speed"
                    >
                      <Minus size={11} />
                    </button>
                    <button
                      type="button"
                      data-testid="dsp-speed-reset"
                      className={`hm-dsp-step-val ${Math.abs(playbackRate - 1) >= 0.02 ? "is-modified" : ""}`}
                      onClick={() => audioController.setPlaybackRate(1.0)}
                      title="Reset Speed to 1.0×"
                    >
                      {formatRate(playbackRate)}
                    </button>
                    <button
                      type="button"
                      className="hm-dsp-step-btn"
                      disabled={playbackRate >= PLAYBACK_RATES[PLAYBACK_RATES.length - 1] - 0.005}
                      onClick={() => stepPlaybackRate(1)}
                      title="Increase Playback Speed"
                      aria-label="Increase Playback Speed"
                    >
                      <Plus size={11} />
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="dsp-pitch-toggle"
                    className={`hm-dsp-toggle-btn is-compact ${player.preservesPitch ? "is-on" : ""}`}
                    onClick={() => audioController.setPreservesPitch(!player.preservesPitch)}
                    title="Preserve musical pitch when changing playback speed"
                  >
                    {player.preservesPitch ? <Lock size={11} /> : <Unlock size={11} />}
                    <span>Pitch</span>
                  </button>
                </div>
              </div>

              {/* Crossfade */}
              <div className="hm-dsp-seg-row">
                <span className="hm-dsp-ctrl-label">Crossfade</span>
                <div className="hm-dsp-seg-group" role="group" aria-label="Crossfade Duration">
                  {CROSSFADE_OPTIONS.map((sec) => {
                    const active = crossfadeSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        data-crossfade={sec}
                        className={`hm-dsp-seg-btn ${active ? "is-active" : ""}`}
                        onClick={() => audioController.setCrossfadeSec(sec)}
                      >
                        {sec === 0 ? "Off" : `${sec}s`}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sleep Timer */}
              <div className="hm-dsp-seg-row">
                <span className="hm-dsp-ctrl-label">
                  Sleep
                  {player.sleepTimerMode === "timer" && msLeft > 0 && (
                    <span className="hm-dsp-sleep-live">{formatRemainingMmSs(msLeft)}</span>
                  )}
                </span>
                <div className="hm-dsp-seg-group" role="group" aria-label="Sleep Timer">
                  {SLEEP_OPTIONS.map((opt) => {
                    let active = false;
                    if (opt.value === "off") active = player.sleepTimerMode === "off";
                    else if (opt.value === "end_of_track") {
                      active = player.sleepTimerMode === "end_of_track";
                    } else if (player.sleepTimerMode === "timer") {
                      if (sleepDurationMin === opt.value) {
                        active = true;
                      } else if (sleepDurationMin === null && msLeft > 0) {
                        const minsLeft = msLeft / 60000;
                        if (opt.value === 15) active = minsLeft <= 15;
                        else if (opt.value === 30) active = minsLeft > 15 && minsLeft <= 30;
                        else if (opt.value === 60) active = minsLeft > 30;
                      }
                    }

                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        data-sleep={String(opt.value)}
                        className={`hm-dsp-seg-btn ${active ? "is-active" : ""}`}
                        onClick={() => {
                          if (typeof opt.value === "number") setSleepDurationMin(opt.value);
                          else setSleepDurationMin(null);
                          audioController.setSleepTimer(opt.value);
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : vfxSubTab === "patch" ? (
        <div className="hm-dsp-vfx-patch-host">
          <VisualFxPatchPanel dense />
        </div>
      ) : (
        <div className="hm-dsp-vfx-panel">
          <div className="hm-dsp-zone is-vfx-meters">
            <div className="hm-dsp-zone-head">
              <span className="hm-dsp-zone-title">
                <span ref={vfxLedRef} className="hm-vfx-kick-led" />
                Normalized Output Pipes
              </span>
              <span className="hm-dsp-zone-hint">Volume-Independent · Dual-Analyser AGC</span>
            </div>

            <div className="hm-dsp-vfx-bars">
              {PIPE_META.map((m) => (
                <div key={m.id} className="hm-dsp-meter-row" title={m.band}>
                  <span className="hm-dsp-meter-label">{m.label}</span>
                  <div className="hm-dsp-meter-track">
                    <div
                      ref={(el) => {
                        vfxBarRefs.current[m.id] = el;
                      }}
                      className={`hm-dsp-meter-fill is-gpu-scale ${m.cls}`}
                    />
                  </div>
                  <span
                    ref={(el) => {
                      vfxValRefs.current[m.id] = el;
                    }}
                    className="hm-dsp-meter-val"
                  >
                    0%
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="hm-dsp-zone is-vfx-tuning">
            <div className="hm-dsp-zone-head">
              <span className="hm-dsp-zone-title">Rhythm Brain &amp; Presets</span>
              <button
                type="button"
                className="hm-wm-btn"
                onClick={() => {
                  rhythmBrain.setTuning(DEFAULT_VFX_TUNING);
                  rhythmBrain.resetAgc();
                  setVfxDirty(true);
                }}
                title="Reset tuning sliders to defaults"
              >
                <RotateCcw size={11} />
                <span>Defaults</span>
              </button>
            </div>

            <div className="hm-vfx-preset-row">
              {vfxRenaming ? (
                <input
                  className="hm-wm-input hm-vfx-rename"
                  autoFocus
                  value={vfxNameDraft}
                  maxLength={80}
                  onChange={(e) => {
                    setVfxNameDraft(e.target.value);
                    setVfxDirty(true);
                  }}
                  onBlur={() => setVfxRenaming(false)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setVfxRenaming(false);
                    }
                  }}
                />
              ) : (
                <ThemedSelect
                  className="hm-vfx-select"
                  value={vfxPresetId}
                  onChange={handleSelectVfxPreset}
                  options={(vfxConfig.store?.presets || []).map((p) => ({
                    value: p.id,
                    label: p.id === vfxPresetId && vfxNameDraft ? vfxNameDraft : p.name,
                  }))}
                />
              )}
              <button type="button" className="hm-wm-btn" onClick={() => setVfxRenaming(true)} title="Rename preset">
                <Pencil size={11} />
              </button>
              <button
                type="button"
                className={`hm-wm-btn ${vfxDirty ? "is-primary" : ""}`}
                disabled={!vfxDirty || vfxBusy}
                onClick={handleSaveVfxPreset}
                title="Save changes to preset"
              >
                <Save size={11} />
                <span>Save</span>
              </button>
              <button
                type="button"
                className="hm-wm-btn"
                disabled={vfxBusy}
                onClick={handleCloneVfxPreset}
                title="Save current settings as a new preset"
              >
                <Copy size={11} />
              </button>
              {vfxDirty ? (
                <button type="button" className="hm-wm-btn" onClick={handleRevertVfxPreset} title="Discard unsaved changes">
                  <RotateCcw size={11} />
                </button>
              ) : null}
              <button
                type="button"
                className={`hm-wm-btn is-danger ${vfxConfirmDel ? "is-confirm" : ""}`}
                disabled={vfxBusy || (vfxConfig.store?.presets?.length || 0) <= 1}
                onClick={handleDeleteVfxPreset}
                title="Delete preset"
              >
                <Trash2 size={11} />
              </button>
            </div>

            <div className="hm-vfx-sliders">
              {[
                { key: "kickThreshold", label: "Kick Thresh", min: 0.1, max: 0.9, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
                { key: "kickDecay", label: "Kick Decay", min: 0.65, max: 0.96, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
                { key: "kickCooldownMs", label: "Cooldown", min: 60, max: 260, step: 5, fmt: (v) => `${Math.round(v)}ms` },
                { key: "agcStrength", label: "AGC Auto-Level", min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
                { key: "smoothing", label: "Smooth", min: 0.1, max: 0.85, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
                { key: "sensitivity", label: "Gain", min: 0.4, max: 2.5, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
              ].map((s) => {
                const cur = sanitizeVfxTuning(vfxConfig.tuning)[s.key];
                return (
                  <label
                    key={s.key}
                    className="hm-vfx-slider"
                    title="Double-click slider to reset to default"
                  >
                    <span className="hm-vfx-slider-top">
                      <span>{s.label}</span>
                      <strong>{s.fmt(cur)}</strong>
                    </span>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={cur}
                      onChange={(e) => handleTweakTuning(s.key, parseFloat(e.target.value))}
                      onDoubleClick={() => handleTweakTuning(s.key, DEFAULT_VFX_TUNING[s.key])}
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}, areDspRackPropsEqual);
