import { countAt } from "./layout-coverage.js";
export {
  cachedClassValue,
  cachedCoverageIndex,
  classValue,
  coverageIndex,
} from "./layout-coverage.js";
import { slice } from "./cursor.js";
import type { readGdefClasses } from "./gdef.js";
import type { WorkBudget } from "./work-budget.js";

/** Mutable glyph in logical order. Clusters refer to UTF-16 input offsets. */
export interface LayoutGlyph {
  id: number;
  cluster: number;
  advance: number;
  x: number;
  y: number;
  form?: string;
  /** Zero-based ligature component for marks retained during GSUB. */
  ligatureComponent?: number;
}

/** Lazily-populated direct-mapped caches for one subtable of a LayoutLookup. */
export interface SubtableCache {
  readonly format: number;
  readonly coverage: number;
  readonly covCache: Int32Array;
  // Optional GPOS Pair Format 2 metadata + ClassDef caches:
  pairA?: number;
  pairB?: number;
  pairFirstSize?: number;
  pairWidth?: number;
  pairClassDef1?: number;
  pairClassDef2?: number;
  pairRows?: number;
  pairCols?: number;
  c1Cache?: Int32Array;
  c2Cache?: Int32Array;
  fmt3CovCaches?: Map<number, Int32Array>;
}

/** One selected GSUB or GPOS lookup. Extension wrappers are removed. */
export interface LayoutLookup {
  type: number;
  /** The low 16 bits hold LookupFlag. When UseMarkFilteringSet is set,
   * flags >>> 16 is the GDEF mark glyph set index, including index zero. */
  flags: number;
  features: string[];
  subtables: DataView[];
  /** Resolve a contextual action by LookupList index, charging the current
   * shaping run for its subtable views. The caller bounds nesting depth. */
  resolve?: (index: number, budget: WorkBudget) => LayoutLookup;
  /** Internal lazily-populated per-subtable lookup caches. */
  _caches?: (SubtableCache | undefined)[];
}

type Gdef = ReturnType<typeof readGdefClasses>;

/** Apply the GDEF skip rules. IgnoreMarks takes precedence over a mark
 * filtering set, which in turn takes precedence over MarkAttachmentType. */
export function ignoredGlyph(
  glyph: LayoutGlyph,
  flags: number,
  gdef: Gdef,
): boolean {
  if ((flags & 0xff1e) === 0 || !gdef) return false;
  const kind = gdef.glyphs
    ? (gdef.glyphs[glyph.id] ?? 0)
    : gdef.glyphClass(glyph.id);
  if (kind === 1) return (flags & 2) !== 0;
  if (kind === 2) return (flags & 4) !== 0;
  if (kind !== 3) return false;
  if (flags & 8) return true;
  if (flags & 16) return !gdef.inMarkSet(flags >>> 16, glyph.id);
  const attachment = (flags >>> 8) & 255;
  if (attachment === 0) return false;
  const markClass = gdef.attachments
    ? (gdef.attachments[glyph.id] ?? 0)
    : gdef.markAttachmentClass(glyph.id);
  return attachment !== markClass;
}

function tagAt(table: DataView, at: number): string {
  return String.fromCharCode(
    table.getUint8(at),
    table.getUint8(at + 1),
    table.getUint8(at + 2),
    table.getUint8(at + 3),
  );
}

/** A required 16-bit offset relative to the start of a parent structure. */
function child(table: DataView, parent: number, field: number): number {
  const delta = table.getUint16(field);
  if (!delta) throw new Error("Missing OpenType layout offset");
  return parent + delta;
}

function languageSystem(
  table: DataView,
  script: string,
  language: string | undefined,
  budget: WorkBudget,
): number {
  const list = child(table, 0, 4);
  const count = countAt(table, list, 6);
  budget.spend(count);
  let selected = 0;
  for (let i = 0; i < count; i++) {
    const at = list + 2 + 6 * i;
    const tag = tagAt(table, at);
    if (tag === script || tag === "DFLT") {
      selected = child(table, list, at + 4);
      if (tag === script) break;
    }
  }
  if (!selected) return 0;
  if (language) {
    const languages = countAt(table, selected + 2, 6);
    budget.spend(languages);
    for (let i = 0; i < languages; i++) {
      const at = selected + 4 + 6 * i;
      if (tagAt(table, at) === language) return child(table, selected, at + 4);
    }
  }
  const fallback = table.getUint16(selected);
  return fallback ? selected + fallback : 0;
}

type Resolver = NonNullable<LayoutLookup["resolve"]>;

// Keep the immutable lookup directory separate from the per-run work budget.
// Contextual records may address lookups omitted from the selected features.
// Read only the referenced level so cyclic references never recurse here.
function lookupResolver(
  table: DataView,
  list: number,
  count: number,
  extensionType: number,
): Resolver {
  return function resolve(index, budget) {
    if (!Number.isInteger(index) || index < 0 || index >= count)
      throw new Error("Invalid OpenType lookup index");
    const base = child(table, list, list + 2 + 2 * index);
    return readLookup(table, base, [], budget, extensionType, resolve);
  };
}

function readLookup(
  table: DataView,
  base: number,
  features: string[],
  budget: WorkBudget,
  extensionType: number,
  resolve: Resolver,
): LayoutLookup {
  const rawType = table.getUint16(base);
  let flags = table.getUint16(base + 2);
  const count = countAt(table, base + 4, 2);
  if (!count) throw new Error("Empty OpenType lookup");
  // Repeated offsets must also pay for each allocated subtable view.
  budget.spend(128 * count);
  if (flags & 16) flags += table.getUint16(base + 6 + 2 * count) * 65536;
  const subtables: DataView[] = [];
  let type = rawType;
  for (let i = 0; i < count; i++) {
    let at = child(table, base, base + 6 + i * 2);
    if (rawType === extensionType) {
      const inner = table.getUint16(at + 2),
        delta = table.getUint32(at + 4);
      if (
        table.getUint16(at) !== 1 ||
        inner === extensionType ||
        delta < 8 ||
        (i > 0 && inner !== type)
      )
        throw new Error("Invalid OpenType extension lookup");
      type = inner;
      at += delta;
    }
    if (at + 2 > table.byteLength)
      throw new RangeError("Truncated OpenType lookup subtable");
    subtables.push(slice(table, at, table.byteLength));
  }
  const lookup: LayoutLookup = { type, flags, features, subtables };
  // Context and ChainContext precede Extension in both GSUB (5/6)
  // and GPOS (7/8). Test the unwrapped type.
  if (type === extensionType - 2 || type === extensionType - 1)
    lookup.resolve = resolve;
  return lookup;
}

/** Select the requested OpenType script, falling back to DFLT. Language is
 * an optional four-byte OpenType LangSys tag. Unknown languages use the
 * script default. Required features are unconditional. Shared lookups run
 * once in LookupList order, even when selected by several features.
 * FeatureVariations for non-default variable font instances are not applied. */
export function readLayout(
  table: DataView,
  script: string,
  features: ReadonlySet<string>,
  budget: WorkBudget,
  extensionType: number,
  language?: string,
): LayoutLookup[] {
  const version = table.getUint32(0);
  if (version !== 0x10000 && version !== 0x10001)
    throw new Error("Unknown OpenType layout version");
  if (version === 0x10001) table.getUint32(10);
  const system = languageSystem(table, script, language, budget);
  if (!system) return [];
  const featureList = child(table, 0, 6),
    lookupList = child(table, 0, 8);
  const featureCount = countAt(table, featureList, 6),
    lookupCount = countAt(table, lookupList, 2);
  const count = countAt(table, system + 4, 2);
  budget.spend(count + lookupCount);
  const selected = new Map<number, Set<string>>();
  for (let i = -1; i < count; i++) {
    const index = table.getUint16(system + (i === -1 ? 2 : 6 + 2 * i));
    if (i === -1 && index === 0xffff) continue;
    if (index >= featureCount)
      throw new Error("Invalid OpenType feature index");
    const at = featureList + 2 + index * 6;
    const tag = tagAt(table, at);
    if (i >= 0 && !features.has(tag)) continue;
    const feature = child(table, featureList, at + 4);
    const lookups = countAt(table, feature + 2, 2);
    budget.spend(32 * lookups);
    for (let j = 0; j < lookups; j++) {
      const id = table.getUint16(feature + 4 + 2 * j);
      if (id >= lookupCount) throw new Error("Invalid OpenType lookup index");
      let tags = selected.get(id);
      if (!tags) {
        tags = new Set();
        selected.set(id, tags);
      }
      tags.add(tag);
    }
  }
  const result: LayoutLookup[] = [];
  const resolve = lookupResolver(table, lookupList, lookupCount, extensionType);
  for (let i = 0; i < lookupCount; i++) {
    const tags = selected.get(i);
    if (tags)
      result.push(
        readLookup(
          table,
          child(table, lookupList, lookupList + 2 + 2 * i),
          [...tags],
          budget,
          extensionType,
          resolve,
        ),
      );
  }
  return result;
}
