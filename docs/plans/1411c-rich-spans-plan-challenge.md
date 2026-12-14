# ~~#1411c Rich Spans — Plan Challenger Review (C-Team step 2)~~

> **Archived 2026-12-14.** The [span boundary tests](../../packages/text/tests/rich-span-challenger.test.ts) and [layout tests](../../packages/text/tests/rich-span.test.ts) supersede this pre-implementation review.
> The original instructions below are historical.

**Plan under review:** `docs/plans/1411c-rich-spans-plan.md`  
**Branch:** `cursor/1411c-rich-spans-plan-140a` (draft PR #1535, Part of #1411)  
**Reviewer role:** Adversarial plan challenge only — no implementation.  
**Code baseline:** `main` through #1411a (PR #1531) and #1411b (PR #1532); three.js r187 has no rich-span export (plan documents this correctly).

---

## Verdict (one line)

The prefix-stability `x0` oracle matches the parity-plan challenger hook and is necessary but **not sufficient** for §56 span correctness; the test matrix is thin on wrap, alignment, line metrics, surrogate/grapheme boundaries, and cross-span shaping — implementers can satisfy the written plan and still ship regressions.

---

## Findings

### F1 — Bit-identical regression test is a no-op

| Field        | Value                             |
| ------------ | --------------------------------- |
| **Severity** | High                              |
| **Topic**    | Acceptance / bit-identical output |

**Claim:** Task 2’s “bit-identical when spans are omitted” test compares two layouts with the **same** options and never passes `spans: []`, never diffs against a frozen pre-span golden, and never exercises shaped/HarfBuzz paths.

**Evidence:** Plan Task 2 Step 1 (`1411c-rich-spans-plan.md` ~410–415) calls `layoutText` twice with identical options. Current `layoutText` has no `spans` field (`packages/text/src/text-layout-types.ts` ~51–89).

**Gap:** Require at least: (1) `spans: undefined` vs `spans: []` vs omitted property; (2) shaped + wrapped fixtures from `text.test.ts` / `wrapping.test.ts` / `bidi-paragraph.test.ts`; (3) deep equality on full `TextLayout` including quad own-properties (`color` must stay absent, not `undefined`).

---

### F2 — Prefix-stability oracle ignores line metrics, wrapping, and alignment

| Field        | Value               |
| ------------ | ------------------- |
| **Severity** | High                |
| **Topic**    | Oracle completeness |

**Claim:** The plan oracle (§ “Oracle”, ~48–58) centers on `x0`/`x1` for an unchanged prefix. It does not require stable `y0`/`y1`/`height`/`lineCount` when only a **later** span changes `size` or `baselineShift` on the **same** line, does not cover `wrapWidth`, and ignores `align !== "left"` (alignment shifts entire lines after the walk — `applyAlignment` in `packages/text/src/text-layout-support.ts` ~35–58).

**Evidence:** Shaped layout today uses a single `options.size` for line pitch (`packages/text/src/text-layout-shaped.ts` ~145, ~199: `baseline -= size`, `height: lineCount * size`). Plan changes pitch to per-line `max(size)` (~187–188) without tests asserting `TextLayout.height`. Bitmap path same pattern (`packages/text/src/text-layout.ts` ~327, ~433).

**Gap:** Add oracle rows for: same-line larger suffix → unchanged prefix **quads** (all four corners); mixed sizes → `height === sum(lineMaxSize)`; wrap with a large mid-word span → earlier lines byte-identical; `align: "center"` with spans → prefix stability only meaningful **relative** to line shift (document or freeze line width first).

---

### F3 — `wrapToWidth` cannot honor per-span `letterSpacing` without API change

| Field        | Value                   |
| ------------ | ----------------------- |
| **Severity** | High                    |
| **Topic**    | Wrapping + span spacing |

**Claim:** Plan puts span-scaled `advance` on `ShapedWrapItem` before wrap (~206) but still calls `wrapToWidth(items, wrapWidth, spacing)` with one paragraph-level `spacing` (`1411c-rich-spans-plan.md` ~189; mirrored in `packages/text/src/text-layout-shaped.ts` ~189). `wrapToWidth` inserts the same `spacing` between every adjacent pair (`packages/text/src/line-break.ts` ~89–110, ~137–141).

**Evidence:** Identity wrapped path also uses one `letterSpacing` for the whole paragraph (`packages/text/src/text-layout.ts` ~395–403).

**Gap:** Extend `Wrappable` (or wrap helper) with per-item trailing spacing, or precompute edge spacing in `advance`; add tests where span A and span B use different `letterSpacing` and `wrapWidth` forces a break between them.

---

### F4 — Shaped pen walk still uses global `spacing` and `scale` inside `emitLine`

| Field        | Value                              |
| ------------ | ---------------------------------- |
| **Severity** | High                               |
| **Topic**    | Reuse / implementation hook points |

**Claim:** Task 2 says per-glyph spacing and size in `emitLine`, but the plan does not require refactoring the direction-run loop that hard-codes `spacing` and `size` (`packages/text/src/text-layout-shaped.ts` ~92–146: `runWidth += spacing`, `(g.offsetX * size) / 1000`, `atlas.descent * scale` with global `scale = size / atlas.lineHeight` at ~58–59).

**Risk:** Partial implementation updates item `advance` only; RTL runs, direction-run boundaries, and quad vertical extents stay paragraph-sized — violates plan § Pipeline step 5 (~184–187) while still passing prefix `x0` tests on simple `"AB"` Latin LTR.

**Gap:** Name concrete edit sites (`emitLine`, item building loop ~165–179) and add a HarfBuzz test with `letterSpacing` differing per span across an RTL/LTR boundary (e.g. Arabic + space + Latin from `bidi-paragraph.test.ts` ~97).

---

### F5 — Span slices break grapheme-safe font fallback at boundaries

| Field        | Value                  |
| ------------ | ---------------------- |
| **Severity** | High                   |
| **Topic**    | Per-span font fallback |

**Claim:** #1411b segments by **full-string** extended grapheme clusters (`segmentTextByFontCoverage` → `graphemeClusterBounds`, `packages/text/src/font-coverage-segment.ts` ~43–50). Plan shapes `(level-run ∩ span)` slices (`1411c-rich-spans-plan.md` ~177–179, ~609–613); each slice re-enters `HarfBuzzShapingEngine.shape` (~226–269 in `harfbuzz-shaping-engine.ts`), re-segmenting **only the slice**.

**Evidence:** `font-fallback-challenger.test.ts` ~218 documents NSM/ZWJ/emoji splits when clustering is wrong.

**Gap:** Document span ranges must align with grapheme boundaries for multi-font spans (or snap/reject); add test: primary Arabic + combining mark / ZWJ emoji with span split one UTF-16 unit off → expect `RangeError` or documented wrong output; test span `fontIds` on Latin slice while paragraph chain is Arabic-primary (`font-fallback.test.ts` ~70 pattern).

---

### F6 — Cross-span kerning and ligatures are out of oracle scope

| Field        | Value            |
| ------------ | ---------------- |
| **Severity** | Medium           |
| **Topic**    | Oracle / shaping |

**Claim:** Plan risk table mentions ligature **mid-cut** (~717) but not **boundary** kerning: independent `engine.shape` calls on adjacent slices with the same font and `liga: 1` will not apply kerning/ligatures across the slice edge (HarfBuzz buffer is per slice, `harfbuzz-shaping-engine.ts` ~185–224).

**Evidence:** No three.js r187 oracle; prefix `x0` tests on `"AB"` / `"Hi"` do not use kerning-sensitive pairs.

**Gap:** State explicit non-goal or add test with a font/feature pair where kerning across `"AV"` split as `"A"|"V"` changes `x0` of `"V"` vs unsplit — accept documented limitation.

---

### F7 — Bitmap layout indexes by code point, spans are UTF-16

| Field        | Value                   |
| ------------ | ----------------------- |
| **Severity** | Medium                  |
| **Topic**    | Span semantics / UTF-16 |

**Claim:** `TextSpan` is UTF-16 `[start, end)` (plan ~106–111). Bitmap paths iterate `for (const char of text)` (code points, `packages/text/src/text-layout.ts` ~279, ~382), and quads have **no** `cluster` on the bitmap path (`text-layout-types.ts` ~14–16).

**Evidence:** Identity shaper uses UTF-16 `cluster` steps (`identity-shaping.ts` ~41–52); bitmap walk does not.

**Gap:** Plan Task 2 “map each code point’s UTF-16 index” (~463) is underspecified for astral characters (one code point = two UTF-16 indices). Add test: string with astral + span covering only high surrogate → expect reject or document half-character styling; prefer `graphemeClusterBounds` validation for production.

---

### F8 — Normalizer does not reject spans that split clusters

| Field        | Value          |
| ------------ | -------------- |
| **Severity** | Medium         |
| **Topic**    | Span semantics |

**Claim:** `normalizeTextSpans` (plan ~312–353) checks overlap, range, and weight/fontId but not grapheme/cluster alignment.

**Evidence:** `grapheme-cluster.ts` exists for fallback; not referenced in plan reuse map (~60–74).

**Gap:** Either validate `[start,end)` against `graphemeClusterBounds(text)` or extend risk table; empty spans already rejected (`start >= end`, ~333–335).

---

### F9 — Bidi “visual prefix” oracle is untested and easy to mis-assert

| Field        | Value                        |
| ------------ | ---------------------------- |
| **Severity** | Medium                       |
| **Topic**    | Bidi reordering across spans |

**Claim:** Plan oracle item 3 (~54) requires unchanged **visual** prefix quads in mixed bidi. Task 3 test filters Arabic by `cluster < 2` (~535–537) — valid for `"با Hello"` levels (`bidi-paragraph.test.ts` ~36–40: Arabic at 0,1 space at 2) but does not generalize; no test for span on Arabic only, or RTL-base paragraph, or digit run `"\u0628\u0627 42"` (~153–175).

**Evidence:** Quads emit in visual order (~1411a); prefix in **logical** cluster order ≠ visual order when spans move.

**Gap:** Add parameterized bidi+span cases; assert by sorted `(cluster, x0)` for logical prefix set, not quad array index order.

---

### F10 — Arabic/Latin fixture test omits default `registerDefaultParagraphBidi` path

| Field        | Value         |
| ------------ | ------------- |
| **Severity** | Medium        |
| **Topic**    | Test fidelity |

**Claim:** HarfBuzz entry registers `shapeParagraphWithBidi` on load (`packages/text/src/harfbuzz/index.ts` ~6–6). Production `layoutText` often omits `paragraphBidi`. Plan Task 3 fixture sets `paragraphBidi: shapeParagraphWithBidi` explicitly (~527).

**Evidence:** `bidi-challenger-layout.test.ts` ~36–69 tests automatic vs hooked parity.

**Gap:** Duplicate key assertions with **only** `shaper` + `fontId` + `fontIds` (no `paragraphBidi` property), after `import "@fourjs/text/harfbuzz"` or equivalent registration.

---

### F11 — Custom `paragraphBidi` + spans: RangeError is coarse

| Field        | Value       |
| ------------ | ----------- |
| **Severity** | Medium      |
| **Topic**    | API / reuse |

**Claim:** Plan prefers `RangeError` when spans meet custom `paragraphBidi` (~631). #1411a allows custom hooks (`shaped-layout-public-usage.test.ts` ~20–45, `text-layout-types.ts` ~44–48); spans with only `size`/`color` still need bidi reordering — throwing blocks innocent styling unless implementer special-cases “no fontId override”.

**Evidence:** `ParagraphBidiShape` type is fixed at two arguments (~45–48).

**Gap:** Clarify: RangeError only when span forces per-slice font/`fontIds` or when hook !== `shapeParagraphWithBidi`; allow custom hook for metric-only spans via documented slice remapping, or test that metric-only spans work with custom hook.

---

### F12 — Explicit `direction` + spans bypasses `shapeParagraphWithBidi` slicing semantics

| Field        | Value    |
| ------------ | -------- |
| **Severity** | Medium   |
| **Topic**    | Pipeline |

**Claim:** Plan routes explicit `direction` to per-span `engine.shape` (~174–175, ~633–634) without the level-run splitting and visual sort from `shapeParagraphWithBidi` (`bidi.ts` ~89–167). Mixed-direction paragraph with `direction: "ltr"` forced and spans changing font is a footgun.

**Evidence:** `bidi-paragraph.test.ts` ~109–118 shows forced LTR ≠ auto bidi positions.

**Gap:** Document that spans + mixed script require omitted `direction` (or `paragraphBidi`); test span font override with explicit `direction: "ltr"` on Arabic+Latin does **not** claim bidi correctness.

---

### F13 — `baselineShift` plan does not define interaction with line ascent

| Field        | Value                  |
| ------------ | ---------------------- |
| **Severity** | Low                    |
| **Topic**    | Line height / baseline |

**Claim:** Plan adds `baselineShift` to quad `y` (~186) but line pitch uses `max(size)` only — large positive shift can make glyphs on the same line overlap vertically without increasing line box (no §56 “leading” model).

**Evidence:** Task 2 test checks second glyph `y0` (+0.25) only (~427–437).

**Gap:** Document non-goal or test that `TextLayout.height` ignores `baselineShift` (ink can overflow).

---

### F14 — `weight` / `fontStyle` fields add validation surface without layout behavior

| Field        | Value          |
| ------------ | -------------- |
| **Severity** | Low            |
| **Topic**    | Span semantics |

**Claim:** Fields throw without `fontId` (plan ~137–145, ~277–285) but do not affect shaping beyond caller’s obligation — fine, but tests only cover normalizer throws, not `layoutText` end-to-end.

**Gap:** Single layout test mirroring normalizer messages; ensure errors are not thrown twice (normalize vs layout).

---

### F15 — ui-demo 69.4 kB headroom is tight; plan mitigation is generic

| Field        | Value         |
| ------------ | ------------- |
| **Severity** | Medium        |
| **Topic**    | Bundle budget |

**Claim:** ~427 B headroom after #1411b (CHANGELOG ~28–29: 68973 vs 69400). Span logic touches `text-layout.ts`, `text-layout-shaped.ts`, `text-layout-support.ts`, and `bidi.ts` — all on the ui-demo graph via `layoutText` / `layoutShaped` (plan ~664–672).

**Evidence:** Prior #1411b required extracting types to `text-layout-types.ts` to avoid cycle/size growth (`MEMORY.md` ~25–29). `normalizeTextSpans` ~40 lines + per-glyph branches in `emitLine` are not tree-shaken when unused.

**Gap:** Task 4 should require **byte delta** in PR notes; if over budget, plan lists “avoid closures” (~671) but not splitting span normalization behind the same dynamic import boundary as HarfBuzz/bidi (bitmap barrel must stay free of `bidi-classes`, `font-fallback-challenger.test.ts` ~439).

---

### F16 — No mutation / challenger tests (unlike #1411a/#1411b)

| Field        | Value         |
| ------------ | ------------- |
| **Severity** | Medium        |
| **Topic**    | Test coverage |

**Claim:** Plan allows only `rich-span.test.ts` (~92). #1411b shipped `font-fallback-challenger.test.ts`; #1411a shipped `bidi-challenger-layout.test.ts` with byte-identical and layout oracles.

**Evidence:** Parity plan challenger targets (~2385–2391) list span stability and bidi neutral — not all covered in plan tasks.

**Gap:** Add `rich-span-challenger.test.ts` or extend challenger with: wrong implementation where second span’s size adds to first glyph’s pen (should fail); `normalizeTextSpans` overlap after sort; HarfBuzz `height` regression when line 1 has mixed sizes.

---

### F17 — Reuse map omits `graphemeClusterBounds` and `wrapToWidth` contract change

| Field        | Value               |
| ------------ | ------------------- |
| **Severity** | Low                 |
| **Topic**    | Reuse / duplication |

**Claim:** Plan reuse table (~60–74) lists bidi and fallback but not grapheme validation or wrap helper — risks duplicate ad-hoc UTF-16 walking in `text-layout.ts` identity paths.

**Evidence:** `font-coverage-segment.ts` already centralizes cluster walks (~4–16).

**Gap:** Add reuse row for `graphemeClusterBounds` (optional validation) and `wrapToWidth`; forbid new `spans.ts` (plan ~76) but allow shared `spanIndexForUtf16` in `text-layout-support.ts` used by both bitmap and shaped paths.

---

### F18 — Task 3 glyph-id test snippet does not assert layout-shaped ids

| Field        | Value |
| ------------ | ----- |
| **Severity** | Low   |
| **Topic**    | Tests |

**Claim:** Plan test “keeps glyph ids when only size changes” (~554–597) compares `engine.shape` outputs and one `x0`, not glyph ids taken from layout/run correlation (`bidi-paragraph.test.ts` ~136–143 pattern).

**Gap:** Tie quads to shaped glyphs via `cluster` + `glyphId` lookup after span layout.

---

### F19 — three.js r187 stance is correct; ledger delta 0 is defensible

| Field        | Value         |
| ------------ | ------------- |
| **Severity** | Informational |
| **Topic**    | r187 parity   |

**Claim:** r187 core text is single-style (`TextGeometry` / DOM `CSS2DObject`); Troika is out of core. Prefix arithmetic is the right internal oracle.

**Evidence:** Plan ~42–46; no contradiction in codebase.

**Action:** None beyond keeping THREEJS-PARITY-PLAN challenger bullets (~2385–2391) traceable to tests above.

---

### F20 — Type docs will lie after per-line `height` change

| Field        | Value                |
| ------------ | -------------------- |
| **Severity** | Low                  |
| **Topic**    | Docs / bit-identical |

**Claim:** `TextLayout.height` is documented as `lineCount · size` (`text-layout-types.ts` ~106–108, module header `text-layout.ts` ~174). Plan changes semantics to sum of per-line max span sizes (~187–188).

**Gap:** Update `text-layout-types.ts` JSDoc in same PR as implementation; add test that uniform spans preserve `height === lineCount * size`.

---

## Oracle sufficiency summary

| Dimension                                                      | Covered by plan oracle? | Notes                                   |
| -------------------------------------------------------------- | ----------------------- | --------------------------------------- |
| Later span `size` does not move earlier `x0` (LTR, left align) | Partial                 | Core `"AB"` tests; not RTL run interior |
| `x1` / advances scale                                          | Partial                 | Bitmap + identity; HarfBuzz Latin only  |
| Glyph ids (size-only)                                          | Weak                    | Engine compare, not layout              |
| Line `height` / pitch                                          | No                      | F2, F13                                 |
| `baselineShift`                                                | Partial                 | y only on one test                      |
| `wrapWidth`                                                    | No                      | F3                                      |
| Bidi visual prefix                                             | Partial                 | One fixture; F9                         |
| Per-span font fallback                                         | Partial                 | F5, F10                                 |
| Kerning/ligatures across span edges                            | No                      | F6 (document or test)                   |
| UTF-16 / surrogates / clusters                                 | No                      | F7, F8                                  |
| `align` center/right                                           | No                      | F2                                      |
| Bit-identical no spans                                         | Broken test design      | F1                                      |
| ui-demo 69.4 kB                                                | Process only            | F15                                     |

---

## Reuse / duplication check

| Plan step                                        | Builds on existing symbol? | Issue                                                                           |
| ------------------------------------------------ | -------------------------- | ------------------------------------------------------------------------------- |
| `normalizeTextSpans` in `text-layout-support.ts` | Yes (per plan)             | Should share index helpers with `font-coverage-segment` / grapheme bounds (F17) |
| `shapeParagraphWithBidi` + third arg             | Yes (`bidi.ts` ~89)        | Must not widen `ParagraphBidiShape` typedef without #1411a regression (F11)     |
| `layoutShaped` / `emitLine`                      | Yes but incomplete         | Global `spacing`/`scale` must move per item (F4)                                |
| `wrapToWidth`                                    | Used unchanged             | Insufficient for per-span spacing (F3)                                          |
| `segmentTextByFontCoverage`                      | Yes inside engine          | Re-run per slice breaks cluster assumption (F5)                                 |
| Pseudocode `shapeExplicit`                       | **No such symbol**         | Plan ~619 — implement as inline loop or local helper, not new export            |

---

## Recommended plan amendments (for implementer / writer — not applied in this file)

1. Replace F1 test with real golden / cross-path bit-identical matrix.
2. Extend oracle + tests per F2–F4, F9, F16.
3. Decide and document span boundary policy (F5–F8, F6).
4. Clarify custom `paragraphBidi` + metric-only spans (F11).
5. Update `TextLayout.height` JSDoc when behavior changes (F20).
6. Record ui-demo byte delta in Task 4 (F15).

---

## Reviewer disposition

Verified against `packages/text/src` on this branch (layout, `emitLine`, `wrapToWidth`, `graphemeClusterBounds`, `shapeParagraphWithBidi`, HarfBuzz `#shapeSingleFont` / `shape`, bitmap `for…of` walk). F20 was in the challenge body past F19 and is included.

| Finding | Disposition | Where resolved                                                                                                                                                                                                            |
| ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1      | Accepted    | Plan oracle item 1; Task 2 bit-identical matrix (omitted vs `undefined` vs `[]` vs the no-spans call, bitmap + wrap + identity + HarfBuzz); Task 3 challenger repeats HarfBuzz deep-equal and `Object.hasOwn` for `color` |
| F2      | Accepted    | Oracle items 2–4; Task 2 tests for quad corners, `height` sum, wrap, and center alignment on an unchanged line                                                                                                            |
| F3      | Accepted    | Named API: `Wrappable.trailingSpacing`; `wrapToWidth` uses it; Task 1 wrap test; Task 2 spacing/wrap test                                                                                                                 |
| F4      | Accepted    | `emitLine` edit list (run width, RTL/LTR cursor, direction-run boundary, per-item scale); Task 3 Arabic/Latin `letterSpacing` across the boundary                                                                         |
| F5      | Accepted    | Grapheme-boundary `RangeError` via `graphemeClusterBounds`; Task 1 surrogate and combining-mark tests; Task 3 `layoutText` surfaces the same error; Latin `fontIds` slice test                                            |
| F6      | Accepted    | Normative per-slice buffer policy; Task 3 `"fi"` test against independent slice advances                                                                                                                                  |
| F7      | Accepted    | UTF-16 cursor (`char.length`) on the bitmap `for…of` walk; Task 2 emoji span `[1, 3)`                                                                                                                                     |
| F8      | Accepted    | `normalizeTextSpans` rejects ranges that are not cluster boundaries                                                                                                                                                       |
| F9      | Accepted    | Cluster-keyed sets; Arabic-only span, digit run `"\u0628\u0627 42"`, default hook                                                                                                                                         |
| F10     | Accepted    | Task 3 imports `harfbuzz/index.js` and omits `paragraphBidi`                                                                                                                                                              |
| F11     | Accepted    | Metric-only custom hooks run once on the full paragraph; `fontId` throws; `ParagraphBidiShape` stays two-arg; `spanAware` + WeakMap cuts                                                                                  |
| F12     | Accepted    | Explicit `direction` loop is local `shapeCoveringSpans`; test must not expect auto-bidi `x0`                                                                                                                              |
| F13     | Accepted    | Policy plus Task 2: `baselineShift` moves `y` only; `height` matches the no-spans layout                                                                                                                                  |
| F14     | Accepted    | `weight` and `fontStyle` are not on `TextSpan` (no layout behavior)                                                                                                                                                       |
| F15     | Accepted    | ui-demo budget plan (427 B headroom, three shrink steps, measured before/after in CHANGELOG, no limit edit, no `bidi.js` in the bitmap barrel)                                                                            |
| F16     | Accepted    | `packages/text/tests/rich-span-challenger.test.ts` in Task 3                                                                                                                                                              |
| F17     | Accepted    | Reuse map rows for `graphemeClusterBounds`, `wrapToWidth` / `Wrappable`, and `spanIndexForUtf16`                                                                                                                          |
| F18     | Accepted    | Task 3 joins no-spans `engine.shape` `glyphId`s to layout quads by `cluster`                                                                                                                                              |
| F19     | Accepted    | No change required; r187 non-export and ledger 0 stay; parity bullets point at Tasks 2–4                                                                                                                                  |
| F20     | Accepted    | `TextLayout.height` JSDoc in Task 1; uniform-size test `height === lineCount * size` in Task 2                                                                                                                            |

No finding rejected. Line evidence used to accept them: bit-identical hole in the previous plan's Task 2 test; `wrapToWidth` single `spacing` at `line-break.ts` 89–141; `emitLine` global `spacing` / `size` at `text-layout-shaped.ts` 58–59 and 92–146; bitmap code-point loop at `text-layout.ts` 279–312; `ParagraphBidiShape` two-arg type at `text-layout-types.ts` 44–48; height doc `lineCount · size` at `text-layout-types.ts` 106–108; `graphemeClusterBounds` at `grapheme-cluster.ts` 8–25 and `font-coverage-segment.ts` 50; HarfBuzz buffer per slice at `harfbuzz-shaping-engine.ts` 185–224; default bidi registration at `harfbuzz/index.ts` 6.

Part of #1411
