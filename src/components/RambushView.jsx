import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Crown,
  HelpCircle,
  Lock,
  Map as MapIcon,
  Music,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SkipBack,
  SkipForward,
  Snowflake,
  Sparkles,
  Swords,
  Timer,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import {
  CHAPTER_1_LEVELS,
  analyzeBoardState,
  buildCustomOrEndlessLevel,
  findBroomSweepIndices,
  findCompassHint,
  generatePuzzle,
} from "../utils/rambushEngine";
import {
  M3_BLITZ_MS,
  M3_COLORS,
  M3_METER_MAX,
  M3_METER_TARGET,
  M3_SIZE,
  M3_STASIS_CHARGES,
  M3_TIMINGS,
  attemptSwap,
  createMatch3State,
  isAdjacent,
  shiftMatch3Timers,
  stepMatch3State,
} from "../utils/rambushMatch3";
import { rambushAudio } from "../utils/rambushAudio";
import { audioController, useAudioPlaybackStatus } from "../utils/audioPlayer";
import "../utils/rambush.css";

const SAVE_KEY = "argon_cb_rambush_save_v1";
export const RAMBUSH_UNLOCK_KEY = "argon_cb_rambush_unlocked_v1";
const RAMBUSH_PASSCODE_DIGEST = "2f388dbf1f0910eb";

function hashScoutKey(str) {
  const s = `rb::v1::${String(str || "").trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i * 31), 0x85ebca6b);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 0x85ebca6b) >>> 0;
  h2 = Math.imul(h2 ^ (h2 >>> 13), 0xc2b2ae35) >>> 0;
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

const DEFAULT_SAVE = {
  currentLevelId: "1-1",
  clearedIds: [],
  flawlessIds: [],
  unlockedRelics: [],
  boosters: { lens: 3, shield: 2, compass: 3, broom: 3 },
  xStyle: "carved",
  clashEnabled: true,
  endlessCounter: 1,
};

const X_STYLE_OPTIONS = [
  {
    id: "whiplash",
    label: "Whiplash Slash",
    img: "/rambush/icon_x_whiplash.webp",
    sheet: "/rambush/icon_x_whiplash_sheet.webp",
  },
  { id: "carved", label: "Chiseled Stone", img: "/rambush/icon_x_carved.webp" },
  { id: "claw", label: "Twin Claw", img: "/rambush/icon_x_claw.webp" },
  { id: "wedge", label: "Diamond Wedge", img: "/rambush/icon_x_wedge.webp" },
  { id: "splinter", label: "Splinter Gouge", img: "/rambush/icon_x_splinter.webp" },
];

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return { ...DEFAULT_SAVE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SAVE,
      ...parsed,
      boosters: { ...DEFAULT_SAVE.boosters, ...(parsed?.boosters || {}) },
      clearedIds: Array.isArray(parsed?.clearedIds) ? parsed.clearedIds : [],
      flawlessIds: Array.isArray(parsed?.flawlessIds) ? parsed.flawlessIds : [],
      unlockedRelics: Array.isArray(parsed?.unlockedRelics) ? parsed.unlockedRelics : [],
    };
  } catch {
    return { ...DEFAULT_SAVE };
  }
}

function writeSave(save) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // ignore
  }
}

const RELIC_META = [
  { id: "horn", name: "Scout's War Horn", img: "/rambush/relic_horn.webp", desc: "Earned at Sunny Gate (1-1). +1 Bonus Compass on chapter start." },
  { id: "clover", name: "Golden Clover", img: "/rambush/relic_clover.webp", desc: "Earned at Meadow Outpost (1-3). +1 Bonus Scout Lens stock." },
  { id: "acorn", name: "Oak-Iron Acorn", img: "/rambush/relic_acorn.webp", desc: "Earned at Clover Ridge (1-4). +1 Bonus Ram Shield stock." },
];

// ─────────────────────────────────────────────────────────────────────────────
// Stealth "Coming Soon" Teaser Modal (5-tap golden coin secret unlock)
// ─────────────────────────────────────────────────────────────────────────────
export function RambushTeaserModal({ onClose, onUnlock }) {
  const [taps, setTaps] = useState(0);
  const [promptOpen, setPromptOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const resetTimerRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearTimeout(resetTimerRef.current);
    };
  }, [onClose]);

  useEffect(() => {
    if (promptOpen) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [promptOpen]);

  const handleCoinTap = () => {
    clearTimeout(resetTimerRef.current);
    const next = taps + 1;
    if (next >= 5) {
      setTaps(0);
      setPromptOpen(true);
      rambushAudio.playCompassPing();
    } else {
      setTaps(next);
      resetTimerRef.current = setTimeout(() => setTaps(0), 2200);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (hashScoutKey(code) === RAMBUSH_PASSCODE_DIGEST) {
      try {
        localStorage.setItem(RAMBUSH_UNLOCK_KEY, "1");
      } catch {}
      rambushAudio.playVictoryFanfare();
      onUnlock?.();
    } else {
      setError("Invalid scout passphrase.");
      rambushAudio.playMistake();
    }
  };

  return (
    <div
      className="hm-rb-teaser-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      onContextMenu={(e) => e.preventDefault()}
      role="dialog"
      aria-modal="true"
      aria-label="Rambush Coming Soon"
    >
      <div className="hm-rb-teaser-card">
        <button
          type="button"
          className="hm-rb-teaser-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={16} />
        </button>

        <div className="hm-rb-teaser-hero">
          <img
            className="hm-rb-teaser-poster"
            src="/rambush/rambush_teaser_poster.webp"
            alt="RAMBUSH: The Siege of Hammelot — Coming Soon"
          />
          <div className="hm-rb-teaser-vignette" />
          <button
            type="button"
            className={`hm-rb-teaser-coin-hotspot ${taps >= 3 ? "is-nudge" : ""}`}
            onClick={handleCoinTap}
            tabIndex={-1}
            aria-label="Golden coin"
          />
        </div>

        <div className="hm-rb-teaser-body">
          <div className="hm-rb-teaser-head-row">
            <h2 className="hm-rb-teaser-title">RAMBUSH: The Siege of Hammelot</h2>
            <span className="hm-rb-teaser-pill">
              <Sparkles size={11} /> Coming Soon
            </span>
          </div>
          <p className="hm-rb-teaser-copy">
            Something mischievous is brewing behind the walls of Castle Hammelot. Scout Hammie arrives soon.
          </p>

          {promptOpen && (
            <form className="hm-rb-secret-form" onSubmit={handleSubmit}>
              <Lock size={14} color="#f4d35e" />
              <input
                ref={inputRef}
                type="password"
                className="hm-rb-secret-input"
                placeholder="Scout passkey..."
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (error) setError("");
                }}
              />
              <button type="submit" className="hm-rb-secret-submit">
                Enter
              </button>
            </form>
          )}
          {error && <div className="hm-rb-secret-err">{error}</div>}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Live Game Stage (Fixed 1920x1080 Virtual Coordinate Canvas)
// ─────────────────────────────────────────────────────────────────────────────
export function RambushView({ onExit, onLockPreview }) {
  const [save, setSave] = useState(loadSave);
  const [entered, setEntered] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [sfxMuted, setSfxMuted] = useState(rambushAudio.muted);
  const [optionsOpen, setOptionsOpen] = useState(false);

  // Uniform scale keeping exact 16:9 1920x1080 coordinates across every screen resolution
  const [stageScale, setStageScale] = useState(() =>
    typeof window !== "undefined"
      ? Math.min(window.innerWidth / 1920, window.innerHeight / 1080)
      : 1
  );

  useEffect(() => {
    const updateScale = () => {
      setStageScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    return () => window.removeEventListener("resize", updateScale);
  }, []);

  const [activeLevelCfg, setActiveLevelCfg] = useState(() => {
    const s = loadSave();
    return (
      CHAPTER_1_LEVELS.find((l) => l.id === s.currentLevelId) || CHAPTER_1_LEVELS[0]
    );
  });

  const puzzle = useMemo(() => {
    try {
      return generatePuzzle(activeLevelCfg);
    } catch {
      return generatePuzzle(CHAPTER_1_LEVELS[0]);
    }
  }, [activeLevelCfg]);

  // Precompute unified SVG wall segments so adjacent region borders never double up
  const wallSegments = useMemo(() => {
    const N = puzzle.size;
    const thickSegs = [];
    const thinSegs = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const reg = puzzle.regions[r * N + c];
        if (c < N - 1) {
          const rightReg = puzzle.regions[r * N + (c + 1)];
          const seg = { x1: (c + 1) * 100, y1: r * 100, x2: (c + 1) * 100, y2: (r + 1) * 100 };
          if (rightReg !== reg) thickSegs.push(seg);
          else thinSegs.push(seg);
        }
        if (r < N - 1) {
          const botReg = puzzle.regions[(r + 1) * N + c];
          const seg = { x1: c * 100, y1: (r + 1) * 100, x2: (c + 1) * 100, y2: (r + 1) * 100 };
          if (botReg !== reg) thickSegs.push(seg);
          else thinSegs.push(seg);
        }
      }
    }
    return { thickSegs, thinSegs };
  }, [puzzle]);

  // Board states: 0 = empty, 1 = Guard placed, -1 = X marked
  const [boardMarks, setBoardMarks] = useState(() =>
    new Array(puzzle.size * puzzle.size).fill(0)
  );
  const [hearts, setHearts] = useState(activeLevelCfg.maxHearts || 3);
  const [mistakes, setMistakes] = useState(0);
  const [streak, setStreak] = useState(0);
  const [shieldActive, setShieldActive] = useState(false);
  const [armedBooster, setArmedBooster] = useState(null);
  const [compassCells, setCompassCells] = useState([]);
  const [wrongIdx, setWrongIdx] = useState(-1);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [resultModal, setResultModal] = useState(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [hammieMood, setHammieMood] = useState("idle");
  const [hammieIdleFrame, setHammieIdleFrame] = useState(0);

  useEffect(() => {
    if (hammieMood !== "idle") {
      setHammieIdleFrame(0);
      return;
    }
    let cancelled = false;
    let timer = null;
    const schedulePause = () => {
      const pauseMs = 1400 + Math.floor(Math.random() * 2000);
      timer = setTimeout(() => playCycle(1), pauseMs);
    };
    const playCycle = (step) => {
      if (cancelled) return;
      if (step > 5) {
        setHammieIdleFrame(0);
        schedulePause();
        return;
      }
      setHammieIdleFrame(step);
      timer = setTimeout(() => playCycle(step + 1), 160);
    };
    schedulePause();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hammieMood]);
  const [hammieStepHop, setHammieStepHop] = useState(false);
  const [speech, setSpeech] = useState(activeLevelCfg.introLine);
  const [tileWaveNonce, setTileWaveNonce] = useState(1);
  const [landedTiles, setLandedTiles] = useState(false);
  const [tilesStatic, setTilesStatic] = useState(false);

  // Match-3 Coin Clash state
  const [clashPhase, setClashPhase] = useState("none"); // "none" | "peeling" | "active" | "resolving" | "rebricking"
  const [clashTargetIdx, setClashTargetIdx] = useState(-1);
  const [clashClockState, setClashClockState] = useState("planning"); // "planning" | "running" | "stasis"
  const [clashTimeLeftMs, setClashTimeLeftMs] = useState(M3_BLITZ_MS);
  const [stasisLeft, setStasisLeft] = useState(M3_STASIS_CHARGES);
  const [clashResult, setClashResult] = useState(null);
  const [guardPartialMeters, setGuardPartialMeters] = useState({});
  const [m3State, setM3State] = useState(null);
  const [m3Selected, setM3Selected] = useState(null);
  const [m3GuardShake, setM3GuardShake] = useState(false);

  const m3Ref = useRef(null);
  const m3DragRef = useRef({ active: false, r: -1, c: -1, startX: 0, startY: 0, triggered: false });
  const m3SelectedRef = useRef(null);
  m3SelectedRef.current = m3Selected;
  const clashPhaseRef = useRef("none");
  clashPhaseRef.current = clashPhase;
  const clashTimersRef = useRef([]);
  const clashClockRef = useRef("planning");
  clashClockRef.current = clashClockState;
  const stasisLeftRef = useRef(M3_STASIS_CHARGES);
  stasisLeftRef.current = stasisLeft;
  const clashRemainRef = useRef(M3_BLITZ_MS);
  const clashLastTickPerfRef = useRef(0);
  const stasisStartPerfRef = useRef(0);
  const m3RenderNowRef = useRef(0);

  const dragXRef = useRef({ active: false, targetVal: -1 });
  const lastClickBtnRef = useRef(0);
  const fxCanvasRef = useRef(null);
  const particlesRef = useRef([]);
  const gridWellRef = useRef(null);
  const hopTimerRef = useRef(null);
  const uiTimersRef = useRef([]);
  const audioPlayer = useAudioPlaybackStatus();

  const scheduleUiTimer = useCallback((fn, ms) => {
    const id = setTimeout(() => {
      uiTimersRef.current = uiTimersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    uiTimersRef.current.push(id);
    return id;
  }, []);

  const clearUiTimers = useCallback(() => {
    uiTimersRef.current.forEach(clearTimeout);
    uiTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clashTimersRef.current.forEach(clearTimeout);
      clashTimersRef.current = [];
      clearUiTimers();
      clearTimeout(hopTimerRef.current);
      rambushAudio.suspend();
    };
  }, [clearUiTimers]);

  useEffect(() => {
    writeSave(save);
  }, [save]);

  const triggerHammieHop = useCallback((mood) => {
    setHammieMood(mood);
    setHammieStepHop(false);
    requestAnimationFrame(() => {
      setHammieStepHop(true);
      clearTimeout(hopTimerRef.current);
      hopTimerRef.current = setTimeout(() => setHammieStepHop(false), 300);
    });
  }, []);

  const spawnBurst = useCallback(
    (cx, cy, count = 16, palette = ["#f7df7d", "#fff6d6", "#d99b84"]) => {
      const list = particlesRef.current;
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
        const spd = 1.6 + Math.random() * 4.4;
        list.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.2,
          r: 2.4 + Math.random() * 3.6,
          alpha: 1,
          decay: 0.02 + Math.random() * 0.02,
          color: palette[i % palette.length],
          gravity: 0.12,
        });
      }
    },
    []
  );

  const spawnDustAlongBoard = useCallback(() => {
    const el = gridWellRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const list = particlesRef.current;
    for (let i = 0; i < 28; i++) {
      const alongBottom = i < 18;
      const px = alongBottom
        ? rect.left + Math.random() * rect.width
        : Math.random() < 0.5
        ? rect.left
        : rect.right;
      const py = alongBottom
        ? rect.bottom + 8 + Math.random() * 14
        : rect.top + Math.random() * rect.height;
      list.push({
        x: px,
        y: py,
        vx: (Math.random() - 0.5) * 3.4,
        vy: -0.6 - Math.random() * 1.8,
        r: 5 + Math.random() * 7,
        alpha: 0.55,
        decay: 0.018 + Math.random() * 0.012,
        color: i % 2 === 0 ? "#d9ccb4" : "#b8ab92",
        gravity: -0.02,
      });
    }
  }, []);

  useEffect(() => {
    const cvs = fxCanvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext("2d");
    let raf = 0;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cvs.width = Math.floor(window.innerWidth * dpr);
      cvs.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const tick = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const arr = particlesRef.current;
      for (let i = arr.length - 1; i >= 0; i--) {
        const p = arr[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.gravity;
        p.alpha -= p.decay;
        if (p.alpha <= 0) {
          arr.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  // Heavy Stone-Drop Entrance choreography
  useEffect(() => {
    const t0 = setTimeout(() => {
      setEntered(true);
      rambushAudio.playWingLock();
    }, 30);
    const tSlam = setTimeout(() => {
      rambushAudio.playStoneSlam();
      setShaking(true);
      spawnDustAlongBoard();
      scheduleUiTimer(() => setShaking(false), 260);
    }, 480);
    return () => {
      clearTimeout(t0);
      clearTimeout(tSlam);
    };
  }, [spawnDustAlongBoard, scheduleUiTimer]);

  // Tile wave drop + staggered clacks
  useEffect(() => {
    setLandedTiles(false);
    setTilesStatic(false);
    const delayStart = entered ? 90 : 560;
    const tStart = setTimeout(() => {
      setLandedTiles(true);
    }, delayStart);

    const maxDiag = (puzzle.size - 1) * 2;
    const tStatic = setTimeout(() => {
      setTilesStatic(true);
    }, delayStart + maxDiag * 24 + 320);

    const timers = [];
    for (let d = 0; d <= maxDiag; d++) {
      if (d % 2 === 0 || puzzle.size <= 6) {
        const t = setTimeout(() => {
          rambushAudio.playTileClack(d, maxDiag);
        }, delayStart + d * 24);
        timers.push(t);
      }
    }
    return () => {
      clearTimeout(tStart);
      clearTimeout(tStatic);
      timers.forEach(clearTimeout);
    };
  }, [puzzle.id, tileWaveNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (resultModal || mapOpen || rulesOpen || clashPhase !== "none") return undefined;
    const iv = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(iv);
  }, [resultModal, mapOpen, rulesOpen, clashPhase]);

  useEffect(() => {
    const endDrag = () => {
      dragXRef.current.active = false;
    };
    window.addEventListener("mouseup", endDrag);
    return () => window.removeEventListener("mouseup", endDrag);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (optionsOpen) setOptionsOpen(false);
        else if (rulesOpen) setRulesOpen(false);
        else if (mapOpen) setMapOpen(false);
        else if (armedBooster) setArmedBooster(null);
        else onExit?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [optionsOpen, rulesOpen, mapOpen, armedBooster, onExit]);

  const loadLevel = useCallback((cfg) => {
    clashTimersRef.current.forEach(clearTimeout);
    clashTimersRef.current = [];
    clearUiTimers();
    clearTimeout(hopTimerRef.current);
    m3Ref.current = null;
    setClashPhase("none");
    setClashTargetIdx(-1);
    setClashResult(null);
    setM3State(null);
    setM3Selected(null);
    setGuardPartialMeters({});
    setActiveLevelCfg(cfg);
    setBoardMarks(new Array(cfg.size * cfg.size).fill(0));
    setHearts(cfg.maxHearts || 3);
    setMistakes(0);
    setStreak(0);
    setShieldActive(false);
    setArmedBooster(null);
    setCompassCells([]);
    setWrongIdx(-1);
    setElapsedSec(0);
    setResultModal(null);
    setMapOpen(false);
    setRulesOpen(false);
    setOptionsOpen(false);
    setHammieMood("idle");
    setSpeech(cfg.introLine);
    setTileWaveNonce((n) => n + 1);
    if (!String(cfg.id).startsWith("endless")) {
      setSave((prev) => ({ ...prev, currentLevelId: cfg.id }));
    }
  }, [clearUiTimers]);

  const boardAnalysis = useMemo(
    () => analyzeBoardState(puzzle, boardMarks),
    [puzzle, boardMarks]
  );

  const burstAtCell = useCallback(
    (idx, palette, count = 18) => {
      const el = gridWellRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const N = puzzle.size;
      const r = (idx / N) | 0;
      const c = idx % N;
      const cx = rect.left + ((c + 0.5) / N) * rect.width;
      const cy = rect.top + ((r + 0.5) / N) * rect.height;
      spawnBurst(cx, cy, count, palette);
    },
    [puzzle.size, spawnBurst]
  );

  const handleCheckVictory = useCallback(
    (nextMarks) => {
      const check = analyzeBoardState(puzzle, nextMarks);
      if (!check.solved) return false;

      rambushAudio.playVictoryFanfare();
      if (puzzle.isBoss) rambushAudio.playBossHit();
      triggerHammieHop("cheer");
      setSpeech(
        puzzle.isBoss
          ? "BOOM! Corporal Bleat's armor cracked right off! Victory!"
          : mistakes === 0
          ? "Flawless scouting! Not a single trap tripped!"
          : "Every hidden Guard accounted for! Nice work!"
      );

      setSave((prev) => {
        const alreadyCleared = prev.clearedIds.includes(puzzle.id);
        const clearedIds = alreadyCleared ? prev.clearedIds : [...prev.clearedIds, puzzle.id];
        const flawlessIds =
          mistakes === 0 && !prev.flawlessIds.includes(puzzle.id)
            ? [...prev.flawlessIds, puzzle.id]
            : prev.flawlessIds;
        const unlockedRelics =
          puzzle.relicReward && !prev.unlockedRelics.includes(puzzle.relicReward)
            ? [...prev.unlockedRelics, puzzle.relicReward]
            : prev.unlockedRelics;

        const nextBoosters = { ...prev.boosters };
        if (!alreadyCleared) {
          if (puzzle.relicReward === "horn") nextBoosters.compass += 1;
          if (puzzle.relicReward === "clover") nextBoosters.lens += 1;
          if (puzzle.relicReward === "acorn") nextBoosters.shield += 1;
          if (puzzle.isBoss) {
            nextBoosters.lens += 1;
            nextBoosters.broom += 1;
          }
        }
        return {
          ...prev,
          clearedIds,
          flawlessIds,
          unlockedRelics,
          boosters: nextBoosters,
        };
      });

      const el = gridWellRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        spawnBurst(rect.left + rect.width * 0.5, rect.top + rect.height * 0.45, 42, [
          "#f7df7d",
          "#86efac",
          "#a855f7",
          "#fff",
        ]);
      }
      scheduleUiTimer(() => setResultModal("victory"), 380);
      return true;
    },
    [puzzle, mistakes, spawnBurst, triggerHammieHop, scheduleUiTimer]
  );

  const commitGuardFound = useCallback(
    (idx, nextMarks, prevAnalysis) => {
      nextMarks[idx] = 1;
      const N = puzzle.size;
      const r = (idx / N) | 0;
      const c = idx % N;
      const reg = puzzle.regions[idx];

      const after = analyzeBoardState(puzzle, nextMarks);
      const justFinishedUnit =
        (!prevAnalysis.completedRegs[reg] && after.completedRegs[reg]) ||
        (!prevAnalysis.completedRows[r] && after.completedRows[r]) ||
        (!prevAnalysis.completedCols[c] && after.completedCols[c]);

      const nextStreak = streak + 1;
      setStreak(nextStreak);
      setCompassCells([]);
      setBoardMarks(nextMarks);

      burstAtCell(idx, puzzle.isBoss ? ["#c084fc", "#f7df7d", "#fff"] : ["#f7df7d", "#a8c69f", "#fff"]);
      rambushAudio.playPlaceGuard(nextStreak);
      if (justFinishedUnit) {
        scheduleUiTimer(() => rambushAudio.playRegionClear(), 90);
      }

      if (puzzle.isBoss) {
        scheduleUiTimer(() => rambushAudio.playBossHit(), 60);
        setSpeech(`Direct hit! Bleat lost armor! (${after.remainingGuards} guards left!)`);
      } else if (justFinishedUnit) {
        triggerHammieHop("cheer");
        setSpeech("Zone secured! Smooth deduction, Commander!");
      } else if (nextStreak >= 3) {
        setSpeech(`${nextStreak}× streak! Keep scanning!`);
      }

      handleCheckVictory(nextMarks);
    },
    [puzzle, streak, burstAtCell, handleCheckVictory, triggerHammieHop, scheduleUiTimer]
  );

  // Single Left OR Right Click (with drag!) safely marks/clears X
  const handleCellMouseDown = (idx, e) => {
    e.preventDefault();
    if (optionsOpen) setOptionsOpen(false);
    if (resultModal || mapOpen || rulesOpen || clashPhase !== "none") return;

    lastClickBtnRef.current = e.button;
    const isLeft = e.button === 0;
    const isRight = e.button === 2;
    const curVal = boardMarks[idx];

    if (isLeft && armedBooster === "lens") {
      setArmedBooster(null);
      setSave((prev) => ({
        ...prev,
        boosters: { ...prev.boosters, lens: Math.max(0, prev.boosters.lens - 1) },
      }));
      if (curVal === 1) return;
      const next = boardMarks.slice();
      if (puzzle.solution[idx] === 1) {
        commitGuardFound(idx, next, boardAnalysis);
        setSpeech("Scout Lens lock-on! Hidden Guard exposed safely!");
      } else {
        next[idx] = -1;
        setBoardMarks(next);
        burstAtCell(idx, ["#7dd3fc", "#ffffff"]);
        rambushAudio.playCompassPing();
        setSpeech("Scout Lens checked — clear grass here! Marked X safely.");
      }
      return;
    }

    if (!isLeft && !isRight) return;
    if (curVal === 1) return; // never overwrite a revealed Guard

    const targetVal = curVal === -1 ? 0 : -1;
    dragXRef.current = { active: true, targetVal };
    const next = boardMarks.slice();
    next[idx] = targetVal;
    setBoardMarks(next);
    if (targetVal === -1) {
      rambushAudio.playMarkX();
      burstAtCell(idx, ["#d8d0c1", "#9b9282", "#6e6559"], 5);
    } else rambushAudio.playUnmark();
  };

  const finishCoinClash = useCallback(
    (finalState) => {
      if (clashPhaseRef.current === "resolving" || clashPhaseRef.current === "rebricking" || clashPhaseRef.current === "none") {
        return;
      }
      clashPhaseRef.current = "resolving";
      setClashPhase("resolving");
      setM3Selected(null);
      m3DragRef.current.active = false;

      const meter = finalState?.meter ?? 0;
      const won = meter >= M3_METER_TARGET;
      const overcharged = meter >= M3_METER_MAX;
      let bonusBooster = null;
      if (overcharged) {
        const pool = ["lens", "shield", "compass", "broom"];
        bonusBooster = pool[(Math.random() * pool.length) | 0];
        setSave((prev) => ({
          ...prev,
          boosters: {
            ...prev.boosters,
            [bonusBooster]: (prev.boosters[bonusBooster] || 0) + 1,
          },
        }));
      }

      setClashResult({
        won,
        overcharged,
        score: finalState?.score || 0,
        meter,
        maxCombo: finalState?.maxCombo || 0,
        bonusBooster,
      });

      rambushAudio.playClashEnd(won);
      triggerHammieHop(won ? "cheer" : "scared");
      setSpeech(
        clashTargetIdx < 0
          ? overcharged
            ? `Practice 150% OVERCHARGE! +1 ${bonusBooster?.toUpperCase()} earned!`
            : won
            ? "Practice Blitz cleared! Ready for a real Guard!"
            : "Practice Blitz wrapped — try chaining cascades for 100%+!"
          : overcharged
          ? `150% OVERCHARGE! Guard crushed + bonus ${bonusBooster?.toUpperCase()} earned!`
          : won
          ? "Curse shattered! The Guard is knocked out cold!"
          : "Too slow — the Guard slipped back under! His shield is cracked for round two!"
      );

      const tRebrick = setTimeout(() => {
        setClashPhase("rebricking");
        const N = puzzle.size;
        for (let r = 0; r < N; r++) {
          const tClack = setTimeout(() => {
            rambushAudio.playTileRebrick(r, N);
          }, r * 44);
          clashTimersRef.current.push(tClack);
        }

        const tDone = setTimeout(() => {
          setClashPhase("none");
          setM3State(null);
          setClashResult(null);

          if (clashTargetIdx >= 0) {
            if (won) {
              setGuardPartialMeters((prev) => {
                const copy = { ...prev };
                delete copy[clashTargetIdx];
                return copy;
              });
              const nextMarks = boardMarks.slice();
              commitGuardFound(clashTargetIdx, nextMarks, boardAnalysis);
            } else {
              const carry = Math.min(50, Math.round(meter * 0.5));
              setGuardPartialMeters((prev) => ({ ...prev, [clashTargetIdx]: carry }));
            }
          }
          setClashTargetIdx(-1);
        }, N * 44 + 340);
        clashTimersRef.current.push(tDone);
      }, 920);
      clashTimersRef.current.push(tRebrick);
    },
    [puzzle.size, clashTargetIdx, boardMarks, boardAnalysis, commitGuardFound, triggerHammieHop]
  );

  const startCoinClash = useCallback(
    (targetIdx = -1) => {
      if (clashPhaseRef.current !== "none") return;
      clashTimersRef.current.forEach(clearTimeout);
      clashTimersRef.current = [];

      const now = performance.now();
      const initialMeter = targetIdx >= 0 ? guardPartialMeters[targetIdx] || 0 : 0;
      const initState = createMatch3State(M3_SIZE, initialMeter, now);
      m3Ref.current = initState;
      m3RenderNowRef.current = now;
      setM3State(initState);
      setM3Selected(null);
      setClashResult(null);
      setClashTargetIdx(targetIdx);
      setClashClockState("planning");
      clashClockRef.current = "planning";
      clashRemainRef.current = M3_BLITZ_MS;
      setClashTimeLeftMs(M3_BLITZ_MS);
      stasisLeftRef.current = M3_STASIS_CHARGES;
      setStasisLeft(M3_STASIS_CHARGES);
      setOptionsOpen(false);
      setArmedBooster(null);
      setClashPhase("peeling");
      setSpeech(
        targetIdx >= 0
          ? "Ambush! Match Hammelot coins fast to break the Guard's curse!"
          : "Practice Coin Clash! Match 3+ coins rapidly to build combos!"
      );

      for (let i = 0; i < 6; i++) {
        const t = setTimeout(() => {
          rambushAudio.playTileFall(i, 6);
        }, i * 52);
        clashTimersRef.current.push(t);
      }

      const tActive = setTimeout(() => {
        setClashPhase("active");
      }, 540);
      clashTimersRef.current.push(tActive);
    },
    [guardPartialMeters]
  );

  const activateStasis = useCallback(() => {
    if (clashPhaseRef.current !== "active") return;
    if (clashClockRef.current !== "running") return;
    if (stasisLeftRef.current <= 0) return;
    const nextCharges = stasisLeftRef.current - 1;
    stasisLeftRef.current = nextCharges;
    setStasisLeft(nextCharges);
    const now = performance.now();
    stasisStartPerfRef.current = now;
    clashClockRef.current = "stasis";
    setClashClockState("stasis");
    rambushAudio.playStasisFreeze();
    setSpeech("❄️ STASIS! Time & falling coins frozen — plan your next strike!");
  }, []);

  const resumeFromStasis = useCallback(() => {
    if (clashPhaseRef.current !== "active") return;
    if (clashClockRef.current !== "stasis") return;
    const now = performance.now();
    const frozenMs = Math.max(0, now - stasisStartPerfRef.current);
    if (m3Ref.current && frozenMs > 0) {
      m3Ref.current = shiftMatch3Timers(m3Ref.current, frozenMs);
      m3RenderNowRef.current = now;
      setM3State({ ...m3Ref.current });
    }
    clashClockRef.current = "running";
    clashLastTickPerfRef.current = now;
    setClashClockState("running");
    rambushAudio.playStasisResume();
    setSpeech("⚡ Time resumed — strike fast!");
  }, []);

  const triggerM3Swap = useCallback((r1, c1, r2, c2) => {
    if (clashPhaseRef.current !== "active" || !m3Ref.current) return;
    const now = performance.now();
    const wasStasis = clashClockRef.current === "stasis";
    const res = attemptSwap(m3Ref.current, r1, c1, r2, c2, now);
    if (!res.ok) return;

    if (res.valid && clashClockRef.current !== "running") {
      if (wasStasis) {
        const frozenMs = Math.max(0, now - stasisStartPerfRef.current);
        if (frozenMs > 0) {
          const t1 = m3Ref.current.grid[r1]?.[c1] ?? null;
          const t2 = m3Ref.current.grid[r2]?.[c2] ?? null;
          const h1 = m3Ref.current.hangUntil?.[r1]?.[c1] ?? 0;
          const h2 = m3Ref.current.hangUntil?.[r2]?.[c2] ?? 0;
          const shifted = shiftMatch3Timers(m3Ref.current, frozenMs);
          if (shifted.grid[r1]) shifted.grid[r1][c1] = t1;
          if (shifted.grid[r2]) shifted.grid[r2][c2] = t2;
          if (shifted.hangUntil?.[r1]) shifted.hangUntil[r1][c1] = h1;
          if (shifted.hangUntil?.[r2]) shifted.hangUntil[r2][c2] = h2;
          m3Ref.current = shifted;
        }
      }
      clashClockRef.current = "running";
      clashLastTickPerfRef.current = now;
      setClashClockState("running");
      if (wasStasis) {
        rambushAudio.playStasisResume();
      }
    }

    m3RenderNowRef.current = now;
    setM3State({ ...m3Ref.current });
    if (res.valid) rambushAudio.playCoinSwap();
    else rambushAudio.playCoinInvalid();
  }, []);

  const handleM3PointerDown = useCallback((r, c, e) => {
    if (clashPhaseRef.current !== "active" || !m3Ref.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    m3DragRef.current = {
      active: true,
      r,
      c,
      startX: e.clientX,
      startY: e.clientY,
      triggered: false,
    };
  }, []);

  useEffect(() => {
    if (clashPhase !== "active") return undefined;
    const onMove = (e) => {
      const d = m3DragRef.current;
      if (!d.active || d.triggered) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      if (Math.hypot(dx, dy) < 16) return;
      d.triggered = true;
      setM3Selected(null);
      if (Math.abs(dx) >= Math.abs(dy)) {
        triggerM3Swap(d.r, d.c, d.r, d.c + (dx > 0 ? 1 : -1));
      } else {
        triggerM3Swap(d.r, d.c, d.r + (dy > 0 ? 1 : -1), d.c);
      }
    };
    const onUp = () => {
      const d = m3DragRef.current;
      if (!d.active) return;
      const wasTriggered = d.triggered;
      const { r, c } = d;
      d.active = false;
      if (wasTriggered) return;

      const cur = m3Ref.current;
      const tile = cur?.grid?.[r]?.[c];
      const prevSel = m3SelectedRef.current;
      if (!tile) {
        if (prevSel && isAdjacent(prevSel.r, prevSel.c, r, c)) {
          setM3Selected(null);
          triggerM3Swap(prevSel.r, prevSel.c, r, c);
        }
        return;
      }
      if (tile.state !== "idle") return;

      if (!prevSel) {
        setM3Selected({ r, c });
      } else if (prevSel.r === r && prevSel.c === c) {
        setM3Selected(null);
      } else if (isAdjacent(prevSel.r, prevSel.c, r, c)) {
        setM3Selected(null);
        triggerM3Swap(prevSel.r, prevSel.c, r, c);
      } else {
        setM3Selected({ r, c });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [clashPhase, triggerM3Swap]);

  useEffect(() => {
    if (clashPhase !== "active") return undefined;
    const onSpace = (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) {
          if (clashClockRef.current === "stasis") {
            resumeFromStasis();
          } else if (clashClockRef.current === "running") {
            activateStasis();
          }
        }
      }
    };
    window.addEventListener("keydown", onSpace, true);
    return () => window.removeEventListener("keydown", onSpace, true);
  }, [clashPhase, activateStasis, resumeFromStasis]);

  useEffect(() => {
    if (clashPhase !== "active") return undefined;
    let rafId = 0;
    let lastTimerUi = performance.now();
    clashLastTickPerfRef.current = lastTimerUi;

    const tick = (now) => {
      const cur = m3Ref.current;
      if (!cur) return;

      if (clashClockRef.current !== "running") {
        let settledAny = false;
        let nextGrid = null;
        for (let r = 0; r < cur.size; r++) {
          const row = cur.grid[r];
          for (let c = 0; c < cur.size; c++) {
            const t = row[c];
            if (t && t.state === "invalid" && now >= t.stateEndsAt) {
              if (!nextGrid) nextGrid = cur.grid.slice();
              if (nextGrid[r] === row) nextGrid[r] = row.slice();
              nextGrid[r][c] = { ...t, state: "idle", swapDx: 0, swapDy: 0, fromRow: r, fromCol: c };
              settledAny = true;
            }
          }
        }
        if (settledAny) {
          const next = { ...cur, grid: nextGrid };
          m3Ref.current = next;
          m3RenderNowRef.current = now;
          setM3State(next);
        }
        clashLastTickPerfRef.current = now;
        rafId = requestAnimationFrame(tick);
        return;
      }

      const dt = Math.max(0, Math.min(100, now - clashLastTickPerfRef.current));
      clashLastTickPerfRef.current = now;
      clashRemainRef.current = Math.max(0, clashRemainRef.current - dt);
      const left = clashRemainRef.current;

      const { state: next, events, changed } = stepMatch3State(cur, now);
      m3Ref.current = next;

      if (events.length > 0) {
        for (const ev of events) {
          if (ev.type === "match") {
            rambushAudio.playCoinPling(ev.combo, ev.len);
            setM3GuardShake(true);
            scheduleUiTimer(() => setM3GuardShake(false), 180);
            const well = gridWellRef.current;
            if (well) {
              const rect = well.getBoundingClientRect();
              const px = rect.left + ((ev.col + 0.5) / M3_SIZE) * rect.width;
              const py = rect.top + ((ev.row + 0.5) / M3_SIZE) * rect.height;
              const palettes = [
                ["#f7df7d", "#fff6d6"],
                ["#6ee7b7", "#ecfdf5"],
                ["#60a5fa", "#eff6ff"],
                ["#fb7185", "#fff1f2"],
                ["#c084fc", "#faf5ff"],
              ];
              spawnBurst(px, py, ev.len >= 4 ? 16 : 9, palettes[ev.color] || palettes[0]);
            }
          } else if (ev.type === "milestone100") {
            rambushAudio.playClashMilestone(false);
          } else if (ev.type === "milestone150") {
            rambushAudio.playClashMilestone(true);
          }
        }
      }

      if (changed) {
        m3RenderNowRef.current = now;
        setM3State(next);
      }

      if (now - lastTimerUi >= 80 || left <= 0) {
        lastTimerUi = now;
        setClashTimeLeftMs(left);
      }

      if (left <= 0 || next.meter >= M3_METER_MAX) {
        setClashTimeLeftMs(left);
        finishCoinClash(next);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [clashPhase, finishCoinClash, spawnBurst, scheduleUiTimer]);

  // Double Left-Click opens / exposes the tile!
  const handleCellDoubleClick = (idx, e) => {
    e.preventDefault();
    if (lastClickBtnRef.current !== 0) return;
    if (resultModal || mapOpen || rulesOpen || armedBooster || clashPhase !== "none") return;
    if (boardMarks[idx] === 1) return;

    dragXRef.current.active = false;
    const next = boardMarks.slice();

    if (puzzle.solution[idx] === 1) {
      if (save.clashEnabled !== false) {
        startCoinClash(idx);
      } else {
        commitGuardFound(idx, next, boardAnalysis);
      }
    } else {
      next[idx] = -1;
      setBoardMarks(next);

      if (shieldActive) {
        setShieldActive(false);
        rambushAudio.playShieldBlock();
        burstAtCell(idx, ["#fde047", "#ffffff"]);
        setSpeech("Ram Shield blocked that trap! Heart & streak saved!");
        return;
      }

      rambushAudio.playMistake();
      setStreak(0);
      setMistakes((m) => m + 1);
      setWrongIdx(idx);
      setShaking(true);
      scheduleUiTimer(() => setWrongIdx(-1), 420);
      scheduleUiTimer(() => setShaking(false), 260);

      const nextHearts = Math.max(0, hearts - 1);
      setHearts(nextHearts);
      triggerHammieHop("scared");
      setSpeech(
        nextHearts <= 1
          ? "Watch out! Down to our last Heart — slow down and check the rows!"
          : "Ouch! No Guard hiding there — marked X for you."
      );

      if (nextHearts <= 0) {
        scheduleUiTimer(() => setResultModal("defeat"), 360);
      }
    }
  };

  const handleCellMouseEnter = (idx) => {
    if (!dragXRef.current.active || resultModal || mapOpen || rulesOpen || clashPhase !== "none") return;
    if (boardMarks[idx] === 1 || boardMarks[idx] === dragXRef.current.targetVal) return;
    const next = boardMarks.slice();
    next[idx] = dragXRef.current.targetVal;
    setBoardMarks(next);
    if (dragXRef.current.targetVal === -1) {
      rambushAudio.playMarkX();
      burstAtCell(idx, ["#d8d0c1", "#9b9282", "#6e6559"], 5);
    } else rambushAudio.playUnmark();
  };

  const handleUseLens = () => {
    if (save.boosters.lens <= 0 || resultModal || clashPhase !== "none") return;
    if (armedBooster === "lens") {
      const missing = [];
      for (let i = 0; i < puzzle.solution.length; i++) {
        if (puzzle.solution[i] === 1 && boardMarks[i] !== 1) missing.push(i);
      }
      if (!missing.length) return;
      setArmedBooster(null);
      setSave((prev) => ({
        ...prev,
        boosters: { ...prev.boosters, lens: Math.max(0, prev.boosters.lens - 1) },
      }));
      const next = boardMarks.slice();
      commitGuardFound(missing[0], next, boardAnalysis);
      setSpeech("Scout Lens spotted a hidden Guard right away!");
      return;
    }
    setArmedBooster("lens");
    rambushAudio.playCompassPing();
    setSpeech("Scout Lens ready! Click any tile to check safely (or click Lens again to auto-spot).");
  };

  const handleUseShield = () => {
    if (save.boosters.shield <= 0 || shieldActive || resultModal || clashPhase !== "none") return;
    setShieldActive(true);
    setSave((prev) => ({
      ...prev,
      boosters: { ...prev.boosters, shield: Math.max(0, prev.boosters.shield - 1) },
    }));
    rambushAudio.playShieldBlock();
    setSpeech("Ram Shield raised! Your next wrong tap is completely protected.");
  };

  const handleUseCompass = () => {
    if (save.boosters.compass <= 0 || resultModal || clashPhase !== "none") return;
    const hint = findCompassHint(puzzle, boardMarks);
    setCompassCells(hint.cells || []);
    setSpeech(hint.message);
    setSave((prev) => ({
      ...prev,
      boosters: { ...prev.boosters, compass: Math.max(0, prev.boosters.compass - 1) },
    }));
    rambushAudio.playCompassPing();
  };

  const handleUseBroom = () => {
    if (save.boosters.broom <= 0 || resultModal || clashPhase !== "none") return;
    const targets = findBroomSweepIndices(puzzle, boardMarks);
    if (!targets.length) {
      setSpeech("Nothing dead to sweep yet — place a Guard first so the Broom has a trail!");
      return;
    }
    const next = boardMarks.slice();
    targets.forEach((idx, k) => {
      next[idx] = -1;
      if (k % 3 === 0) burstAtCell(idx, ["#f3e4c3", "#a8c69f"]);
    });
    setBoardMarks(next);
    setSave((prev) => ({
      ...prev,
      boosters: { ...prev.boosters, broom: Math.max(0, prev.boosters.broom - 1) },
    }));
    rambushAudio.playBroomSweep();
    setSpeech(`Swept ${targets.length} impossible square${targets.length === 1 ? "" : "s"} clean!`);
  };

  const launch10x10Skirmish = () => {
    const n = save.endlessCounter || 1;
    loadLevel(
      buildCustomOrEndlessLevel({
        id: `endless-${n}`,
        title: `10×10 Skirmish #${n}`,
        size: 10,
        starsPerUnit: 1,
        difficulty: "challenging",
        seed: `rambush_10x10_skirmish_v2_${n}`,
      })
    );
    setSave((p) => ({ ...p, endlessCounter: n + 1 }));
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  const bossHpPct = puzzle.isBoss
    ? Math.max(0, Math.round((boardAnalysis.remainingGuards / puzzle.totalGuards) * 100))
    : 100;

  const nextCampaignLevel = useMemo(() => {
    const idx = CHAPTER_1_LEVELS.findIndex((l) => l.id === puzzle.id);
    if (idx >= 0 && idx + 1 < CHAPTER_1_LEVELS.length) return CHAPTER_1_LEVELS[idx + 1];
    return null;
  }, [puzzle.id]);

  const N = puzzle.size;
  const totalCells = N * N;
  const activeXStyle = X_STYLE_OPTIONS.find((x) => x.id === save.xStyle) || X_STYLE_OPTIONS[0];

  const peelParams = useMemo(() => {
    return Array.from({ length: totalCells }, (_, idx) => {
      const r = (idx / N) | 0;
      const c = idx % N;
      const seed = (idx * 37 + r * 17 + c * 53) % 100;
      const delay = Math.round(((seed * 2.4 + (N - 1 - r) * 18) % 260));
      const rot = ((seed % 37) - 18);
      const dx = (((seed * 7) % 56) - 28);
      const rebrickDelay = (N - 1 - r) * 42 + ((c * 19 + r * 7) % 35);
      return { delay, rot, dx, rebrickDelay };
    });
  }, [N, totalCells]);

  const m3RenderList = useMemo(() => {
    if (!m3State) return { tiles: [], poofs: [] };
    const tiles = [];
    const poofs = m3State.poofs.slice();
    for (let r = 0; r < m3State.size; r++) {
      for (let c = 0; c < m3State.size; c++) {
        const t = m3State.grid[r][c];
        if (!t) continue;
        if (t.state === "clearing") {
          poofs.push({
            id: `poof-${t.uid}-${t.clearStartedAt}`,
            row: t.row,
            col: t.col,
            color: t.color,
            startedAt: t.clearStartedAt,
            endsAt: t.clearStartedAt + M3_TIMINGS.POOF_TOTAL_MS,
          });
        } else {
          tiles.push(t);
        }
      }
    }
    return { tiles, poofs };
  }, [m3State]);

  const comboWindowFrac =
    m3State && m3State.combo > 0
      ? Math.max(
          0,
          Math.min(1, (m3State.comboExpiresAt - m3RenderNowRef.current) / M3_TIMINGS.COMBO_WINDOW_MS)
        )
      : 0;

  return (
    <div
      className={`hm-rb-root ${entered ? "is-entered" : ""}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Locked 1920x1080 Virtual Canvas scaled uniformly in outer shell so shake never overrides scale */}
      <div className="hm-rb-scale-shell" style={{ transform: `scale(${stageScale})` }}>
        <div className={`hm-rb-canvas ${shaking ? "is-shaking" : ""}`}>
        <img className="hm-rb-backdrop" src="/rambush/bg_meadow.webp" alt="" />
        <div className="hm-rb-backdrop-scrim" />

        {/* Carved Wood Top Navigation */}
        <div className="hm-rb-top-nav-left">
          <button
            type="button"
            className="hm-rb-wood-btn"
            onClick={onExit}
            title="Return to HammelArt Atelier (Esc)"
          >
            <ArrowLeft size={16} /> Atelier
          </button>
          <button
            type="button"
            className="hm-rb-wood-btn"
            onClick={() => setMapOpen(true)}
            title="Open Campaign Trail Map"
          >
            <MapIcon size={16} /> Trail Map
          </button>
        </div>

        <div className="hm-rb-top-nav-right">
          {puzzle.isBoss && (
            <button
              type="button"
              className="hm-rb-wood-btn"
              onClick={() => setMapOpen(true)}
              title="Open Trail Map"
            >
              <MapIcon size={16} /> Map
            </button>
          )}
          <button
            type="button"
            className="hm-rb-options-gear-btn"
            onClick={() => setOptionsOpen((v) => !v)}
            title="Game Options & Controls"
            aria-label="Game Options"
          >
            <img src="/rambush/icon_options.webp" alt="Options" />
          </button>
        </div>

        {/* Carved Parchment Options Popover */}
        {optionsOpen && (
          <div className="hm-rb-options-popover">
            <div className="hm-rb-opt-head">
              <span>Scout Options</span>
              <button
                type="button"
                className="hm-rb-music-ctrl"
                onClick={() => setOptionsOpen(false)}
                aria-label="Close options"
              >
                <X size={15} />
              </button>
            </div>

            <button
              type="button"
              className={`hm-rb-opt-row ${!sfxMuted ? "is-on" : ""}`}
              onClick={() => {
                const next = !sfxMuted;
                setSfxMuted(next);
                rambushAudio.setMuted(next);
              }}
            >
              <span>Sound Effects</span>
              {sfxMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>

            <button
              type="button"
              className="hm-rb-opt-row"
              onClick={() => {
                const idx = X_STYLE_OPTIONS.findIndex((x) => x.id === activeXStyle.id);
                const next = X_STYLE_OPTIONS[(idx + 1) % X_STYLE_OPTIONS.length];
                setSave((p) => ({ ...p, xStyle: next.id }));
              }}
            >
              <span>X Marker Style</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <img
                  src={activeXStyle.img}
                  alt=""
                  style={{ width: 18, height: 18, objectFit: "contain" }}
                />
                {activeXStyle.label}
              </span>
            </button>

            <button
              type="button"
              className="hm-rb-opt-row"
              onClick={() => {
                setOptionsOpen(false);
                setRulesOpen(true);
              }}
            >
              <span>How to Play / Rules</span>
              <HelpCircle size={16} />
            </button>

            <button
              type="button"
              className="hm-rb-opt-row"
              onClick={() => loadLevel(activeLevelCfg)}
            >
              <span>Restart Stage</span>
              <RotateCcw size={16} />
            </button>

            <button
              type="button"
              className={`hm-rb-opt-row ${save.clashEnabled !== false ? "is-on" : ""}`}
              onClick={() => setSave((p) => ({ ...p, clashEnabled: p.clashEnabled === false }))}
            >
              <span>Guard Coin Clash</span>
              <span>{save.clashEnabled !== false ? "ON" : "OFF"}</span>
            </button>

            <button
              type="button"
              className="hm-rb-opt-row"
              onClick={() => startCoinClash(-1)}
              disabled={clashPhase !== "none"}
            >
              <span>Play Practice Coin Clash</span>
              <Zap size={16} />
            </button>

            <button
              type="button"
              className="hm-rb-opt-row"
              onClick={launch10x10Skirmish}
            >
              <span>Launch 10×10 Skirmish</span>
              <Swords size={16} />
            </button>

            {onLockPreview && (
              <button
                type="button"
                className="hm-rb-opt-row"
                onClick={onLockPreview}
              >
                <span>Lock Dev Preview</span>
                <Lock size={15} />
              </button>
            )}
          </div>
        )}

        {/* LEFT WING: Fixed 1920x1080 Placement for Logo, Parchment Note, Big Grounded Hammie */}
        <aside className="hm-rb-left-wing">
          <div className="hm-rb-logo-anchor">
            <img className="hm-rb-logo-img" src="/rambush/rambush_emblem.webp" alt="Rambush" />
            <div className="hm-rb-subtitle-ribbon">The Siege of Hammelot</div>
          </div>

          <div className="hm-rb-parchment-note">{speech}</div>

          {/* All 3 poses kept mounted cleanly grounded with soft oval contact shadow */}
          <div className={`hm-rb-hammie-anchor ${hammieStepHop ? "is-step-hop" : ""}`}>
            <div className="hm-rb-ground-shadow" aria-hidden="true" />
            <div
              className={`hm-rb-hammie-layer hm-rb-hammie-sprite ${hammieMood === "idle" ? "is-active" : ""}`}
              style={{ backgroundPosition: `${hammieIdleFrame * 20}% 0%` }}
              role="img"
              aria-label="Scout Hammie"
            />
            <img
              className={`hm-rb-hammie-layer ${hammieMood === "cheer" ? "is-active" : ""}`}
              src="/rambush/hammie_cheer.webp"
              alt="Cheering Hammie"
            />
            <img
              className={`hm-rb-hammie-layer ${hammieMood === "scared" ? "is-active" : ""}`}
              src="/rambush/hammie_scared.webp"
              alt="Nervous Hammie"
            />
          </div>
        </aside>

        {/* CENTER COLUMN: Generous Carved Stone Battlefield */}
        <section className="hm-rb-center-stack" aria-label="Rambush Battlefield">
          <div className="hm-rb-hud-top">
            <img className="hm-rb-frame-art" src="/rambush/hud_top.webp" alt="" />
            <div className="hm-rb-top-title-slot">
              {clashPhase !== "none"
                ? "COIN CLASH · DE-CURSE!"
                : `${puzzle.id} ${puzzle.title.toUpperCase()}`}
            </div>
            {clashPhase !== "none" ? (
              <div className="hm-rb-top-stats-slot hm-rb-clash-top-stats">
                <div
                  className={`hm-rb-clash-timer ${
                    clashClockState === "planning"
                      ? "is-planning"
                      : clashClockState === "stasis"
                      ? "is-stasis"
                      : clashTimeLeftMs <= 3500
                      ? "is-urgent"
                      : ""
                  }`}
                  aria-label="Clash timer"
                >
                  {clashClockState === "stasis" ? (
                    <Snowflake size={17} />
                  ) : (
                    <Timer size={17} />
                  )}
                  <span>
                    {clashClockState === "planning"
                      ? `PLAN · ${(clashTimeLeftMs / 1000).toFixed(1)}s`
                      : `${(clashTimeLeftMs / 1000).toFixed(1)}s`}
                  </span>
                </div>

                <div className="hm-rb-clash-score">
                  SCORE <span>{(m3State?.score || 0).toLocaleString()}</span>
                </div>

                <div className={`hm-rb-clash-combo ${(m3State?.combo || 0) >= 2 ? "is-hot" : ""}`}>
                  <span>
                    {(m3State?.combo || 0) >= 2
                      ? `×${(1 + Math.min(2.0, ((m3State?.combo || 1) - 1) * 0.25)).toFixed(2).replace(/\.00$/, "")} COMBO`
                      : "CHAIN READY"}
                  </span>
                  <div className="hm-rb-clash-combo-bar">
                    <div style={{ width: `${Math.round(comboWindowFrac * 100)}%` }} />
                  </div>
                </div>
              </div>
            ) : (
              <div className="hm-rb-top-stats-slot">
                <div className="hm-rb-hearts" aria-label={`Hearts remaining: ${hearts}`}>
                  {Array.from({ length: puzzle.maxHearts || 3 }, (_, i) => (
                    <img
                      key={i}
                      className={`hm-rb-heart-sprite ${i < hearts ? "" : "is-lost"}`}
                      src={
                        i < hearts
                          ? "/rambush/icon_heart_full.webp"
                          : "/rambush/icon_heart_empty.webp"
                      }
                      alt={i < hearts ? "Heart" : "Broken Heart"}
                    />
                  ))}
                  {shieldActive && (
                    <span className="hm-rb-shield-aura" title="Mistake Shield Active">
                      <Shield size={13} /> WARD
                    </span>
                  )}
                </div>

                <div className="hm-rb-found-counter">
                  FOUND <span>{boardAnalysis.placedGuards}</span> / {puzzle.totalGuards}
                </div>

                <button
                  type="button"
                  className="hm-rb-rules-btn"
                  onClick={() => setRulesOpen(true)}
                  title="View Scout Rules & Controls"
                >
                  <HelpCircle size={16} /> Rules
                </button>
              </div>
            )}
          </div>

          <div className="hm-rb-board-wrap">
            <img className="hm-rb-frame-art" src="/rambush/board_frame.webp" alt="" />

            {/* Match-3 7x7 Coin Arena rendered cleanly underneath the peeling stone tiles */}
            {clashPhase !== "none" && m3State && (
              <div
                className={`hm-rb-m3-well ${clashPhase === "active" ? "is-interactive" : ""} ${
                  clashClockState === "stasis" ? "is-stasis" : ""
                }`}
                aria-label="Hammelot Coin Clash Board"
              >
                <div className="hm-rb-m3-sockets">
                  {Array.from({ length: M3_SIZE * M3_SIZE }, (_, k) => (
                    <div
                      key={k}
                      className="hm-rb-m3-socket"
                      onPointerDown={(e) =>
                        handleM3PointerDown((k / M3_SIZE) | 0, k % M3_SIZE, e)
                      }
                    />
                  ))}
                </div>

                {m3RenderList.tiles.map((tile) => {
                  const colorName = M3_COLORS[tile.color] || "gold";
                  const isSel =
                    m3Selected && m3Selected.r === tile.row && m3Selected.c === tile.col;
                  const dx =
                    tile.state === "swapping"
                      ? tile.fromCol - tile.col
                      : tile.state === "invalid"
                      ? tile.swapDx
                      : 0;
                  const dy =
                    tile.state === "swapping" || tile.state === "falling"
                      ? tile.fromRow - tile.row
                      : tile.state === "invalid"
                      ? tile.swapDy
                      : 0;
                  const durMs = Math.max(80, tile.stateEndsAt - tile.stateStartedAt);

                  return (
                    <div
                      key={tile.uid}
                      className={`hm-rb-m3-coin-slot ${isSel ? "is-selected" : ""}`}
                      style={{
                        left: `${(tile.col * 100) / M3_SIZE}%`,
                        top: `${(tile.row * 100) / M3_SIZE}%`,
                        width: `${100 / M3_SIZE}%`,
                        height: `${100 / M3_SIZE}%`,
                      }}
                      onPointerDown={(e) => handleM3PointerDown(tile.row, tile.col, e)}
                      role="button"
                      tabIndex={-1}
                      aria-label={`${colorName} coin row ${tile.row + 1} col ${tile.col + 1}`}
                    >
                      <div
                        key={`${tile.state}-${tile.stateStartedAt}`}
                        className={`hm-rb-m3-coin-mover state-${tile.state}`}
                        style={{
                          "--m3-dx": dx,
                          "--m3-dy": dy,
                          "--m3-dur": `${durMs}ms`,
                        }}
                      >
                        <img
                          className="hm-rb-m3-coin-img"
                          src={`/rambush/coin_${colorName}.webp`}
                          alt=""
                          draggable={false}
                        />
                      </div>
                    </div>
                  );
                })}

                {m3RenderList.poofs.map((p) => {
                  const colorName = M3_COLORS[p.color] || "gold";
                  return (
                    <div
                      key={p.id}
                      className="hm-rb-m3-poof-slot"
                      style={{
                        left: `${(p.col * 100) / M3_SIZE}%`,
                        top: `${(p.row * 100) / M3_SIZE}%`,
                        width: `${100 / M3_SIZE}%`,
                        height: `${100 / M3_SIZE}%`,
                      }}
                      aria-hidden="true"
                    >
                      <div
                        className="hm-rb-m3-poof-sprite"
                        style={{
                          backgroundImage: `url("/rambush/coin_${colorName}_poof.webp")`,
                        }}
                      />
                    </div>
                  );
                })}

                {m3State.popups.map((pop) => (
                  <div
                    key={pop.id}
                    className={`hm-rb-m3-popup ${pop.isBig ? "is-big" : ""}`}
                    style={{
                      left: `${((pop.col + 0.5) * 100) / M3_SIZE}%`,
                      top: `${((pop.row + 0.35) * 100) / M3_SIZE}%`,
                    }}
                    aria-hidden="true"
                  >
                    <div>{pop.text}</div>
                    {pop.subtext && <div className="hm-rb-m3-popup-sub">{pop.subtext}</div>}
                  </div>
                ))}

                {clashClockState === "stasis" && clashPhase === "active" && (
                  <div className="hm-rb-m3-stasis-frost" aria-hidden="true">
                    <div
                      className="hm-rb-m3-stasis-banner"
                      onClick={resumeFromStasis}
                      style={{ pointerEvents: "auto", cursor: "pointer" }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.code === "Space") {
                          e.preventDefault();
                          e.stopPropagation();
                          resumeFromStasis();
                        }
                      }}
                    >
                      ❄️ STASIS ACTIVE — SWAP A COIN OR PRESS SPACE TO RESUME
                    </div>
                  </div>
                )}

                {clashResult && clashPhase === "resolving" && (
                  <div className={`hm-rb-clash-stamp ${clashResult.won ? "is-won" : "is-lost"}`}>
                    <div className="hm-rb-clash-stamp-title">
                      {clashResult.overcharged
                        ? "⚡ 150% OVERCHARGE!"
                        : clashResult.won
                        ? "✨ CURSE BROKEN!"
                        : "GUARD ESCAPED!"}
                    </div>
                    <div className="hm-rb-clash-stamp-sub">
                      Score {clashResult.score.toLocaleString()} · {clashResult.meter}% Power
                      {clashResult.bonusBooster
                        ? ` · +1 ${clashResult.bonusBooster.toUpperCase()}!`
                        : ""}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div
              ref={gridWellRef}
              className={`hm-rb-grid-well ${clashPhase === "peeling" ? "is-peeling" : ""} ${
                clashPhase === "active" || clashPhase === "resolving" ? "is-peeled" : ""
              } ${clashPhase === "rebricking" ? "is-rebricking" : ""}`}
              style={{
                gridTemplateColumns: `repeat(${N}, 1fr)`,
                gridTemplateRows: `repeat(${N}, 1fr)`,
              }}
            >
              {Array.from({ length: totalCells }, (_, idx) => {
                const r = (idx / N) | 0;
                const c = idx % N;
                const reg = puzzle.regions[idx];
                const colorIdx = puzzle.regionColors[reg] ?? reg % 10;
                const val = boardMarks[idx];
                const isCompHint = compassCells.includes(idx);
                const isRegDone = boardAnalysis.completedRegs[reg];
                const diagDelay = (r + c) * 24;
                const rot = ((r * 3 + c * 5 + reg) % 4) * 90;
                const pPar = peelParams[idx];

                return (
                  <button
                    key={`${puzzle.id}-${tileWaveNonce}-${idx}`}
                    type="button"
                    className={`hm-rb-cell ${landedTiles ? "is-landed" : ""} ${
                      tilesStatic ? "is-static" : ""
                    } ${clashPhase === "peeling" ? "is-peeling" : ""} ${
                      clashPhase === "rebricking" ? "is-rebricking" : ""
                    } ${isRegDone ? "is-reg-done" : ""} ${
                      val === -1 ? "is-carved-cell" : ""
                    } ${isCompHint ? "is-compass-hint" : ""} ${wrongIdx === idx ? "is-wrong" : ""}`}
                    style={{
                      animationDelay:
                        clashPhase === "peeling"
                          ? `${pPar.delay}ms`
                          : clashPhase === "rebricking"
                          ? `${pPar.rebrickDelay}ms`
                          : landedTiles && !tilesStatic
                          ? `${diagDelay}ms`
                          : "0ms",
                      "--peel-dx": `${pPar.dx}px`,
                      "--peel-rot": `${pPar.rot}deg`,
                    }}
                    onMouseDown={(e) => handleCellMouseDown(idx, e)}
                    onDoubleClick={(e) => handleCellDoubleClick(idx, e)}
                    onMouseEnter={() => handleCellMouseEnter(idx)}
                    aria-label={`Row ${r + 1} Col ${c + 1}`}
                  >
                    <img
                      className="hm-rb-tile-sprite"
                      src={`/rambush/tile_${colorIdx}.webp`}
                      alt=""
                      style={{ transform: `rotate(${rot}deg)` }}
                    />

                    {val === 1 && (
                      <>
                        <span className="hm-rb-guard-shadow" aria-hidden="true" />
                        <img
                          className="hm-rb-guard-sprite"
                          src="/rambush/guard_token.webp"
                          alt="Bewitched Guard"
                        />
                      </>
                    )}

                    {val === -1 &&
                      (activeXStyle.sheet ? (
                        <span
                          className="hm-rb-x-wrap is-carved hm-rb-x-sheet"
                          style={{ backgroundImage: `url("${activeXStyle.sheet}")` }}
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="hm-rb-x-wrap is-carved" aria-hidden="true">
                          <img
                            className="hm-rb-x-stroke hm-rb-x-resting"
                            src={activeXStyle.img}
                            alt=""
                          />
                          <img
                            className="hm-rb-x-stroke hm-rb-x-stroke-a"
                            src={activeXStyle.img}
                            alt=""
                          />
                          <img
                            className="hm-rb-x-stroke hm-rb-x-stroke-b1"
                            src={activeXStyle.img}
                            alt=""
                          />
                          <img
                            className="hm-rb-x-stroke hm-rb-x-stroke-b2"
                            src={activeXStyle.img}
                            alt=""
                          />
                        </span>
                      ))}
                  </button>
                );
              })}

              {/* Borderless pure color zones: subtle hairline grid seams only, zero black zone lines */}
              <svg
                className="hm-rb-grid-lines-svg"
                viewBox={`0 0 ${N * 100} ${N * 100}`}
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                {[...wallSegments.thinSegs, ...wallSegments.thickSegs].map((s, idx) => (
                  <line
                    key={`g-${idx}`}
                    x1={s.x1}
                    y1={s.y1}
                    x2={s.x2}
                    y2={s.y2}
                    stroke="rgba(43, 33, 26, 0.14)"
                    strokeWidth="2"
                  />
                ))}
              </svg>
            </div>
          </div>

          <div className="hm-rb-hud-bottom">
            <img className="hm-rb-frame-art" src="/rambush/hud_bottom.webp" alt="" />
            <div className="hm-rb-bottom-slot">
              <div className="hm-rb-boosters-row">
                <button
                  type="button"
                  className={`hm-rb-booster-btn ${armedBooster === "lens" ? "is-armed" : ""}`}
                  onClick={handleUseLens}
                  disabled={save.boosters.lens <= 0 || Boolean(resultModal)}
                  title="Scout Lens: Reveal 1 tile safely (click tile, or click Lens again to auto-spot)"
                >
                  <img src="/rambush/boost_lens.webp" alt="Scout Lens" />
                  <span className="hm-rb-booster-count">{save.boosters.lens}</span>
                </button>

                <button
                  type="button"
                  className={`hm-rb-booster-btn ${shieldActive ? "is-armed" : ""}`}
                  onClick={handleUseShield}
                  disabled={save.boosters.shield <= 0 || shieldActive || Boolean(resultModal)}
                  title="Ram Shield: Protects against your next mistake"
                >
                  <img src="/rambush/boost_shield.webp" alt="Ram Shield" />
                  <span className="hm-rb-booster-count">{save.boosters.shield}</span>
                </button>

                <button
                  type="button"
                  className="hm-rb-booster-btn"
                  onClick={handleUseCompass}
                  disabled={save.boosters.compass <= 0 || Boolean(resultModal)}
                  title="Golden Compass: Points out a solvable row or colored zone"
                >
                  <img src="/rambush/boost_compass.webp" alt="Golden Compass" />
                  <span className="hm-rb-booster-count">{save.boosters.compass}</span>
                </button>

                <button
                  type="button"
                  className="hm-rb-booster-btn"
                  onClick={handleUseBroom}
                  disabled={save.boosters.broom <= 0 || Boolean(resultModal)}
                  title="Feather Broom: Sweeps impossible X tiles around confirmed Guards"
                >
                  <img src="/rambush/boost_broom.webp" alt="Feather Broom" />
                  <span className="hm-rb-booster-count">{save.boosters.broom}</span>
                </button>
              </div>

              <div className="hm-rb-music-pill" title="Connected to Atelier Music Vault">
                <Music size={17} style={{ flexShrink: 0 }} />
                <span className="hm-rb-music-title">
                  {audioPlayer.currentTrack?.title ||
                    audioPlayer.currentTrack?.filename ||
                    "Music Vault Idle"}
                </span>
                <button
                  type="button"
                  className="hm-rb-music-ctrl"
                  onClick={() => audioController.prev()}
                  title="Previous Track"
                >
                  <SkipBack size={13} />
                </button>
                <button
                  type="button"
                  className="hm-rb-music-ctrl"
                  onClick={() => audioController.togglePlayPause()}
                  title={audioPlayer.isPlaying ? "Pause Music" : "Play Music"}
                >
                  {audioPlayer.isPlaying ? <Pause size={13} /> : <Play size={13} />}
                </button>
                <button
                  type="button"
                  className="hm-rb-music-ctrl"
                  onClick={() => audioController.next()}
                  title="Next Track"
                >
                  <SkipForward size={13} />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT WING: Clash Card (during Match-3) OR Relics & Map OR Boss Duel */}
        <aside className="hm-rb-right-wing">
          {clashPhase !== "none" ? (
            <div className="hm-rb-clash-card">
              <div className="hm-rb-clash-head">
                <span className="hm-rb-clash-badge">
                  {clashTargetIdx >= 0 ? "DE-CURSE DUEL" : "PRACTICE BLITZ"}
                </span>
                <h3>{clashTargetIdx >= 0 ? "Bewitched Guard" : "Hammelot Royal Mint"}</h3>
              </div>

              <div className={`hm-rb-clash-enemy-box ${m3GuardShake ? "is-hit" : ""}`}>
                <img
                  className="hm-rb-clash-enemy-img"
                  src="/rambush/guard_token.webp"
                  alt="Bewitched Guard"
                />
                <div className="hm-rb-clash-pct">
                  <span>{m3State?.meter || 0}%</span>
                  <small>/ 150%</small>
                </div>
              </div>

              <div className="hm-rb-clash-meter-wrap" aria-label="De-curse power meter">
                <div className="hm-rb-clash-meter-track">
                  <div
                    className={`hm-rb-clash-meter-fill ${
                      (m3State?.meter || 0) >= 100 ? "is-broken" : ""
                    } ${(m3State?.meter || 0) >= 150 ? "is-overcharged" : ""}`}
                    style={{
                      width: `${Math.min(100, ((m3State?.meter || 0) / M3_METER_MAX) * 100)}%`,
                    }}
                  />
                  <div className="hm-rb-clash-meter-mark" title="100% — Curse Broken!" />
                </div>
                <div className="hm-rb-clash-meter-ticks">
                  <span>0%</span>
                  <span>100% BREAK</span>
                  <span>150% MAX</span>
                </div>
              </div>

              <div className="hm-rb-clash-status-txt">
                {(m3State?.meter || 0) >= 150
                  ? "⚡ MAX OVERCHARGE! +1 Bonus Booster unlocked!"
                  : (m3State?.meter || 0) >= 100
                  ? "✨ Curse broken! Push remaining seconds for 150% loot!"
                  : clashClockState === "planning"
                  ? "Clock paused! Plan your opener — first swap starts the 11s blitz!"
                  : clashClockState === "stasis"
                  ? "❄️ Time frozen! Line up your next combo & swap to resume!"
                  : "Chain matches fast & use Stasis (Space) to pause!"}
              </div>

              <div className="hm-rb-clash-legend">
                <span>3 = +8%</span>
                <span>4 = +16%</span>
                <span>5 = +28%</span>
                <span>Chains = ×Power!</span>
              </div>

              <button
                type="button"
                className="hm-rb-stasis-btn"
                onClick={activateStasis}
                disabled={clashPhase !== "active" || clashClockState !== "running" || stasisLeft <= 0}
                title="Freeze the clock & falling coins until your next swap (Spacebar)"
              >
                <Snowflake size={18} />
                <span>
                  {clashClockState === "stasis"
                    ? "Time Frozen (Swap to Resume)"
                    : `Stasis Freeze (${stasisLeft}) · [Space]`}
                </span>
              </button>

              <div className="hm-rb-clash-mini-stats">
                <div>
                  <strong>{m3State?.matchesCleared || 0}</strong>
                  <span>Matches</span>
                </div>
                <div>
                  <strong>{m3State?.maxCombo || 0}×</strong>
                  <span>Best Chain</span>
                </div>
              </div>

              {clashTargetIdx === -1 && clashPhase === "active" && (
                <button
                  type="button"
                  className="hm-rb-wood-btn"
                  style={{ width: "100%", justifyContent: "center" }}
                  onClick={() => finishCoinClash(m3Ref.current)}
                >
                  Finish Practice
                </button>
              )}
            </div>
          ) : puzzle.isBoss ? (
            <div className="hm-rb-boss-duel-wrap">
              <div className="hm-rb-boss-banner">
                <div className="hm-rb-boss-name">{puzzle.bossName}</div>
                <div className="hm-rb-boss-sub">{puzzle.bossSubtitle}</div>
                <div className="hm-rb-boss-hp-track">
                  <div className="hm-rb-boss-hp-fill" style={{ width: `${bossHpPct}%` }} />
                </div>
              </div>

              <div className="hm-rb-boss-mini-relics" title="Equipped Relics">
                {RELIC_META.map((rel) => {
                  const unlocked = save.unlockedRelics.includes(rel.id);
                  return (
                    <img
                      key={rel.id}
                      src={rel.img}
                      alt={rel.name}
                      className={unlocked ? "" : "is-locked"}
                    />
                  );
                })}
              </div>

              <div className="hm-rb-boss-sprite-wrap">
                <div className="hm-rb-boss-shadow" aria-hidden="true" />
                <img
                  className="hm-rb-boss-hero-sprite"
                  src="/rambush/boss_bleat.webp"
                  alt={puzzle.bossName}
                />
              </div>
            </div>
          ) : (
            <div className="hm-rb-relics-anchor">
              <div className="hm-rb-relics-panel-wrap">
                <img className="hm-rb-frame-art" src="/rambush/relics_panel.webp" alt="" />

                <div className="hm-rb-panel-upper">
                  <button
                    type="button"
                    className="hm-rb-map-btn"
                    onClick={() => setMapOpen(true)}
                    title="Open Campaign Trail & 10×10 Skirmish"
                  >
                    <img src="/rambush/map_scroll.webp" alt="Adventure Map" />
                    <div className="hm-rb-map-nodes-preview">
                      {CHAPTER_1_LEVELS.map((lvl) => (
                        <span
                          key={lvl.id}
                          className={`hm-rb-map-dot ${
                            save.clearedIds.includes(lvl.id) ? "is-done" : ""
                          } ${puzzle.id === lvl.id ? "is-current" : ""} ${
                            lvl.isBoss ? "is-boss" : ""
                          }`}
                        />
                      ))}
                    </div>
                    <span className="hm-rb-map-label">World Map</span>
                  </button>
                </div>

                {RELIC_META.map((rel, slotIdx) => {
                  const unlocked = save.unlockedRelics.includes(rel.id);
                  return (
                    <div
                      key={rel.id}
                      className={`hm-rb-relic-slot slot-${slotIdx} ${unlocked ? "" : "is-locked"}`}
                      title={`${rel.name}${unlocked ? " (Unlocked)" : " (Locked)"} — ${rel.desc}`}
                    >
                      <img src={rel.img} alt={rel.name} />
                    </div>
                  );
                })}
              </div>

              <div className="hm-rb-wing-quickbar">
                <button
                  type="button"
                  className="hm-rb-wood-btn is-gold"
                  onClick={launch10x10Skirmish}
                  title="Jump straight into a 10×10 10-Zone Battle!"
                >
                  <Swords size={16} /> 10×10 Skirmish
                </button>
                <button
                  type="button"
                  className="hm-rb-wood-btn"
                  onClick={() => startCoinClash(-1)}
                  disabled={clashPhase !== "none"}
                  title="Jump straight into a 7×7 Coin Match-3 Blitz!"
                >
                  <Zap size={16} /> Coin Clash
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Big Center Trail Map Modal */}
        {mapOpen && (
          <div
            className="hm-rb-center-overlay"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMapOpen(false);
            }}
          >
            <div className="hm-rb-map-card">
              <div className="hm-rb-map-head">
                <h2>Chapter 1: Meadows of Hammelot</h2>
                <button
                  type="button"
                  className="hm-rb-wood-btn"
                  onClick={() => setMapOpen(false)}
                >
                  <X size={16} /> Close
                </button>
              </div>

              <div className="hm-rb-trail">
                {CHAPTER_1_LEVELS.map((lvl) => {
                  const cleared = save.clearedIds.includes(lvl.id);
                  const flawless = save.flawlessIds.includes(lvl.id);
                  const active = puzzle.id === lvl.id;
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      className={`hm-rb-node-btn ${active ? "is-active" : ""} ${
                        cleared ? "is-cleared" : ""
                      } ${lvl.isBoss ? "is-boss" : ""}`}
                      onClick={() => loadLevel(lvl)}
                    >
                      <div className="hm-rb-node-id">
                        {lvl.id} {flawless ? "👑" : cleared ? "✓" : lvl.isBoss ? "⚔️" : ""}
                      </div>
                      <div className="hm-rb-node-name">{lvl.title}</div>
                      <div className="hm-rb-node-meta">
                        {lvl.size}×{lvl.size} · {lvl.starsPerUnit}/zone
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="hm-rb-skirmish-bar">
                <div>
                  <div style={{ fontFamily: "Fredoka, sans-serif", fontWeight: 700, fontSize: 19 }}>
                    Sandbox Skirmish: 10×10 Master Grid
                  </div>
                  <div style={{ fontSize: 14, opacity: 0.82 }}>
                    All 10 pastel stone colors — 1 hidden Guard per color, row &amp; column, zero touching!
                  </div>
                </div>
                <button
                  type="button"
                  className="hm-rb-wood-btn is-gold"
                  onClick={launch10x10Skirmish}
                >
                  <Swords size={16} /> Launch 10×10
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Scout Rules Center Modal (Ready for NB3 Comic Rules Scroll) */}
        {rulesOpen && (
          <div
            className="hm-rb-center-overlay"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setRulesOpen(false);
            }}
          >
            <div className="hm-rb-rules-modal">
              <div className="hm-rb-map-head">
                <h2>How to Scout — Rules &amp; Controls</h2>
                <button
                  type="button"
                  className="hm-rb-wood-btn"
                  onClick={() => setRulesOpen(false)}
                >
                  <X size={16} /> Close
                </button>
              </div>

              <div className="hm-rb-rules-grid">
                <div className="hm-rb-rule-panel">
                  <h3>1. One Guard per Color</h3>
                  <p>
                    Every colored territory hides exactly 1 Bewitched Ram Guard.
                  </p>
                </div>
                <div className="hm-rb-rule-panel">
                  <h3>2. One per Row &amp; Column</h3>
                  <p>
                    Each horizontal row and vertical column holds exactly {puzzle.starsPerUnit} Guard
                    {puzzle.starsPerUnit > 1 ? "s" : ""} — no more, no less.
                  </p>
                </div>
                <div className="hm-rb-rule-panel">
                  <h3>3. Never Touching!</h3>
                  <p>
                    Guards never stand next to each other — not sideways, up/down, or diagonally at
                    corners. Mark empty grass around found Guards!
                  </p>
                </div>
                <div className="hm-rb-rule-panel">
                  <h3>4. Controls</h3>
                  <p>
                    <strong>Single Left or Right Click (or Drag):</strong> Safely mark / clear X.
                    <br />
                    <strong>Double Left-Click:</strong> Expose tile for a Guard!
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Victory / Defeat Center Modal */}
        {resultModal && (
          <div className="hm-rb-center-overlay">
            <div className="hm-rb-victory-card">
              <img
                className="hm-rb-victory-sprite"
                src={
                  resultModal === "victory"
                    ? "/rambush/hammie_cheer.webp"
                    : "/rambush/hammie_scared.webp"
                }
                alt="Hammie"
              />
              <h2 className="hm-rb-victory-title">
                {resultModal === "victory"
                  ? puzzle.isBoss
                    ? "Corporal Bleat Defeated!"
                    : mistakes === 0
                    ? "Flawless Victory!"
                    : "Stage Cleared!"
                  : "Out of Hearts!"}
              </h2>
              <div style={{ fontSize: 16, opacity: 0.88 }}>
                {resultModal === "victory"
                  ? puzzle.relicReward
                    ? `You unlocked a new Relic (${
                        RELIC_META.find((r) => r.id === puzzle.relicReward)?.name
                      })!`
                    : `All ${puzzle.totalGuards} Bewitched Guards exposed!`
                  : "Hammie took too many hits from hidden traps. Ready to scout again?"}
              </div>

              <div className="hm-rb-victory-stats">
                <div className="hm-rb-stat-box">
                  <div className="hm-rb-stat-val">{formatTimer(elapsedSec)}</div>
                  <div className="hm-rb-stat-lbl">Time</div>
                </div>
                <div className="hm-rb-stat-box">
                  <div className="hm-rb-stat-val">{mistakes}</div>
                  <div className="hm-rb-stat-lbl">Mistakes</div>
                </div>
                <div className="hm-rb-stat-box">
                  <div className="hm-rb-stat-val">
                    {mistakes === 0 && resultModal === "victory" ? (
                      <Crown size={20} color="#f7df7d" />
                    ) : (
                      `${hearts}/${puzzle.maxHearts || 3}`
                    )}
                  </div>
                  <div className="hm-rb-stat-lbl">
                    {mistakes === 0 && resultModal === "victory" ? "Crown" : "Hearts"}
                  </div>
                </div>
              </div>

              <div className="hm-rb-victory-actions">
                <button
                  type="button"
                  className="hm-rb-wood-btn"
                  onClick={() => loadLevel(activeLevelCfg)}
                >
                  <RotateCcw size={16} /> Replay
                </button>
                {resultModal === "victory" && nextCampaignLevel && (
                  <button
                    type="button"
                    className="hm-rb-wood-btn is-gold"
                    onClick={() => loadLevel(nextCampaignLevel)}
                  >
                    Next: {nextCampaignLevel.id} →
                  </button>
                )}
                {resultModal === "victory" && !nextCampaignLevel && (
                  <button
                    type="button"
                    className="hm-rb-wood-btn is-gold"
                    onClick={() => setMapOpen(true)}
                  >
                    <MapIcon size={16} /> World Map
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Top Viewport-Space Particle Canvas */}
      <canvas ref={fxCanvasRef} className="hm-rb-fx-canvas" />
    </div>
  );
}
