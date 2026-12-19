// Rambush — Non-Blocking Concurrent 7x7 Match-3 Coin Clash Engine
// Supports simultaneous swaps on untouched tiles while matched coins spin/poof
// and upper coins wait cleanly through a brief gravity hang-time.

export const M3_SIZE = 7;
export const M3_COLORS = ["gold", "emerald", "sapphire", "ruby", "amethyst"];
export const M3_BLITZ_MS = 11000;
export const M3_STASIS_CHARGES = 2;
export const M3_METER_TARGET = 100;
export const M3_METER_MAX = 150;

export const M3_TIMINGS = {
  SWAP_MS: 130,
  INVALID_HALF_MS: 95,
  POOF_TOTAL_MS: 360,
  EMPTY_HANG_MS: 1000,
  FALL_MS_PER_ROW: 75,
  COMBO_WINDOW_MS: 3200,
};

const COLOR_COUNT = M3_COLORS.length;

function makeTile(uid, color, row, col, overrides = {}) {
  return {
    uid,
    color,
    row,
    col,
    state: "idle", // "idle" | "swapping" | "invalid" | "clearing" | "falling"
    fromRow: row,
    fromCol: col,
    swapDx: 0,
    swapDy: 0,
    stateStartedAt: 0,
    stateEndsAt: 0,
    clearStartedAt: 0,
    ...overrides,
  };
}

/**
 * Finds all horizontal & vertical runs >= 3 in a 2D array of color indices (-1 = empty/ignore),
 * merging connected same-color matched cells into single match groups (so L/T shapes count as >=5).
 */
export function findColorRuns(colorGrid, size = M3_SIZE) {
  const matched = Array.from({ length: size }, () => Array(size).fill(false));

  // Horizontal runs
  for (let r = 0; r < size; r++) {
    let runStart = 0;
    for (let c = 1; c <= size; c++) {
      const prev = colorGrid[r][runStart];
      const cur = c < size ? colorGrid[r][c] : -99;
      if (cur !== prev || prev < 0) {
        if (prev >= 0 && c - runStart >= 3) {
          for (let k = runStart; k < c; k++) matched[r][k] = true;
        }
        runStart = c;
      }
    }
  }

  // Vertical runs
  for (let c = 0; c < size; c++) {
    let runStart = 0;
    for (let r = 1; r <= size; r++) {
      const prev = colorGrid[runStart][c];
      const cur = r < size ? colorGrid[r][c] : -99;
      if (cur !== prev || prev < 0) {
        if (prev >= 0 && r - runStart >= 3) {
          for (let k = runStart; k < r; k++) matched[k][c] = true;
        }
        runStart = r;
      }
    }
  }

  // Flood-fill connected components of matched cells with same color
  const visited = Array.from({ length: size }, () => Array(size).fill(false));
  const groups = [];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!matched[r][c] || visited[r][c]) continue;
      const color = colorGrid[r][c];
      const cells = [];
      const queue = [[r, c]];
      visited[r][c] = true;
      while (queue.length > 0) {
        const [cr, cc] = queue.pop();
        cells.push({ r: cr, c: cc });
        for (const [dr, dc] of dirs) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (
            nr >= 0 &&
            nr < size &&
            nc >= 0 &&
            nc < size &&
            !visited[nr][nc] &&
            matched[nr][nc] &&
            colorGrid[nr][nc] === color
          ) {
            visited[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }
      groups.push({ color, cells });
    }
  }

  return groups;
}

function swapColorGrid(colorGrid, r1, c1, r2, c2) {
  const tmp = colorGrid[r1][c1];
  colorGrid[r1][c1] = colorGrid[r2][c2];
  colorGrid[r2][c2] = tmp;
}

/**
 * Returns true if any single adjacent swap on colorGrid yields a >= 5 match group
 * (e.g., O O X O O or one-swap L/T 5-match).
 */
export function hasOneSwapFiveMatch(colorGrid, size = M3_SIZE) {
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (c + 1 < size && colorGrid[r][c] !== colorGrid[r][c + 1]) {
        swapColorGrid(colorGrid, r, c, r, c + 1);
        const groups = findColorRuns(colorGrid, size);
        swapColorGrid(colorGrid, r, c, r, c + 1);
        if (groups.some((g) => g.cells.length >= 5)) return true;
      }
      if (r + 1 < size && colorGrid[r][c] !== colorGrid[r + 1][c]) {
        swapColorGrid(colorGrid, r, c, r + 1, c);
        const groups = findColorRuns(colorGrid, size);
        swapColorGrid(colorGrid, r, c, r + 1, c);
        if (groups.some((g) => g.cells.length >= 5)) return true;
      }
    }
  }
  return false;
}

/**
 * Counts all valid adjacent swaps on colorGrid and tracks if any yields a 4+ match.
 */
export function countValidSwaps(colorGrid, size = M3_SIZE) {
  let count = 0;
  let hasFourPlus = false;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (colorGrid[r][c] < 0) continue;
      if (c + 1 < size && colorGrid[r][c + 1] >= 0 && colorGrid[r][c] !== colorGrid[r][c + 1]) {
        swapColorGrid(colorGrid, r, c, r, c + 1);
        const groups = findColorRuns(colorGrid, size);
        swapColorGrid(colorGrid, r, c, r, c + 1);
        if (groups.length > 0) {
          count++;
          if (groups.some((g) => g.cells.length >= 4)) hasFourPlus = true;
        }
      }
      if (r + 1 < size && colorGrid[r + 1][c] >= 0 && colorGrid[r][c] !== colorGrid[r + 1][c]) {
        swapColorGrid(colorGrid, r, c, r + 1, c);
        const groups = findColorRuns(colorGrid, size);
        swapColorGrid(colorGrid, r, c, r + 1, c);
        if (groups.length > 0) {
          count++;
          if (groups.some((g) => g.cells.length >= 4)) hasFourPlus = true;
        }
      }
    }
  }
  return { count, hasFourPlus };
}

function generateSeedColors(size = M3_SIZE, requireNoFive = true, minSwaps = 6) {
  let best = null;
  let bestSwaps = -1;

  for (let attempt = 0; attempt < 220; attempt++) {
    const cg = Array.from({ length: size }, () => Array(size).fill(0));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const forbidden = new Set();
        if (c >= 2 && cg[r][c - 1] === cg[r][c - 2]) forbidden.add(cg[r][c - 1]);
        if (r >= 2 && cg[r - 1][c] === cg[r - 2][c]) forbidden.add(cg[r - 1][c]);
        const choices = [];
        for (let k = 0; k < COLOR_COUNT; k++) {
          if (!forbidden.has(k)) choices.push(k);
        }
        cg[r][c] = choices[(Math.random() * choices.length) | 0];
      }
    }

    if (requireNoFive && hasOneSwapFiveMatch(cg, size)) continue;
    const { count } = countValidSwaps(cg, size);
    if (count > bestSwaps) {
      best = cg;
      bestSwaps = count;
    }
    if (count >= minSwaps) return cg;
  }

  return best || generateSeedColors(size, false, 3);
}

export function createMatch3State(size = M3_SIZE, initialMeter = 0, now = 0) {
  const cg = generateSeedColors(size, true, 6);
  let uid = 1;
  const grid = Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) =>
      makeTile(uid++, cg[r][c], r, c, { stateStartedAt: now })
    )
  );

  return {
    size,
    nextUid: uid,
    grid,
    hangUntil: Array.from({ length: size }, () => Array(size).fill(0)),
    poofs: [],
    popups: [],
    score: 0,
    movesUsed: 0,
    meter: Math.max(0, Math.min(M3_METER_MAX, initialMeter)),
    combo: 0,
    maxCombo: 0,
    comboExpiresAt: 0,
    reached100: initialMeter >= M3_METER_TARGET,
    reached150: initialMeter >= M3_METER_MAX,
    matchesCleared: 0,
    shuffledAt: 0,
  };
}

export function isAdjacent(r1, c1, r2, c2) {
  return Math.abs(r1 - r2) + Math.abs(c1 - c2) === 1;
}

export function canSwapCells(state, r1, c1, r2, c2) {
  if (!state || !isAdjacent(r1, c1, r2, c2)) return false;
  const { size, grid } = state;
  if (r1 < 0 || r1 >= size || c1 < 0 || c1 >= size) return false;
  if (r2 < 0 || r2 >= size || c2 < 0 || c2 >= size) return false;
  const a = grid[r1][c1];
  const b = grid[r2][c2];
  if (a && a.state === "idle" && b && b.state === "idle") return true;
  if (a && a.state === "idle" && b === null) return true;
  if (b && b.state === "idle" && a === null) return true;
  return false;
}

function buildIdleColorGrid(grid, size) {
  return Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) => {
      const t = grid[r][c];
      return t && t.state === "idle" ? t.color : -1;
    })
  );
}

/**
 * Attempts a concurrent swap between two adjacent idle tiles,
 * OR slides an idle coin into an adjacent empty hang-time socket.
 */
export function attemptSwap(state, r1, c1, r2, c2, now) {
  if (!canSwapCells(state, r1, c1, r2, c2)) {
    return { ok: false, reason: "busy" };
  }
  const { size, grid, hangUntil } = state;
  const a = grid[r1][c1];
  const b = grid[r2][c2];

  const cg = buildIdleColorGrid(grid, size);
  swapColorGrid(cg, r1, c1, r2, c2);
  const groups = findColorRuns(cg, size);
  const touchesSwapped = groups.some((g) =>
    g.cells.some(
      (cell) => (cell.r === r1 && cell.c === c1) || (cell.r === r2 && cell.c === c2)
    )
  );

  if (!touchesSwapped) {
    const invEnd = now + M3_TIMINGS.INVALID_HALF_MS * 2;
    if (a) {
      grid[r1][c1] = {
        ...a,
        state: "invalid",
        swapDx: c2 - c1,
        swapDy: r2 - r1,
        stateStartedAt: now,
        stateEndsAt: invEnd,
      };
    }
    if (b) {
      grid[r2][c2] = {
        ...b,
        state: "invalid",
        swapDx: c1 - c2,
        swapDy: r1 - r2,
        stateStartedAt: now,
        stateEndsAt: invEnd,
      };
    }
    return { ok: true, valid: false };
  }

  state.movesUsed = (state.movesUsed || 0) + 1;
  const swapEnd = now + M3_TIMINGS.SWAP_MS;
  grid[r1][c1] = b
    ? {
        ...b,
        row: r1,
        col: c1,
        fromRow: r2,
        fromCol: c2,
        swapDx: 0,
        swapDy: 0,
        state: "swapping",
        stateStartedAt: now,
        stateEndsAt: swapEnd,
      }
    : null;
  grid[r2][c2] = a
    ? {
        ...a,
        row: r2,
        col: c2,
        fromRow: r1,
        fromCol: c1,
        swapDx: 0,
        swapDy: 0,
        state: "swapping",
        stateStartedAt: now,
        stateEndsAt: swapEnd,
      }
    : null;

  if (hangUntil) {
    if (!grid[r1][c1]) hangUntil[r1][c1] = now + 450;
    else hangUntil[r1][c1] = 0;
    if (!grid[r2][c2]) hangUntil[r2][c2] = now + 450;
    else hangUntil[r2][c2] = 0;
  }

  return { ok: true, valid: true };
}

/**
 * Advances the concurrent Match-3 simulation to `now` and returns `{ state, events }`.
 */
export function stepMatch3State(prevState, now) {
  const size = prevState.size;
  const grid = prevState.grid.map((row) => row.slice());
  const hangUntil = (prevState.hangUntil || Array.from({ length: size }, () => Array(size).fill(0))).map(
    (row) => row.slice()
  );
  const events = [];
  let changed = false;

  let score = prevState.score;
  let meter = prevState.meter;
  let combo = prevState.combo;
  let maxCombo = prevState.maxCombo;
  let comboExpiresAt = prevState.comboExpiresAt;
  let reached100 = prevState.reached100;
  let reached150 = prevState.reached150;
  let matchesCleared = prevState.matchesCleared;
  let nextUid = prevState.nextUid;
  let shuffledAt = prevState.shuffledAt;

  // 1. Prune expired detached poofs & floating score popups
  const poofs = prevState.poofs.filter((p) => p.endsAt > now);
  const popups = prevState.popups.filter((p) => p.endsAt > now);
  if (poofs.length !== prevState.poofs.length || popups.length !== prevState.popups.length) {
    changed = true;
  }

  // 2. Decay combo window
  if (combo > 0 && now > comboExpiresAt) {
    combo = 0;
    changed = true;
  }

  // 3. Complete swapping / invalid / falling transitions & release clearing hang-time
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const t = grid[r][c];
      if (!t) continue;
      if (t.state === "invalid" && now >= t.stateEndsAt) {
        grid[r][c] = { ...t, state: "idle", swapDx: 0, swapDy: 0, fromRow: r, fromCol: c };
        changed = true;
      } else if ((t.state === "swapping" || t.state === "falling") && now >= t.stateEndsAt) {
        grid[r][c] = { ...t, state: "idle", fromRow: r, fromCol: c };
        changed = true;
      } else if (t.state === "clearing" && now >= t.clearStartedAt + M3_TIMINGS.POOF_TOTAL_MS) {
        grid[r][c] = null;
        hangUntil[r][c] = now + M3_TIMINGS.EMPTY_HANG_MS;
        changed = true;
      }
    }
  }

  // 4. Resolve any new >= 3 runs on currently idle tiles
  const idleCg = buildIdleColorGrid(grid, size);
  const matchGroups = findColorRuns(idleCg, size);
  if (matchGroups.length > 0) {
    changed = true;
    for (const g of matchGroups) {
      combo = now <= comboExpiresAt ? combo + 1 : 1;
      maxCombo = Math.max(maxCombo, combo);
      comboExpiresAt = now + M3_TIMINGS.COMBO_WINDOW_MS;

      const len = g.cells.length;
      const mult = 1 + Math.min(2.0, (combo - 1) * 0.25);
      const basePts = len >= 5 ? 400 : len === 4 ? 220 : 100;
      const baseMeter = len >= 5 ? 28 : len === 4 ? 16 : 8;
      const pts = Math.round(basePts * mult);
      const meterGain = Math.round(baseMeter * (1 + Math.min(0.8, (combo - 1) * 0.15)));

      score += pts;
      meter = Math.min(M3_METER_MAX, meter + meterGain);
      matchesCleared += 1;

      const avgR = g.cells.reduce((acc, cell) => acc + cell.r, 0) / len;
      const avgC = g.cells.reduce((acc, cell) => acc + cell.c, 0) / len;

      events.push({
        type: "match",
        row: avgR,
        col: avgC,
        color: g.color,
        len,
        combo,
        pts,
        meterGain,
      });

      popups.push({
        id: `pop-${nextUid++}`,
        row: avgR,
        col: avgC,
        text: `+${pts}`,
        subtext: combo >= 2 ? `${combo}× COMBO` : len >= 4 ? `${len}-MATCH!` : "",
        isBig: len >= 4 || combo >= 3,
        startedAt: now,
        endsAt: now + 760,
      });

      for (const cell of g.cells) {
        const tile = grid[cell.r][cell.c];
        if (!tile) continue;
        grid[cell.r][cell.c] = {
          ...tile,
          state: "clearing",
          clearStartedAt: now,
          stateStartedAt: now,
          stateEndsAt: now + M3_TIMINGS.POOF_TOTAL_MS,
        };
      }
    }

    if (!reached100 && meter >= M3_METER_TARGET) {
      reached100 = true;
      events.push({ type: "milestone100" });
    }
    if (!reached150 && meter >= M3_METER_MAX) {
      reached150 = true;
      events.push({ type: "milestone150" });
    }
  }

  // 5. Partial-column gravity pass (respects 1s empty-socket hang-time & active tiles)
  for (let c = 0; c < size; c++) {
    for (let r = size - 1; r >= 0; r--) {
      if (grid[r][c] !== null) continue;
      if (now < hangUntil[r][c]) continue;
      for (let sr = r - 1; sr >= 0; sr--) {
        const candidate = grid[sr][c];
        if (!candidate) continue;
        if (candidate.state !== "idle") {
          break;
        }
        const dist = r - sr;
        const dur = Math.min(290, Math.max(110, dist * M3_TIMINGS.FALL_MS_PER_ROW));
        grid[r][c] = {
          ...candidate,
          row: r,
          col: c,
          fromRow: sr,
          fromCol: c,
          state: "falling",
          stateStartedAt: now,
          stateEndsAt: now + dur,
        };
        grid[sr][c] = null;
        hangUntil[r][c] = 0;
        changed = true;
        break;
      }
    }

    // Spawn new coins from top only into contiguous null slots whose hang-time has expired
    let topEmptyCount = 0;
    while (
      topEmptyCount < size &&
      grid[topEmptyCount][c] === null &&
      now >= hangUntil[topEmptyCount][c]
    ) {
      topEmptyCount++;
    }
    for (let r = 0; r < topEmptyCount; r++) {
      changed = true;
      const fromRow = r - topEmptyCount;
      const dist = r - fromRow;
      const dur = Math.min(310, Math.max(125, dist * M3_TIMINGS.FALL_MS_PER_ROW));
      // Pick random color, lightly steering away from obvious immediate triple below
      let color = (Math.random() * COLOR_COUNT) | 0;
      const below1 = r + 1 < size ? grid[r + 1][c] : null;
      const below2 = r + 2 < size ? grid[r + 2][c] : null;
      if (below1 && below2 && below1.color === below2.color && color === below1.color) {
        color = (color + 1 + ((Math.random() * (COLOR_COUNT - 1)) | 0)) % COLOR_COUNT;
      }
      grid[r][c] = makeTile(nextUid++, color, r, c, {
        fromRow,
        fromCol: c,
        state: "falling",
        stateStartedAt: now,
        stateEndsAt: now + dur,
      });
    }
  }

  // 6. Deadlock safeguard when entire board is idle and zero legal swaps remain
  let allIdle = true;
  for (let r = 0; r < size && allIdle; r++) {
    for (let c = 0; c < size; c++) {
      const t = grid[r][c];
      if (!t || t.state !== "idle") {
        allIdle = false;
        break;
      }
    }
  }
  if (allIdle) {
    const cg = buildIdleColorGrid(grid, size);
    const { count } = countValidSwaps(cg, size);
    if (count === 0) {
      const fresh = generateSeedColors(size, false, 4);
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          grid[r][c] = { ...grid[r][c], color: fresh[r][c] };
        }
      }
      shuffledAt = now;
      changed = true;
      events.push({ type: "shuffle" });
    }
  }

  if (!changed) {
    return { state: prevState, events, changed: false };
  }

  return {
    state: {
      ...prevState,
      nextUid,
      grid,
      hangUntil,
      poofs,
      popups,
      score,
      meter,
      combo,
      maxCombo,
      comboExpiresAt,
      reached100,
      reached150,
      matchesCleared,
      shuffledAt,
    },
    events,
    changed: true,
  };
}

export function isMatch3Settled(state) {
  if (!state) return true;
  for (let r = 0; r < state.size; r++) {
    for (let c = 0; c < state.size; c++) {
      const t = state.grid[r][c];
      if (!t || t.state !== "idle") return false;
    }
  }
  return true;
}

/**
 * Shifts all internal timestamps by `deltaMs` when resuming from a Stasis freeze
 * so hang-time gaps, combo windows, and in-flight animations never expire while frozen.
 */
export function shiftMatch3Timers(state, deltaMs) {
  if (!state || deltaMs <= 0) return state;
  const size = state.size;
  const grid = state.grid.map((row) =>
    row.map((t) => {
      if (!t) return null;
      return {
        ...t,
        stateStartedAt: t.stateStartedAt ? t.stateStartedAt + deltaMs : 0,
        stateEndsAt: t.stateEndsAt ? t.stateEndsAt + deltaMs : 0,
        clearStartedAt: t.clearStartedAt ? t.clearStartedAt + deltaMs : 0,
      };
    })
  );
  const hangUntil = (state.hangUntil || []).map((row) =>
    row.map((ts) => (ts > 0 ? ts + deltaMs : 0))
  );
  const poofs = (state.poofs || []).map((p) => ({
    ...p,
    startedAt: p.startedAt + deltaMs,
    endsAt: p.endsAt + deltaMs,
  }));
  const popups = (state.popups || []).map((p) => ({
    ...p,
    startedAt: p.startedAt + deltaMs,
    endsAt: p.endsAt + deltaMs,
  }));
  return {
    ...state,
    grid,
    hangUntil,
    poofs,
    popups,
    comboExpiresAt: state.comboExpiresAt ? state.comboExpiresAt + deltaMs : 0,
  };
}
