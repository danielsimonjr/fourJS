import { expect, it } from "vitest";
import {
  GGX_DFG_LUT_HALVES,
  GGX_DFG_LUT_SIZE,
  GGX_ENERGY_WORDS,
  ggxDfgLutBytes,
} from "../src/ggx-energy.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

/** The rg16float words of the r187 DFG lookup table. */
const r187Texels = recorded(import.meta.url)("DFG texels");

/** Decodes one binary16 word, so the table can be compared as numbers. */
function decodeHalf(word) {
  const sign = word & 0x8000 ? -1 : 1;
  const exponent = (word >> 10) & 0x1f;
  const mantissa = word & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 0x1f) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

it("preserves all 256 r187 single-scattering energy samples to within one half UNORM8 step", () => {
  const words = GGX_ENERGY_WORDS.split(",").map((word) =>
    Number.parseInt(word.trim(), 16),
  );
  expect(words).toHaveLength(64);
  for (let i = 0; i < 256; i++) {
    const actual = ((words[i >> 2] ?? 0) >>> (8 * (i % 4))) & 255;
    const expected =
      decodeHalf(r187Texels[2 * i] ?? 0) +
      decodeHalf(r187Texels[2 * i + 1] ?? 0);
    expect(Math.abs(actual / 255 - expected)).toBeLessThanOrEqual(0.5 / 255);
  }
});

it("carries r187's DFG texels unchanged", () => {
  expect(GGX_DFG_LUT_HALVES).toHaveLength(
    GGX_DFG_LUT_SIZE * GGX_DFG_LUT_SIZE * 2,
  );
  expect(r187Texels).toHaveLength(GGX_DFG_LUT_HALVES.length);
  for (let i = 0; i < r187Texels.length; i++)
    expect(GGX_DFG_LUT_HALVES[i], `word ${String(i)}`).toBe(r187Texels[i]);
  // The corner texels must span the table's range, or a fixture built on this
  // data would sample a constant. (0, 0) is the darkest pair; (15, 15) is the
  // brightest scale with an almost-zero bias.
  expect(decodeHalf(GGX_DFG_LUT_HALVES[0] ?? 0)).toBeCloseTo(0.1471, 4);
  expect(decodeHalf(GGX_DFG_LUT_HALVES[1] ?? 0)).toBeCloseTo(0.8521, 4);
  expect(decodeHalf(GGX_DFG_LUT_HALVES[510] ?? 0)).toBeCloseTo(0.3452, 4);
  expect(decodeHalf(GGX_DFG_LUT_HALVES[511] ?? 0)).toBeCloseTo(7.05e-5, 7);
});

it("lays the DFG table out as rgba16float bytes with red scale and green bias", () => {
  const bytes = ggxDfgLutBytes();
  expect(bytes).toHaveLength(16 * 16 * 8);
  const view = new DataView(bytes.buffer);
  for (const [column, row] of [
    [0, 0],
    [5, 3],
    [15, 15],
  ]) {
    const texel = (row ?? 0) * 16 + (column ?? 0);
    expect(view.getUint16(texel * 8, true)).toBe(GGX_DFG_LUT_HALVES[2 * texel]);
    expect(view.getUint16(texel * 8 + 2, true)).toBe(
      GGX_DFG_LUT_HALVES[2 * texel + 1],
    );
    // Blue and alpha are zero padding, so a texel read back as RG stays RG.
    expect(view.getUint16(texel * 8 + 4, true)).toBe(0);
    expect(view.getUint16(texel * 8 + 6, true)).toBe(0);
  }
});
