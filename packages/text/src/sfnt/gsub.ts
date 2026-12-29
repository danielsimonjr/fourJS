/** OpenType GSUB substitutions on a logical run, before advance measurement. */
import { matchContext, reverseSubstitution } from "./contextual.js";
import type { readGdefClasses } from "./gdef.js";
import {
  cachedCoverageIndex,
  coverageIndex,
  ignoredGlyph,
  type LayoutGlyph,
  type LayoutLookup,
  type SubtableCache,
} from "./layout.js";
import type { WorkBudget } from "./work-budget.js";

type Classes = ReturnType<typeof readGdefClasses>;
const EMPTY_CACHE = new Int32Array(0);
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
  let caches = lookup._caches;
  for (let s = 0; s < subtables.length; s += 1) {
    const table = subtables[s];
    budget.spend(1);
    let cache: SubtableCache | undefined = caches?.[s];
    let format: number;
    let coverage: number;
    if (cache) {
      format = cache.format;
      coverage = cache.coverage;
    } else {
      format = table.getUint16(0);
      if (format !== 1 && !(type === 1 && format === 2))
        throw new Error("Invalid GSUB subtable format");
      coverage = table.getUint16(2);
      if (coverage < 6) throw new Error("Invalid GSUB coverage offset");
      cache = {
        format,
        coverage,
        covCache: new Int32Array(128).fill(-1),
      };
      if (!caches) {
        caches = new Array(subtables.length);
        lookup._caches = caches;
      }
      caches[s] = cache;
    }
    const index = cachedCoverageIndex(
      table,
      coverage,
      glyph.id,
      cache.covCache,
    );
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
  privateCopy: boolean;
  budget: WorkBudget;
  gdef: Classes;
  glyphCount: number;
  limit: number;
}

function ensurePrivateCopy(pass: Pass): void {
  if (!pass.privateCopy) {
    pass.glyphs = pass.glyphs.slice();
    pass.privateCopy = true;
  }
}

// Commit a single targeted substitution to the private working run. Charge
// every shifted glyph and avoid spreading arbitrary sequences as arguments.
function replace(
  pass: Pass,
  start: number,
  next: number,
  output: LayoutGlyph[],
): number {
  ensurePrivateCopy(pass);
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
  const subtables = lookup.subtables;
  let caches = lookup._caches;
  for (let s = 0; s < subtables.length; s += 1) {
    const table = subtables[s];
    budget.spend(1);
    if (type === 8) {
      const id = reverseSubstitution(run, table, start);
      if (id === undefined) continue;
      ensurePrivateCopy(pass);
      pass.glyphs[start] = {
        ...pass.glyphs[start],
        id: checkedId(id, glyphCount),
      };
      return start + 1;
    }
    let cache: SubtableCache | undefined = caches?.[s];
    if (!cache) {
      const format = table.getUint16(0);
      if (format === 1 || format === 2) {
        const covOff = table.getUint16(2);
        if (!covOff) throw new Error("Missing OpenType sequence offset");
        cache = {
          format,
          coverage: covOff,
          covCache: new Int32Array(128).fill(-1),
        };
        if (!caches) {
          caches = new Array(subtables.length);
          lookup._caches = caches;
        }
        caches[s] = cache;
      } else if (format === 3) {
        cache = {
          format,
          coverage: 0,
          covCache: EMPTY_CACHE,
          fmt3CovCaches: new Map(),
        };
        if (!caches) {
          caches = new Array(subtables.length);
          lookup._caches = caches;
        }
        caches[s] = cache;
      }
    }
    const match = matchContext(run, table, start, type === 6, cache);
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
      const length = pass.glyphs.length;
      const childEnd = applyAt(pass, child, positions[index], depth + 1);
      if (length !== pass.glyphs.length) {
        // Sequence indices in later records address the *modified* input,
        // excluding glyphs ignored by the parent lookup.
        end = Math.max(end + pass.glyphs.length - length, childEnd);
        if (j + 1 < count) {
          budget.spend(end - start);
          positions.length = 0;
          for (let p = start; p < end; p++)
            if (!ignoredGlyph(pass.glyphs[p], flags, gdef)) positions.push(p);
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
  const subScratch: LayoutGlyph[] = [];
  for (let l = 0; l < lookups.length; l += 1) {
    const lookup = lookups[l];
    const { type, flags, features } = lookup;
    budget.spend(1 + features.length + input.length);
    if (type < 1 || (type > 6 && type !== 8)) continue;
    const featureLen = features.length;
    let singleForm: string | undefined;
    let forms: ReadonlySet<string> | undefined;
    if (featureLen === 1) {
      if (JOINING_FORMS.has(features[0])) singleForm = features[0];
    } else if (featureLen > 1) {
      let allJoining = true;
      for (let f = 0; f < featureLen; f += 1) {
        if (!JOINING_FORMS.has(features[f])) {
          allJoining = false;
          break;
        }
      }
      if (allJoining) forms = new Set(features);
    }
    if (type >= 5) {
      const pass: Pass = {
        glyphs: input,
        privateCopy: input !== glyphs,
        gdef,
        budget,
        glyphCount,
        limit,
      };
      if (type === 8) {
        for (let i = pass.glyphs.length - 1; i >= 0; i--) {
          const form = pass.glyphs[i].form ?? "";
          if (
            (singleForm === undefined || form === singleForm) &&
            (forms === undefined || forms.has(form))
          )
            applyAt(pass, lookup, i, 0);
        }
      } else {
        for (let i = 0; i < pass.glyphs.length;) {
          const form = pass.glyphs[i].form ?? "";
          const blocked =
            (singleForm !== undefined && form !== singleForm) ||
            (forms !== undefined && !forms.has(form));
          const next = blocked ? i : applyAt(pass, lookup, i, 0);
          i = Math.max(i + 1, next);
        }
      }
      input = pass.glyphs;
      continue;
    }
    let output: LayoutGlyph[] | undefined;
    // Fast path for warm single-subtable simple lookups: check cached coverage
    // inline without calling `substitute()` on misses.
    const fastCache =
      lookup.subtables.length === 1 ? lookup._caches?.[0] : undefined;
    if (fastCache !== undefined) {
      const table = lookup.subtables[0];
      const covOff = fastCache.coverage;
      const covCache = fastCache.covCache;
      const hasSkipFlags = (flags & 0xff1e) !== 0 && gdef !== undefined;
      for (let i = 0; i < input.length;) {
        const glyph = input[i];
        const skip =
          (hasSkipFlags && ignoredGlyph(glyph, flags, gdef)) ||
          (singleForm !== undefined && (glyph.form ?? "") !== singleForm) ||
          (forms !== undefined && !forms.has(glyph.form ?? ""));
        if (skip) {
          if (output) output.push(glyph);
          i++;
          continue;
        }
        const id = glyph.id;
        const slot = (id & 63) << 1;
        let idx: number;
        if (covCache[slot] === id) {
          idx = covCache[slot + 1];
        } else {
          idx = coverageIndex(table, covOff, id);
          covCache[slot] = id;
          covCache[slot + 1] = idx;
        }
        if (idx < 0) {
          budget.spend(1);
          if (output) output.push(glyph);
          i++;
          continue;
        }
        if (output) {
          const next = substitute(
            lookup,
            input,
            i,
            output,
            gdef,
            budget,
            glyphCount,
            limit,
          );
          if (next === i) {
            output.push(glyph);
            i++;
          } else i = next;
        } else {
          subScratch.length = 0;
          const next = substitute(
            lookup,
            input,
            i,
            subScratch,
            gdef,
            budget,
            glyphCount,
            limit - i,
          );
          if (next === i) {
            i++;
          } else {
            output = input.slice(0, i);
            for (let k = 0; k < subScratch.length; k += 1)
              output.push(subScratch[k]);
            i = next;
          }
        }
      }
      if (output) input = output;
      continue;
    }
    for (let i = 0; i < input.length;) {
      const glyph = input[i];
      const skip =
        ignoredGlyph(glyph, flags, gdef) ||
        (singleForm !== undefined && (glyph.form ?? "") !== singleForm) ||
        (forms !== undefined && !forms.has(glyph.form ?? ""));
      if (skip) {
        if (output) output.push(glyph);
        i++;
        continue;
      }
      if (output) {
        const next = substitute(
          lookup,
          input,
          i,
          output,
          gdef,
          budget,
          glyphCount,
          limit,
        );
        if (next === i) {
          output.push(glyph);
          i++;
        } else i = next;
      } else {
        subScratch.length = 0;
        const next = substitute(
          lookup,
          input,
          i,
          subScratch,
          gdef,
          budget,
          glyphCount,
          limit - i,
        );
        if (next === i) {
          i++;
        } else {
          output = input.slice(0, i);
          for (let k = 0; k < subScratch.length; k += 1)
            output.push(subScratch[k]);
          i = next;
        }
      }
    }
    if (output) input = output;
  }
  if (input === glyphs) return;
  glyphs.length = input.length;
  for (let i = 0; i < input.length; i++) glyphs[i] = input[i];
}
