# ~~#1411c Rich Spans Implementation Plan~~

> **Archived 2026-12-14.** [PR #1541](https://github.com/danielsimonjr/fourJS/pull/1541) shipped rich spans. The proposed steps below describe the original development sequence. See the [regression tests](../../packages/text/tests/rich-span.test.ts).
> The original instructions below are historical.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add §56 rich-text spans to `layoutText` so a grapheme-aligned UTF-16 range can override font, size, letter spacing, baseline shift, and recorded color, without moving previous-span positions, without raising any size budget, and without closing #1411 (that is #1411d).

**Architecture:** Spans are layout input, not a second shaper. Bidi still sees the whole paragraph (`resolveParagraphLevels` / `shapeParagraphWithBidi`). Font fallback still runs inside each shape query (`segmentTextByFontCoverage` / `HarfBuzzShapingEngine.shape`). A span changes the `ShapeQuery` only for the UTF-16 slice it owns, and the per-glyph scale, trailing spacing, and baseline used by `emitLine` and the bitmap pen walk.

**Tech Stack:** TypeScript ESM (`@fourjs/text`), existing HarfBuzz WASM adapter (`harfbuzzjs@0.4.13`), Vitest, Noto OFL fixtures already used by #1411a/#1411b.

## Global Constraints

- No `any`, `as any`, `as unknown as`, `@ts-ignore`, `@ts-expect-error`, or `.skip`.
- No tolerance and no budget widening (ui-demo stays **69.4 kB** gzip in `.size-limit.json`; do not edit that file).
- Ledger delta **0** (three.js r187 has no rich-span export to credit).
- Do not edit `packages/text/tests/harfbuzz.test.ts`, `sdf-atlas.ts`, `msdf-atlas.ts`.
- Do not edit `docs/AUDIT-120.md` (#1411d owns the remaining-requirements sentence).
- Do not close #1411; PR keyword is `Part of #1411` only.
- Do not touch PR #188 or Dependabot PRs.
- Keep `runtimeCircularDeps` at 0; do not raise `typeOnlyCircularDeps` (new types stay in `text-layout-types.ts`).
- The bitmap barrel (`packages/text/src/index.ts` → `text-layout.ts` → `text-layout-shaped.ts`) must not statically import `bidi.js` or `bidi-classes.ts`.
- `#1411d` (text on a path) is out of scope.
- Do not add `packages/text/src/spans.ts`.

---

## Context the implementer needs

### Issue and audit

[#1411](https://github.com/danielsimonjr/fourJS/issues/1411) lists four capabilities. #1411a (PR #1531) and #1411b (PR #1532) are on `main`. Remaining: **rich spans (this PR)** then text on a path (#1411d). Acceptance for this packet is package tests for span styling, including Arabic/Latin mixed fixtures. Full audit-row rewrite waits for #1411d.

`docs/plans/THREEJS-PARITY-PLAN.md` § #1411c:

- New `packages/text/tests/rich-span.test.ts`.
- A span with a different **size** changes **only that span's advances**.
- The **previous span's x positions are unchanged**.
- Assert glyph ids and x positions, not screenshots.
- Copy font loading from `harfbuzz.test.ts`; do not edit that file. This plan copies loading from `font-fallback.test.ts` instead (same wasm + Noto fixtures) so `harfbuzz.test.ts` stays untouched.

Challenger: “A span size change does not move the previous span.”

### three.js r187 has no rich-span concept

fourJS does not pin a three.js `Text` rich-run API. r187 core `TextGeometry` / `Text` add-ons take one string, one font, one size. `CSS2DObject` is a DOM node, not a span model. Troika-three-text is not in the r187 core bundle and is not an oracle for this repo.

**Therefore this packet is a fourJS §56 feature, not an r187 export comparison.** Ledger delta 0. (Finding F19: keep this stance. Trace the parity-plan bullets to the tests in Tasks 2–4.)

### Oracle

There is no three.js bit-oracle. Every span test compares against a **no-spans baseline**: the same string, atlas, and options **without** a `spans` property.

1. **Bit-identical when there is nothing to style.** For each fixture below, these three calls return deep-equal `TextLayout` values, and no quad has an own `color` property (`Object.hasOwn(quad, "color") === false`):
   - options with `spans` omitted
   - the same options with `spans: undefined`
   - the same options with `spans: []`
     Fixtures (all existing behavior, no new golden files): bitmap `"Hi\n!"` with `size` and `letterSpacing` from `text.test.ts`; bitmap wrapped line from `wrapping.test.ts` (`wrapWidth` set); `IdentityShapingEngine` on `"AB"`; HarfBuzz Latin `"Hi"` with `direction: "ltr"`; HarfBuzz `"\u0628\u0627 Hello"` with `fontIds` and **no** `paragraphBidi` property after `import "../src/harfbuzz/index.js"` (that module calls `registerDefaultParagraphBidi`). Compare full `width`, `height`, `lineCount`, and every quad field.
2. **Prefix stability.** Layout once with no `spans`. Layout again with a span that changes only a **suffix** (later logical range). For every quad whose `cluster` is in the unchanged logical prefix (bitmap: whose source UTF-16 index is in that prefix — bitmap quads still have no `cluster`; pair them by emission order within the prefix, which is code-point order):
   - `x0`, `y0`, `x1`, `y1` equal the baseline quad when the suffix change cannot affect that quad (same line, `align: "left"`, suffix `size` / `letterSpacing` / `baselineShift` / `color` / `fontId`).
   - A larger suffix **on a later line** leaves the entire earlier line's quads bit-identical, including after `wrapWidth` breaks.
3. **Line metrics.** `TextLayout.height` is the sum of per-line pitches. Pitch of a line is `max(span size on that line)`, or `options.size` when the line has no glyphs (a blank line from `\n`). `baselineShift` does **not** change pitch or `height` (ink may overflow the line box). When every span size equals `options.size` (or spans are omitted), `height === lineCount * options.size` (today's formula, `text-layout-types.ts` height doc).
4. **Alignment.** `applyAlignment` still runs after the walk and shifts a whole line by `(width - lineWidth) * factor`. Prefix stability for `align: "center"` or `"right"` is asserted on **pen positions before alignment is the wrong layer**. Assert the laid-out quads against the no-spans baseline only when the suffix change does not change that line's width (color, baselineShift). When the suffix changes line width, assert prefix quads equal baseline quads **plus the same alignment delta**: `rich.x0 - plain.x0` is identical for every quad on that line, and that delta equals the change in `(layout.width - lineWidth) * factor`. Compute line width from the pen (`x` extent of the line before alignment) by using `align: "left"` as the pen oracle in the same test, then checking center against that pen.
5. **Advances.** Changed-span advances equal `(advanceX * span.size) / 1000` on the HarfBuzz path (1000 units/em, same as `layoutShaped` today) or `entry.advance * (span.size / atlas.lineHeight)` on the identity/bitmap path. No numeric tolerance: use `toBe` on IEEE results the implementation itself produces (compare rich width of the span to `plainAdvance * (span.size / options.size)` when the plain size is `options.size`).
6. **Glyph ids (size-only).** Same font and features: HarfBuzz glyph ids for each `cluster` match the no-spans `engine.shape` of the whole paragraph. Do not compare two `engine.shape` calls that both ignore spans. Recover ids by shaping the paragraph once with the no-spans query and joining `glyph.cluster` to `quad.cluster`.

Do not introduce numeric tolerances.

### Policies the tests must lock

**Grapheme-safe ranges.** `normalizeTextSpans` calls `graphemeClusterBounds(text)`. Every span `start` and `end` must be a cluster boundary (`0` and `text.length` are boundaries). A range that splits a cluster — combining mark, ZWJ emoji, or one UTF-16 unit of a surrogate pair — throws `RangeError` (`layoutText: span ranges must start and end on grapheme cluster boundaries`). Empty spans (`start >= end`) still throw. This is what keeps a later `engine.shape` slice from re-clustering a torn grapheme (`segmentTextByFontCoverage` clusters only the slice it is given).

**Cross-span kerning and ligatures.** Each span slice is its own `engine.shape` buffer. Kerning and `liga` do **not** cross a span boundary, even when both slices share `fontId` and `features`. That is a normative limitation, not an accident. Test: HarfBuzz `"fi"` (Noto Sans, `liga: 1`) as one run versus two spans `[0,1)` and `[1,2)`. The two-span layout's second glyph `x0` must equal the pen after an independent shape of `"f"` plus the first span's trailing spacing, and must **not** be required to equal the no-spans `"fi"` layout. Assert inequality when the ligated full-string glyph count differs from the two slices; if this Noto build does not ligate `"fi"`, still assert the two-span `x0` matches the sum of per-slice advances (the policy) and leave a comment that liga-off equality is font-dependent. Do not add a new font file.

**`baselineShift` vs line ascent.** Shift is added to that glyph's quad `y0` and `y1` only. `TextLayout.height` ignores it. Test: suffix `baselineShift: 0.25` moves that quad's `y` by `0.25` and leaves `height` equal to the no-spans layout.

**Explicit `direction`.** When `options.direction` is set, layout does **not** call `shapeParagraphWithBidi` and does **not** claim UAX #9 order. It shapes each covering span with that same direction (`engine.shape` per slice, `cluster += span.start`). A test with `direction: "ltr"` on `"\u0628\u0627 Hello"` and a Latin `fontId` override asserts the Latin slice's glyph ids come from the Latin face and Arabic clusters stay on the Arabic face. It must **not** assert those `x0` values equal the automatic-bidi layout (`bidi-paragraph.test.ts` already shows forced LTR ≠ auto bidi).

**Custom `paragraphBidi`.** `ParagraphBidiShape` stays a two-argument function (do not widen the typedef). Metric-only spans (`size`, `letterSpacing`, `baselineShift`, `color`) call the custom hook **once** on the full paragraph, then the pen walk applies metrics by cluster. A span that sets `fontId` or `fontIds` throws `RangeError` (`layoutText: span font overrides require shapeParagraphWithBidi or an explicit direction`) unless the active hook is span-aware (below) or `direction` is set. One test: custom hook plus `size` on a suffix keeps the hook's glyph stream and changes only the suffix advance. One test: custom hook plus `fontId` throws, and `layoutText` is not entered twice (the throw happens before shaping).

### Span-aware bidi without importing `bidi.js` from the barrel

`text-layout-shaped.ts` must not import `bidi.ts`.

- `text-layout-support.ts` exports `bindShapeSpanCuts(query: ShapeQuery, cuts: readonly SpanCut[] | undefined): void` and `readShapeSpanCuts(query: ShapeQuery): readonly SpanCut[] | undefined`, backed by a `WeakMap`. `layoutShaped` binds cuts before the hook call and clears them in `finally`.
- `SpanCut` is `{ start, end, fontId?, fontIds? }` (no metrics). It lives in `text-layout-types.ts`.
- `shapeParagraphWithBidi` is assigned `spanAware: true` via `Object.assign` (no assertion cast). `layoutShaped` detects it with `"spanAware" in hook && hook.spanAware === true`.
- When any covering span sets `fontId` or `fontIds` and `direction` is omitted: if the hook is span-aware, bind cuts and call the hook once on the **full** paragraph text; `shapeParagraphWithBidi` still runs `resolveParagraphLevels` on that full string, then splits each level-run on the cuts and shapes each intersection with that cut's font chain. If the hook is not span-aware, throw the `RangeError` above.
- When spans are metric-only, do **not** bind cuts. The hook sees today's query.
- `registerDefaultParagraphBidi(shapeParagraphWithBidi)` stays as #1411a wrote it. The extra `spanAware` own property does not change the call signature.

`shapeParagraphWithBidi(engine, query)` when `readShapeSpanCuts(query)` is undefined is today's function body (`bidi.ts` level-run map). There is no new export named `shapeExplicit`. The explicit-direction loop is a local function inside `layoutShaped` (for example `shapeCoveringSpans`).

### Per-span spacing and wrap (named API change)

`wrapToWidth` today takes one `spacing` and adds it between every pair (`line-break.ts`). That cannot express per-span `letterSpacing`.

**API change:** `Wrappable` gains an optional `trailingSpacing?: number`. `wrapToWidth` inserts `line[i].trailingSpacing ?? spacing` between item `i` and the next item on that line (the `measure` helper and the `extra` / `width +=` sites). Callers that omit `trailingSpacing` stay bit-identical. Do not add a second wrap function.

`ShapedWrapItem` and the bitmap wrap item set `trailingSpacing` from the span that owns the glyph just placed (the left item in LTR visual order; the item that was just consumed). Spacing is never added before the first glyph of a line. A spacing change on glyph N cannot rewrite glyph N−1's `x0`.

`emitLine` (`text-layout-shaped.ts`, the direction-run loop that currently does `runWidth += spacing`, `(g.offsetX * size) / 1000`, and `atlas.descent * scale` with one `scale`) must use **that item's** `size`, `trailingSpacing`, and `baselineShift`:

- Identity advance: `entry.advance * (item.size / atlas.lineHeight)`.
- HarfBuzz advance: `(g.advanceX * item.size) / 1000`.
- `offsetX` / `offsetY` scale by `item.size`, not `options.size`.
- Quad vertical extent: `ascent` / `descent` / cell width use `item.size / atlas.lineHeight`. Bearing uses `scaledLeftBearing(atlas, item.size / atlas.lineHeight)`.
- `y` origin: `baseline + item.baselineShift + scaled offsetY`.
- After the line, `baseline -= maxSizeOnLine` (not `options.size`). Returned `height` is the sum of those pitches.
- `color` is copied onto the quad only when the span set it. Freeze objects must not gain an own `color` key otherwise.

The bitmap unwrapped loop (`for (const char of text)` in `layoutText`) and `layoutIdentityWrapped` use the same rules. Track a UTF-16 cursor: start at `0`, and after each code point add `char.length` (a supplementary character is two UTF-16 units). Look up the span with `spanIndexForUtf16` (below). `\n` drops the baseline by the max size of the line just finished (or `options.size` if it had no glyphs). `\r` is still skipped for drawing and still consumes its UTF-16 unit.

### What a span is

A **rich span** is a half-open UTF-16 range `[start, end)` over the same `text` string passed to `layoutText`, plus optional overrides. Omitted fields inherit `TextLayoutOptions`.

Do **not** add `weight` or `fontStyle`. They do not change layout; callers who want another face pass `fontId` / `fontIds`. Do **not** add `spanIndex` or `glyphId` on `TextQuad`.

```ts
/** One styled UTF-16 range over `layoutText`'s `text`. */
export interface TextSpan {
  /** Inclusive UTF-16 index. Must be a grapheme-cluster boundary. */
  readonly start: number;
  /** Exclusive UTF-16 index. Must be a grapheme-cluster boundary. */
  readonly end: number;
  /** World units per line for glyphs in this span; inherits `TextLayoutOptions.size`. */
  readonly size?: number;
  /** Extra world units inserted after each glyph of this span (before the next glyph on the line). */
  readonly letterSpacing?: number;
  /**
   * World-unit offset added to this span's quad y. Positive is +Y (up, §7a).
   * Does not change line pitch or `TextLayout.height`.
   */
  readonly baselineShift?: number;
  /** Overrides `TextLayoutOptions.fontId` for shaping this slice. Requires a shaper. */
  readonly fontId?: string;
  /**
   * Overrides `TextLayoutOptions.fontIds` for this slice.
   * When set, `fontIds[0]` must equal this span's effective `fontId`
   * (`resolveShapeFontIds`). Requires a shaper.
   */
  readonly fontIds?: readonly string[];
  /**
   * Recorded on each non-blank quad as `TextQuad.color`.
   * Linear RGBA in 0…1. Layout does not tint atlas texels.
   */
  readonly color?: readonly [number, number, number, number];
}

/** Font slice passed through the span-cut channel. Not a public layout field. */
export interface SpanCut {
  readonly start: number;
  readonly end: number;
  readonly fontId?: string;
  readonly fontIds?: readonly string[];
}
```

`TextLayoutOptions` gains:

```ts
  /**
   * Optional rich spans (§56). Omitted, `undefined`, and `[]` are bit-identical
   * to a layout without spans. Ranges must be finite integers,
   * `0 ≤ start < end ≤ text.length`, non-overlapping, and aligned to
   * `graphemeClusterBounds`. Uncovered UTF-16 units inherit paragraph options.
   */
  spans?: readonly TextSpan[];
```

`TextQuad` gains optional `color` as in the previous plan draft. `TextLayout.height` JSDoc becomes: total height in world units. With no span size overrides this is `lineCount * size`. With span sizes it is the sum of each line's max span size (`options.size` for a line with no glyphs). `baselineShift` is not included.

`text-layout.ts` module header example (`layout.height; // 1 — 2 lines × 0.5`) stays valid for uniform size. Add one sentence that mixed span sizes sum per-line maxima instead.

### Pipeline (shaped)

Keep the #1411a order: **bidi on the full paragraph, then shape slices, then pen walk**.

1. `normalizeTextSpans(text, options.spans)` → covering list (gaps filled with an implicit span that has no overrides).
2. Build items from the shaped glyphs. Attach the covering span that contains `g.cluster` (paragraph-local). Set `advance` from that span's size **before** wrap. Set `trailingSpacing` from that span's `letterSpacing` (inherit paragraph `letterSpacing`).
3. `wrapToWidth(items, wrapWidth, spacing)` so a larger advance or a larger trailing spacing wraps earlier. Line pitch uses max size on the wrapped line.
4. `emitLine` as specified above. `applyAlignment` unchanged.

Font fallback is unchanged inside the engine: a span `fontIds` longer than one element still goes through `segmentTextByFontCoverage` on **that slice only**. Because the slice is grapheme-aligned, the cluster walk matches the full-string boundaries inside the slice.

`fontId` / `fontIds` on a span **without** `options.shaper` throw `RangeError` (`layoutText: span font overrides require a shaper`).

### Pipeline (bitmap / no shaper)

Same covering spans for `size`, `letterSpacing`, `baselineShift`, `color`. When `options.spans` is omitted, `undefined`, or `[]`, both paths stay bit-identical to current output (same freeze shape: no `color` own-property).

### Color

Layout **records** `TextQuad.color`. It does not change UVs or atlas pixels. `Text` in `packages/fourjs/src/text-node.ts` stays single-tint. Wiring vertex colors is out of scope (would grow ui-demo).

### ui-demo budget (69.4 kB, no raise)

Headroom after #1411b is **427 bytes** (68973 measured vs 69400 limit; `CHANGELOG.md`). `layoutText` / `layoutShaped` / `text-layout-support.ts` are already on the ui-demo graph, so new span bytes are not tree-shaken.

Budget plan, in order, stop when `bun run ui-demo:build && bun run size` reports ui-demo gzip **≤ 69400**:

1. Land the feature with the shared helpers below (one normalizer, one `spanIndexForUtf16`, `trailingSpacing` on the existing `wrapToWidth`). No second wrap, no `spans.ts`, no `@fourjs/math` `Color`, no `bidi-classes` import from layout, no `weight` / `fontStyle` strings.
2. If over budget, shorten `RangeError` messages and avoid extra closures inside `emitLine` (straight-line item fields). Re-measure.
3. If still over, keep the no-span path as the current loops selected by `covering.length === 1 && !hasOverride(covering[0])` so the hot path does not allocate per glyph, and make the span branch call those loops only when needed. Both branches still ship in the bundle; the win is fewer bytes of duplicated arithmetic, not tree-shaking. Re-measure.
4. If still over, do **not** raise `.size-limit.json`, do **not** drop grapheme checks, and do **not** dynamically import `bidi.js` into the bitmap barrel. Stop and report the measured gzip. The implementer does not get to widen the budget.

`graphemeClusterBounds` is imported from `text-layout-support.ts` (the bitmap barrel already depends on `@fourjs/core`). That is an accepted size cost inside the 427-byte headroom. Record the measured ui-demo gzip **before and after** in `CHANGELOG.md` (byte delta, not only the limit).

No other example budget may rise.

### Non-goals

- Synthetic bold/italic, underline, strikethrough, background, link, font-family name strings, `weight`, `fontStyle`.
- Cross-span kerning and ligatures (policy above).
- `baselineShift` growing the line box.
- UAX #9 when `direction` is explicit.
- `Text` / `Label` node API for spans. Vertex colors.
- Word spacing, vertical alignment, caret/selection.
- Text on a path (#1411d). AUDIT-120 wording. New Unicode tables.

---

## Reuse map

| Step                      | Existing symbol                                                                                         | File                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Public layout entry       | `layoutText`, `layoutIdentityWrapped`                                                                   | `packages/text/src/text-layout.ts`                               |
| Shaped pen walk           | `layoutShaped`, `emitLine` (local)                                                                      | `packages/text/src/text-layout-shaped.ts`                        |
| Alignment / bidi hook     | `applyAlignment`, `paragraphBidiHook`, `registerDefaultParagraphBidi`, `scaledLeftBearing`              | `packages/text/src/text-layout-support.ts`                       |
| Wrap                      | `wrapToWidth`, `Wrappable`, `canBreakAfter`, `canBreakBefore`                                           | `packages/text/src/line-break.ts`                                |
| Grapheme bounds           | `graphemeClusterBounds`                                                                                 | `packages/text/src/grapheme-cluster.ts`                          |
| Option types              | `TextLayoutOptions`, `TextQuad`, `TextLayout`, `ParagraphBidiShape`                                     | `packages/text/src/text-layout-types.ts`                         |
| Paragraph bidi            | `shapeParagraphWithBidi`, `resolveParagraphLevels`, `logicalIndicesInVisualOrder`                       | `packages/text/src/bidi.ts`                                      |
| Fallback segmentation     | `segmentTextByFontCoverage`, `resolveShapeFontIds`                                                      | `packages/text/src/font-coverage-segment.ts`, `shaping-types.ts` |
| HarfBuzz                  | `HarfBuzzShapingEngine.shape`, `#shapeSingleFont`                                                       | `packages/text/src/harfbuzz/harfbuzz-shaping-engine.ts`          |
| Identity engine           | `IdentityShapingEngine` (UTF-16 `cluster` steps by `char.length`)                                       | `packages/text/src/identity-shaping.ts`                          |
| Atlas lookup              | `entryFor` inside `layoutShaped`                                                                        | `text-layout-shaped.ts`                                          |
| Default bidi registration | `registerDefaultParagraphBidi(shapeParagraphWithBidi)`                                                  | `packages/text/src/harfbuzz/index.ts`                            |
| Font bytes                | `tests/fixtures/fonts/NotoSans-Regular.ttf`, `NotoSansArabic-Regular.ttf`                               | same as #1411a/b                                                 |
| Test templates            | `bidi-paragraph.test.ts`, `font-fallback.test.ts`, `bidi-challenger-layout.test.ts`, `wrapping.test.ts` | `packages/text/tests/`                                           |

**New helpers, same files:** `normalizeTextSpans` and `spanIndexForUtf16(covering, utf16Index)` in `text-layout-support.ts`. Both bitmap walks and the shaped item loop call `spanIndexForUtf16`. Do not walk spans ad hoc in `text-layout.ts`.

**New tests only:** `packages/text/tests/rich-span.test.ts` and `packages/text/tests/rich-span-challenger.test.ts`.

`packages/text/src/index.ts` re-exports the type `TextSpan` next to `TextLayoutOptions`. No new runtime entry. `text-layout.ts` already re-exports layout types; add `TextSpan` there too.

---

## File map

| File                                               | Role                                                                         |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/text/src/text-layout-types.ts`           | `TextSpan`, `SpanCut`, `spans` on options, `TextQuad.color`, height JSDoc    |
| `packages/text/src/text-layout-support.ts`         | `normalizeTextSpans`, `spanIndexForUtf16`, span-cut WeakMap                  |
| `packages/text/src/line-break.ts`                  | `Wrappable.trailingSpacing`; `wrapToWidth` reads it                          |
| `packages/text/src/bidi.ts`                        | `shapeParagraphWithBidi` reads span cuts and splits level-runs; `spanAware`  |
| `packages/text/src/text-layout-shaped.ts`          | Per-item size, trailing spacing, baseline, color; local `shapeCoveringSpans` |
| `packages/text/src/text-layout.ts`                 | Bitmap pen + wrap use the same span metrics and UTF-16 cursor                |
| `packages/text/src/index.ts`                       | Re-export `TextSpan`                                                         |
| `packages/text/tests/rich-span.test.ts`            | Acceptance tests                                                             |
| `packages/text/tests/rich-span-challenger.test.ts` | Mutation / negative oracles                                                  |
| `packages/fourjs/src/text-node.ts`                 | **Do not change**                                                            |

`ShapeQuery` / `ShapingEngine` / `ParagraphBidiShape` stay as they are. Span font override is “call `shape` again with a different `fontId` / `fontIds`”, not a new engine method.

---

### Task 1: Span types, grapheme normalizer, trailing spacing

**Files:**

- Modify: `packages/text/src/text-layout-types.ts`
- Modify: `packages/text/src/text-layout-support.ts`
- Modify: `packages/text/src/line-break.ts`
- Modify: `packages/text/src/index.ts` (type re-export)
- Modify: `packages/text/src/text-layout.ts` (type re-export only in this task)
- Test: `packages/text/tests/rich-span.test.ts` (create)

**Interfaces:**

- Consumes: `graphemeClusterBounds`, `Wrappable`, `TextLayoutOptions`.
- Produces: `TextSpan`, `normalizeTextSpans(text, spans) → readonly TextSpan[]`, `spanIndexForUtf16`, `wrapToWidth` honoring `trailingSpacing`.

- ~~**Step 1: Write failing normalizer and wrap tests**~~

Create `packages/text/tests/rich-span.test.ts`:

- Omitted spans on `"AB"` → one covering span `{ start: 0, end: 2 }`. Empty string → frozen empty array.
- Gap fill: `"ABCD"` with `{ start: 1, end: 3, size: 2 }` → three spans, overrides kept on the middle one.
- Overlap throws `RangeError` (including overlap that appears only after sort: `[2,4)` then `[0,3)`).
- Inverted, past-the-end, and non-integer indices throw `RangeError`.
- Lone surrogate split: text `"\u{1F600}"` (length 2) with `{ start: 0, end: 1 }` throws the grapheme-boundary `RangeError`. `{ start: 0, end: 2 }` is accepted.
- Combining mark: `"e\u0301"` with `{ start: 0, end: 1 }` throws. The whole cluster is accepted.
- `spanIndexForUtf16` returns the covering span for an index inside the middle span and for the last unit of a supplementary character.
- `wrapToWidth` with two items, `trailingSpacing: 5` on the first and paragraph `spacing` `0`, `wrapWidth` between `advance0+5` and `advance0+advance1`, puts them on different lines. The same items without `trailingSpacing` and `spacing: 0` stay on one line. Existing wrap tests must stay green (omitted `trailingSpacing` uses `spacing`).

- ~~**Step 2: Run; expect FAIL**~~

Run: `bunx vitest run packages/text/tests/rich-span.test.ts`

Expected: FAIL resolving `normalizeTextSpans`.

- ~~**Step 3: Implement**~~

Implement `normalizeTextSpans` as in the design (integer checks, `size` finite and `> 0` when set, `letterSpacing` finite when set, `baselineShift` finite when set, color length 4 and each channel finite in `0…1`). Build a `Set` of boundaries from `graphemeClusterBounds` plus `0` and `text.length` when the bounds list is empty for `""`. Reject `start` / `end` not in that set **after** the integer range check.

Sort by `start`, reject overlap (`span.start < cursor`), fill gaps with frozen `{ start, end }` only.

`spanIndexForUtf16`: binary search the covering list; throw if the index is outside (caller bug).

`wrapToWidth`: replace each use of the paragraph `spacing` **between** items with the previous item's `trailingSpacing ?? spacing`. The first item on a line still adds no leading space.

Re-export `type { TextSpan }` from `text-layout.ts` and `index.ts`.

Update `TextLayout.height` JSDoc in this task even though the sum lands in Task 2, so the type and the behavior commit together before tests depend on it. Task 2 implements the sum.

- ~~**Step 4: Re-run; expect PASS**~~

Run: `bunx vitest run packages/text/tests/rich-span.test.ts packages/text/tests/wrapping.test.ts`

- ~~**Step 5: Commit**~~

```bash
git add packages/text/src/text-layout-types.ts packages/text/src/text-layout-support.ts packages/text/src/line-break.ts packages/text/src/text-layout.ts packages/text/src/index.ts packages/text/tests/rich-span.test.ts
git commit -m "feat(text): add grapheme-aligned TextSpan normalizer (#1411c)"
```

---

### Task 2: Bitmap and shaped metrics, real no-spans oracle

**Files:**

- Modify: `packages/text/src/text-layout.ts`
- Modify: `packages/text/src/text-layout-shaped.ts`
- Test: `packages/text/tests/rich-span.test.ts`

**Interfaces:**

- Consumes: `normalizeTextSpans`, `spanIndexForUtf16`, `trailingSpacing`.
- Produces: `layoutText` applies `size`, `letterSpacing`, `baselineShift`, `color` on bitmap and shaped paths. Font overrides still throw until Task 3 (if `fontId` is set and a shaper is present, Task 2 may ignore font and Task 3 must not leave that hole — implement the `RangeError` for font overrides **without** a shaper in Task 2, and with a shaper apply font in Task 3; until Task 3, a shaper plus `fontId` may throw `RangeError` with the Task 3 message so Task 2 tests do not pass a font override).

- ~~**Step 1: Write failing layout tests**~~

Append to `rich-span.test.ts`:

**Bit-identical matrix** (oracle item 1): for bitmap `"Hi\n!"` `{ size: 0.5, letterSpacing: 0.1 }`, bitmap with `wrapWidth` small enough to wrap `"Hello world"` (copy the measure style from `wrapping.test.ts`), and `IdentityShapingEngine` on `"AB"`: `layoutText` with spans omitted, `spans: undefined`, and `spans: []` are deep-equal, and `Object.hasOwn(quad, "color")` is false for every quad. This is a comparison against the no-spans call, not two identical option objects.

**Prefix, bitmap:** `"AB"`, no spans vs `{ start: 1, end: 2, size: 2 }`. Quad 0 `x0,y0,x1,y1` bit-identical. Quad 1 `x0` bit-identical (spacing still added after glyph 0). Quad 1 width is double. `height` stays `1` (same line, max size is 2 — **expect height 2**, not 1). State that in the assertion: same-line larger suffix changes `height` to `max(1, 2)` and does **not** change the first quad's corners.

**Later line:** `"AB\nC"` with the larger size only on `"C"`. Line 1 quads bit-identical to the no-spans baseline including `y`. `height === 1 + 2`.

**Uniform size:** spans `[{ start: 0, end: text.length, size: options.size }]` on a two-line string → `height === lineCount * size` and full layout deep-equals the no-spans baseline.

**Letter spacing:** `"ABC"`, span on the last character with `letterSpacing: 0.5`, paragraph spacing `0`. First two quads bit-identical to baseline. Third `x0` equals baseline `x0` plus `0` from the previous span (previous span spacing is `0`) — the extra `0.5` is after the third glyph, so it changes `width` but not the third `x0`. A second case: larger `letterSpacing` on the **first** span increases the second glyph's `x0` by that difference and leaves the first glyph's `x0` unchanged. `wrapWidth` between the two advances forces a break; the first line's quad matches the unwrapped first glyph.

**baselineShift:** second glyph `y0`/`y1` move by `0.25`; first quad unchanged; `height` equals the no-spans `height`.

**color:** own property only on the styled quad; `toEqual` the tuple; the other quad fails `Object.hasOwn(..., "color")`.

**Alignment:** Use two lines, `"WW\nA"`, and a larger `size` only on `"A"`. With `align: "left"`, the `"WW"` quads match the no-spans left layout (same pen, same corners). With `align: "center"`, the `"WW"` quads match the no-spans center layout: that line's pen width did not change, and `applyAlignment` shifts a line by `(layout.width - linePen) * 0.5`. If the enlarged `"A"` changes `layout.width`, this assertion still holds only when `"WW"` remains the widest line — pick a `size` on `"A"` that stays narrower than `"WW"` so block width is unchanged and the center shift is identical. Also assert a color-only suffix on a one-line string with `align: "center"`: every quad corner matches the no-spans center layout (line width unchanged). Do not compare center-aligned `x0` to a left-aligned `x0` and call that prefix stability.

**UTF-16:** `"A\u{1F600}B"` with a span covering only the emoji `[1, 3)` and `size: 2`. The `"A"` quad matches the no-spans `"A"` quad. The emoji quad width is double the no-spans emoji quad. `"B"` `x0` matches the no-spans `"B"` `x0` plus the extra emoji advance (size changed the emoji, so `"B"` **moves** — it is not in the unchanged prefix). Assert `"B"` `x0` equals no-spans `"A"` advance + double the emoji advance (paragraph spacing 0).

**Shaped identity:** `IdentityShapingEngine`, same `"AB"` size prefix test, compare `cluster` as well as `x0`.

**Empty:** `""` with `spans: []` → width 0, height 0, lineCount 0.

- ~~**Step 2: Run; expect FAIL**~~

Run: `bunx vitest run packages/text/tests/rich-span.test.ts`

Expected: FAIL because `spans` is ignored.

- ~~**Step 3: Implement both pen walks**~~

Bitmap: UTF-16 cursor + `spanIndexForUtf16`. Per-glyph scale, trailing spacing after the glyph, baseline shift on `y` only, color own-property only when set. Line drop uses max size on that line. Wrapped bitmap items carry `advance`, `trailingSpacing`, `size`, `baselineShift`, `color`, and the atlas entry.

Shaped: same item fields. `emitLine` uses per-item size and `trailingSpacing ?? spacing` at every current `spacing` site (run width, RTL cursor, LTR cursor, and the boundary between direction runs). Do not leave a global `scale` in the quad math. `height` is the sum of line pitches. No-span covering (single implicit span, no overrides) must use the same numbers as today, including `height: lineCount * size`.

Preserve freeze shape: no `color` own-property when unset.

- ~~**Step 4: Re-run; expect PASS**~~

Run: `bunx vitest run packages/text/tests/rich-span.test.ts packages/text/tests/text.test.ts packages/text/tests/wrapping.test.ts packages/text/tests/shaped-layout-public-usage.test.ts`

Expected: PASS. Existing tests are the no-spans baseline.

- ~~**Step 5: Commit**~~

```bash
git add packages/text/src/text-layout.ts packages/text/src/text-layout-shaped.ts packages/text/tests/rich-span.test.ts
git commit -m "feat(text): apply per-span size, spacing, baseline, and color (#1411c)"
```

---

### Task 3: Bidi cuts, explicit direction, HarfBuzz font and glyph ids

**Files:**

- Modify: `packages/text/src/bidi.ts`
- Modify: `packages/text/src/text-layout-support.ts` (span-cut WeakMap)
- Modify: `packages/text/src/text-layout-shaped.ts`
- Test: `packages/text/tests/rich-span.test.ts`
- Test: `packages/text/tests/rich-span-challenger.test.ts` (create)

**Interfaces:**

- Consumes: `shapeParagraphWithBidi(engine, query)` as on main when no cuts are bound.
- Produces: the same function reads `readShapeSpanCuts` and sets `spanAware`. `ParagraphBidiShape` stays two parameters.

- ~~**Step 1: Write failing bidi, font, and challenger tests**~~

Copy wasm and font loading from `packages/text/tests/font-fallback.test.ts`. Import `../src/harfbuzz/index.js` so registration runs.

**Default hook, no `paragraphBidi` property.** Text `"\u0628\u0627 Hello"`, `fontId` Arabic, `fontIds: [arabic, latin]`. No-spans baseline vs a span on the Latin slice only (`start` at the `"H"`, through `text.length`) with `size: 2` and `fontId: latin` (single-font slice). Arabic quads, matched as a **set** of `cluster` → `x0,y0,x1,y1` (sort by `cluster`, not by quad index), equal the baseline. Latin quads have the same clusters and the same first visual `x0` as the baseline Latin run; later Latin advances scale by 2. `height` is `max(1, 2)` for the one line.

**Arabic-only size span** on `"\u0628\u0627"` of `"\u0628\u0627 Hello"`: Latin `cluster` → corners equal the baseline (they sit on the left; Arabic size growth changes Arabic advances and may change line width). Assert Latin by cluster set. Do not assume quad[0] is Latin.

**Digits:** `"\u0628\u0627 42"` with a size span on `"42"` only. Clusters of the Arabic letters match baseline `x0`. Assert by cluster, not index.

**Glyph ids:** Latin `"Hi"`, `direction: "ltr"`, size span on the second character only. Build a `Map` from `cluster` to `glyphId` via one no-spans `engine.shape` of `"Hi"`. Every layout quad's `cluster` is in that map (the layout did not change glyph choice). First quad `x0` equals the no-spans layout. This is the layout correlation, not a second unused `engine.shape`.

**Explicit direction footgun:** same Arabic+Latin string, `direction: "ltr"`, Latin span sets `fontId: latin`. Assert Latin clusters' glyphs resolve with the Latin font (shape the Latin slice alone and compare `glyphId`s at shifted clusters) and Arabic clusters match an Arabic-only shape of the Arabic slice. Assert the rich `x0` sequence is **not** deep-equal to the automatic-bidi no-spans layout (forced LTR). If a font build happens to produce equal `x0`s, assert `direction: "ltr"` quads' cluster order differs from the auto-bidi quad order instead — pick the assertion that fails on `main`'s known difference (`bidi-paragraph.test.ts` forced-LTR case). Do not claim bidi correctness.

**Custom hook, metric-only:** pass `paragraphBidi` that delegates to `shapeParagraphWithBidi` but is a **different function** (not span-aware). Suffix `size: 2` on `"Hi"` with `direction` omitted. Prefix `x0` matches. Hook is invoked (count calls === 1). Full paragraph text is the query text.

**Custom hook, font override:** the same wrapper plus `fontId` throws `RangeError` matching `span font overrides require shapeParagraphWithBidi or an explicit direction`. Call count stays 0.

**Span `fontIds` on the Latin slice** while the paragraph chain is Arabic-primary (the `font-fallback.test.ts` pattern). Latin code points use the Latin face; a following Arabic letter outside the span still uses the paragraph chain. Grapheme reject already covered in Task 1; add one layout-level test that the normalizer error surfaces from `layoutText` (not only from a direct normalizer call) for `"e\u0301"` split at 1.

**Kerning / liga policy:** `"fi"`, Noto Sans, `features: { liga: 1 }`, `direction: "ltr"`, two spans `[0,1)` `[1,2)` with no metric overrides. Second glyph `x0` equals the first slice's advance (from a one-character `engine.shape` of `"f"` scaled by `size`) and does not have to equal the no-spans `"fi"` layout. Assert the policy equality with `toBe`. Assert `not.toEqual` against the no-spans layout when glyph counts differ.

**Challenger file** `rich-span-challenger.test.ts`:

- A wrong pen that added the second span's size onto the first glyph would fail the `"AB"` prefix `x0`/`x1` test (keep the assertion here too, bitmap and HarfBuzz).
- `normalizeTextSpans` overlap after sort throws.
- Mixed sizes on line 1 of `"A\nBC"` (`"C"` larger): `height === sizeA + max(sizeB, sizeC)`, and line 1's `y` positions differ from a buggy `lineCount * options.size` implementation. Compare to the no-spans baseline's line-0 quads (bit-identical).
- `spans: []` vs omitted on the HarfBuzz Arabic/Latin fixture: full layout deep-equal, no `color` own-property.

- ~~**Step 2: Run; expect FAIL**~~

Run: `bunx vitest run packages/text/tests/rich-span.test.ts packages/text/tests/rich-span-challenger.test.ts`

Expected: FAIL on font slice or glyph-id correlation.

- ~~**Step 3: Implement cuts and the explicit-direction loop**~~

`bindShapeSpanCuts` / `readShapeSpanCuts` / clear in `finally`.

`shapeParagraphWithBidi`: if cuts are present, for each existing level-run intersect covering cuts, `text.slice(lo, hi)`, `engine.shape` with that cut's `fontId` / `fontIds` and the run direction, add `lo` to `cluster`, reverse RTL glyphs per piece as today, order pieces by `logicalToVisual[piece.start]`. Cuts must cover the run (the normalizer's covering list does). If cuts are absent, keep the current body.

Set `spanAware` with `Object.assign` on the exported function. No cast.

`layoutShaped`:

- `direction` set: local `shapeCoveringSpans` loops covering spans, `engine.shape` each slice, remaps clusters. Fallback stays inside `HarfBuzzShapingEngine.shape`.
- `direction` omitted and any span has `fontId` or `fontIds`: require span-aware hook or throw. Bind cuts for the call.
- `direction` omitted and metric-only: call the hook with no cuts.

Do not import `bidi.ts` from `text-layout-shaped.ts` or `text-layout.ts`. `bidi.ts` may import `readShapeSpanCuts` from `text-layout-support.ts`.

Per-span `letterSpacing` on an RTL/LTR boundary: Arabic span spacing and Latin span spacing in `"\u0628\u0627 Hello"` (space is its own cluster). Assert the Latin block's first glyph `x0` differs from the no-spans layout by the Arabic span's extra trailing spacing summed across Arabic glyphs, with `toBe`.

- ~~**Step 4: Re-run; expect PASS**~~

Run: `bunx vitest run packages/text/tests/rich-span.test.ts packages/text/tests/rich-span-challenger.test.ts packages/text/tests/bidi-paragraph.test.ts packages/text/tests/font-fallback.test.ts packages/text/tests/bidi-challenger-layout.test.ts packages/text/tests/font-fallback-challenger.test.ts`

Expected: PASS. No-span bidi tests stay bit-identical.

- ~~**Step 5: Commit**~~

```bash
git add packages/text/src/bidi.ts packages/text/src/text-layout-support.ts packages/text/src/text-layout-shaped.ts packages/text/tests/rich-span.test.ts packages/text/tests/rich-span-challenger.test.ts
git commit -m "feat(text): shape rich spans on UAX #9 boundaries (#1411c)"
```

---

### Task 4: Regression, size budget, tracking docs

**Files:**

- Modify: `TODO.md`, `MEMORY.md`, `CHANGELOG.md` only (not `AUDIT-120.md`)
- Do not modify: `.size-limit.json`, `tools/size-budgets.mjs`

- ~~**Step 1: Package tests**~~

Run: `bun run test --filter @fourjs/text`

Expected: PASS. No `.skip`.

- ~~**Step 2: ui-demo gzip**~~

Follow the budget plan in this document. Record measured bytes.

Run: `bun run ui-demo:build && bun run size`

Expected: ui-demo gzip **≤ 69.4 kB** (≤ 69400). Do not edit the limit. No other example budget may rise.

- ~~**Step 3: Graph cycles**~~

Run: `bun run graph:check`

Expected: `runtimeCircularDeps` 0; `typeOnlyCircularDeps` not increased. Confirm the bitmap barrel graph does not include `bidi.js`.

- ~~**Step 4: Tracking files**~~

`CHANGELOG.md` Unreleased: `#1411c` span API (`TextSpan`, `spans`, `TextQuad.color`, `Wrappable.trailingSpacing`), grapheme-aligned ranges, no cross-span kerning, ui-demo gzip before → after (still ≤ 69.4 kB), ledger 0, `Part of #1411`.

`MEMORY.md` append-only: spans are grapheme-aligned UTF-16 ranges; bidi on the full paragraph via span cuts on the registered hook; explicit `direction` does not run UAX #9; custom hooks get metric-only spans; fallback inside each slice; color is recorded not drawn; `baselineShift` does not change `height`; `Text` node unchanged.

`TODO.md`: note #1411c landed; #1411d still open.

- ~~**Step 5: Commit**~~

```bash
git add TODO.md MEMORY.md CHANGELOG.md
git commit -m "docs: record #1411c rich spans (Part of #1411)"
```

---

## Acceptance criteria

- `rich-span.test.ts` and `rich-span-challenger.test.ts` exist and are not skipped.
- Omitted `spans`, `spans: undefined`, and `spans: []` deep-equal the no-spans `layoutText` on bitmap, wrapped, identity, and HarfBuzz fixtures, with no `color` own-property.
- A larger second span does not change the first span's quad corners (`x0,y0,x1,y1`) for bitmap, identity, and HarfBuzz, `align: "left"`.
- Same-line max size and a larger later line update `height` to the sum of per-line maxima; uniform size keeps `height === lineCount * size`; `baselineShift` does not change `height`.
- Center alignment: an unchanged line stays bit-identical when another line's span changes width.
- Per-span `letterSpacing` participates in `wrapToWidth` through `trailingSpacing`.
- Grapheme-splitting spans (surrogate half, combining mark) throw from `layoutText`.
- Glyph ids for a size-only span match the no-spans shape, joined by `cluster`.
- Arabic/Latin with the **default** registered hook (no `paragraphBidi` property): Arabic clusters keep baseline geometry when only Latin changes; assertions use cluster sets.
- Explicit `direction: "ltr"` plus a font span does not claim automatic-bidi positions.
- Custom `paragraphBidi` works for metric-only spans and throws on `fontId` overrides.
- Two-span `"fi"` follows per-slice advances, not cross-span `liga`.
- ui-demo limit remains **69.4 kB**; CHANGELOG records the measured delta.
- PR body contains `Part of #1411` and does not contain `Fixes` / `Closes` / `Resolves`.
- `docs/AUDIT-120.md` unchanged.

## API changes this plan requires

| Change                                                                           | Where                                                                      |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `TextSpan`, `TextLayoutOptions.spans`, `TextQuad.color`, `SpanCut`               | `text-layout-types.ts` (exported: `TextSpan` only, plus `color` / `spans`) |
| `Wrappable.trailingSpacing?: number` and `wrapToWidth` honor it                  | `line-break.ts`                                                            |
| `normalizeTextSpans`, `spanIndexForUtf16`, span-cut WeakMap                      | `text-layout-support.ts`                                                   |
| `shapeParagraphWithBidi.spanAware === true`; optional cuts read from the WeakMap | `bidi.ts` (call signature unchanged)                                       |
| `ParagraphBidiShape`                                                             | **unchanged** (still two arguments)                                        |
| `ShapeQuery` / `ShapingEngine`                                                   | **unchanged**                                                              |
| `weight`, `fontStyle`                                                            | **not added**                                                              |

## Risks

| Risk                                | Mitigation                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------ |
| ui-demo gzip                        | Budget plan above; measure byte delta; never raise 69.4 kB                           |
| Cross-span liga/kerning             | Normative per-slice buffers; `"fi"` test                                             |
| Custom `paragraphBidi`              | Metric-only allowed; font overrides throw unless `spanAware` or explicit `direction` |
| Explicit `direction` skips UAX #9   | Documented; test must not expect auto-bidi `x0`                                      |
| `baselineShift` overflow            | Height ignores it; test locks that                                                   |
| Cluster vs visual order             | Assert maps keyed by `cluster`, not quad index                                       |
| Barrel imports `bidi.js`            | Cuts via WeakMap; `spanAware` brand; graph check                                     |
| `typeOnlyCircularDeps`              | Types only in `text-layout-types.ts`                                                 |
| #1411d conflict on `text-layout.ts` | This PR merges first                                                                 |

## Self-review

| Spec / issue item                        | Task                                 |
| ---------------------------------------- | ------------------------------------ |
| §56 rich text spans                      | 1–3                                  |
| No-spans bit-identical oracle            | 2, 3 challenger                      |
| Prefix corners, height, wrap, alignment  | 2                                    |
| `trailingSpacing` API                    | 1, 2                                 |
| `emitLine` per-item scale and spacing    | 2, 3 RTL boundary                    |
| Grapheme / UTF-16 bounds                 | 1, 2 emoji test                      |
| Arabic/Latin, default hook, cluster sets | 3                                    |
| Glyph ids joined by cluster              | 3                                    |
| Kerning/liga policy                      | 3                                    |
| Custom hook vs font override             | 3                                    |
| Explicit direction is not bidi           | 3                                    |
| ui-demo 69.4 kB with a byte delta        | 4                                    |
| No AUDIT-120 / no close #1411            | 4 + PR rules                         |
| three.js oracle                          | None — non-export; arithmetic oracle |

No TBD steps. `TextSpan`, `normalizeTextSpans`, `spanIndexForUtf16`, `trailingSpacing`, and `spanAware` are named before the tasks that use them.
