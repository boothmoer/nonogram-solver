// Nonogram solver: exact line solving (forward/backward DP) + propagation to a fixed
// point + depth-first search with a deterministic node budget.
// Deterministic: no clock, no randomness, no environment reads; the same input always
// produces the same output bytes. Work is bounded by fixed node budgets, never by time.
//
// Input:  /input/<id>/puzzle.txt  (or $MAKEFUN_INPUT_DIR) for ids i001..i010.
// Output: /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR), one line per row,
//         '#' filled, '.' empty, exactly width cells per row.
// puzzle.txt: "<width> <height>", then one clue line per row, then one per column;
// an empty clue is written "0". A clue line is space-separated block lengths.
//
// Run locally on the practice set:
//   mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Exact line solver.
// Given a line of length n, its clue (array of block lengths) and the known cells
// (0 unknown, 1 filled, 2 empty), decide for every cell whether it can be filled
// and/or empty in some placement consistent with the clue and the known cells.
// Returns { ok, forced } where ok is false when no placement is consistent and
// forced[i] is 0 unknown / 1 filled / 2 empty for the cells the line alone forces.
//
// Method: a placement is a path through states (pos, j) — "at cell pos, about to
// place clue j, with cell pos-1 empty (or pos == 0)". From a state we may skip
// cell pos (leave it empty) or place clue j there (followed by a mandatory empty
// gap cell, unless the block ends the line). reachF marks states reachable from
// (0, 0); reachB marks states from which the placement can be completed. A cell
// can be empty when some reachable state can skip it and still complete; it can
// be filled when some reachable state can start a block covering it and complete.
export function solveLine(n, clues, known) {
  const k = clues.length;
  const W = k + 1;
  // Prefix sums for O(1) "no forced-empty in [a,b)" / "no forced-filled in [a,b)".
  const emptyPref = new Int32Array(n + 1);
  const filledPref = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
    filledPref[i + 1] = filledPref[i] + (known[i] === FILLED ? 1 : 0);
  }
  const blockOk = (a, b) => emptyPref[b] - emptyPref[a] === 0;
  const reachF = new Uint8Array((n + 1) * W);
  const reachB = new Uint8Array((n + 1) * W);
  const idx = (p, j) => p * W + j;

  reachF[idx(0, 0)] = 1;
  for (let pos = 0; pos <= n; pos++) {
    for (let j = 0; j <= k; j++) {
      if (!reachF[idx(pos, j)]) continue;
      if (pos === n) continue;
      if (j < k) {
        // Skip cell pos (leave it empty).
        if (known[pos] !== FILLED) reachF[idx(pos + 1, j)] = 1;
        // Place clue j at pos.
        const c = clues[j];
        if (pos + c <= n && blockOk(pos, pos + c)) {
          if (pos + c === n) reachF[idx(n, j + 1)] = 1;
          else if (known[pos + c] !== FILLED) reachF[idx(pos + c + 1, j + 1)] = 1;
        }
      } else {
        // No clues left: only skipping remains.
        if (known[pos] !== FILLED) reachF[idx(pos + 1, j)] = 1;
      }
    }
  }

  reachB[idx(n, k)] = 1;
  for (let pos = n - 1; pos >= 0; pos--) {
    for (let j = k; j >= 0; j--) {
      let ok = false;
      if (j === k) {
        ok = known[pos] !== FILLED && reachB[idx(pos + 1, k)] === 1;
      } else {
        if (known[pos] !== FILLED && reachB[idx(pos + 1, j)] === 1) ok = true;
        if (!ok) {
          const c = clues[j];
          if (pos + c <= n && blockOk(pos, pos + c)) {
            if (pos + c === n) ok = reachB[idx(n, j + 1)] === 1;
            else if (known[pos + c] !== FILLED) ok = reachB[idx(pos + c + 1, j + 1)] === 1;
          }
        }
      }
      reachB[idx(pos, j)] = ok ? 1 : 0;
    }
  }

  if (!reachF[idx(n, k)]) return { ok: false, forced: null };

  const canFill = new Uint8Array(n);
  const canEmpty = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (known[i] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (reachF[idx(i, j)] && reachB[idx(i + 1, j)]) { canEmpty[i] = 1; break; }
    }
  }
  // Mark every cell covered by a viable block placement, via a difference array.
  // A cell can also be empty as the mandatory gap cell right after a block, so
  // a viable block placement also marks its gap cell as possibly empty.
  const diff = new Int32Array(n + 1);
  for (let j = 0; j < k; j++) {
    const c = clues[j];
    for (let s0 = 0; s0 + c <= n; s0++) {
      if (!reachF[idx(s0, j)]) continue;
      if (!blockOk(s0, s0 + c)) continue;
      let cont;
      if (s0 + c === n) cont = reachB[idx(n, j + 1)] === 1;
      else cont = known[s0 + c] !== FILLED && reachB[idx(s0 + c + 1, j + 1)] === 1;
      if (cont) {
        diff[s0]++; diff[s0 + c]--;
        if (s0 + c < n) canEmpty[s0 + c] = 1;
      }
    }
  }
  let run = 0;
  for (let i = 0; i < n; i++) { run += diff[i]; if (run > 0) canFill[i] = 1; }

  const forced = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    if (canFill[i] && !canEmpty[i]) forced[i] = FILLED;
    else if (canEmpty[i] && !canFill[i]) forced[i] = EMPTY;
    else forced[i] = UNKNOWN;
  }
  return { ok: true, forced };
}

// ---------------------------------------------------------------------------
// Propagation: repeatedly solve every dirty line until no cell changes.
// grid is an Int8Array(W*H) of 0/1/2. Returns { contradiction, unknown }.
export function propagate(grid, W, H, rowClues, colClues, seed) {
  const totalLines = W + H;
  const queue = [];
  const inQueue = new Uint8Array(totalLines);
  // seed: lines to (re)solve first. Null means all lines (a fresh grid).
  // A child search node differs from its parent by one cell, so only the row
  // and column of that cell need re-solving; the queue then follows the changes.
  if (seed) {
    for (const l of seed) { queue.push(l); inQueue[l] = 1; }
  } else {
    for (let l = 0; l < totalLines; l++) { queue.push(l); inQueue[l] = 1; }
  }
  const lineBuf = new Int8Array(Math.max(W, H));
  let unknown = 0;
  for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) unknown++;

  let head = 0;
  while (head < queue.length) {
    const line = queue[head++];
    inQueue[line] = 0;
    const isRow = line < H;
    const n = isRow ? W : H;
    const clues = isRow ? rowClues[line] : colClues[line - H];
    for (let i = 0; i < n; i++) {
      lineBuf[i] = isRow ? grid[line * W + i] : grid[i * W + (line - H)];
    }
    const { ok, forced } = solveLine(n, clues, lineBuf);
    if (!ok) return { contradiction: true, unknown };
    for (let i = 0; i < n; i++) {
      if (forced[i] === UNKNOWN) continue;
      const gi = isRow ? line * W + i : i * W + (line - H);
      if (grid[gi] !== UNKNOWN) continue;
      grid[gi] = forced[i];
      unknown--;
      // The perpendicular line through this cell may now force more.
      const perp = isRow ? H + i : i;
      if (!inQueue[perp]) { queue.push(perp); inQueue[perp] = 1; }
    }
  }
  return { contradiction: false, unknown };
}

// Count the valid placements of a line (capped at cap). A placement is a path
// through the same states solveLine uses, so the count is exact up to the cap.
export function countPlacements(n, clues, known, cap) {
  const k = clues.length;
  const W = k + 1;
  const emptyPref = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
  const blockOk = (a, b) => emptyPref[b] - emptyPref[a] === 0;
  const cnt = new Float64Array((n + 1) * W);
  const idx = (p, j) => p * W + j;
  cnt[idx(0, 0)] = 1;
  for (let pos = 0; pos <= n; pos++) {
    for (let j = 0; j <= k; j++) {
      const c = cnt[idx(pos, j)];
      if (c === 0 || pos === n) continue;
      if (j < k) {
        if (known[pos] !== FILLED) {
          const t = idx(pos + 1, j);
          cnt[t] = Math.min(cap, cnt[t] + c);
        }
        const cl = clues[j];
        if (pos + cl <= n && blockOk(pos, pos + cl)) {
          if (pos + cl === n) {
            const t = idx(n, j + 1);
            cnt[t] = Math.min(cap, cnt[t] + c);
          } else if (known[pos + cl] !== FILLED) {
            const t = idx(pos + cl + 1, j + 1);
            cnt[t] = Math.min(cap, cnt[t] + c);
          }
        }
      } else if (known[pos] !== FILLED) {
        const t = idx(pos + 1, j);
        cnt[t] = Math.min(cap, cnt[t] + c);
      }
    }
  }
  return cnt[idx(n, k)];
}

// Pick a branching cell: among the lines with the fewest unknown cells, take the
// one with the fewest valid placements (most constrained), and branch on its
// first unknown cell. Only the few most-constrained lines get their placement
// count computed, so branching stays cheap. A line with unknown cells always
// has at least 2 placements (one placement would have been forced already).
export function pickBranch(grid, W, H, rowClues, colClues) {
  const lineBuf = new Int8Array(Math.max(W, H));
  // Collect candidate lines: (unknownCount, isRow, index). Keep the 5 smallest.
  const cands = [];
  const consider = (unk, isRow, idxLine) => {
    if (unk === 0) return;
    cands.push([unk, isRow, idxLine]);
    cands.sort((a, b) => a[0] - b[0]);
    if (cands.length > 5) cands.length = 5;
  };
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) unk++;
    consider(unk, true, y);
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) unk++;
    consider(unk, false, x);
  }
  let bestCell = -1;
  let bestCount = Infinity;
  for (const [, isRow, idxLine] of cands) {
    const n = isRow ? W : H;
    const clues = isRow ? rowClues[idxLine] : colClues[idxLine];
    if (isRow) { for (let x = 0; x < W; x++) lineBuf[x] = grid[idxLine * W + x]; }
    else { for (let y = 0; y < H; y++) lineBuf[y] = grid[y * W + idxLine]; }
    const c = countPlacements(n, clues, lineBuf, 100000);
    if (c > 1 && c < bestCount) {
      bestCount = c;
      if (isRow) {
        for (let x = 0; x < W; x++) if (grid[idxLine * W + x] === UNKNOWN) { bestCell = idxLine * W + x; break; }
      } else {
        for (let y = 0; y < H; y++) if (grid[y * W + idxLine] === UNKNOWN) { bestCell = y * W + idxLine; break; }
      }
      if (bestCount <= 2) break;
    }
  }
  // Fallback (all candidate lines fully forced, which should not happen): first unknown.
  if (bestCell < 0) {
    for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) return i;
  }
  return bestCell;
}

// Root probing: sample unknown cells spread across the grid; for each, try both
// values with propagation. If one value contradicts, the cell is forced to the
// other value. Returns the number of cells forced. Deterministic: the sample is
// a fixed stride over the unknown cells, and the probe count is bounded.
export function probeRoot(grid, W, H, rowClues, colClues, budget) {
  const cells = [];
  for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) cells.push(i);
  if (cells.length === 0) return 0;
  const want = Math.min(48, cells.length);
  const step = Math.max(1, Math.floor(cells.length / want));
  let forced = 0;
  for (let s = 0; s < cells.length && forced < want && budget.nodes < budget.maxNodes; s += step) {
    const cell = cells[s];
    if (grid[cell] !== UNKNOWN) continue;
    const y = Math.floor(cell / W);
    const x = cell % W;
    for (const v of [FILLED, EMPTY]) {
      if (budget.nodes >= budget.maxNodes) break;
      budget.nodes++;
      const copy = grid.slice();
      copy[cell] = v;
      const r = propagate(copy, W, H, rowClues, colClues, [y, H + x]);
      if (r.contradiction) {
        grid[cell] = v === FILLED ? EMPTY : FILLED;
        forced++;
        break;
      }
    }
  }
  return forced;
}

// Lookahead branching (root only): probe the unknown cells of the most
// constrained lines and pick the cell whose best value forces the most cells
// (or contradicts, which forces the cell outright). Returns { cell, first }
// where first is the value to try first (FILLED or EMPTY), or null when no
// probed cell is informative. Deterministic: fixed candidate set and order.
function lookahead(grid, W, H, rowClues, colClues, budget) {
  // Candidate cells: unknowns in the 3 lines with the fewest unknown cells.
  const lineUnk = [];
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) unk++;
    if (unk > 0) lineUnk.push([unk, true, y]);
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) unk++;
    if (unk > 0) lineUnk.push([unk, false, x]);
  }
  lineUnk.sort((a, b) => a[0] - b[0]);
  const cells = [];
  const seen = new Set();
  for (const [, isRow, idxLine] of lineUnk.slice(0, 3)) {
    if (isRow) {
      for (let x = 0; x < W && cells.length < 36; x++) {
        const c = idxLine * W + x;
        if (grid[c] === UNKNOWN && !seen.has(c)) { seen.add(c); cells.push(c); }
      }
    } else {
      for (let y = 0; y < H && cells.length < 36; y++) {
        const c = y * W + idxLine;
        if (grid[c] === UNKNOWN && !seen.has(c)) { seen.add(c); cells.push(c); }
      }
    }
    if (cells.length >= 36) break;
  }
  const baseUnknown = grid.reduce((a, v) => a + (v === UNKNOWN ? 1 : 0), 0);
  let bestCell = -1;
  let bestFirst = FILLED;
  let bestForced = 0;
  for (const cell of cells) {
    if (budget.nodes >= budget.maxNodes) break;
    const y = Math.floor(cell / W);
    const x = cell % W;
    let cellBest = 0;
    let cellFirst = FILLED;
    for (const v of [FILLED, EMPTY]) {
      budget.nodes++;
      const copy = grid.slice();
      copy[cell] = v;
      const r = propagate(copy, W, H, rowClues, colClues, [y, H + x]);
      if (r.contradiction) {
        grid[cell] = v === FILLED ? EMPTY : FILLED;
        return { forcedCell: true };
      }
      const forced = baseUnknown - r.unknown;
      if (forced > cellBest) { cellBest = forced; cellFirst = v; }
    }
    if (cellBest > bestForced) { bestForced = cellBest; bestCell = cell; bestFirst = cellFirst; }
  }
  if (bestCell < 0) return null;
  return { cell: bestCell, first: bestFirst };
}

// Depth-first search with propagation at every node. Solves grid in place.
// budget counts search nodes; when it is exhausted the search gives up (the
// caller then outputs the current partial grid, unknowns as empty).
export function search(grid, W, H, rowClues, colClues, budget, seed) {
  const prop = propagate(grid, W, H, rowClues, colClues, seed);
  if (prop.contradiction) return false;
  if (prop.unknown === 0) return true;
  if (budget.nodes >= budget.maxNodes) return false;
  // Root probing: before the first branch, use contradiction probing to force
  // cells that plain propagation leaves unknown. Only at the root (seed == null).
  if (!seed) {
    let guard = 0;
    while (guard < 4) {
      guard++;
      const forced = probeRoot(grid, W, H, rowClues, colClues, budget);
      if (forced === 0) break;
      const p2 = propagate(grid, W, H, rowClues, colClues);
      if (p2.contradiction) return false;
      if (p2.unknown === 0) return true;
    }
    if (budget.nodes >= budget.maxNodes) return false;
    // Root lookahead: pick the most informative first branch.
    const la = lookahead(grid, W, H, rowClues, colClues, budget);
    if (la && la.forcedCell) {
      const p3 = propagate(grid, W, H, rowClues, colClues);
      if (p3.contradiction) return false;
      if (p3.unknown === 0) return true;
      if (budget.nodes >= budget.maxNodes) return false;
    }
    if (la && la.cell != null && la.cell >= 0) {
      budget.nodes++;
      const cell = la.cell;
      const y = Math.floor(cell / W);
      const x = cell % W;
      const order = la.first === FILLED ? [FILLED, EMPTY] : [EMPTY, FILLED];
      for (const v of order) {
        const copy = grid.slice();
        copy[cell] = v;
        if (search(copy, W, H, rowClues, colClues, budget, [y, H + x])) {
          grid.set(copy);
          return true;
        }
        if (budget.nodes >= budget.maxNodes) return false;
      }
      return false;
    }
  }
  budget.nodes++;
  const cell = pickBranch(grid, W, H, rowClues, colClues);
  if (cell < 0) return false;
  const y = Math.floor(cell / W);
  const x = cell % W;
  for (const v of [FILLED, EMPTY]) {
    const copy = grid.slice();
    copy[cell] = v;
    if (search(copy, W, H, rowClues, colClues, budget, [y, H + x])) {
      grid.set(copy);
      return true;
    }
    if (budget.nodes >= budget.maxNodes) return false;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Puzzle parsing and solving.
export function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

export function gridToText(grid, W, H) {
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += grid[y * W + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// Solve one puzzle. Returns the solution text (always the right size/format;
// a puzzle the search gives up on is answered with its propagated grid,
// unknowns as empty, which scores 0 but stays a valid answer).
export function solvePuzzle(p, budget) {
  const { width: W, height: H, rows, cols } = p;
  const grid = new Int8Array(W * H);
  const ok = search(grid, W, H, rows, cols, budget);
  return { text: gridToText(grid, W, H), solved: ok };
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  // Solve smallest first so the easy instances are banked before the big ones
  // spend the shared node budget.
  const jobs = ids.map((id) => {
    const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    return { id, p, area: p.width * p.height };
  });
  jobs.sort((a, b) => a.area - b.area);
  const budget = { nodes: 0, maxNodes: 15000 };
  const perPuzzle = 8000;
  for (const { id, p } of jobs) {
    const local = { nodes: 0, maxNodes: Math.min(perPuzzle, Math.max(0, budget.maxNodes - budget.nodes)) };
    const { text } = solvePuzzle(p, local);
    budget.nodes += local.nodes;
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), text);
  }
}

const isMain = process.argv[1] != null && new URL(import.meta.url).pathname === process.argv[1];
if (isMain) main();
