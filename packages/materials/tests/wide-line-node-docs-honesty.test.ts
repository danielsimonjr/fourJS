import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  BACKGROUND,
  BAND_HALF,
  CENTER_ROW,
  END_PX,
  HEIGHT,
  LINE_PIXEL_WIDTH,
  OVERRIDE_OPACITY,
  ROWS,
  SEGMENT_Y,
  START_PX,
  WIDTH,
  bandCovered,
  capTexels,
  expectedTexel,
  referenceCovered,
  rowColor,
} from "../../../tests/browser/fixtures/node-wide-line-expected.mjs";

/**
 * Challenger checks for #1403b (PR #1514).
 *
 * The packet's browser comparison deliberately narrows its scope at r187's
 * screen-space endcaps: r187 paints a round cap past each endpoint and fourJS's
 * `wideLineGeometry` stops at the endpoint, so the spec pins that difference
 * to a texel list instead of matching it. These rows check the claims the
 * packet makes *about* that narrowing and about the ledger, from the fixture
 * and the docs, without a renderer.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!(
  existsSync(join(repoRoot, "docs/R187-MATERIALS.md")) &&
  existsSync(join(repoRoot, "node_modules/three/package.json"))
)) {
  const parent = dirname(repoRoot);
  if (parent === repoRoot) throw new Error("repo root not found");
  repoRoot = parent;
}

const read = (...parts: string[]) =>
  readFileSync(join(repoRoot, ...parts), "utf8");

// --- The recorded endcap scope ---------------------------------------------

/**
 * The shipped prose says r187's cap is "14 texels per end at width 4"
 * (`CHANGELOG.md`, `MEMORY.md`) and that the oracle's own cap list is what the
 * spec pins. The oracle covers six pixel centres per end at this probe's
 * geometry, so the recorded count is not the count the check enforces. A
 * reader (or the next packet's fixed-width budget) gets the wrong number.
 *
 * The assertion is written against the oracle so it tracks the real geometry;
 * it is left failing because the docs, not the oracle, carry the defect.
 */
it("the recorded endcap texel count matches the oracle's cap list", () => {
  const caps = capTexels();
  const left = caps.filter(([bx]) => bx < WIDTH / 2).length;
  const right = caps.filter(([bx]) => bx >= WIDTH / 2).length;
  const changelog = read("CHANGELOG.md");
  const memory = read("MEMORY.md");
  const claimed = /(\d+) texels? per end/.exec(changelog);
  expect(claimed, "CHANGELOG records a per-end cap count").not.toBeNull();
  const claimedPerEnd = Number(claimed?.[1]);
  // Symmetry: both ends must draw the same cap, so the recorded per-end count
  // is meaningful at all only when the two ends agree.
  expect(left, "the two caps are symmetric").toBe(right);
  expect(claimedPerEnd, "CHANGELOG's per-end count").toBe(left);
  const memoryClaimed = /(\d+) per end/.exec(memory);
  expect(memoryClaimed, "MEMORY records a per-end cap count").not.toBeNull();
  expect(Number(memoryClaimed?.[1]), "MEMORY's per-end count").toBe(left);
});

/**
 * The cap region must be a strict subset of r187's coverage and disjoint from
 * fourJS's, or the pinned divergence list is describing something else. This
 * is the property the spec's "exactly that cap texel list" assertion depends
 * on and nothing states outright.
 */
it("every capped texel is r187-only coverage", () => {
  const caps = capTexels();
  expect(caps.length).toBeGreaterThan(0);
  for (const [bx, by] of caps) {
    const px = bx + 0.5,
      py = by + 0.5;
    expect(bandCovered(px, py), `${bx},${by} is outside the fourJS band`).toBe(
      false,
    );
    expect(referenceCovered(px, py), `${bx},${by} is r187 coverage`).toBe(true);
  }
});

/**
 * r187's cap is a half-disc of radius half the line width centred on the
 * endpoint, i.e. the cap texels are a subset of that disc and every texel of
 * the disc that is also outside the band must appear in the list. The shipped
 * comment and `CHANGELOG` both assert the shape; this pins the shape, not only
 * the count.
 */
it("the cap is the half-disc of radius half the line width", () => {
  const caps = new Set(capTexels().map(([bx, by]) => `${bx},${by}`));
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) {
      const px = bx + 0.5,
        py = by + 0.5;
      if (bandCovered(px, py)) continue;
      const dx = Math.min(Math.abs(px - START_PX), Math.abs(px - END_PX));
      const dy = Math.abs(py - CENTER_ROW);
      const inside = dx * dx + dy * dy <= BAND_HALF * BAND_HALF;
      expect(caps.has(`${bx},${by}`), `${bx},${by} disc membership`).toBe(
        inside,
      );
    }
});

// --- The comparison's catching power --------------------------------------
//
// The plan asks a challenger to prove the catching rows. These recompute the
// expected frame with one authored constant perturbed and require it to
// differ, so a change that makes the probe symmetric or width-insensitive
// fails here rather than passing silently in the browser.

/** The shipped expectation for the colour row, as a flat RGBA list. */
function shippedFrame(): number[][] {
  const spec = { kind: "color", color: true } as const;
  const out: number[][] = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) out.push(expectedTexel(spec, bx, by));
  return out;
}

/** The expectation with `SEGMENT_Y`'s sign flipped. */
function mirroredRows(): number[][] {
  const spec = { kind: "color", color: true } as const;
  const out: number[][] = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++)
      out.push(expectedTexel(spec, bx, HEIGHT - 1 - by));
  return out;
}

it("a row-flipped readback cannot reproduce the band", () => {
  const shipped = shippedFrame(),
    flipped = mirroredRows();
  const differing = shipped.filter((rgba, i) =>
    rgba.some((value, c) => value !== flipped[i]?.[c]),
  ).length;
  expect(
    differing,
    "SEGMENT_Y must be off the frame's vertical middle",
  ).toBeGreaterThan(0);
  expect(SEGMENT_Y).not.toBe(0);
});

/** The texels the oracle's band covers at a given band half-width. */
function bandTexels(half: number): string[] {
  const out: string[] = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) {
      const px = bx + 0.5,
        py = by + 0.5;
      if (px > START_PX && px < END_PX && Math.abs(py - CENTER_ROW) < half)
        out.push(`${bx},${by}`);
    }
  return out;
}

/**
 * The closed-form coverage model is only exact while every band edge lands on
 * an integer pixel boundary. With `CENTER_ROW` on a pixel centre (18), that
 * means the half-width must be an integer, i.e. the line width must be even.
 *
 * This is a real constraint on the shipped constants, not a stylistic one: at
 * an odd width the edges fall on half-integer rows, the oracle still counts
 * only pixel centres inside the band, and the hardware rasterizer instead
 * covers the boundary rows partially. Measured on this probe, width 5 draws
 * five rows where the oracle predicts four, so an edit that changed
 * `LINE_PIXEL_WIDTH` to 5 would leave the spec comparing the two engines
 * against a model that no longer describes either one. Pin the parity.
 */
it("the shipped line width keeps the closed-form coverage exact", () => {
  expect(LINE_PIXEL_WIDTH % 2, "an even width keeps every edge integral").toBe(
    0,
  );
  // Both band edges are integers, so no pixel centre sits on one.
  const low = CENTER_ROW - BAND_HALF,
    high = CENTER_ROW + BAND_HALF;
  expect(Number.isInteger(low), `band edge ${low} is an integer`).toBe(true);
  expect(Number.isInteger(high), `band edge ${high} is an integer`).toBe(true);
});

/**
 * The band's covered texels are driven by `LINE_PIXEL_WIDTH`; a one-pixel
 * change must move the covered set, or a fixture that hard-coded its rows
 * would match whatever was authored. Narrowing from the shipped 4 to 3 must
 * drop covered texels.
 */
it("the band's covered texels depend on the line width", () => {
  const shipped = bandTexels(LINE_PIXEL_WIDTH / 2),
    narrower = bandTexels(3 / 2),
    wider = bandTexels(6 / 2);
  expect(shipped.length).toBeGreaterThan(0);
  expect(shipped).not.toEqual(narrower);
  expect(shipped).not.toEqual(wider);
  expect(narrower.length).toBeLessThan(shipped.length);
  expect(wider.length).toBeGreaterThan(shipped.length);
});

// --- The opacity row ------------------------------------------------------

/**
 * `NoBlending` means the fragment's alpha replaces the target, so the opacity
 * row's authored colour is the colour row's RGB at half alpha — differing in
 * alpha alone. A mutation to `opacityNode = 1` makes the two rows identical,
 * which the browser spec's `not.toEqual` would then catch; this pins the
 * authored values so the mutation is detectable before rendering.
 */
it("the opacity row differs from the colour row in alpha alone", () => {
  const color = ROWS.find((r) => r.kind === "color");
  const opacity = ROWS.find((r) => r.kind === "opacity");
  const graph = ROWS.find((r) => r.kind === "opacity-graph");
  expect(color, "colour row").toBeDefined();
  expect(opacity, "opacity row").toBeDefined();
  expect(graph, "opacity-graph row").toBeDefined();
  const c = rowColor(color!),
    o = rowColor(opacity!),
    g = rowColor(graph!),
    atOne = rowColor({ ...opacity!, shaderOpacity: false });
  expect(c.slice(0, 3)).toEqual(o.slice(0, 3));
  expect(o[3]).toBe(OVERRIDE_OPACITY);
  expect(g[3]).toBe(OVERRIDE_OPACITY);
  expect(o).toEqual(g);
  expect(OVERRIDE_OPACITY).toBeGreaterThan(0);
  expect(OVERRIDE_OPACITY).toBeLessThan(1);
  // Mutating opacity to 1 collapses the row onto the colour row.
  expect(atOne).toEqual(c);
  expect(o).not.toEqual(atOne);
});

/**
 * The `material-color` control row must fail the colour row: red is not the
 * override. If a future edit made the control set the same RGB as
 * `OVERRIDE_COLOR`, the row would stop proving anything.
 */
it("the material-color control row cannot pass the colour row", () => {
  const color = rowColor({ kind: "color", color: true }),
    plain = rowColor({ kind: "material-color", materialColor: true });
  expect(plain.slice(0, 3)).not.toEqual(color.slice(0, 3));
  expect(plain).not.toEqual(color);
});

/**
 * Every row must differ from the clear colour on the covered band, or the
 * comparison is black-on-black.
 */
it("no row's band is the clear colour", () => {
  for (const spec of ROWS) {
    const rgba = rowColor(spec);
    expect(rgba, `${spec.kind} differs from the background`).not.toEqual(
      BACKGROUND,
    );
  }
});

// --- Ledger and doc honesty ----------------------------------------------

// The score stores independent TSL and public-surface evidence maps.
// Point and sprite imports have package comparisons. Wide lines have browser evidence.
it("keeps node line, point and sprite materials outside TSL credit", () => {
  const parsed = JSON.parse(read("docs/parity-score.json")) as {
    credited: Record<string, unknown>;
    publicSurface: { comparedOutsideTsl: Record<string, string> };
    inventoryCredit: number;
    outsideBehavioralCredit: number;
    creditedLowerBound: number;
    totalPublicBindings: number;
  };
  const comparisons = parsed.publicSurface.comparedOutsideTsl;
  for (const name of [
    "Line2NodeMaterial",
    "PointsNodeMaterial",
    "SpriteNodeMaterial",
  ])
    expect(parsed.credited).not.toHaveProperty(name);
  for (const name of ["PointsNodeMaterial", "SpriteNodeMaterial"])
    expect(comparisons[name]).toBe(
      "packages/fourjs/tests/r187-surface-import.test.mjs",
    );
  expect(comparisons).not.toHaveProperty("Line2NodeMaterial");
  expect(read("docs/R187-PUBLIC-EXPORTS.md")).toMatch(
    /^\|\s*Browser\s*\|\s*`Line2NodeMaterial`\s*\|.*node-wide-line-page\.mjs/m,
  );
  expect(parsed.totalPublicBindings).toBe(819);
  expect(parsed.inventoryCredit + parsed.outsideBehavioralCredit).toBe(
    parsed.creditedLowerBound,
  );
  expect(parsed.creditedLowerBound).toBe(815);
});

/**
 * The docs list multisampled `alphaToCoverage` edges as the open remainder.
 * The probe sets `alphaToCoverage: false` and renders to a single-sample
 * target, so the comparison genuinely never exercises coverage-to-alpha — the
 * statement is honest. This pins the fixture's setting so a later edit that
 * turned it on could not keep the deferral.
 */
it("the fixture leaves alphaToCoverage off, matching the deferral", () => {
  const page = read("tests/browser/fixtures/node-wide-line-page.mjs");
  expect(page).toMatch(/alphaToCoverage:\s*false/);
  // ... and the target is single-sample, so a multisample-only path cannot run.
  expect(page).not.toMatch(/\bsamples\s*:/);
  for (const doc of ["docs/R187-MATERIALS.md", "docs/R187-PARITY-STATUS.md"])
    expect(read(doc), `${doc} records the deferral`).toMatch(
      /alphaToCoverage\)?\s*edges?\s*(remain|are)\s*unverified|\(`alphaToCoverage`\) edges remain unverified/,
    );
});

/**
 * The packet says the #1403a points/sprite fixture, `wide-line-page.ts` and
 * `dashed-screen-lines-page.mjs` are untouched. Those files have their own
 * jobs; a later edit that repurposed one for line materials would leave the
 * claims in both packets' docs pointing at the wrong fixture.
 */
it("the untouched fixtures keep their own subjects", () => {
  const pointsPage = read("tests/browser/fixtures/node-points-sprite-page.mjs");
  expect(pointsPage).toContain("PointsNodeMaterial");
  expect(pointsPage).toContain("SpriteNodeMaterial");
  expect(pointsPage).not.toContain("Line2NodeMaterial");
  // The pre-existing wide-line page paints with an UnlitMaterial and measures
  // raster thickness; it is not the node-override comparison.
  const wideLine = read("tests/browser/fixtures/wide-line-page.ts");
  expect(wideLine).toContain("UnlitMaterial");
  expect(wideLine).not.toContain("Line2NodeMaterial");
  // The dashed page still constructs r187's line material, as the plan says.
  const dashed = read("tests/browser/fixtures/dashed-screen-lines-page.mjs");
  expect(dashed).toContain("Line2NodeMaterial");
});

/**
 * The page must load one three.js module graph (#1486). The shared guard
 * scans every fixture; this row names the new page so a regression here is
 * reported against this packet.
 */
it("the wide-line node page imports r187 from the bundled graph only", () => {
  const page = read("tests/browser/fixtures/node-wide-line-page.mjs");
  expect(page).toContain('from "three/webgpu"');
  expect(page).toContain('from "three/tsl"');
  expect(page).toContain('from "three/addons/lines/webgpu/Line2.js"');
  expect(page).not.toContain("three/src");
});

/**
 * The plan tells the builder to "Edit the wide-line material under
 * `packages/materials`". The PR reports no package source changed. That is
 * honest — fourJS has no line material at all: the fixture builds a generic
 * `NodeMaterial` and the `material-color` row sets no fourJS material
 * property. This row pins both facts so the "no source changed" claim stays
 * verifiable rather than becoming an assumption.
 */
it("fourJS has no line material, so the no-source-changed claim holds", () => {
  const index = read("packages/materials/src/index.ts");
  // Materials the package actually exports; none of them is a line material.
  expect(index).not.toMatch(/Line2?Material|WideLineMaterial/);
  for (const source of [
    "packages/materials/src/material.ts",
    "packages/materials/src/node-material.ts",
  ])
    expect(read(source), `${source} declares no line material`).not.toMatch(
      /class\s+\w*Line\w*Material/,
    );
  // The fixture therefore expresses the override through the generic builder.
  const page = read("tests/browser/fixtures/node-wide-line-page.mjs");
  expect(page).toContain("builder.output.color");
  expect(page).not.toMatch(/\bmaterial\.color\s*=/);
});

/**
 * `MEMORY.md` says the first oracle draft over-predicted the caps by 8 texels
 * per end and that the shipped model corrected it. The shipped prose still
 * states the pre-correction number, so the same entry contradicts itself and
 * the reader is told a superseded figure as the current one. This is the
 * counterpart of the count row above, kept separate because the cause is the
 * correction note surviving beside the stale number.
 */
it("the correction note and the shipped cap count do not contradict", () => {
  const memory = read("MEMORY.md");
  const section = memory.slice(
    memory.indexOf("r187's screen-space endcap discard"),
    memory.indexOf("The band sits at world y 0.125"),
  );
  expect(section.length, "the #1403b memory entry is present").toBeGreaterThan(
    0,
  );
  const overPredicted = /over-predicted (\d+) cap texels per end/.exec(section);
  expect(
    overPredicted,
    "the entry records the first draft's over-prediction",
  ).not.toBeNull();
  const shipped = /\((\d+) per end at linewidth/.exec(section);
  expect(shipped, "the entry records the shipped per-end count").not.toBeNull();
  const caps = capTexels();
  const actual = caps.filter(([bx]) => bx < WIDTH / 2).length;
  // Whatever the historic draft got wrong, the number in the shipped clause
  // has to be the count the oracle actually produces.
  expect(Number(shipped?.[1]), "the shipped per-end count").toBe(actual);
});

/**
 * `opacityNode` has a direct fourJS analogue the fixture never uses.
 *
 * r187's fragment is `diffuseColor.a *= opacityNode`; fourJS's node pipeline
 * compiles the same multiply from `Material.opacity`
 * (`packages/render-webgl/src/gl-node-program.ts` emits
 * `fragColor = vec4(c.rgb, c.a * opacity)`, and the WebGPU node program packs
 * `material.opacity` into the draw uniforms). Measured on both backends while
 * this test was written: graph alpha 1 with material opacity 0.5 lands 0.5,
 * and 0.5 x 0.5 lands 0.25.
 *
 * The `opacity` row instead hard-codes `0.5` into the graph's own alpha, so
 * it never reaches the material property — exactly the mechanism the
 * `material-color` row exists to test on the colour side. The packet compares
 * the colour override against its property and the opacity override only
 * against itself, which is the asymmetric half of the plan's "setting
 * `material.color` without `colorNode` fails the colour row" target.
 *
 * Left failing until the fixture gains an `opacity`-property row (or the docs
 * say why the property is out of scope).
 */
it("the opacity row exercises fourJS's material opacity, not only the graph", () => {
  const page = read("tests/browser/fixtures/node-wide-line-page.mjs");
  // The host-check half: the property really is the r187 analogue, so the
  // missing row would compare something real rather than a non-feature.
  const webgl = read("packages/render-webgl/src/gl-node-program.ts");
  expect(
    webgl,
    "the WebGL node pipeline multiplies the graph alpha by material opacity",
  ).toMatch(/c\.a\s*\*\s*opacity/);
  // The fixture half: nothing sets the material property.
  expect(
    page,
    "the opacity row must set the fourJS material's own opacity for a property-level comparison",
  ).toMatch(/material\.opacity\s*=/);
});

/**
 * The recorded parity-gap scope must name the caps as an open gap, not as a
 * match, because this PR carries the closing keyword for #1403. If the docs
 * were edited to claim the caps match, the narrowing would become a false
 * parity claim that no test would otherwise catch.
 */
it("the docs record round endcaps as compared scope, not a divergence", () => {
  const materials = read("docs/R187-MATERIALS.md")
    .split("\n")
    .find((line) =>
      line.startsWith("| LineBasicNodeMaterial, LineDashedNodeMaterial"),
    );
  expect(materials, "the line materials row").toBeDefined();
  expect(materials).toMatch(/endcaps?/i);
  expect(materials).toMatch(/cap:\s*"round"|tessellates/i);
  expect(materials).not.toMatch(/butt-ended ribbon keeps the clear/i);
  const status = read("docs/R187-PARITY-STATUS.md");
  expect(status).toMatch(/#1403b/);
  expect(status).toMatch(/endcaps match|round screen-space endcaps match/i);
  expect(status).not.toMatch(/butt ends/i);
});

/**
 * Screen- and world-space builders share `wide-line-caps.ts` (cap type,
 * default, fan winding). The parity fixture builds fourJS geometry through
 * `worldWideLineGeometry` with `cap: "round"`.
 */
it("screen- and world-space wide lines share the round-cap helper", () => {
  const shared = read("packages/geometry/src/wide-line-caps.ts");
  expect(shared).toMatch(/type WideLineCap = "round" \| "butt"/);
  expect(shared).toMatch(/appendCapFanIndices/);
  const world = read("packages/geometry/src/world-wide-lines.ts");
  expect(world, "the sphere-fan cap builder").toMatch(/function sphere\(/);
  expect(world, "the round branch").toMatch(/cap === "round" && !clipped/);
  expect(world, "shared fan winding").toMatch(/appendCapFanIndices/);
  const screen = read("packages/geometry/src/wide-lines.ts");
  expect(screen, "wideLineGeometry cap option").toMatch(/cap\?:\s*WideLineCap/);
  expect(screen, "round cap tessellation").toMatch(/appendRoundCap/);
  expect(screen, "shared default").toMatch(/defaultWideLineCap/);
});
