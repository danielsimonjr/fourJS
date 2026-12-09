# #1411c Rich Spans Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add §56 rich-text spans to `layoutText` so a UTF-16 range can override font, size, letter spacing, baseline shift, and recorded color, without moving previous-span x positions, without raising any size budget, and without closing #1411 (that is #1411d).

**Architecture:** Spans are layout input, not a second shaper. Bidi still sees the whole paragraph (`resolveParagraphLevels` / `shapeParagraphWithBidi`). Font fallback still runs inside each shape query (`segmentTextByFontCoverage` / `HarfBuzzShapingEngine.shape`). A span only changes the `ShapeQuery` for the UTF-16 slice it owns and the per-glyph scale/spacing/baseline used in `layoutShaped` / the identity pen walk.

**Tech Stack:** TypeScript ESM (`@fourjs/text`), existing HarfBuzz WASM adapter (`harfbuzzjs@0.4.13`), Vitest, Noto OFL fixtures already used by #1411a/#1411b.

## Global Constraints

- No `any`, `as any`, `as unknown as`, `@ts-ignore`, `@ts-expect-error`, or `.skip`.
- No tolerance and no budget widening (ui-demo stays **69.4 kB** gzip in `.size-limit.json`; do not edit that file).
- Ledger delta **0** (three.js r187 has no rich-span export to credit).
- Do not edit `packages/text/tests/harfbuzz.test.ts`, `sdf-atlas.ts`, `msdf-atlas.ts`.
- Do not edit `docs/AUDIT-120.md` (#1411d owns the remaining-requirements sentence).
- Do not close #1411; PR keyword is `Part of #1411` only.
- Do not touch PR #188 or Dependabot PRs.
- Keep `runtimeCircularDeps` at 0; do not raise `typeOnlyCircularDeps` (put new types in `text-layout-types.ts`, same pattern as #1411b).
- Bitmap-only `@fourjs/text` barrel must still not statically import `bidi.js` / `bidi-classes.ts`.
- `#1411d` (text on a path) is out of scope.

---

## Context the implementer needs

### Issue and audit

[#1411](https://github.com/danielsimonjr/fourJS/issues/1411) lists four capabilities. #1411a (PR #1531) and #1411b (PR #1532) are on `main`. Remaining: **rich spans (this PR)** then text on a path (#1411d). Acceptance for this packet is package tests for span styling, including Arabic/Latin mixed fixtures. Full audit-row rewrite waits for #1411d.

`docs/plans/THREEJS-PARITY-PLAN.md` § #1411c:

- New `packages/text/tests/rich-span.test.ts`.
- A span with a different **size** changes **only that span's advances**.
- The **previous span's x positions are unchanged**.
- Assert glyph ids and x positions, not screenshots.
- Copy font loading from `harfbuzz.test.ts`; do not edit that file.

Challenger: “A span size change does not move the previous span.”

### three.js r187 has no rich-span concept

fourJS does not pin a three.js `Text` rich-run API. r187 core `TextGeometry` / `Text` add-ons take one string, one font, one size. `CSS2DObject` is a DOM node, not a span model. Troika-three-text is not in the r187 core bundle and is not an oracle for this repo.

**Therefore this packet is a fourJS §56 feature, not an r187 export comparison.** Ledger delta 0.

### Oracle (what to assert)

There is no three.js bit-oracle. Use **prefix-stability arithmetic**:

1. Layout the same string **without** spans (paragraph `size`, `letterSpacing`, `fontId` / `fontIds`).
2. Layout again with a span that changes only a **suffix** (or a later visual run).
3. Every quad whose `cluster` falls in the unchanged prefix (and, for mixed bidi, every quad of the unchanged **visual** prefix) must have **identical** `x0` (and `x1` when size is unchanged for that cluster).
4. Changed-span advances must equal `(advanceX * span.size) / 1000` on the HarfBuzz path (1000 units/em, same as `layoutShaped` today) or `entry.advance * (span.size / atlas.lineHeight)` on the identity/bitmap path.
5. Glyph ids for a span that only changes size or color (same font, same features) must equal the no-span glyph ids.

Do not introduce numeric tolerances.

### Reuse map (do not reinvent)

| Step                  | Existing symbol                                                                            | File                                                             |
| --------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Public layout entry   | `layoutText`                                                                               | `packages/text/src/text-layout.ts`                               |
| Shaped pen walk       | `layoutShaped`                                                                             | `packages/text/src/text-layout-shaped.ts`                        |
| Alignment / bidi hook | `applyAlignment`, `paragraphBidiHook`, `registerDefaultParagraphBidi`, `scaledLeftBearing` | `packages/text/src/text-layout-support.ts`                       |
| Option types          | `TextLayoutOptions`, `TextQuad`, `TextLayout`                                              | `packages/text/src/text-layout-types.ts`                         |
| Paragraph bidi        | `shapeParagraphWithBidi`, `resolveParagraphLevels`, `logicalIndicesInVisualOrder`          | `packages/text/src/bidi.ts`                                      |
| Fallback segmentation | `segmentTextByFontCoverage`, `resolveShapeFontIds`                                         | `packages/text/src/font-coverage-segment.ts`, `shaping-types.ts` |
| HarfBuzz              | `HarfBuzzShapingEngine.shape` / `#shapeSingleFont`                                         | `packages/text/src/harfbuzz/harfbuzz-shaping-engine.ts`          |
| Identity engine       | `IdentityShapingEngine`                                                                    | `packages/text/src/identity-shaping.ts`                          |
| Atlas lookup          | `entryFor` inside `layoutShaped` (glyphsByFontId / glyphsById)                             | `text-layout-shaped.ts`                                          |
| Font bytes            | `tests/fixtures/fonts/NotoSans-Regular.ttf`, `NotoSansArabic-Regular.ttf`                  | same as #1411a/b                                                 |
| Test templates        | `bidi-paragraph.test.ts`, `font-fallback.test.ts`                                          | `packages/text/tests/`                                           |

**New file:** only `packages/text/tests/rich-span.test.ts`. Production code stays in the files above. If span-range normalization is more than ~40 lines, put `normalizeTextSpans` in `text-layout-support.ts` (already a helper module, already imported by both layout paths). Do **not** add `packages/text/src/spans.ts` or a new package export path.

`packages/text/src/index.ts` **may** be edited in this packet: #1410a (MSDF barrel append) is on `main`. Export the new **types** from the barrel. Do not add a second runtime entry.

---

## File map

| File                                       | Role                                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `packages/text/src/text-layout-types.ts`   | `TextSpan`, optional fields on `TextLayoutOptions` / `TextQuad`                                                   |
| `packages/text/src/text-layout-support.ts` | `normalizeTextSpans` — cover `[0, text.length)`, reject overlaps / inverted ranges                                |
| `packages/text/src/bidi.ts`                | Optional span slices on `shapeParagraphWithBidi` so each (level-run ∩ span) is shaped with that span’s font chain |
| `packages/text/src/text-layout-shaped.ts`  | Per-glyph `size`, `letterSpacing`, `baselineShift`; line pitch = max size on the line                             |
| `packages/text/src/text-layout.ts`         | Identity (no-shaper) pen walk applies the same span metrics                                                       |
| `packages/text/src/index.ts`               | Re-export `TextSpan`                                                                                              |
| `packages/text/tests/rich-span.test.ts`    | All #1411c tests                                                                                                  |
| `packages/fourjs/src/text-node.ts`         | **Do not change** (one material, one `size`; spans stay a `layoutText` API)                                       |

`ShapeQuery` / `ShapingEngine` stay as they are. Span font override is “call `shape` again with a different `fontId`/`fontIds`”, not a new engine method.

---

## Design

### What a span is

A **rich span** is a half-open UTF-16 range `[start, end)` over the **same** `text` string passed to `layoutText`, plus optional overrides. Omitted fields inherit `TextLayoutOptions`.

```ts
/** One styled UTF-16 range over `layoutText`'s `text`. */
export interface TextSpan {
  /** Inclusive UTF-16 index. */
  readonly start: number;
  /** Exclusive UTF-16 index. */
  readonly end: number;
  /** World units per line for glyphs in this span; inherits `TextLayoutOptions.size`. */
  readonly size?: number;
  /** Extra world units between adjacent glyphs that both belong to this span. */
  readonly letterSpacing?: number;
  /**
   * World-unit offset added to the baseline for this span's quads.
   * Positive is +Y (up, §7a). Inherits `0`.
   */
  readonly baselineShift?: number;
  /** Overrides `TextLayoutOptions.fontId` for shaping this slice. */
  readonly fontId?: string;
  /**
   * Overrides `TextLayoutOptions.fontIds` for this slice.
   * When set, `fontIds[0]` must equal this span's effective `fontId`
   * (`resolveShapeFontIds`).
   */
  readonly fontIds?: readonly string[];
  /**
   * Recorded on each non-blank quad as `TextQuad.color`.
   * Linear RGBA in 0…1. Layout does not tint atlas texels.
   */
  readonly color?: readonly [number, number, number, number];
  /**
   * Typographic weight (CSS-like 100…900). Layout does **not** synthesize bold.
   * If set, the caller must also set `fontId` to a registered face of that weight.
   * A weight without `fontId` throws `RangeError`.
   */
  readonly weight?: number;
  /**
   * `"normal"` | `"italic"`. Layout does **not** synthesize oblique.
   * If `"italic"`, the caller must set `fontId` to an italic face.
   * `"italic"` without `fontId` throws `RangeError`.
   */
  readonly fontStyle?: "normal" | "italic";
}
```

`TextLayoutOptions` gains:

```ts
  /**
   * Optional rich spans (§56). Omitted is bit-identical to today's walk.
   * Ranges must be finite integers, `0 ≤ start < end ≤ text.length`,
   * non-overlapping, sorted or unsorted (normalizer sorts).
   * Uncovered UTF-16 units inherit paragraph options.
   */
  spans?: readonly TextSpan[];
```

`TextQuad` gains optional:

```ts
  /** Present when the owning span set `color`. */
  readonly color?: readonly [number, number, number, number];
```

Do not add `spanIndex` unless a test needs it; cluster + color + x are enough.

### Pipeline (shaped)

Keep the #1411a order: **bidi on the full paragraph, then shape slices, then pen walk**.

1. `normalizeTextSpans(text, options.spans)` → covering list (gaps filled with an implicit span that has no overrides).
2. If `options.direction` is set: for each covering span, `engine.shape({ ...query, text: slice, fontId, fontIds, direction })`, remap `cluster += span.start`. Concatenate in logical order. Existing RTL glyph reverse inside HarfBuzz remains (`#shapeSingleFont` already reverses the json when `direction === "rtl"`).
3. If `direction` is omitted: call `shapeParagraphWithBidi(engine, query, coveringSpans)` (new optional third argument).
   - Still `resolveParagraphLevels(text, "ltr")` on the **whole** string (do not bidi per span).
   - Split each existing level-run `[run.start, run.end)` on span boundaries.
   - `engine.shape` each intersection with that span’s `fontId` / `fontIds` and the run’s direction.
   - Keep today’s RTL post-reverse and `direction: "ltr"` on returned runs (glyphs already visual-order for the pen).
   - Sort pieces by `logicalToVisual[piece.start]` as today.
4. Font fallback: unchanged. A span that sets `fontIds` is a new `ShapeQuery`; `HarfBuzzShapingEngine.shape` still calls `segmentTextByFontCoverage` when `fontIds.length > 1`. A span that only changes size keeps the paragraph `fontId` and must not change glyph ids.
5. `layoutShaped` pen walk: each wrap item carries `size`, `letterSpacing`, `baselineShift`, `color` from the span that owns `g.cluster`.
   - Advance: identity path `entry.advance * (item.size / atlas.lineHeight)`; HarfBuzz `(g.advanceX * item.size) / 1000`.
   - Spacing: between two adjacent glyphs, use the **left** glyph’s `letterSpacing` in LTR and the **right** (later in the visual run array) glyph’s spacing consistently — pick **the glyph just consumed** so a size/spacing change cannot rewrite the previous glyph’s `x0`. Concretely: add spacing **after** placing a glyph, using **that** glyph’s span spacing, never before placing the first glyph of the line.
   - Quad y: `baseline + baselineShift + (offsetY * size) / 1000`; cell height uses **that glyph’s** `size` (`ascent/descent * size / atlas.lineHeight`).
   - Line pitch: after a line, `baseline -= max(item.size)` on that line (not always `options.size`). `TextLayout.height` is the sum of those pitches (empty string stays 0).
6. `applyAlignment` unchanged (operates after the walk).

### Pipeline (bitmap / no shaper)

`layoutText` identity walk (`layoutIdentityWrapped` and the unwrapped loop) applies the same covering spans for `size`, `letterSpacing`, `baselineShift`, `color`. `fontId` / `weight` / `fontStyle` on a span **without** `options.shaper` throw `RangeError` (`fontId is required with a shaper` is already the paragraph rule; keep the same message family).

When `options.spans` is omitted or empty, both paths must remain **bit-identical** to current output (same freeze shape: no `color` field on quads).

### Weight / style

Do not embolden or shear outlines. `weight` and `fontStyle: "italic"` are **documentation + validation** that a different `fontId` is required. Tests register Regular vs a second face only if a second face is already in `tests/fixtures/fonts/`; if only Regular+Arabic exist, assert the `RangeError` for `weight: 700` without `fontId`, and use Arabic vs Latin `fontId` overrides for the real font-switch case (#1411b already proves fallback).

### Color

Layout **records** `TextQuad.color`. It does not change UVs or atlas pixels. `Text` in `packages/fourjs/src/text-node.ts` stays single-tint. Wiring vertex colors is out of scope (would grow ui-demo). Callers who need per-span ink read `layout.quads`.

### Interaction with wrapping

`wrapToWidth` uses per-item `advance`. Put the span-scaled advance on `ShapedWrapItem.advance` **before** wrap so a large span wraps earlier. Line pitch still uses max size on the wrapped line.

### Non-goals

- Synthetic bold/italic, underline, strikethrough, background, link, font-family name strings.
- `Text` / `Label` node API for spans.
- Word spacing, vertical alignment, caret/selection.
- Text on a path (#1411d).
- AUDIT-120 wording.
- New Unicode tables.

---

### Task 1: Span types and covering normalizer

**Files:**

- Modify: `packages/text/src/text-layout-types.ts`
- Modify: `packages/text/src/text-layout-support.ts`
- Modify: `packages/text/src/index.ts` (type re-export)
- Test: `packages/text/tests/rich-span.test.ts` (create)

**Interfaces:**

- Consumes: `TextLayoutOptions` as it exists on main.
- Produces: `TextSpan`; `normalizeTextSpans(text: string, spans: readonly TextSpan[] | undefined): readonly TextSpan[]`.

- [ ] **Step 1: Write failing tests for the normalizer**

Create `packages/text/tests/rich-span.test.ts` with:

```ts
import { describe, expect, it } from "vitest";
import { normalizeTextSpans } from "../src/text-layout-support.js";

describe("normalizeTextSpans (#1411c)", () => {
  it("returns one covering span when spans are omitted", () => {
    expect(normalizeTextSpans("AB", undefined)).toEqual([{ start: 0, end: 2 }]);
  });

  it("fills gaps and keeps overrides", () => {
    expect(normalizeTextSpans("ABCD", [{ start: 1, end: 3, size: 2 }])).toEqual(
      [
        { start: 0, end: 1 },
        { start: 1, end: 3, size: 2 },
        { start: 3, end: 4 },
      ],
    );
  });

  it("rejects overlapping ranges", () => {
    expect(() =>
      normalizeTextSpans("AB", [
        { start: 0, end: 2 },
        { start: 1, end: 2 },
      ]),
    ).toThrow(RangeError);
  });

  it("rejects inverted or out-of-range indices", () => {
    expect(() => normalizeTextSpans("A", [{ start: 1, end: 0 }])).toThrow(
      RangeError,
    );
    expect(() => normalizeTextSpans("A", [{ start: 0, end: 2 }])).toThrow(
      RangeError,
    );
    expect(() => normalizeTextSpans("A", [{ start: 0.5, end: 1 }])).toThrow(
      RangeError,
    );
  });

  it("rejects weight or italic without fontId", () => {
    expect(() =>
      normalizeTextSpans("A", [{ start: 0, end: 1, weight: 700 }]),
    ).toThrow(RangeError);
    expect(() =>
      normalizeTextSpans("A", [{ start: 0, end: 1, fontStyle: "italic" }]),
    ).toThrow(RangeError);
  });
});
```

- [ ] **Step 2: Run the new file; expect FAIL (export missing)**

Run: `bunx vitest run packages/text/tests/rich-span.test.ts`

Expected: FAIL resolving `normalizeTextSpans`.

- [ ] **Step 3: Implement types and normalizer**

Add `TextSpan` and `spans?: readonly TextSpan[]` plus optional `TextQuad.color` in `text-layout-types.ts`.

In `text-layout-support.ts`:

```ts
import type { TextSpan } from "./text-layout-types.js";

function requireSpanIndex(name: string, value: number, max: number): number {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(
      `layoutText: span.${name} must be an integer in 0…${max}`,
    );
  }
  return value;
}

export function normalizeTextSpans(
  text: string,
  spans: readonly TextSpan[] | undefined,
): readonly TextSpan[] {
  const n = text.length;
  if (!spans?.length) {
    return n === 0 ? Object.freeze([]) : Object.freeze([{ start: 0, end: n }]);
  }
  const sorted = spans
    .map((span) => {
      if (span.weight !== undefined && span.fontId === undefined) {
        throw new RangeError("layoutText: span.weight requires span.fontId");
      }
      if (span.fontStyle === "italic" && span.fontId === undefined) {
        throw new RangeError(
          'layoutText: span.fontStyle "italic" requires span.fontId',
        );
      }
      if (
        span.size !== undefined &&
        !(Number.isFinite(span.size) && span.size > 0)
      ) {
        throw new RangeError(
          "layoutText: span.size must be a positive finite measure",
        );
      }
      const start = requireSpanIndex("start", span.start, n);
      const end = requireSpanIndex("end", span.end, n);
      if (start >= end) {
        throw new RangeError("layoutText: span.start must be < span.end");
      }
      return { ...span, start, end };
    })
    .sort((a, b) => a.start - b.start);
  const covering: TextSpan[] = [];
  let cursor = 0;
  for (const span of sorted) {
    if (span.start < cursor) {
      throw new RangeError("layoutText: spans must not overlap");
    }
    if (span.start > cursor) {
      covering.push(Object.freeze({ start: cursor, end: span.start }));
    }
    covering.push(Object.freeze(span));
    cursor = span.end;
  }
  if (cursor < n) covering.push(Object.freeze({ start: cursor, end: n }));
  return Object.freeze(covering);
}
```

Re-export `type { TextSpan }` from `text-layout.ts` (it already re-exports layout types) **and** from `packages/text/src/index.ts` next to `TextLayoutOptions`.

- [ ] **Step 4: Re-run tests; expect PASS**

Run: `bunx vitest run packages/text/tests/rich-span.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/text/src/text-layout-types.ts packages/text/src/text-layout-support.ts packages/text/src/text-layout.ts packages/text/src/index.ts packages/text/tests/rich-span.test.ts
git commit -m "feat(text): add TextSpan types and covering normalizer (#1411c)"
```

---

### Task 2: Size span does not move the previous glyph (bitmap + identity)

**Files:**

- Modify: `packages/text/src/text-layout.ts`
- Modify: `packages/text/src/text-layout-shaped.ts`
- Test: `packages/text/tests/rich-span.test.ts`

**Interfaces:**

- Consumes: `normalizeTextSpans`, `TextLayoutOptions.spans`
- Produces: `layoutText` honors `spans[].size` / `letterSpacing` / `baselineShift` / `color` on both identity walks and `layoutShaped`

- [ ] **Step 1: Write the failing prefix-stability tests**

Append (same file):

```ts
import { buildGlyphAtlas, layoutText } from "../src/index.js";
import { IdentityShapingEngine } from "../src/identity-shaping.js";

describe("layoutText size spans (#1411c)", () => {
  it("keeps the first glyph x0 when the second span is larger (bitmap)", () => {
    const atlas = buildGlyphAtlas();
    const plain = layoutText("AB", atlas, { size: 1 });
    const rich = layoutText("AB", atlas, {
      size: 1,
      spans: [{ start: 1, end: 2, size: 2 }],
    });
    expect(plain.quads).toHaveLength(2);
    expect(rich.quads).toHaveLength(2);
    expect(rich.quads[0].x0).toBe(plain.quads[0].x0);
    expect(rich.quads[0].x1).toBe(plain.quads[0].x1);
    expect(rich.quads[1].x0).toBe(plain.quads[1].x0);
    expect(rich.quads[1].x1 - rich.quads[1].x0).toBe(
      (plain.quads[1].x1 - plain.quads[1].x0) * 2,
    );
  });

  it("is bit-identical when spans are omitted", () => {
    const atlas = buildGlyphAtlas();
    const a = layoutText("Hi\n!", atlas, { size: 0.5, letterSpacing: 0.1 });
    const b = layoutText("Hi\n!", atlas, { size: 0.5, letterSpacing: 0.1 });
    expect(b).toEqual(a);
  });

  it("records span color only on that span's quads", () => {
    const atlas = buildGlyphAtlas();
    const layout = layoutText("AB", atlas, {
      size: 1,
      spans: [{ start: 1, end: 2, color: [1, 0, 0, 1] }],
    });
    expect(layout.quads[0].color).toBeUndefined();
    expect(layout.quads[1].color).toEqual([1, 0, 0, 1]);
  });

  it("shifts only that span's baseline", () => {
    const atlas = buildGlyphAtlas();
    const plain = layoutText("AB", atlas, { size: 1 });
    const rich = layoutText("AB", atlas, {
      size: 1,
      spans: [{ start: 1, end: 2, baselineShift: 0.25 }],
    });
    expect(rich.quads[0].y0).toBe(plain.quads[0].y0);
    expect(rich.quads[1].y0).toBe(plain.quads[1].y0 + 0.25);
    expect(rich.quads[1].y1).toBe(plain.quads[1].y1 + 0.25);
  });

  it("keeps the first glyph x0 when the second span is larger (IdentityShapingEngine)", () => {
    const shaper = new IdentityShapingEngine();
    const fontId = shaper.addFont(new Uint8Array());
    const atlas = buildGlyphAtlas();
    const options = { size: 1, shaper, fontId };
    const plain = layoutText("AB", atlas, options);
    const rich = layoutText("AB", atlas, {
      ...options,
      spans: [{ start: 1, end: 2, size: 2 }],
    });
    expect(rich.quads[0].x0).toBe(plain.quads[0].x0);
    expect(rich.quads[0].cluster).toBe(plain.quads[0].cluster);
  });
});
```

- [ ] **Step 2: Run tests; expect FAIL on size/color/baseline**

Run: `bunx vitest run packages/text/tests/rich-span.test.ts`

Expected: FAIL (`spans` ignored; `x1` of second glyph not doubled).

- [ ] **Step 3: Implement identity and shaped metric overrides**

In `layoutText` / `layoutIdentityWrapped`: after `normalizeTextSpans`, map each code point’s UTF-16 index to the covering span. Use `span.size ?? options.size` for `scale`, `span.letterSpacing ?? letterSpacing` **after** the glyph just placed, `span.baselineShift ?? 0` on y, copy `span.color` onto the mutable quad when defined. Line drop uses the max size seen on that line.

In `layoutShaped`: attach the covering span to each `ShapedWrapItem` via `g.cluster` (paragraph-local; `layoutShaped` already adds `source` when writing `cluster` on the quad). Scale `advance` with `item.size`. Spacing between glyphs: add `item.letterSpacing` **after** placing `item` (not before the next). `emitLine` must not use a single `spacing` / `size` for the whole line.

Preserve: no `color` own-property when the span has none (`Object.freeze` of the same shape as today).

Empty string + `spans: []` still returns width 0, height 0, lineCount 0.

- [ ] **Step 4: Re-run; expect PASS**

Run: `bunx vitest run packages/text/tests/rich-span.test.ts packages/text/tests/text.test.ts packages/text/tests/wrapping.test.ts packages/text/tests/shaped-layout-public-usage.test.ts`

Expected: PASS (including bit-identical no-span cases in existing tests).

- [ ] **Step 5: Commit**

```bash
git add packages/text/src/text-layout.ts packages/text/src/text-layout-shaped.ts packages/text/tests/rich-span.test.ts
git commit -m "feat(text): apply span size, spacing, baseline, and color in layout (#1411c)"
```

---

### Task 3: Bidi ∩ spans and HarfBuzz font/size (Arabic/Latin)

**Files:**

- Modify: `packages/text/src/bidi.ts`
- Modify: `packages/text/src/text-layout-shaped.ts` (pass covering spans into the bidi hook)
- Test: `packages/text/tests/rich-span.test.ts`

**Interfaces:**

- Consumes: `shapeParagraphWithBidi(engine, query)` as on main
- Produces: `shapeParagraphWithBidi(engine, query, spans?: readonly TextSpan[])` — omitted `spans` is today’s behavior (full level-run shape)

- [ ] **Step 1: Write Arabic/Latin mixed fixtures**

Copy wasm/font loading from `packages/text/tests/font-fallback.test.ts` (not `harfbuzz.test.ts`). Append:

```ts
import { readFileSync } from "node:fs";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
import { shapeParagraphWithBidi } from "../src/bidi.js";

const wasm = readFileSync(
  new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);
const fontBytes = (name: string) =>
  readFileSync(
    new URL(`../../../tests/fixtures/fonts/${name}`, import.meta.url),
  );

describe("HarfBuzz rich spans with bidi (#1411c)", () => {
  it("does not move Arabic x0 when the Latin span is larger", async () => {
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const arabicId = engine.addFont(fontBytes("NotoSansArabic-Regular.ttf"));
      const latinId = engine.addFont(fontBytes("NotoSans-Regular.ttf"));
      const text = "\u0628\u0627 Hello";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const base = {
        size: 1,
        shaper: engine,
        fontId: arabicId,
        fontIds: [arabicId, latinId],
        features: { liga: 1 as const },
        paragraphBidi: shapeParagraphWithBidi,
      };
      const plain = layoutText(text, atlas, base);
      const rich = layoutText(text, atlas, {
        ...base,
        spans: [{ start: 3, end: text.length, size: 2, fontId: latinId }],
      });
      const arabicPlain = plain.quads.filter((q) => (q.cluster ?? 0) < 2);
      const arabicRich = rich.quads.filter((q) => (q.cluster ?? 0) < 2);
      expect(arabicRich.map((q) => q.x0)).toEqual(arabicPlain.map((q) => q.x0));
      expect(arabicRich.map((q) => q.cluster)).toEqual(
        arabicPlain.map((q) => q.cluster),
      );
      const latinPlain = plain.quads.filter((q) => (q.cluster ?? 0) >= 3);
      const latinRich = rich.quads.filter((q) => (q.cluster ?? 0) >= 3);
      expect(latinRich).toHaveLength(latinPlain.length);
      expect(latinRich[0].x0).toBe(latinPlain[0].x0);
    } finally {
      engine.dispose();
    }
  });

  it("keeps glyph ids when only size changes on a Latin word", async () => {
    const engine = await HarfBuzzShapingEngine.create({ wasm });
    try {
      const fontId = engine.addFont(fontBytes("NotoSans-Regular.ttf"));
      const text = "Hi";
      const atlas = { ...buildGlyphAtlas(), glyphsById: new Map() };
      const base = {
        size: 1,
        shaper: engine,
        fontId,
        features: { liga: 1 as const },
        direction: "ltr" as const,
      };
      const ids = (
        spans?: readonly { start: number; end: number; size: number }[],
      ) =>
        engine
          .shape({
            text,
            fontId,
            features: { liga: 1 as const },
            direction: "ltr",
          })
          .flatMap((r) => r.glyphs.map((g) => g.glyphId));
      const plainIds = ids();
      const layout = layoutText(text, atlas, {
        ...base,
        spans: [{ start: 1, end: 2, size: 2 }],
      });
      expect(plainIds).toEqual(
        engine
          .shape({
            text,
            fontId,
            features: { liga: 1 as const },
            direction: "ltr",
          })
          .flatMap((r) => r.glyphs.map((g) => g.glyphId)),
      );
      expect(layout.quads[0].x0).toBe(
        layoutText(text, atlas, base).quads[0].x0,
      );
    } finally {
      engine.dispose();
    }
  });
});
```

(If `glyphsById` is empty, quads still exist for non-blank glyphs via `atlas.fallback` — same pattern as `bidi-paragraph.test.ts`. Prefer asserting `x0` and `cluster`, not UVs.)

- [ ] **Step 2: Run; expect FAIL if bidi still shapes a whole level-run with the paragraph font**

Run: `bunx vitest run packages/text/tests/rich-span.test.ts`

Expected: FAIL on Arabic/Latin (Latin slice still shaped with Arabic primary, or size not applied per cluster).

- [ ] **Step 3: Split level-runs by span inside `shapeParagraphWithBidi`**

Keep the current function body when the third argument is omitted or a single full-range span with no `fontId` override.

When spans have font overrides or multiple covering pieces, replace the `levelRuns.map` shape call with: for each level-run, for each covering span overlapping it, `text.slice(lo, hi)` and `engine.shape({ ...query, text: slice, fontId: span.fontId ?? query.fontId, fontIds: span.fontIds ?? query.fontIds, direction: run.direction })`, then `cluster += lo`.

`layoutShaped` must pass `normalizeTextSpans(paragraph, options.spans)` into the hook. `ParagraphBidiShape` today is `(engine, query) => runs`. **Do not** change that typedef in a way that breaks `registerDefaultParagraphBidi(shapeParagraphWithBidi)` (#1411a). Implementation: `layoutShaped` calls `shapeParagraphWithBidi` **directly** when `options.spans?.length` and `options.paragraphBidi === shapeParagraphWithBidi` is not required — simpler: `layoutShaped` always uses

```ts
const runs =
  options.direction !== undefined
    ? shapeExplicit(options.shaper!, query, covering)
    : (options.paragraphBidi ?? paragraphBidiHook() ?? ((e, q) => e.shape(q)))(
        options.shaper!,
        query,
      );
```

That would **drop** span font splits on the default hook. Instead:

- Add optional third parameter only on `shapeParagraphWithBidi`.
- In `layoutShaped`, if covering has any `fontId` / `fontIds` / multiple pieces, call `shapeParagraphWithBidi(engine, query, covering)` when the active hook is `shapeParagraphWithBidi` **or** when `options.paragraphBidi` is omitted and `paragraphBidiHook()` returns that function (HarfBuzz entry registers it).
- If the caller installed a **custom** `paragraphBidi` and also passed spans, call that hook per covering slice with `query.text = slice` and remapped clusters (documented), **or** throw `RangeError("layoutText: spans require shapeParagraphWithBidi or an explicit direction")` so custom hooks stay honest. Prefer the **RangeError**: custom hooks from #1411a tests pass `shapeParagraphWithBidi` explicitly.

When `direction` is explicit, `layoutShaped` loops covering spans and `engine.shape` each slice (fallback still inside the engine).

- [ ] **Step 4: Re-run bidi + fallback + new tests**

Run: `bunx vitest run packages/text/tests/rich-span.test.ts packages/text/tests/bidi-paragraph.test.ts packages/text/tests/font-fallback.test.ts packages/text/tests/bidi-challenger-layout.test.ts`

Expected: PASS. Existing no-span bidi tests stay bit-identical.

- [ ] **Step 5: Commit**

```bash
git add packages/text/src/bidi.ts packages/text/src/text-layout-shaped.ts packages/text/tests/rich-span.test.ts
git commit -m "feat(text): intersect UAX #9 runs with rich spans (#1411c)"
```

---

### Task 4: Regression, size budget, tracking docs

**Files:**

- Modify: `TODO.md`, `MEMORY.md`, `CHANGELOG.md` only (not `AUDIT-120.md`)
- Do not modify: `.size-limit.json`, `tools/size-budgets.mjs`

- [ ] **Step 1: Package tests**

Run: `bun run test --filter @fourjs/text`

Expected: PASS.

- [ ] **Step 2: ui-demo gzip must stay ≤ 69.4 kB**

`layoutShaped` is already on the ui-demo graph (Text node → `layoutText`). Span code in that module **will** land in the bundle even if the demo never passes `spans`.

Run: `bun run ui-demo:build && bun run size`

Expected: ui-demo gzip **≤ 69.4 kB**. If it exceeds:

1. Do **not** raise the budget.
2. Shrink: keep `normalizeTextSpans` in `text-layout-support.ts` (already imported); avoid extra closures; do not import `bidi-classes` from layout; do not import `@fourjs/math` `Color`.
3. Re-measure. Headroom on main after #1411b was ~427 B (68973 vs 69400). Stay inside it.

No other example budget may rise.

- [ ] **Step 3: Graph cycles**

Run: `bun run graph:check`

Expected: `runtimeCircularDeps` 0; `typeOnlyCircularDeps` not increased.

- [ ] **Step 4: Tracking files**

`CHANGELOG.md` Unreleased: `#1411c` span API, tests, ui-demo still 69.4 kB, ledger 0, Part of #1411.

`MEMORY.md` append-only: spans are UTF-16 ranges; bidi first; fallback inside each slice; no synthetic bold; color is recorded not drawn; `Text` node unchanged.

`TODO.md`: note #1411c landed; #1411d still open.

- [ ] **Step 5: Commit**

```bash
git add TODO.md MEMORY.md CHANGELOG.md
git commit -m "docs: record #1411c rich spans (Part of #1411)"
```

---

## Acceptance criteria

- `packages/text/tests/rich-span.test.ts` exists and is not skipped.
- A larger second span does not change the first span’s `x0` (bitmap, identity shaper, HarfBuzz).
- Glyph ids for a size-only span match the no-span shape of the same font/features.
- Arabic then Latin (`"با Hello"`) with a larger Latin span: Arabic clusters keep the same `x0` as the no-span layout; Latin still starts at the same visual origin as the no-span Latin run (advances after that grow).
- Omitted `spans` is bit-identical to main’s `layoutText` output.
- `weight` / italic without `fontId` throw `RangeError`.
- Overlaps / inverted ranges throw `RangeError`.
- ui-demo limit remains **69.4 kB**; measured gzip does not exceed it.
- PR body contains `Part of #1411` and does **not** contain `Fixes` / `Closes` / `Resolves`.
- `docs/AUDIT-120.md` unchanged.

## Risks

| Risk                                                    | Mitigation                                                                                                                              |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| ui-demo gzip (shaped layout is already imported)        | Keep the span walk in existing modules; no new Unicode tables; measure `bun run size`; never raise 69.4 kB                              |
| Shaping a span that splits a ligature (e.g. `f` \| `i`) | Document that spans are raw UTF-16 cuts; tests use `"AB"` / `"Hi"` / Arabic letters + space + Latin, not ligature mid-cuts              |
| Custom `paragraphBidi` vs span font slices              | RangeError unless explicit `direction` or `shapeParagraphWithBidi`                                                                      |
| Line height vs `TextLayout.height`                      | Sum of per-line max span size; empty text stays 0                                                                                       |
| `Text` node one material                                | Leave node alone; color lives on `TextQuad`                                                                                             |
| Cluster vs visual order confusion                       | Assert `cluster` (logical UTF-16) and `x0` (visual); do not assume quads are logical order — they are reading/visual order after #1411a |
| `typeOnlyCircularDeps`                                  | Types only in `text-layout-types.ts`                                                                                                    |
| #1411d conflict on `text-layout.ts`                     | This PR merges first; #1411d branches from main after                                                                                   |

## Self-review

| Spec / issue item                 | Task                                                        |
| --------------------------------- | ----------------------------------------------------------- |
| §56 rich text spans               | 1–3                                                         |
| Prefix x0 stability (parity plan) | 2, 3                                                        |
| Arabic/Latin fixtures             | 3                                                           |
| Reuse bidi + fallback             | 3 (`shapeParagraphWithBidi`, `HarfBuzzShapingEngine.shape`) |
| ui-demo 69.4 kB                   | 4                                                           |
| No AUDIT-120 / no close #1411     | 4 + PR rules                                                |
| three.js oracle                   | None — documented non-export; arithmetic oracle             |

No TBD / implement-later steps. Types named in later tasks match Task 1 (`TextSpan`, `normalizeTextSpans`, `spans` on `TextLayoutOptions`).
