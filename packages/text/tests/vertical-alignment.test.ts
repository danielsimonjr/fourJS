import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  buildGlyphAtlas,
  IdentityShapingEngine,
  layoutPlainText,
  layoutText,
  lineBreakOpportunity,
  type TextLayoutOptions,
} from "../src/index.js";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
const atlas = buildGlyphAtlas();
const size = atlas.lineHeight;

it("anchors the full line box and keeps horizontal alignment and measurements", () => {
  const text = "AB\nA";
  const options = { size, align: "right" } as const;
  const baseline = layoutText(text, atlas, options);
  expect(
    layoutText(text, atlas, {
      ...options,
      verticalAlign: "baseline",
      wordSpacing: 0,
    }),
  ).toStrictEqual(baseline);
  for (const [verticalAlign, shift] of [
    ["top", -8],
    ["center", 4],
    ["bottom", 16],
  ] as const) {
    const rich = layoutText(text, atlas, { ...options, verticalAlign });
    expect(rich).toEqual({
      ...baseline,
      quads: baseline.quads.map((q) => ({
        ...q,
        y0: q.y0 + shift,
        y1: q.y1 + shift,
      })),
    });
    expect(layoutPlainText(text, atlas, { ...options, verticalAlign })).toEqual(
      rich,
    );
    expect(Object.isFrozen(rich.quads[0])).toBe(true);
  }
});

it("includes blank lines and the first line's largest size without absorbing baseline shifts", () => {
  expect(
    layoutText("\nA\n", atlas, { size, verticalAlign: "top" }).quads[0].y1,
  ).toBe(-size);
  expect(
    layoutText("\nA\n", atlas, { size, verticalAlign: "bottom" }).quads[0].y0,
  ).toBe(size);
  const rich = layoutText("AB\nC", atlas, {
    size,
    spans: [{ start: 1, end: 2, size: 2 * size, baselineShift: 3 }],
    verticalAlign: "center",
  });
  expect(rich.height).toBe(36);
  expect(rich.quads[1].y1).toBe(21);
  expect(rich.quads[0].y1).toBe(10);
  expect(layoutText("", atlas, { size, verticalAlign: "bottom" })).toEqual({
    quads: [],
    width: 0,
    height: 0,
    lineCount: 0,
  });
});

it("charges space advances before wrapping in bitmap and shaped layout", () => {
  const shaper = new IdentityShapingEngine();
  const fontId = shaper.addFont(new Uint8Array());
  for (const options of [{ size }, { size, shaper, fontId }]) {
    const layout = layoutText("A  B ", atlas, {
      ...options,
      letterSpacing: 1,
      wordSpacing: 2,
    });
    expect(layout.width).toBe(5 * 6 + 4 + 3 * 2);
    expect(layout.quads.map((q) => q.x0)).toEqual([0, 25]);
    const wrapped = layoutText("A B", atlas, {
      ...options,
      wordSpacing: 2,
      wrapWidth: 18,
      verticalAlign: "top",
    });
    expect(wrapped.lineCount).toBe(2);
    expect(wrapped.width).toBe(14);
    expect(wrapped.quads[1].y1).toBe(-12);
    expect(
      layoutText("A B", atlas, { ...options, wordSpacing: -2 }).width,
    ).toBe(16);
  }
  shaper.dispose();
});
it("preserves no-break classes and distinguishes separators from letters", () => {
  for (const sep of ["\u00a0", "\u202f"])
    expect(lineBreakOpportunity(sep.codePointAt(0)!)).toBe("never");
  const text = "A\u00a0\u202f\u2009\tB";
  expect(
    layoutText(text, atlas, { size, wordSpacing: 1 }).width -
      layoutText(text, atlas, { size }).width,
  ).toBe(4);
});
it("applies word spacing after mixed-script shaping", async () => {
  const wasm = readFileSync(
    new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
  );
  const shaper = await HarfBuzzShapingEngine.create({ wasm });
  try {
    const fontIds = ["NotoSansArabic", "NotoSans"].map((name) =>
      shaper.addFont(
        readFileSync(
          new URL(
            `../../../tests/fixtures/fonts/${name}-Regular.ttf`,
            import.meta.url,
          ),
        ),
      ),
    );
    const options = { size: 1000, shaper, fontId: fontIds[0], fontIds };
    const text = "با Hi";
    const plain = layoutText(text, atlas, options);
    const spaced = layoutText(text, atlas, { ...options, wordSpacing: 11 });
    expect(spaced.width).toBe(plain.width + 11);
    expect(spaced.quads.map((q) => q.cluster)).toEqual(
      plain.quads.map((q) => q.cluster),
    );
    expect(spaced.quads.at(-1)!.x0).toBe(plain.quads.at(-1)!.x0 + 11);
  } finally {
    shaper.dispose();
  }
});
it("refuses malformed inputs instead of silently discarding options", () => {
  for (const wordSpacing of [NaN, Infinity, -Infinity])
    expect(() => layoutText("a", atlas, { size, wordSpacing })).toThrow(
      /wordSpacing/,
    );
  const options: TextLayoutOptions = { size };
  Reflect.set(options, "verticalAlign", "invalid");
  expect(() => layoutText("a", atlas, options)).toThrow(/verticalAlign/);
  const plain = { size };
  Reflect.set(plain, "spans", [{ start: 0, end: 1 }]);
  expect(() => layoutPlainText("a", atlas, plain)).toThrow(/spans/);
});
