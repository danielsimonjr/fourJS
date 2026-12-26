/** OpenType sequence context tables shared by contextual and chaining lookups. */
import type { readGdefClasses } from "./gdef.js";
import { countAt } from "./layout-coverage.js";
import {
  classValue,
  coverageIndex,
  ignoredGlyph,
  type LayoutGlyph,
} from "./layout.js";
import type { WorkBudget } from "./work-budget.js";

interface Run {
  glyphs: LayoutGlyph[];
  flags: number;
  gdef: ReturnType<typeof readGdefClasses>;
  budget: WorkBudget;
}

function offset(table: DataView, at: number): number {
  const value = table.getUint16(at);
  if (!value) throw new Error("Missing OpenType sequence offset");
  return value;
}

// For glyph rules compare ids directly. For class rules use the appropriate
// ClassDef offset. Coverage rules carry one Coverage offset per position.
const GLYPH = -1,
  COVERAGE = 0;
function sequence(
  run: Run,
  table: DataView,
  at: number,
  count: number,
  mode: number,
  cursor: number,
  step: number,
  positions?: number[],
): boolean {
  for (let i = 0; i < count; i++) {
    const expected = table.getUint16(at + 2 * i);
    do {
      cursor += step;
      if (cursor < 0 || cursor >= run.glyphs.length) return false;
      run.budget.spend(1);
    } while (ignoredGlyph(run.glyphs[cursor], run.flags, run.gdef));
    const id = run.glyphs[cursor].id;
    if (
      mode === COVERAGE
        ? coverageIndex(table, offset(table, at + 2 * i), id) < 0
        : (mode === GLYPH ? id : classValue(table, mode, id)) !== expected
    )
      return false;
    positions?.push(cursor);
  }
  return true;
}

interface Match {
  positions: number[];
  count: number;
  records: number;
}

function rule(
  run: Run,
  table: DataView,
  start: number,
  at: number,
  chain: boolean,
  input: number,
  back: number,
  ahead: number,
): Match | undefined {
  if (chain) {
    const n = countAt(table, at, 2);
    if (!sequence(run, table, at + 2, n, back, start, -1)) return;
    at += 2 + 2 * n;
  }
  const length = table.getUint16(at);
  if (!length) throw new Error("Empty OpenType context input");
  at += 2;
  let count = 0;
  if (!chain) {
    count = table.getUint16(at);
    at += 2;
  }
  // Glyph and class rules select their first input through the rule set.
  const implicit = input !== COVERAGE;
  const positions = implicit ? [start] : [];
  const n = implicit ? length - 1 : length;
  if (
    !sequence(
      run,
      table,
      at,
      n,
      input,
      implicit ? start : start - 1,
      1,
      positions,
    )
  )
    return;
  at += 2 * n;
  if (chain) {
    const aheadCount = countAt(table, at, 2);
    if (
      !sequence(run, table, at + 2, aheadCount, ahead, positions[length - 1], 1)
    )
      return;
    at += 2 + 2 * aheadCount;
    count = table.getUint16(at);
    at += 2;
  }
  if (at + 4 * count > table.byteLength)
    throw new RangeError("Truncated OpenType context records");
  return { positions, count, records: at };
}

/** Match the first applicable sequence or chained sequence rule (formats 1–3).
 * Backtrack arrays are stored nearest first. Only input positions are targets. */
export function matchContext(
  run: Run,
  table: DataView,
  start: number,
  chain: boolean,
): Match | undefined {
  const format = table.getUint16(0);
  if (format === 3)
    return rule(run, table, start, 2, chain, COVERAGE, COVERAGE, COVERAGE);
  if (format !== 1 && format !== 2)
    throw new Error("Invalid OpenType sequence format");
  const id = run.glyphs[start].id;
  let index = coverageIndex(table, offset(table, 2), id);
  if (index < 0) return;
  let at = 4,
    input = GLYPH,
    back = GLYPH,
    ahead = GLYPH;
  if (format === 2) {
    if (chain) {
      back = offset(table, at);
      at += 2;
    }
    input = offset(table, at);
    at += 2;
    index = classValue(table, input, id);
    if (chain) {
      ahead = offset(table, at);
      at += 2;
    }
  }
  if (index >= countAt(table, at, 2))
    throw new Error("Invalid OpenType rule set index");
  const set = table.getUint16(at + 2 + 2 * index);
  if (!set) return;
  const count = countAt(table, set, 2);
  for (let i = 0; i < count; i++) {
    run.budget.spend(1);
    const match = rule(
      run,
      table,
      start,
      set + offset(table, set + 2 + 2 * i),
      chain,
      input,
      back,
      ahead,
    );
    if (match) return match;
  }
  return;
}

/** Reverse chaining single substitution has one input and two coverage arrays. */
export function reverseSubstitution(
  run: Run,
  table: DataView,
  start: number,
): number | undefined {
  if (table.getUint16(0) !== 1) throw new Error("Invalid reverse GSUB format");
  const index = coverageIndex(table, offset(table, 2), run.glyphs[start].id);
  if (index < 0) return;
  let at = 4;
  for (const step of [-1, 1]) {
    const count = countAt(table, at, 2);
    if (!sequence(run, table, at + 2, count, COVERAGE, start, step)) return;
    at += 2 + 2 * count;
  }
  if (index >= countAt(table, at, 2))
    throw new Error("Invalid reverse GSUB index");
  return table.getUint16(at + 2 + 2 * index);
}
