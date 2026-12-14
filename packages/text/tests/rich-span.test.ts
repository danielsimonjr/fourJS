import { readFileSync } from "node:fs";
import { afterAll, expect, it } from "vitest";
import {
  buildGlyphAtlas,
  IdentityShapingEngine,
  layoutText,
  type TextLayoutOptions,
  type TextSpan,
} from "../src/index.js";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import { shapeParagraphWithBidi } from "../src/bidi.js";
const atlas = buildGlyphAtlas();
const identity = new IdentityShapingEngine();
const id = identity.addFont(new Uint8Array());
const shaper = await HarfBuzzShapingEngine.create({
  wasm: readFileSync(
    new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
  ),
});
const [latin, arabic] = ["NotoSans", "NotoSansArabic"].map((name) =>
  shaper.addFont(
    readFileSync(
      new URL(
        `../../../tests/fixtures/fonts/${name}-Regular.ttf`,
        import.meta.url,
      ),
    ),
  ),
);
afterAll(() => {
  identity.dispose();
  shaper.dispose();
});
const bitmap = { size: 1 };
const simple = { size: 1, shaper: identity, fontId: id };
const english = { size: 1, shaper, fontId: latin, direction: "ltr" } as const;
const mixed = { size: 1, shaper, fontId: arabic, fontIds: [arabic, latin] };
const sample = "با Hello";
const color = [1, 0, 0, 1] as const;
const second = { start: 1, end: 2, size: 2 };
function layout(
  text: string,
  options: TextLayoutOptions,
  ...spans: TextSpan[]
) {
  return layoutText(text, atlas, { ...options, spans });
}
it("preserves empty and absent spans across all pen walks", () => {
  for (const [text, options] of [
    ["Hi\n!", { size: 0.5, letterSpacing: 0.2 }],
    ["Hello world", { size: 1, wrapWidth: 3 }],
    ["AB", simple],
    ["Hi", english],
    [sample, mixed],
    ["", bitmap],
  ] as const) {
    const plain = layoutText(text, atlas, options);
    expect(
      layoutText(text, atlas, { ...options, spans: undefined }),
    ).toStrictEqual(plain);
    expect(layout(text, options)).toStrictEqual(plain);
    expect(plain.quads.every((q) => !Object.hasOwn(q, "color"))).toBe(true);
  }
});
it("keeps prefix corners and scales only the suffix", () => {
  for (const options of [bitmap, simple, english]) {
    const plain = layout("Hi", options);
    const rich = layout("Hi", options, second);
    expect(rich.quads[0]).toStrictEqual(plain.quads[0]);
    expect(rich.quads[1].x0).toBe(plain.quads[1].x0);
    expect(rich.width).toBe(
      layout("H", options).width + 2 * layout("i", options).width,
    );
    expect(rich.height).toBe(2);
    const styled = layout("Hi", options, {
      start: 1,
      end: 2,
      color,
      baselineShift: 0.25,
    });
    expect(styled.quads[0]).toStrictEqual(plain.quads[0]);
    const q = plain.quads[1];
    expect(styled.quads[1]).toStrictEqual({
      ...q,
      color,
      y0: q.y0 + 0.25,
      y1: q.y1 + 0.25,
    });
    expect(styled.height).toBe(plain.height);
  }
});
it("resolves supplementary code points, line pitches and center shifts", () => {
  const adv = layout("A", bitmap).width;
  expect(
    layout("A😀B", bitmap, { start: 1, end: 3, size: 2 }).quads[2].x0,
  ).toBe(adv + 2 * layout("😀", bitmap).width);
  for (const align of ["left", "center"] as const) {
    const options = { ...bitmap, align };
    const result = layout("WW\nA", options, { start: 3, end: 4, size: 1.5 });
    expect(result.quads.slice(0, 2)).toEqual(
      layout("WW\nA", options).quads.slice(0, 2),
    );
    expect(result.height).toBe(2.5);
    expect(result.quads[2].x0).toBe(
      align === "center" ? (result.width - 1.5 * adv) * 0.5 : 0,
    );
  }
  expect(
    layout(
      "A\n\nBC",
      bitmap,
      { start: 0, end: 1, size: 2 },
      { start: 4, end: 5, size: 3 },
    ).height,
  ).toBe(6);
  expect(layout("AB\nC", bitmap, { start: 0, end: 4, size: 1 })).toEqual(
    layout("AB\nC", bitmap),
  );
});
it("wraps with the previous glyph's spacing and the next glyph's advance", () => {
  for (const options of [bitmap, simple]) {
    const plain = layout("AB", options);
    const first = { start: 0, end: 1, letterSpacing: 1 };
    expect(layout("AB", options, first).quads[1].x0).toBe(
      plain.quads[1].x0 + 1,
    );
    expect(
      layout("AB", options, { start: 1, end: 2, letterSpacing: 1 }),
    ).toEqual(plain);
    for (const style of [first, second]) {
      const wrapped = layout(
        "AB",
        { ...options, wrapWidth: plain.width },
        style,
      );
      expect(wrapped.lineCount).toBe(2);
      expect(wrapped.quads[0]).toEqual(plain.quads[0]);
    }
  }
});
it("shapes the complete mixed paragraph before applying metrics by cluster", () => {
  for (const text of [sample, "با 42"]) {
    const plain = layout(text, mixed);
    const rich = layout(text, mixed, {
      start: 3,
      end: text.length,
      fontId: latin,
      size: 2,
    });
    const prefix = (l: typeof plain) =>
      l.quads
        .filter((q) => q.cluster! < 2)
        .sort((a, b) => a.cluster! - b.cluster!);
    expect(prefix(rich)).toHaveLength(2);
    if (text === sample) expect(prefix(rich)).toEqual(prefix(plain));
    else {
      // UAX #9 puts the digits on the left. Enlarging that visual prefix
      // advances both Arabic glyphs even though their logical indices are lower.
      expect(rich.quads[0].cluster).toBe(3);
      expect(rich.quads[1].x0).toBe(2 * plain.quads[1].x0);
      expect(prefix(rich)[1].x0).toBe(
        2 * plain.quads[2].x0 +
          layout(" ", { ...mixed, direction: "ltr" }).width,
      );
    }
    expect(rich.quads.map((q) => q.cluster)).toEqual(
      plain.quads.map((q) => q.cluster),
    );
    expect(rich.height).toBe(2);
  }
  const plain = layout(sample, mixed);
  const spaced = layout(sample, mixed, {
    start: 0,
    end: 2,
    letterSpacing: 0.5,
  });
  expect(spaced.quads.find((q) => q.cluster === 3)!.x0).toBe(
    plain.quads.find((q) => q.cluster === 3)!.x0 + 1,
  );
});
it("uses font-specific glyph IDs at paragraph-global UTF-16 clusters", () => {
  const glyphs = (text: string, fontId: string) =>
    shaper.shape({ text, fontId, direction: "ltr" }).flatMap((r) => r.glyphs);
  const latinGlyphs = glyphs("Hi", latin);
  const arabicGlyphs = glyphs("با", arabic);
  const byFont = new Map([
    [latin, latinGlyphs],
    [arabic, arabicGlyphs],
  ] as const);
  const glyphsByFontId = new Map(
    Array.from(byFont, ([font, records]) => [
      font,
      new Map(
        records.map((g) => [g.glyphId, { ...atlas.fallback, u0: g.glyphId }]),
      ),
    ]),
  );
  const faceAtlas = {
    ...atlas,
    glyphsByFontId,
    glyphsById: glyphsByFontId.get(latin),
  };
  const rich = layoutText("Hi", faceAtlas, { ...english, spans: [second] });
  for (const q of rich.quads)
    expect(q.u0).toBe(
      latinGlyphs.find((g) => g.cluster === q.cluster)!.glyphId,
    );
  const forced = layoutText("باHi", faceAtlas, {
    ...mixed,
    direction: "ltr",
    spans: [{ start: 2, end: 4, fontId: latin }],
  });
  expect(forced.quads.map((q) => q.u0)).toEqual(
    [...arabicGlyphs, ...latinGlyphs].map((g) => g.glyphId),
  );
  const auto = layoutText("باHi", faceAtlas, {
    ...mixed,
    spans: [{ start: 2, end: 4, fontId: latin, fontIds: [latin, arabic] }],
  });
  expect(forced.quads.map((q) => q.cluster)).not.toEqual(
    auto.quads.map((q) => q.cluster),
  );
  expect(auto.quads.filter((q) => q.cluster! >= 2).map((q) => q.u0)).toEqual(
    latinGlyphs.map((g) => g.glyphId),
  );
});
it("passes custom hooks one full paragraph and declines font overrides before shaping", () => {
  let calls = 0;
  const paragraphBidi: typeof shapeParagraphWithBidi = (engine, query) => {
    calls++;
    expect(query.text).toBe("Hi");
    return shapeParagraphWithBidi(engine, query);
  };
  const options = { size: 1, shaper, fontId: latin, paragraphBidi };
  expect(() => layout("Hi", options, { ...second, fontId: arabic })).toThrow(
    /span font overrides/,
  );
  expect(calls).toBe(0);
  expect(layout("Hi", options, second).width).toBe(
    layout("Hi", english, second).width,
  );
  expect(calls).toBe(1);
  expect(() => layout("Hi", english, { ...second, fontIds: [arabic] })).toThrow(
    RangeError,
  );
});
it("cuts explicit-direction ligatures and preserves paragraph offsets", () => {
  const options = { ...english, features: { liga: 1 } };
  const split = layout(
    "fi\nfi",
    options,
    { start: 0, end: 1 },
    { start: 1, end: 2 },
    { start: 4, end: 5 },
  );
  expect(split.quads.map((q) => q.cluster)).toEqual([0, 1, 3, 4]);
  expect(split.quads[1].x0).toBe(layout("f", options).width);
});
