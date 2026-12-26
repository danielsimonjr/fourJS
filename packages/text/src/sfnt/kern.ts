import type { LayoutGlyph } from "./layout.js";
import type { WorkBudget } from "./work-budget.js";

/** Apply horizontal Microsoft kern v0 format 0 pairs when GPOS lacks kern. */
export function applyKern(
  glyphs: LayoutGlyph[],
  table: DataView,
  budget: WorkBudget,
): void {
  if (table.getUint16(0) !== 0) return;
  const count = table.getUint16(2);
  const pairs = new Map<number, number>();
  let start = 4;
  for (let i = 0; i < count; i++) {
    budget.spend(1);
    const length = table.getUint16(start + 2);
    const flags = table.getUint16(start + 4);
    if (length < 6 || start + length > table.byteLength)
      throw new Error("Invalid kern subtable length");
    // Skip vertical, minimum, cross-stream and unknown formats.
    if ((flags & ~8) === 1) {
      const n = table.getUint16(start + 6);
      if (14 + 6 * n > length) throw new Error("Truncated kern pairs");
      budget.spend(n);
      for (let j = 0; j < n; j++) {
        const at = start + 14 + 6 * j;
        const key = table.getUint32(at);
        const value = table.getInt16(at + 4);
        pairs.set(key, flags & 8 ? value : value + (pairs.get(key) ?? 0));
      }
    }
    start += length;
  }
  budget.spend(glyphs.length);
  for (let i = 1; i < glyphs.length; i++) {
    const left = glyphs[i - 1],
      right = glyphs[i];
    const adjustment = pairs.get(left.id * 65536 + right.id);
    if (adjustment) {
      // Match the legacy shaper's split, including odd negative values.
      const half = Math.floor(adjustment / 2);
      left.advance += half;
      right.advance += adjustment - half;
      right.x += adjustment - half;
    }
  }
}
