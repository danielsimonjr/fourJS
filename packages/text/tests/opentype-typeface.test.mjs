import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  parseOpenTypeTypeface,
  parseOpenTypeTypefaceData,
} from "../src/opentype.js";
import { TypefaceFont, textGeometry } from "../src/index.js";

import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
const fontBytes = (name) =>
  readFileSync(
    new URL("../../../tests/fixtures/fonts/" + name, import.meta.url),
  );

it.each([
  ["noto-geometry.ttf", "B O\n?é", false],
  ["noto-geometry.ttf", "B O", true],
  ["cubic-test.otf", "C", false],
  ["cubic-test.otf", "C", true],
])(
  "matches the recorded r187 TTFLoader conversion of %s for %s with reversed winding %s",
  (file, text, reversed) => {
    const bytes = fontBytes(file);
    // The typeface data TTFLoader makes from this font.
    const typeface = reference(`typeface of ${file}, reversed ${reversed}`);
    const native = parseOpenTypeTypeface(bytes, { reversed });
    const paths = native.paths(text, { size: 8 });
    expect(paths.length).toBeGreaterThan(0);
    const oracle = new TypefaceFont(typeface).paths(text, { size: 8 });
    expect(paths.map((p) => p.commands)).toEqual(oracle.map((p) => p.commands));
    const options = { size: 8, depth: 2, curveSegments: 4 };
    const a = textGeometry(text, { ...options, font: native });
    try {
      const points = (positions) => {
        const result = new Set();
        for (let i = 0; i < positions.length; i += 3)
          result.add(
            [positions[i], positions[i + 1], positions[i + 2]]
              .map((v) => Math.round(v * 1000))
              .join(","),
          );
        return [...result].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      };
      expect(points(a.positions)).toEqual(
        reference(
          `TextGeometry points of ${JSON.stringify(text)} in ${file}, reversed ${reversed}`,
        ),
      );
    } finally {
      a.dispose();
    }
  },
);

it("respects byte views, the configured byte limit and invalid font data", () => {
  const bytes = fontBytes("cubic-test.otf"),
    padded = Buffer.concat([Buffer.alloc(9), bytes, Buffer.alloc(7)]);
  expect(
    parseOpenTypeTypeface(padded.subarray(9, 9 + bytes.length)),
  ).toBeInstanceOf(TypefaceFont);
  expect(() =>
    parseOpenTypeTypeface(new Uint8Array(bytes).buffer, {
      maximumFontBytes: 1,
    }),
  ).toThrow(/limit/);
  expect(() => parseOpenTypeTypeface(new Uint8Array([0, 1, 2]))).toThrow();
  const data = parseOpenTypeTypefaceData(bytes);
  expect(data.resolution).toBe(1000);
  expect(Object.keys(data.glyphs).length).toBeGreaterThan(0);
});
