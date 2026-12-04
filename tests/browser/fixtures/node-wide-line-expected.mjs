/**
 * Renderer-free CPU oracle for the wide-line node-material comparison
 * (`node-wide-line-page.mjs`). This module imports neither fourJS nor three:
 * every value below is closed-form arithmetic on the authored scene constants.
 *
 * ## Geometry and pixel conventions
 *
 * Both engines render into a `WIDTH`×`HEIGHT` render target behind an
 * axis-aligned orthographic camera whose view half-extents are
 * `HALF_WIDTH`×`HALF_HEIGHT` world units, so one world unit is `UNIT` pixels
 * on both axes. The readback this module speaks is GL's **bottom-row-first**
 * order: row 0 is the bottom row, x grows to the right. fourJS's `readPixels`
 * returns rows in that order on both backends by decision; r187's WebGL
 * readback matches it directly and r187's WebGPU readback runs top-first, so
 * the page flips the r187 rows on the WebGPU project before comparing.
 *
 * The segment runs from `SEGMENT_START_X` to `SEGMENT_END_X` world units at
 * world y `SEGMENT_Y`. Its butt-band interior spans `START_PX`..`END_PX` in
 * continuous pixel coordinates (measured from the left edge, bottom-first) and
 * `LINE_PIXEL_WIDTH` pixels vertically, so a pixel center (half-integer
 * coordinates) is covered exactly when the closed-form inside test below
 * holds; every band edge lands on an integer pixel boundary, so no center
 * ever sits on an edge and rasterization coverage is exact on every
 * implementation. The band is deliberately off the frame's vertical middle
 * (`SEGMENT_Y` ≠ 0), so a row-flipped readback cannot reproduce it.
 *
 * ## Endcaps
 *
 * r187's screen-space `Line2NodeMaterial` extends cap vertices past each
 * endpoint by `dir · linewidth` in the aspect-undone offset space and
 * discards fragments outside `vUv.x² + b² ≤ 1`. For this axis-aligned segment
 * the visible cap is a **half-disc of radius half the line width** (2 px at
 * width 4) centered on each endpoint. fourJS `wideLineGeometry` tessellates the
 * same semicircle with its default `cap: "round"`. `capTexels()` lists texels
 * the cap paints that the rectangular butt band alone would miss; both engines
 * must match there.
 *
 * ## Material model
 *
 * A row's covered texels show the material's fragment result. r187's
 * `Line2NodeMaterial` defaults to `NoBlending`, so the fragment output
 * replaces the target value: `colorNode` (a `vec3` promoted to `vec4` with
 * alpha 1) or the plain `material.color` when no `colorNode` is set, and
 * `opacityNode` multiplies that alpha (`NodeMaterial.setupDiffuseColor`). The
 * alpha channel lands in the target unblended, so the opacity row differs
 * from the colour row in alpha alone.
 */

/** Render target size in physical pixels, shared by both engines. */
export const WIDTH = 64;
export const HEIGHT = 32;

/** World units mapped to one pixel; the ortho view is 4×2 world units. */
export const UNIT = 16;

/** Orthographic view half-extents in world units. */
export const HALF_WIDTH = 2;
export const HALF_HEIGHT = 1;

/** The known background both engines clear to, straight alpha. */
export const BACKGROUND = [0.25, 0.5, 1, 1];

/** The segment's world X extent at `SEGMENT_Y` (plan geometry). */
export const SEGMENT_START_X = -0.5;
export const SEGMENT_END_X = 0.5;
/**
 * The segment's world Y — 0.125 units off the frame's vertical middle so a
 * row-flipped readback cannot reproduce the band (asymmetric-probe rule).
 */
export const SEGMENT_Y = 0.125;

/** The camera's world Z; the segment sits `2` view units in front of it. */
export const CAMERA_Z = 2;

/** Line width in physical pixels (r187 `linewidth`, fourJS geometry `width`). */
export const LINE_PIXEL_WIDTH = 4;

/** Continuous pixel coordinate of a world x, measured from the left edge. */
export const START_PX = (SEGMENT_START_X + HALF_WIDTH) * UNIT;
export const END_PX = (SEGMENT_END_X + HALF_WIDTH) * UNIT;

/** Continuous pixel row of the segment's center line, measured bottom-first. */
export const CENTER_ROW = (SEGMENT_Y + HALF_HEIGHT) * UNIT;

/** Half the line width in pixels. */
export const BAND_HALF = LINE_PIXEL_WIDTH / 2;

/** The `colorNode` override value, in the target's linear space. */
export const OVERRIDE_COLOR = [0.2, 0.4, 0.6];

/** The `opacityNode` override value. */
export const OVERRIDE_OPACITY = 0.5;

/** The `material.color` control value — red, with no `colorNode` set. */
export const MATERIAL_COLOR = [1, 0, 0];

/** One comparison row, shared verbatim by both engines and the oracle. */
export const ROWS = [
  { kind: "baseline" },
  { kind: "color", color: true },
  {
    kind: "opacity",
    color: true,
    shaderOpacity: true,
    materialOpacity: true,
  },
  { kind: "opacity-graph", color: true, graphAlpha: OVERRIDE_OPACITY },
  { kind: "material-color", materialColor: true },
];

/** The row's raw fragment RGBA: the override, the control colour, or white. */
export function rowColor(row) {
  const rgb = row.color
    ? OVERRIDE_COLOR
    : row.materialColor
      ? MATERIAL_COLOR
      : [1, 1, 1];
  const graphAlpha = row.graphAlpha ?? 1;
  const shaderOpacity = row.shaderOpacity ? OVERRIDE_OPACITY : 1;
  return [rgb[0], rgb[1], rgb[2], graphAlpha * shaderOpacity];
}

/**
 * Whether the fourJS butt-ended ribbon covers a pixel center. The ends sit
 * past the frame on neither side here — both endpoints project inside the
 * frame — so the interior test is the whole fourJS story.
 */
export function bandCovered(px, py, pixelWidth = LINE_PIXEL_WIDTH) {
  const half = pixelWidth / 2;
  if (!(px > START_PX && px < END_PX)) return false;
  const across = Math.abs(py - CENTER_ROW);
  if (across < half) return true;
  // Odd pixel widths end on a half-integer row; include that upper row's
  // centre while still excluding the symmetric lower partial row.
  return pixelWidth % 2 === 1 && py > CENTER_ROW && across <= half + 1e-6;
}

/**
 * Whether r187's circular screen-space endcap covers a pixel center beyond an
 * endpoint: the fragment discard keeps `vUv.x² + b² ≤ 1`, which for this
 * axis-aligned segment is a half-disc of radius half the line width centered
 * on the endpoint.
 */
function capCovered(px, py) {
  const across = py - CENTER_ROW;
  const dStart = px - START_PX;
  const dEnd = px - END_PX;
  for (const d of [dStart, dEnd]) {
    if (d * d + across * across <= BAND_HALF * BAND_HALF) return true;
  }
  return false;
}

/** Whether r187's stadium (band plus elliptical caps) covers a pixel center. */
export function referenceCovered(px, py) {
  return bandCovered(px, py) || capCovered(px, py);
}

/**
 * The texels r187's endcaps draw that the fourJS butt end leaves at the
 * background — the pinned divergence, in `[bx, by]` bottom-first texel units.
 */
export function capTexels() {
  const texels = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) {
      if (bandCovered(bx + 0.5, by + 0.5)) continue;
      if (capCovered(bx + 0.5, by + 0.5)) texels.push([bx, by]);
    }
  return texels;
}

/**
 * Expected RGBA of one texel as a float in the target's linear space — the
 * value a half-float readback decodes to within one rounding step. `side`
 * selects which engine's coverage shapes the texel.
 */
export function expectedTexel(row, bx, by, side = "fourjs") {
  const px = bx + 0.5;
  const py = by + 0.5;
  const covered = referenceCovered(px, py);
  return covered ? [...rowColor(row)] : [...BACKGROUND];
}
