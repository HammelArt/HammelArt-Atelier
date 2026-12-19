// Rambush — The Siege of Hammelot: Deterministic Star-Battle Engine & Solver
// Rules:
// - Place `starsPerUnit` Bewitched Ram Guards in every row, column, and colored region.
// - No two Guards may touch horizontally, vertically, or diagonally (8-neighborhood).
// - Every generated puzzle is verified to have strictly 1 unique valid solution.

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "rambush");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

export function createRng(seedInput) {
  let a = typeof seedInput === "number" ? (seedInput >>> 0) || 1 : hashSeed(seedInput);
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export const CHAPTER_1_LEVELS = [
  {
    id: "1-1",
    chapter: 1,
    index: 1,
    title: "Sunny Gate",
    size: 5,
    starsPerUnit: 1,
    maxHearts: 3,
    difficulty: "easy",
    seed: "rambush_ch1_level_1_sunny_v4",
    isBoss: false,
    relicReward: "horn",
    introLine: "Easy warmup! 1 Guard per color, row & column — spot the tiny zone first!",
  },
  {
    id: "1-2",
    chapter: 1,
    index: 2,
    title: "Pasture Fence",
    size: 6,
    starsPerUnit: 1,
    maxHearts: 3,
    difficulty: "easy",
    seed: "rambush_ch1_level_2_fence_v4",
    isBoss: false,
    relicReward: null,
    introLine: "Single-click (or drag) to mark X safely — double left-click when you're sure!",
  },
  {
    id: "1-3",
    chapter: 1,
    index: 3,
    title: "Meadow Outpost",
    size: 7,
    starsPerUnit: 1,
    maxHearts: 3,
    difficulty: "medium",
    seed: "rambush_ch1_level_3_outpost_v4",
    isBoss: false,
    relicReward: "clover",
    introLine: "Watch skinny shapes — one confirmed spot rules out all 8 neighbors around it!",
  },
  {
    id: "1-4",
    chapter: 1,
    index: 4,
    title: "Clover Ridge",
    size: 8,
    starsPerUnit: 1,
    maxHearts: 3,
    difficulty: "medium",
    seed: "rambush_ch1_level_4_ridge_v4",
    isBoss: false,
    relicReward: "acorn",
    introLine: "We're almost at Bleat's camp! Use the Golden Compass if a zone stumps you.",
  },
  {
    id: "1-5",
    chapter: 1,
    index: 5,
    title: "Bleat's Camp",
    size: 8,
    starsPerUnit: 1,
    maxHearts: 3,
    difficulty: "medium",
    seed: "rambush_ch1_level_5_boss_bleat_v4",
    isBoss: true,
    bossId: "bleat",
    bossName: "Corporal Bleat",
    bossSubtitle: "The Lost Minion of Hammelot",
    bossMaxHp: 100,
    relicReward: null,
    introLine: "Boss battle! Scout all 8 hidden guards to break Corporal Bleat's defense!",
  },
];

export function buildCustomOrEndlessLevel({
  id = "endless-10",
  title = "10×10 Skirmish",
  size = 10,
  starsPerUnit = 1,
  difficulty = "challenging",
  seed = "rambush_10x10_skirmish_v2",
} = {}) {
  return {
    id,
    chapter: 2,
    index: 99,
    title,
    size,
    starsPerUnit,
    difficulty,
    maxHearts: 3,
    seed,
    isBoss: false,
    relicReward: null,
    introLine:
      starsPerUnit === 2
        ? "Two Guards per color, row & column — still zero touching! True scout territory."
        : "10×10 Skirmish! 1 Guard per color, row & column — use row spreads & clusters!",
  };
}

// Fast randomized non-touching star placement (1 or 2 stars per row/col)
function generateStarPlacement(N, S, rng) {
  const stars = []; // array of [r, c]
  const colCounts = new Int8Array(N);
  const grid = new Uint8Array(N * N);

  function canPlace(r, c) {
    if (colCounts[c] >= S) return false;
    const r0 = Math.max(0, r - 1);
    const r1 = Math.min(N - 1, r + 1);
    const c0 = Math.max(0, c - 1);
    const c1 = Math.min(N - 1, c + 1);
    for (let rr = r0; rr <= r1; rr++) {
      const off = rr * N;
      for (let cc = c0; cc <= c1; cc++) {
        if (grid[off + cc]) return false;
      }
    }
    return true;
  }

  function placeRow(r, startCol, placedInRow) {
    if (r === N) return true;
    if (placedInRow === S) return placeRow(r + 1, 0, 0);

    const cols = [];
    for (let c = startCol; c < N; c++) {
      if (canPlace(r, c)) cols.push(c);
    }
    if (cols.length < S - placedInRow) return false;
    shuffleInPlace(cols, rng);

    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      // For S=2, maintain symmetry/ordering only when remaining cols exist
      if (S === 2 && placedInRow === 0 && c >= N - 2) {
        // Still allow if another valid column exists > c + 1
      }
      grid[r * N + c] = 1;
      colCounts[c]++;
      stars.push([r, c]);

      const nextStart = placedInRow + 1 === S ? 0 : c + 2;
      if (placeRow(r, nextStart, placedInRow + 1)) return true;

      stars.pop();
      colCounts[c]--;
      grid[r * N + c] = 0;
    }
    return false;
  }

  for (let tries = 0; tries < 25; tries++) {
    stars.length = 0;
    colCounts.fill(0);
    grid.fill(0);
    if (placeRow(0, 0, 0)) {
      return { stars: stars.slice(), grid };
    }
  }
  return null;
}

// Check 4-connectivity of a single region
function isRegionConnected(N, regions, reg) {
  const total = N * N;
  let start = -1;
  let totalInReg = 0;
  for (let i = 0; i < total; i++) {
    if (regions[i] === reg) {
      if (start === -1) start = i;
      totalInReg++;
    }
  }
  if (start === -1) return false;
  const seen = new Uint8Array(total);
  const q = [start];
  seen[start] = 1;
  let visited = 0;
  while (q.length) {
    const cur = q.pop();
    visited++;
    const r = (cur / N) | 0;
    const c = cur % N;
    if (r > 0) { const ni = cur - N; if (!seen[ni] && regions[ni] === reg) { seen[ni] = 1; q.push(ni); } }
    if (r + 1 < N) { const ni = cur + N; if (!seen[ni] && regions[ni] === reg) { seen[ni] = 1; q.push(ni); } }
    if (c > 0) { const ni = cur - 1; if (!seen[ni] && regions[ni] === reg) { seen[ni] = 1; q.push(ni); } }
    if (c + 1 < N) { const ni = cur + 1; if (!seen[ni] && regions[ni] === reg) { seen[ni] = 1; q.push(ni); } }
  }
  return visited === totalInReg;
}

// Partition grid into N contiguous regions, each containing exactly S stars
function generateRegionsForStars(N, S, stars, starGrid, rng, minAllowed = 2) {
  const total = N * N;
  const regions = new Int8Array(total).fill(-1);
  const regSizes = new Int16Array(N);

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  // For S=1: each star seeds 1 region.
  // For S=2: partition grid via multi-source Voronoi first from N varied seed points, OR pair nearby stars!
  if (S === 1) {
    for (let i = 0; i < N; i++) {
      const [r, c] = stars[i];
      const idx = r * N + c;
      regions[idx] = i;
      regSizes[i] = 1;
    }
  } else {
    // Pair nearby stars greedily with jitter so pairs can connect cleanly
    const used = new Uint8Array(stars.length);
    const order = stars.map((_, i) => i);
    shuffleInPlace(order, rng);
    const pairs = [];
    for (let oi = 0; oi < order.length; oi++) {
      const a = order[oi];
      if (used[a]) continue;
      used[a] = 1;
      const [ar, ac] = stars[a];
      const cands = [];
      for (let b = 0; b < stars.length; b++) {
        if (used[b]) continue;
        const [br, bc] = stars[b];
        const dist = Math.abs(ar - br) + Math.abs(ac - bc);
        cands.push({ b, dist: dist + rng() * 2.2 });
      }
      cands.sort((x, y) => x.dist - y.dist);
      const partner = cands[0].b;
      used[partner] = 1;
      pairs.push([a, partner]);
    }

    for (let reg = 0; reg < pairs.length; reg++) {
      const [sa, sb] = pairs[reg];
      const ia = stars[sa][0] * N + stars[sa][1];
      const ib = stars[sb][0] * N + stars[sb][1];
      regions[ia] = reg;
      regions[ib] = reg;
      regSizes[reg] = 2;
    }

    // Connect each pair cleanly using BFS shortest path avoiding already-assigned cells
    for (let reg = 0; reg < N; reg++) {
      let ia = -1;
      let ib = -1;
      for (let i = 0; i < total; i++) {
        if (regions[i] === reg) {
          if (ia === -1) ia = i;
          else ib = i;
        }
      }
      if (ia === -1 || ib === -1) return null;
      const parent = new Int16Array(total).fill(-1);
      const q = [ia];
      parent[ia] = ia;
      let found = false;
      let head = 0;
      while (head < q.length) {
        const cur = q[head++];
        if (cur === ib) { found = true; break; }
        const cr = (cur / N) | 0;
        const cc = cur % N;
        const dOrder = [0, 1, 2, 3];
        shuffleInPlace(dOrder, rng);
        for (let k = 0; k < 4; k++) {
          const d = dirs[dOrder[k]];
          const nr = cr + d[0];
          const nc = cc + d[1];
          if (nr < 0 || nr >= N || nc < 0 || nc >= N) continue;
          const nIdx = nr * N + nc;
          if (parent[nIdx] !== -1) continue;
          if (regions[nIdx] === -1 || regions[nIdx] === reg) {
            parent[nIdx] = cur;
            q.push(nIdx);
          }
        }
      }
      if (!found) return null;
      let walk = ib;
      while (walk !== ia) {
        if (regions[walk] === -1) {
          regions[walk] = reg;
          regSizes[reg]++;
        }
        walk = parent[walk];
      }
    }
  }

  // Assign varied growth targets (a mix of compact hooks and sprawling territories — authentic Meowdoku asymmetry!)
  const targetMax = new Int16Array(N);
  let assignedTiny = false;
  for (let reg = 0; reg < N; reg++) {
    const roll = rng();
    if (S === 1) {
      if (!assignedTiny && minAllowed === 1 && roll < 0.5) {
        targetMax[reg] = 1;
        assignedTiny = true;
      } else if (roll < 0.42) {
        targetMax[reg] = rng() < 0.5 ? 2 : 3;
      } else if (roll < 0.72) {
        targetMax[reg] = Math.max(4, N - 1);
      } else {
        targetMax[reg] = N * 3;
      }
    } else {
      targetMax[reg] = roll < 0.3 ? 6 : roll < 0.7 ? 10 : 18;
    }
  }

  // Expand regions organically until every cell is claimed
  const frontiers = Array.from({ length: N }, () => []);
  const addNeighbors = (reg, idx) => {
    const r = (idx / N) | 0;
    const c = idx % N;
    for (let d = 0; d < 4; d++) {
      const nr = r + dirs[d][0];
      const nc = c + dirs[d][1];
      if (nr >= 0 && nr < N && nc >= 0 && nc < N) {
        const nIdx = nr * N + nc;
        if (regions[nIdx] === -1) frontiers[reg].push(nIdx);
      }
    }
  };
  for (let i = 0; i < total; i++) {
    if (regions[i] !== -1) addNeighbors(regions[i], i);
  }

  let unassigned = 0;
  for (let i = 0; i < total; i++) if (regions[i] === -1) unassigned++;

  let guard = 0;
  while (unassigned > 0 && guard++ < total * 6) {
    const cands = [];
    const fallbackCands = [];
    for (let reg = 0; reg < N; reg++) {
      if (frontiers[reg].length > 0) {
        fallbackCands.push(reg);
        if (regSizes[reg] < targetMax[reg]) cands.push(reg);
      }
    }
    const pool = cands.length ? cands : fallbackCands;
    if (!pool.length) break;
    const reg = pool[Math.floor(rng() * pool.length)];
    const f = frontiers[reg];
    const pickPos = Math.floor(rng() * f.length);
    const cell = f[pickPos];
    f[pickPos] = f[f.length - 1];
    f.pop();
    if (regions[cell] !== -1) continue;
    regions[cell] = reg;
    regSizes[reg]++;
    unassigned--;
    addNeighbors(reg, cell);
  }

  if (unassigned > 0) return null;

  let oneCellCount = 0;
  for (let reg = 0; reg < N; reg++) {
    if (regSizes[reg] < minAllowed) return null;
    if (regSizes[reg] === 1) oneCellCount++;
    if (!isRegionConnected(N, regions, reg)) return null;
  }
  if (oneCellCount > 1) return null; // never clutter board with multiple 1-cell regions
  return regions;
}

// Human-logic difficulty rater (NO backtracking/guessing allowed!):
// H1 = Naked singles (only 1 spot left in row/col/zone, plus 8-neighbor/line auto-X)
// H2 = Zone-in-line / Line-in-zone edge spreads
// H3 = Common-neighbor cluster kills (cells touching ALL remaining spots of a unit)
// H4 = 2-Row / 2-Col / 2-Zone band confinement (classic 10x10 logic!)
export function gradeHumanLogic(N, S, regions, maxTechnique = 4) {
  const total = N * N;
  const regCells = Array.from({ length: N }, () => []);
  for (let i = 0; i < total; i++) regCells[regions[i]].push(i);

  const state = new Int8Array(total); // 0=open, 1=guard, -1=X
  const rowPlaced = new Int8Array(N);
  const colPlaced = new Int8Array(N);
  const regPlaced = new Int8Array(N);
  let totalPlaced = 0;
  const targetTotal = N * S;

  let maxUsed = 0;
  let h1Steps = 0;
  let h2Steps = 0;
  let h3Steps = 0;
  let h4Steps = 0;

  const markX = (idx) => {
    if (state[idx] !== 0) return false;
    state[idx] = -1;
    return true;
  };

  const placeGuard = (idx) => {
    if (state[idx] === 1) return false;
    if (state[idx] === -1) return false;
    const r = (idx / N) | 0;
    const c = idx % N;
    const reg = regions[idx];
    state[idx] = 1;
    rowPlaced[r]++;
    colPlaced[c]++;
    regPlaced[reg]++;
    totalPlaced++;

    // Eliminate 8 neighbors
    for (let rr = Math.max(0, r - 1); rr <= Math.min(N - 1, r + 1); rr++) {
      for (let cc = Math.max(0, c - 1); cc <= Math.min(N - 1, c + 1); cc++) {
        if (rr * N + cc !== idx) markX(rr * N + cc);
      }
    }
    if (rowPlaced[r] === S) {
      for (let cc = 0; cc < N; cc++) markX(r * N + cc);
    }
    if (colPlaced[c] === S) {
      for (let rr = 0; rr < N; rr++) markX(rr * N + c);
    }
    if (regPlaced[reg] === S) {
      const cells = regCells[reg];
      for (let k = 0; k < cells.length; k++) markX(cells[k]);
    }
    return true;
  };

  const getRowOpen = (r) => {
    const out = [];
    for (let c = 0; c < N; c++) if (state[r * N + c] === 0) out.push(r * N + c);
    return out;
  };
  const getColOpen = (c) => {
    const out = [];
    for (let r = 0; r < N; r++) if (state[r * N + c] === 0) out.push(r * N + c);
    return out;
  };
  const getRegOpen = (reg) => regCells[reg].filter((idx) => state[idx] === 0);

  let iter = 0;
  while (totalPlaced < targetTotal && iter++ < 300) {
    let progressed = false;

    // H1: Naked Singles
    for (let reg = 0; reg < N; reg++) {
      const need = S - regPlaced[reg];
      if (need <= 0) continue;
      const open = getRegOpen(reg);
      if (open.length === need) {
        open.forEach(placeGuard);
        h1Steps++;
        maxUsed = Math.max(maxUsed, 1);
        progressed = true;
      }
    }
    for (let r = 0; r < N; r++) {
      const need = S - rowPlaced[r];
      if (need <= 0) continue;
      const open = getRowOpen(r);
      if (open.length === need) {
        open.forEach(placeGuard);
        h1Steps++;
        maxUsed = Math.max(maxUsed, 1);
        progressed = true;
      }
    }
    for (let c = 0; c < N; c++) {
      const need = S - colPlaced[c];
      if (need <= 0) continue;
      const open = getColOpen(c);
      if (open.length === need) {
        open.forEach(placeGuard);
        h1Steps++;
        maxUsed = Math.max(maxUsed, 1);
        progressed = true;
      }
    }
    if (progressed) continue;

    if (maxTechnique < 2) break;

    // H2: Line/Zone Confinement & Full-Line Edge Spreads
    for (let reg = 0; reg < N; reg++) {
      const need = S - regPlaced[reg];
      if (need <= 0) continue;
      const open = getRegOpen(reg);
      if (!open.length) continue;
      const firstR = (open[0] / N) | 0;
      const firstC = open[0] % N;
      if (open.every((idx) => ((idx / N) | 0) === firstR) && S - rowPlaced[firstR] === need) {
        let hit = false;
        for (let cc = 0; cc < N; cc++) {
          const idx = firstR * N + cc;
          if (regions[idx] !== reg && markX(idx)) hit = true;
        }
        if (hit) { h2Steps++; maxUsed = Math.max(maxUsed, 2); progressed = true; }
      }
      if (open.every((idx) => idx % N === firstC) && S - colPlaced[firstC] === need) {
        let hit = false;
        for (let rr = 0; rr < N; rr++) {
          const idx = rr * N + firstC;
          if (regions[idx] !== reg && markX(idx)) hit = true;
        }
        if (hit) { h2Steps++; maxUsed = Math.max(maxUsed, 2); progressed = true; }
      }
    }
    for (let r = 0; r < N; r++) {
      const need = S - rowPlaced[r];
      if (need <= 0) continue;
      const open = getRowOpen(r);
      if (!open.length) continue;
      const reg0 = regions[open[0]];
      if (open.every((idx) => regions[idx] === reg0) && S - regPlaced[reg0] === need) {
        let hit = false;
        for (const idx of regCells[reg0]) {
          if (((idx / N) | 0) !== r && markX(idx)) hit = true;
        }
        if (hit) { h2Steps++; maxUsed = Math.max(maxUsed, 2); progressed = true; }
      }
    }
    for (let c = 0; c < N; c++) {
      const need = S - colPlaced[c];
      if (need <= 0) continue;
      const open = getColOpen(c);
      if (!open.length) continue;
      const reg0 = regions[open[0]];
      if (open.every((idx) => regions[idx] === reg0) && S - regPlaced[reg0] === need) {
        let hit = false;
        for (const idx of regCells[reg0]) {
          if (idx % N !== c && markX(idx)) hit = true;
        }
        if (hit) { h2Steps++; maxUsed = Math.max(maxUsed, 2); progressed = true; }
      }
    }
    if (progressed) continue;

    if (maxTechnique < 3) break;

    // H3: Common-Neighbor Cluster Kill (any open cell touching ALL remaining candidates of a 1-needed unit)
    const killCommon = (openList) => {
      if (openList.length < 2 || openList.length > 6) return false;
      const coords = openList.map((i) => [(i / N) | 0, i % N]);
      let rMin = 99, rMax = -1, cMin = 99, cMax = -1;
      for (const [rr, cc] of coords) {
        if (rr < rMin) rMin = rr;
        if (rr > rMax) rMax = rr;
        if (cc < cMin) cMin = cc;
        if (cc > cMax) cMax = cc;
      }
      if (rMax - rMin > 2 || cMax - cMin > 2) return false;
      let hit = false;
      for (let rr = Math.max(0, rMax - 1); rr <= Math.min(N - 1, rMin + 1); rr++) {
        for (let cc = Math.max(0, cMax - 1); cc <= Math.min(N - 1, cMin + 1); cc++) {
          const candIdx = rr * N + cc;
          if (state[candIdx] !== 0 || openList.includes(candIdx)) continue;
          if (coords.every(([ar, ac]) => Math.abs(ar - rr) <= 1 && Math.abs(ac - cc) <= 1)) {
            if (markX(candIdx)) hit = true;
          }
        }
      }
      return hit;
    };

    for (let reg = 0; reg < N; reg++) {
      if (S - regPlaced[reg] === 1 && killCommon(getRegOpen(reg))) {
        h3Steps++; maxUsed = Math.max(maxUsed, 3); progressed = true;
      }
    }
    for (let r = 0; r < N; r++) {
      if (S - rowPlaced[r] === 1 && killCommon(getRowOpen(r))) {
        h3Steps++; maxUsed = Math.max(maxUsed, 3); progressed = true;
      }
    }
    for (let c = 0; c < N; c++) {
      if (S - colPlaced[c] === 1 && killCommon(getColOpen(c))) {
        h3Steps++; maxUsed = Math.max(maxUsed, 3); progressed = true;
      }
    }
    if (progressed) continue;

    if (maxTechnique < 4 || S !== 1) break;

    // H4: 2-Unit Subset Band (2 incomplete zones inside 2 rows/cols, or 2 incomplete rows/cols covered by 2 zones)
    const incRegs = [];
    for (let reg = 0; reg < N; reg++) {
      if (regPlaced[reg] === 0) incRegs.push({ reg, open: getRegOpen(reg) });
    }
    for (let i = 0; i < incRegs.length && !progressed; i++) {
      for (let j = i + 1; j < incRegs.length && !progressed; j++) {
        const union = [...incRegs[i].open, ...incRegs[j].open];
        const rows = new Set(union.map((x) => (x / N) | 0));
        if (rows.size === 2) {
          let hit = false;
          for (const rr of rows) {
            if (rowPlaced[rr] > 0) { hit = false; break; }
            for (let cc = 0; cc < N; cc++) {
              const idx = rr * N + cc;
              if (regions[idx] !== incRegs[i].reg && regions[idx] !== incRegs[j].reg && state[idx] === 0) {
                hit = true;
              }
            }
          }
          if (hit) {
            for (const rr of rows) {
              for (let cc = 0; cc < N; cc++) {
                const idx = rr * N + cc;
                if (regions[idx] !== incRegs[i].reg && regions[idx] !== incRegs[j].reg) markX(idx);
              }
            }
            h4Steps++; maxUsed = Math.max(maxUsed, 4); progressed = true;
          }
        }
        const cols = new Set(union.map((x) => x % N));
        if (!progressed && cols.size === 2) {
          let hit = false;
          for (const cc of cols) {
            if (colPlaced[cc] > 0) { hit = false; break; }
            for (let rr = 0; rr < N; rr++) {
              const idx = rr * N + cc;
              if (regions[idx] !== incRegs[i].reg && regions[idx] !== incRegs[j].reg && state[idx] === 0) {
                hit = true;
              }
            }
          }
          if (hit) {
            for (const cc of cols) {
              for (let rr = 0; rr < N; rr++) {
                const idx = rr * N + cc;
                if (regions[idx] !== incRegs[i].reg && regions[idx] !== incRegs[j].reg) markX(idx);
              }
            }
            h4Steps++; maxUsed = Math.max(maxUsed, 4); progressed = true;
          }
        }
      }
    }

    if (!progressed) break;
  }

  let hookSize = 999;
  for (let reg = 0; reg < N; reg++) {
    if (regCells[reg].length < hookSize) hookSize = regCells[reg].length;
  }

  return {
    solved: totalPlaced === targetTotal,
    maxUsed,
    h1Steps,
    h2Steps,
    h3Steps,
    h4Steps,
    hookSize,
  };
}

// Fast Star Battle solver returning number of solutions found (clamped to limit=2)
export function countSolutions(N, S, regions, limit = 2, maxNodes = 80000, captureList = null) {
  const total = N * N;
  const regCells = Array.from({ length: N }, () => []);
  for (let i = 0; i < total; i++) regCells[regions[i]].push(i);

  // State: 0 = open, 1 = star, -1 = X
  const state = new Int8Array(total);
  const rowStars = new Int8Array(N);
  const colStars = new Int8Array(N);
  const regStars = new Int8Array(N);
  const rowOpen = new Int8Array(N).fill(N);
  const colOpen = new Int8Array(N).fill(N);
  const regOpen = new Int8Array(N);
  for (let r = 0; r < N; r++) regOpen[r] = regCells[r].length;

  let totalPlaced = 0;
  const targetTotal = N * S;
  let solutions = 0;
  let nodes = 0;

  // Track changes cleanly with an undo stack
  const undoTrail = [];

  function setX(idx) {
    if (state[idx] !== 0) return state[idx] === -1;
    state[idx] = -1;
    const r = (idx / N) | 0;
    const c = idx % N;
    const reg = regions[idx];
    rowOpen[r]--;
    colOpen[c]--;
    regOpen[reg]--;
    undoTrail.push({ type: "x", idx, r, c, reg });
    return rowStars[r] + rowOpen[r] >= S &&
      colStars[c] + colOpen[c] >= S &&
      regStars[reg] + regOpen[reg] >= S;
  }

  function setStar(idx) {
    if (state[idx] === 1) return true;
    if (state[idx] === -1) return false;
    const r = (idx / N) | 0;
    const c = idx % N;
    const reg = regions[idx];
    if (rowStars[r] >= S || colStars[c] >= S || regStars[reg] >= S) return false;

    state[idx] = 1;
    rowStars[r]++;
    colStars[c]++;
    regStars[reg]++;
    rowOpen[r]--;
    colOpen[c]--;
    regOpen[reg]--;
    totalPlaced++;
    undoTrail.push({ type: "star", idx, r, c, reg });

    // Rule out 8 neighbors
    for (let rr = Math.max(0, r - 1); rr <= Math.min(N - 1, r + 1); rr++) {
      for (let cc = Math.max(0, c - 1); cc <= Math.min(N - 1, c + 1); cc++) {
        const nIdx = rr * N + cc;
        if (nIdx !== idx && state[nIdx] === 0) {
          if (!setX(nIdx)) return false;
        }
      }
    }
    // If row/col/reg full, rule out remaining cells
    if (rowStars[r] === S) {
      for (let cc = 0; cc < N; cc++) {
        if (state[r * N + cc] === 0 && !setX(r * N + cc)) return false;
      }
    }
    if (colStars[c] === S) {
      for (let rr = 0; rr < N; rr++) {
        if (state[rr * N + c] === 0 && !setX(rr * N + c)) return false;
      }
    }
    if (regStars[reg] === S) {
      const cells = regCells[reg];
      for (let k = 0; k < cells.length; k++) {
        if (state[cells[k]] === 0 && !setX(cells[k])) return false;
      }
    }
    return true;
  }

  function rollbackTo(mark) {
    while (undoTrail.length > mark) {
      const ev = undoTrail.pop();
      state[ev.idx] = 0;
      rowOpen[ev.r]++;
      colOpen[ev.c]++;
      regOpen[ev.reg]++;
      if (ev.type === "star") {
        rowStars[ev.r]--;
        colStars[ev.c]--;
        regStars[ev.reg]--;
        totalPlaced--;
      }
    }
  }

  function propagate() {
    let changed = true;
    while (changed) {
      changed = false;
      // Forced placements: needed === open
      for (let r = 0; r < N; r++) {
        const need = S - rowStars[r];
        if (need < 0 || rowOpen[r] < need) return false;
        if (need > 0 && rowOpen[r] === need) {
          for (let c = 0; c < N; c++) {
            const idx = r * N + c;
            if (state[idx] === 0) {
              if (!setStar(idx)) return false;
              changed = true;
            }
          }
        }
      }
      for (let c = 0; c < N; c++) {
        const need = S - colStars[c];
        if (need < 0 || colOpen[c] < need) return false;
        if (need > 0 && colOpen[c] === need) {
          for (let r = 0; r < N; r++) {
            const idx = r * N + c;
            if (state[idx] === 0) {
              if (!setStar(idx)) return false;
              changed = true;
            }
          }
        }
      }
      for (let reg = 0; reg < N; reg++) {
        const need = S - regStars[reg];
        if (need < 0 || regOpen[reg] < need) return false;
        if (need > 0 && regOpen[reg] === need) {
          const cells = regCells[reg];
          for (let k = 0; k < cells.length; k++) {
            const idx = cells[k];
            if (state[idx] === 0) {
              if (!setStar(idx)) return false;
              changed = true;
            }
          }
        }
      }
      // Pointing-pair / single-row/col/region confinement:
      // If all open cells of a region lie in the same row -> rest of row is X!
      for (let reg = 0; reg < N; reg++) {
        if (regStars[reg] >= S) continue;
        const cells = regCells[reg];
        let sameR = -2;
        let sameC = -2;
        for (let k = 0; k < cells.length; k++) {
          const idx = cells[k];
          if (state[idx] !== 0) continue;
          const r = (idx / N) | 0;
          const c = idx % N;
          sameR = sameR === -2 ? r : sameR === r ? r : -1;
          sameC = sameC === -2 ? c : sameC === c ? c : -1;
        }
        const need = S - regStars[reg];
        if (sameR >= 0 && S - rowStars[sameR] === need) {
          for (let cc = 0; cc < N; cc++) {
            const idx = sameR * N + cc;
            if (state[idx] === 0 && regions[idx] !== reg) {
              if (!setX(idx)) return false;
              changed = true;
            }
          }
        }
        if (sameC >= 0 && S - colStars[sameC] === need) {
          for (let rr = 0; rr < N; rr++) {
            const idx = rr * N + sameC;
            if (state[idx] === 0 && regions[idx] !== reg) {
              if (!setX(idx)) return false;
              changed = true;
            }
          }
        }
      }
    }
    return true;
  }

  function search() {
    if (solutions >= limit || nodes >= maxNodes) return;
    nodes++;
    if (!propagate()) return;
    if (totalPlaced === targetTotal) {
      solutions++;
      if (captureList) {
        const snap = new Uint8Array(total);
        for (let i = 0; i < total; i++) snap[i] = state[i] === 1 ? 1 : 0;
        captureList.push(snap);
      }
      return;
    }

    // MRV: pick constrained unit (row/col/reg) with fewest open cells per needed star
    let bestScore = 9999;
    let bestCells = null;

    for (let r = 0; r < N; r++) {
      const need = S - rowStars[r];
      if (need > 0 && rowOpen[r] / need < bestScore) {
        bestScore = rowOpen[r] / need;
        bestCells = [];
        for (let c = 0; c < N; c++) {
          if (state[r * N + c] === 0) bestCells.push(r * N + c);
        }
      }
    }
    for (let c = 0; c < N; c++) {
      const need = S - colStars[c];
      if (need > 0 && colOpen[c] / need < bestScore) {
        bestScore = colOpen[c] / need;
        bestCells = [];
        for (let r = 0; r < N; r++) {
          if (state[r * N + c] === 0) bestCells.push(r * N + c);
        }
      }
    }
    for (let reg = 0; reg < N; reg++) {
      const need = S - regStars[reg];
      if (need > 0 && regOpen[reg] / need < bestScore) {
        bestScore = regOpen[reg] / need;
        bestCells = regCells[reg].filter((idx) => state[idx] === 0);
      }
    }

    if (!bestCells || bestCells.length === 0) return;
    const branchIdx = bestCells[0];

    // Try Star
    const m1 = undoTrail.length;
    if (setStar(branchIdx)) search();
    rollbackTo(m1);

    if (solutions >= limit || nodes >= maxNodes) return;

    // Try X
    const m2 = undoTrail.length;
    if (setX(branchIdx)) search();
    rollbackTo(m2);
  }

  search();
  return { solutions, aborted: nodes >= maxNodes };
}

const TILE_RGB = [
  [168, 198, 159], // 0: Sage green
  [232, 207, 160], // 1: Wheat cream
  [158, 184, 201], // 2: Sky slate blue
  [217, 155, 132], // 3: Terracotta coral
  [184, 169, 201], // 4: Lavender
  [224, 168, 184], // 5: Dusty rose pink
  [158, 207, 194], // 6: Seafoam mint
  [235, 217, 138], // 7: Buttercup gold
  [199, 184, 165], // 8: Sandstone taupe
  [154, 168, 214], // 9: Periwinkle blue
];
const TILE_FAMILY = [0, 1, 2, 3, 4, 3, 0, 1, 1, 2];

function colorContrastScore(a, b) {
  const [r1, g1, b1] = TILE_RGB[a];
  const [r2, g2, b2] = TILE_RGB[b];
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db);
  const famBonus = TILE_FAMILY[a] !== TILE_FAMILY[b] ? 45 : 0;
  return rgbDist + famBonus;
}

function assignPaletteColors(N, regions, rng) {
  // Build region adjacency matrix so touching zones get maximally contrasting tile hues!
  const adj = Array.from({ length: N }, () => new Set());
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const reg = regions[r * N + c];
      if (c + 1 < N) {
        const nb = regions[r * N + (c + 1)];
        if (nb !== reg) {
          adj[reg].add(nb);
          adj[nb].add(reg);
        }
      }
      if (r + 1 < N) {
        const nb = regions[(r + 1) * N + c];
        if (nb !== reg) {
          adj[reg].add(nb);
          adj[nb].add(reg);
        }
      }
    }
  }

  // Order regions by highest degree first; for smaller N prefer core 5 high-contrast tiles first!
  const coreOrder = [0, 1, 2, 3, 4, 6, 7, 5, 9, 8];
  const regOrder = Array.from({ length: N }, (_, i) => i).sort(
    (a, b) => adj[b].size - adj[a].size
  );

  const palette = new Int8Array(N).fill(-1);
  const usedColors = new Set();

  for (const reg of regOrder) {
    let bestColor = -1;
    let bestScore = -1e9;
    const candidates = coreOrder.filter((col) => !usedColors.has(col));
    const pool = candidates.length ? candidates : coreOrder;

    for (const col of pool) {
      let minAdj = 999;
      let sumAdj = 0;
      let adjColored = 0;
      for (const nb of adj[reg]) {
        if (palette[nb] !== -1) {
          const sc = colorContrastScore(col, palette[nb]);
          if (sc < minAdj) minAdj = sc;
          sumAdj += sc;
          adjColored++;
        }
      }
      const usedFamPen = Array.from(usedColors).some((u) => TILE_FAMILY[u] === TILE_FAMILY[col])
        ? -45
        : 0;
      const corePref = col < 5 && N <= 7 ? 40 : 0;
      const jitter = rng ? rng() * 2 : 0;
      const score =
        (adjColored ? minAdj * 2 + sumAdj / adjColored : 80) + usedFamPen + corePref + jitter;
      if (score > bestScore) {
        bestScore = score;
        bestColor = col;
      }
    }
    palette[reg] = bestColor >= 0 ? bestColor : reg % 10;
    usedColors.add(palette[reg]);
  }
  return palette;
}

export function generatePuzzle(levelConfig) {
  const N = levelConfig.size || 5;
  const S = levelConfig.starsPerUnit || 1;
  const total = N * N;
  const rng = createRng(levelConfig.seed || `rambush_${levelConfig.id}_${N}_${S}`);
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const diff = levelConfig.difficulty || (N <= 6 ? "easy" : N <= 8 ? "medium" : "challenging");
  const minAllowed = S === 1 ? (diff === "easy" ? 1 : 2) : 4;
  const maxTech = diff === "easy" ? 2 : diff === "medium" ? 3 : 4;

  for (let attempt = 0; attempt < 240; attempt++) {
    const placement = generateStarPlacement(N, S, rng);
    if (!placement) continue;
    const regions = generateRegionsForStars(N, S, placement.stars, placement.grid, rng, minAllowed);
    if (!regions) continue;

    // Targeted boundary-swap sculpting to eliminate alternative solutions cleanly
    for (let step = 0; step < 48; step++) {
      const captured = [];
      const check = countSolutions(N, S, regions, 2, 70000, captured);
      if (!check.aborted && check.solutions === 1) {
        const grade = gradeHumanLogic(N, S, regions, maxTech);
        const fitsDifficulty =
          grade.solved &&
          (diff !== "easy" || grade.hookSize <= 2) &&
          (diff !== "medium" || (grade.hookSize <= 3 && grade.h2Steps + grade.h3Steps >= 1)) &&
          (diff !== "challenging" || grade.h2Steps + grade.h3Steps + grade.h4Steps >= 2);
        if (!fitsDifficulty) break; // re-roll a board that matches our human difficulty curve!

        const regionColors = assignPaletteColors(N, regions, rng);
        return {
          ...levelConfig,
          size: N,
          starsPerUnit: S,
          totalGuards: N * S,
          humanGrade: grade,
          regions: Array.from(regions),
          regionColors: Array.from(regionColors),
          solution: Array.from(placement.grid),
        };
      }
      if (check.solutions === 0) break;

      const alt = captured.find((sol) => {
        for (let i = 0; i < total; i++) {
          if (sol[i] !== placement.grid[i]) return true;
        }
        return false;
      });
      if (!alt) break;

      // Candidate moves: transfer a non-star boundary cell `i` where alt[i] === 1 (preferred)
      // or a boundary cell next to an alt-only star into a neighboring region `nbReg`.
      // Because placement.grid[i] === 0, all true star counts per region stay invariant!
      const regSizes = new Int16Array(N);
      for (let i = 0; i < total; i++) regSizes[regions[i]]++;

      const altOnlyMoves = [];
      const anyBoundaryMoves = [];
      for (let i = 0; i < total; i++) {
        if (placement.grid[i] === 1) continue; // never move a real star out of its region
        const curReg = regions[i];
        if (regSizes[curReg] <= minAllowed) continue;
        const r = (i / N) | 0;
        const c = i % N;
        const neighborRegs = new Set();
        for (let d = 0; d < 4; d++) {
          const nr = r + dirs[d][0];
          const nc = c + dirs[d][1];
          if (nr >= 0 && nr < N && nc >= 0 && nc < N) {
            const nbReg = regions[nr * N + nc];
            if (nbReg !== curReg) neighborRegs.add(nbReg);
          }
        }
        if (neighborRegs.size === 0) continue;
        for (const nbReg of neighborRegs) {
          if (alt[i] === 1) altOnlyMoves.push([i, curReg, nbReg]);
          else anyBoundaryMoves.push([i, curReg, nbReg]);
        }
      }

      shuffleInPlace(altOnlyMoves, rng);
      shuffleInPlace(anyBoundaryMoves, rng);
      const pool = altOnlyMoves.length ? [...altOnlyMoves, ...anyBoundaryMoves] : anyBoundaryMoves;

      let swapped = false;
      for (let k = 0; k < pool.length; k++) {
        const [cell, curReg, nbReg] = pool[k];
        regions[cell] = nbReg;
        if (isRegionConnected(N, regions, curReg)) {
          swapped = true;
          break;
        }
        regions[cell] = curReg;
      }
      if (!swapped) break;
    }
  }

  throw new Error(`Failed to generate unique Rambush puzzle for ${levelConfig.id}`);
}

// Compute region/row/column completion & 8-neighbor auto-sweep targets for Feather Broom
export function analyzeBoardState(puzzle, boardMarks) {
  const N = puzzle.size;
  const S = puzzle.starsPerUnit;
  const total = N * N;

  const rowCounts = new Array(N).fill(0);
  const colCounts = new Array(N).fill(0);
  const regCounts = new Array(N).fill(0);
  let placedGuards = 0;
  let allCorrect = true;

  for (let i = 0; i < total; i++) {
    if (boardMarks[i] === 1) {
      placedGuards++;
      const r = (i / N) | 0;
      const c = i % N;
      rowCounts[r]++;
      colCounts[c]++;
      regCounts[puzzle.regions[i]]++;
      if (puzzle.solution[i] !== 1) allCorrect = false;
    }
  }

  const completedRows = rowCounts.map((v) => v === S);
  const completedCols = colCounts.map((v) => v === S);
  const completedRegs = regCounts.map((v) => v === S);
  const solved = placedGuards === puzzle.totalGuards && allCorrect;

  return {
    placedGuards,
    remainingGuards: Math.max(0, puzzle.totalGuards - placedGuards),
    rowCounts,
    colCounts,
    regCounts,
    completedRows,
    completedCols,
    completedRegs,
    solved,
  };
}

// Booster 1: Feather Broom — find all un-marked empty cells ruled out by currently placed guards
export function findBroomSweepIndices(puzzle, boardMarks) {
  const N = puzzle.size;
  const S = puzzle.starsPerUnit;
  const total = N * N;
  const { completedRows, completedCols, completedRegs } = analyzeBoardState(puzzle, boardMarks);
  const targets = [];

  for (let i = 0; i < total; i++) {
    if (boardMarks[i] !== 0) continue; // only sweep empty cells (don't overwrite player's guards or existing X)
    const r = (i / N) | 0;
    const c = i % N;
    const reg = puzzle.regions[i];
    let dead = completedRows[r] || completedCols[c] || completedRegs[reg];

    if (!dead) {
      for (let rr = Math.max(0, r - 1); rr <= Math.min(N - 1, r + 1) && !dead; rr++) {
        for (let cc = Math.max(0, c - 1); cc <= Math.min(N - 1, c + 1); cc++) {
          if (boardMarks[rr * N + cc] === 1) {
            dead = true;
            break;
          }
        }
      }
    }
    if (dead) targets.push(i);
  }
  return targets;
}

// Booster 2: Golden Compass — find 1 solvable unit (row/col/reg) or safe insight without spoiling a cell
export function findCompassHint(puzzle, boardMarks) {
  const N = puzzle.size;
  const S = puzzle.starsPerUnit;
  const total = N * N;

  // Build effective candidate map (cells that are not X and not touching any placed Guard)
  const blocked = new Uint8Array(total);
  const rowPlaced = new Int8Array(N);
  const colPlaced = new Int8Array(N);
  const regPlaced = new Int8Array(N);

  for (let i = 0; i < total; i++) {
    if (boardMarks[i] === 1) {
      const r = (i / N) | 0;
      const c = i % N;
      rowPlaced[r]++;
      colPlaced[c]++;
      regPlaced[puzzle.regions[i]]++;
      for (let rr = Math.max(0, r - 1); rr <= Math.min(N - 1, r + 1); rr++) {
        for (let cc = Math.max(0, c - 1); cc <= Math.min(N - 1, c + 1); cc++) {
          blocked[rr * N + cc] = 1;
        }
      }
    } else if (boardMarks[i] === -1) {
      blocked[i] = 1;
    }
  }

  for (let i = 0; i < total; i++) {
    const r = (i / N) | 0;
    const c = i % N;
    const reg = puzzle.regions[i];
    if (rowPlaced[r] >= S || colPlaced[c] >= S || regPlaced[reg] >= S) blocked[i] = 1;
  }

  // 1. Check any Region where open spots == needed guards
  for (let reg = 0; reg < N; reg++) {
    const need = S - regPlaced[reg];
    if (need <= 0) continue;
    const openCells = [];
    for (let i = 0; i < total; i++) {
      if (puzzle.regions[i] === reg && !blocked[i] && boardMarks[i] === 0) openCells.push(i);
    }
    if (openCells.length > 0 && openCells.length === need) {
      return {
        kind: "region",
        index: reg,
        cells: openCells,
        message: `Scout tip: That highlighted colored zone only has ${need} open spot${need > 1 ? "s" : ""} left — every one of them hides a Guard!`,
      };
    }
  }

  // 2. Check any Row
  for (let r = 0; r < N; r++) {
    const need = S - rowPlaced[r];
    if (need <= 0) continue;
    const openCells = [];
    for (let c = 0; c < N; c++) {
      const idx = r * N + c;
      if (!blocked[idx] && boardMarks[idx] === 0) openCells.push(idx);
    }
    if (openCells.length > 0 && openCells.length === need) {
      return {
        kind: "row",
        index: r,
        cells: openCells,
        message: `Scout tip: Row ${r + 1} is locked down — those last ${need} open square${need > 1 ? "s" : ""} must be Guards!`,
      };
    }
  }

  // 3. Check any Column
  for (let c = 0; c < N; c++) {
    const need = S - colPlaced[c];
    if (need <= 0) continue;
    const openCells = [];
    for (let r = 0; r < N; r++) {
      const idx = r * N + c;
      if (!blocked[idx] && boardMarks[idx] === 0) openCells.push(idx);
    }
    if (openCells.length > 0 && openCells.length === need) {
      return {
        kind: "col",
        index: c,
        cells: openCells,
        message: `Scout tip: Column ${c + 1} only leaves ${need} legal tile${need > 1 ? "s" : ""} — Guard spotted!`,
      };
    }
  }

  // 4. Otherwise point to the narrowest incomplete Region with an unplaced solution guard
  let bestReg = -1;
  let bestOpen = 999;
  for (let reg = 0; reg < N; reg++) {
    if (regPlaced[reg] >= S) continue;
    const open = [];
    for (let i = 0; i < total; i++) {
      if (puzzle.regions[i] === reg && !blocked[i]) open.push(i);
    }
    if (open.length > 0 && open.length < bestOpen) {
      bestOpen = open.length;
      bestReg = reg;
    }
  }
  if (bestReg !== -1) {
    const regAll = [];
    for (let i = 0; i < total; i++) {
      if (puzzle.regions[i] === bestReg) regAll.push(i);
    }
    return {
      kind: "region",
      index: bestReg,
      cells: regAll,
      message: `Check the glowing zone closely — only ${bestOpen} safe spots remain to deduce!`,
    };
  }

  return {
    kind: "general",
    index: -1,
    cells: [],
    message: "Try using your Feather Broom to clear dead squares around confirmed Guards first!",
  };
}
