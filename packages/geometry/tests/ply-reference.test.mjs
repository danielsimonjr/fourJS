import { expect, it } from "vitest";
import { BufferGeometry, exportPly } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

for (const colorType of ["ushort", "double"]) {
  it.each(["ascii", "binary_little_endian", "binary_big_endian"])(
    `matches r187 RGB-only ${colorType} point records in %s`,
    (format) => {
      const positions = Float32Array.of(0, 1, 2, -3, 4, 5);
      // r187 reads unnormalized integer channels as linear values. Use
      // endpoints there and fractional values on the linear sRGB segment for doubles.
      const v = colorType === "ushort" ? 1 : 1 / 512;
      const expected = reference(`${colorType} points in ${format}`);
      const geometry = new BufferGeometry({
        mode: "points",
        positions,
        colors: Float32Array.of(0, v, 0, 0.5, v, 0, v, 0.25),
      });
      const actual = exportPly([{ geometry }], format, {
        colorType,
        excludeAttributes: ["alpha"],
      });
      if (format === "ascii")
        expect(actual.trimEnd()).toEqual(expected.trimEnd());
      else expect(new Uint8Array(actual)).toEqual(expected);
    },
  );
}

it("rounds 16-bit sRGB channels and preserves linear alpha", () => {
  const geometry = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(0, 0, 0),
    colors: Float32Array.of(0.5, 0.25, 1, 0.5),
  });
  expect(exportPly([{ geometry }], "ascii", { colorType: "ushort" })).toMatch(
    /0 0 0 48192 35199 65535 32768\n$/,
  );
});
