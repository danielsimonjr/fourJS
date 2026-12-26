/** OpenType GSUB substitutions on a logical run, before advance measurement. */
import { matchContext, reverseSubstitution } from "./contextual.js";
import type { readGdefClasses } from "./gdef.js";
import {
  coverageIndex,
  ignoredGlyph,
  type LayoutGlyph,
  type LayoutLookup,
} from "./layout.js";
import type { WorkBudget } from "./work-budget.js";

type Classes = ReturnType<typeof readGdefClasses>;
const JOINING_FORMS = new Set([
  "isol",
  "init",
  "medi",
  "fina",
  "med2",
  "fin2",
  "fin3",
]);

/** GSUB offsets in these subtables are required and follow their offset arrays. */
function record(
  table: DataView,
  base: number,
  index: number,
  header = 0,
): number {
  const count = table.getUint16(base + header);
  if (index >= count) throw new Error("Invalid GSUB coverage index");
  const offset = table.getUint16(base + header + 2 + index * 2);
  if (offset < header + 2 + count * 2)
    throw new Error("Invalid GSUB record offset");
  return base + offset;
}

function checkedId(id: number, glyphCount: number): number {
  if (id >= glyphCount)
    throw new Error("GSUB substitution exceeds glyph count");
  return id;
}

/**
 * Try ligatures in font order. Delay consuming any components until a whole
 * record matches. Skipped marks survive in order with the merged cluster.
 * Return the next unread input position, or the original position on a miss.
 */
function ligature(
  table: DataView,
  set: number,
  glyphs: LayoutGlyph[],
  start: number,
  output: LayoutGlyph[],
  flags: number,
  gdef: Classes,
  budget: WorkBudget,
  glyphCount: number,
): number {
  const count = table.getUint16(set);
  candidates: for (let candidate = 0; candidate < count; candidate++) {
    budget.spend(1);
    const at = record(table, set, candidate);
    const id = checkedId(table.getUint16(at), glyphCount);
    const components = table.getUint16(at + 2);
    if (components < 2 || at + 2 + 2 * components > table.byteLength)
      throw new Error("Invalid GSUB ligature components");
    let next = start + 1;
    let cluster = glyphs[start].cluster;
    for (let j = 1; j < components; j++) {
      const expected = table.getUint16(at + 2 + 2 * j);
      for (;;) {
        if (next >= glyphs.length) continue candidates;
        budget.spend(1);
        const glyph = glyphs[next++];
        cluster = Math.min(cluster, glyph.cluster);
        if (ignoredGlyph(glyph, flags, gdef)) continue;
        if (glyph.id !== expected) continue candidates;
        break;
      }
    }
    output.push({ ...glyphs[start], id, cluster });
    let component = 0;
    for (let j = start + 1; j < next; j++) {
      if (ignoredGlyph(glyphs[j], flags, gdef))
        output.push({ ...glyphs[j], cluster, ligatureComponent: component });
      else component++;
    }
    return next;
  }
  return start;
}

/** Return the next unread input position. A miss leaves the cursor unchanged. */
function substitute(
  lookup: LayoutLookup,
  input: LayoutGlyph[],
  i: number,
  output: LayoutGlyph[],
  gdef: Classes,
  budget: WorkBudget,
  glyphCount: number,
  limit: number,
): number {
  const { type, flags, subtables } = lookup;
  const glyph = input[i];
  for (const table of subtables) {
    budget.spend(1);
    const format = table.getUint16(0);
    if (format !== 1 && !(type === 1 && format === 2))
      throw new Error("Invalid GSUB subtable format");
    const coverage = table.getUint16(2);
    if (coverage < 6) throw new Error("Invalid GSUB coverage offset");
    const index = coverageIndex(table, coverage, glyph.id);
    if (index < 0) continue;
    if (type === 1) {
      if (format === 2 && index >= table.getUint16(4))
        throw new Error("Invalid GSUB single substitution index");
      const id =
        format === 1
          ? (glyph.id + table.getInt16(4)) & 0xffff
          : table.getUint16(6 + index * 2);
      output.push({ ...glyph, id: checkedId(id, glyphCount) });
      return i + 1;
    }
    const at = record(table, 0, index, 4);
    if (type === 4) {
      const next = ligature(
        table,
        at,
        input,
        i,
        output,
        flags,
        gdef,
        budget,
        glyphCount,
      );
      if (next !== i) return next;
      continue;
    }
    const size = table.getUint16(at);
    if (!size || at + 2 + size * 2 > table.byteLength)
      throw new Error("Invalid GSUB glyph sequence");
    const n = type === 2 ? size : 1;
    if (output.length + n + input.length - i - 1 > limit)
      throw new Error("GSUB expansion limit exceeded");
    budget.spend(n);
    for (let j = 0; j < n; j++) {
      const id = checkedId(table.getUint16(at + 2 + 2 * j), glyphCount);
      output.push({ ...glyph, id });
    }
    return i + 1;
  }
  return i;
}

interface Pass {
  glyphs: LayoutGlyph[];
  budget: WorkBudget;
  gdef: Classes;
  glyphCount: number;
  limit: number;
}

// Commit a single targeted substitution to the private working run. Charge
// every shifted glyph and avoid spreading arbitrary sequences as arguments.
function replace(
  pass: Pass,
  start: number,
  next: number,
  output: LayoutGlyph[],
): number {
  const { glyphs, budget } = pass;
  const end = start + output.length;
  const delta = end - next;
  if (delta) {
    const length = glyphs.length;
    budget.spend(length - next);
    if (delta > 0) glyphs.length = length + delta;
    glyphs.copyWithin(end, next, length);
    if (delta < 0) glyphs.length = length + delta;
  }
  for (let j = 0; j < output.length; j++) glyphs[start + j] = output[j];
  return end;
}

function applyAt(
  pass: Pass,
  lookup: LayoutLookup,
  start: number,
  depth: number,
): number {
  if (depth > 8) throw new Error("GSUB lookup recursion limit exceeded");
  const { glyphs, gdef, budget, glyphCount, limit } = pass;
  const { flags, type } = lookup;
  if (ignoredGlyph(glyphs[start], flags, gdef)) return start;
  if (type >= 1 && type <= 4) {
    const output: LayoutGlyph[] = [];
    const next = substitute(
      lookup,
      glyphs,
      start,
      output,
      gdef,
      budget,
      glyphCount,
      limit - start,
    );
    return next === start ? start : replace(pass, start, next, output);
  }
  const run = { glyphs, gdef, budget, flags };
  for (const table of lookup.subtables) {
    budget.spend(1);
    if (type === 8) {
      const id = reverseSubstitution(run, table, start);
      if (id === undefined) continue;
      glyphs[start] = { ...glyphs[start], id: checkedId(id, glyphCount) };
      return start + 1;
    }
    const match = matchContext(run, table, start, type === 6);
    if (!match) continue;
    const { positions, count, records } = match;
    let end = positions[positions.length - 1] + 1;
    for (let j = 0; j < count; j++) {
      budget.spend(1);
      const at = records + 4 * j;
      const index = table.getUint16(at);
      if (index >= positions.length)
        throw new Error("Invalid GSUB sequence index");
      if (!lookup.resolve) throw new Error("Missing GSUB lookup resolver");
      const child = lookup.resolve(table.getUint16(at + 2), budget);
      // Reverse chaining lookups can only be used as top-level lookups.
      if (child.type < 1 || child.type > 6)
        throw new Error("Invalid nested GSUB type");
      const length = glyphs.length;
      const childEnd = applyAt(pass, child, positions[index], depth + 1);
      if (length !== glyphs.length) {
        // Sequence indices in later records address the *modified* input,
        // excluding glyphs ignored by the parent lookup.
        end = Math.max(end + glyphs.length - length, childEnd);
        if (j + 1 < count) {
          budget.spend(end - start);
          positions.length = 0;
          for (let p = start; p < end; p++)
            if (!ignoredGlyph(glyphs[p], flags, gdef)) positions.push(p);
        }
      }
    }
    // Empty record lists are blocking rules and still consume the match.
    return end;
  }
  return start;
}

/**
 * Apply GSUB lookups in font order. Simple lookups stream to a separate run.
 * Contextual lookups edit a private copy to expose previous substitutions
 * to backtrack matching. Reverse chaining visits the same copy right to left.
 */
export function applyGsub(
  glyphs: LayoutGlyph[],
  lookups: readonly LayoutLookup[],
  gdef: Classes,
  budget: WorkBudget,
  glyphCount: number,
): void {
  // Charge for expansion as well as visits. Stop repeated multiple substitutions
  // before they can retain more than 65,536 additional glyph objects.
  const limit = glyphs.length + 65536;
  let input = glyphs;
  for (const lookup of lookups) {
    const { type, flags, features } = lookup;
    budget.spend(1 + features.length + input.length);
    if (type < 1 || (type > 6 && type !== 8)) continue;
    const forms =
      features.length && features.every((tag) => JOINING_FORMS.has(tag))
        ? new Set(features)
        : undefined;
    if (type >= 5) {
      input = input.slice();
      const pass = { glyphs: input, gdef, budget, glyphCount, limit };
      if (type === 8) {
        for (let i = input.length - 1; i >= 0; i--) {
          if (!forms || forms.has(input[i].form ?? ""))
            applyAt(pass, lookup, i, 0);
        }
      } else {
        for (let i = 0; i < input.length;) {
          const next =
            forms && !forms.has(input[i].form ?? "")
              ? i
              : applyAt(pass, lookup, i, 0);
          i = Math.max(i + 1, next);
        }
      }
      continue;
    }
    const output: LayoutGlyph[] = [];
    for (let i = 0; i < input.length;) {
      const glyph = input[i];
      const skip =
        ignoredGlyph(glyph, flags, gdef) ||
        (forms && !forms.has(glyph.form ?? ""));
      const next = skip
        ? i
        : substitute(lookup, input, i, output, gdef, budget, glyphCount, limit);
      if (next === i) {
        output.push(glyph);
        i++;
      } else i = next;
    }
    input = output;
  }
  if (input === glyphs) return;
  glyphs.length = input.length;
  for (let i = 0; i < input.length; i++) glyphs[i] = input[i];
}
