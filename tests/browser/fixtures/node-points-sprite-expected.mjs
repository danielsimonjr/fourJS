/**
 * Renderer-free CPU oracle for the point/sprite node-material comparison
 * (`node-points-sprite-page.mjs`). This module imports neither fourJS nor
 * three: every value below is closed-form arithmetic on the authored scene
 * constants.
 *
 * ## Geometry and pixel conventions
 *
 * Both engines render into a `WIDTH`×`HEIGHT` render target behind an
 * axis-aligned orthographic camera whose view half-extents are
 * `HALF_WIDTH`×`HALF_HEIGHT` world units, so one world unit is `UNIT` pixels
 * on both axes. The readback both engines deliver — and the only convention
 * this module speaks — is GL's **bottom-row-first** order: row 0 is the
 * bottom row, x grows to the right. fourJS's `readPixels` returns rows in
 * that order on both backends by decision; r187's WebGL readback matches it
 * directly and r187's WebGPU readback runs top-first, so the page flips the
 * r187 rows on the WebGPU project before comparing.
 *
 * Every authored coordinate is a multiple of 1/4 world unit and every quad
 * edge lands on an integer pixel boundary, so no pixel center ever sits on a
 * covered quad's edge and rasterization coverage is exactly the closed-form
 * inside test below — the diagonal of the two-triangle quad is covered by
 * exactly one triangle on every implementation.
 *
 * ## Material model
 *
 * A row's covered texels show the material's fragment result over the clear
 * color. The color override is r187's `colorNode` — a `vec3` promoted to
 * `vec4` with alpha 1 — and the opacity override is r187's `opacityNode`,
 * which multiplies the diffuse alpha. Blending is straight (non-premultiplied)
 * alpha compositing in the target's own space: `opacity · color +
 * (1 − opacity) · background` per channel. The alpha channel is `opacity · 1
 * + (1 − opacity) · 1 = 1` everywhere because r187's normal blending weights
 * the source alpha by ONE, which fourJS's `"source-over"` preset reproduces
 * exactly.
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

/** Base point-sprite size in physical pixels (r187 `sizeNode` = 8). */
export const POINT_PIXEL_SIZE = 8;

/** The `colorNode` override value, in the target's linear space. */
export const OVERRIDE_COLOR = [0.2, 0.4, 0.6];

/** The `opacityNode` override value. */
export const OVERRIDE_OPACITY = 0.5;

/** The sprite `rotationNode` override value, in radians. */
export const OVERRIDE_ROTATION = Math.PI / 4;

/** The `positionNode` offset: 0.25 world units along X. */
export const POSITION_OFFSET = [0.25, 0, 0];

/**
 * The object-transform rows' `Object3D.position.x` (challenger). r187 reads
 * the node's model matrix, so a translated node moves the center through
 * `modelViewMatrix` and the corner through `modelWorldMatrix` column lengths.
 */
export const OBJECT_OFFSET_X = 0.5;

/**
 * The object-transform rows' `Object3D.scale` on X and Y (challenger). r187
 * multiplies a sprite's corner by the object's own scale, and a point's center
 * — but never its pixel size — by the model matrix.
 */
export const OBJECT_SCALE = 2;

/** The `material.color` control value — red, with no `colorNode` set. */
export const MATERIAL_COLOR = [1, 0, 0];

/**
 * Per-point world-space centers, xyz triplets. Off-axis on purpose: a
 * centered probe cannot distinguish a flipped sampler from a correct one.
 */
export const POINT_CENTERS = [-1.25, 0.25, 0, 0, -0.25, 0, 1.25, 0.5, 0];

/**
 * Per-sprite world-space centers. Two sprites: a `scaleNode` of 2 gives each
 * a 2-world-unit footprint, which only fits the frame without overlap at
 * these positions (the opacity row must not stack two blended quads).
 */
export const SPRITE_CENTERS = [-1.25, 0.25, 0, 1.25, -0.25, 0];

/**
 * Centers for the object-transform rows (challenger). They sit near the origin
 * so an `Object3D.scale` of `OBJECT_SCALE` keeps every quad inside the frame —
 * which is what lets the oracle assert the scaled footprint rather than a
 * clipped one.
 */
export const OBJECT_POINT_CENTERS = [-0.5, 0, 0, 0, 0, 0, 0.5, 0, 0];
export const OBJECT_SPRITE_CENTERS = [-0.5, 0, 0, 0.5, 0, 0];

/** One comparison row, shared verbatim by both engines and the oracle. */
export const ROWS = [
  { family: "points", kind: "baseline" },
  { family: "points", kind: "position", offset: true },
  { family: "points", kind: "scale-1", scale: 1 },
  { family: "points", kind: "scale-2", scale: 2 },
  { family: "points", kind: "color", color: true },
  { family: "points", kind: "opacity", color: true, opacity: true },
  { family: "points", kind: "material-color", materialColor: true },
  { family: "sprites", kind: "baseline" },
  { family: "sprites", kind: "position", offset: true },
  { family: "sprites", kind: "scale-1", scale: 1 },
  { family: "sprites", kind: "scale-2", scale: 2 },
  { family: "sprites", kind: "color", color: true },
  { family: "sprites", kind: "opacity", color: true, opacity: true },
  { family: "sprites", kind: "material-color", materialColor: true },
  { family: "sprites", kind: "rotation", rotation: true },
  /**
   * Object-transform rows (challenger). r187's sprite and point materials read
   * the object's own transform, so the harness must vary it instead of holding
   * it at identity: `object-move` translates the node by `OBJECT_OFFSET_X`,
   * and `object-scale` scales it by `OBJECT_SCALE` with no `scaleNode`.
   */
  {
    family: "points",
    kind: "object-move",
    objectOffset: true,
    objectTransform: true,
  },
  {
    family: "points",
    kind: "object-scale",
    objectScale: OBJECT_SCALE,
    objectTransform: true,
  },
  {
    family: "sprites",
    kind: "object-move",
    objectOffset: true,
    objectTransform: true,
  },
  {
    family: "sprites",
    kind: "object-scale",
    objectScale: OBJECT_SCALE,
    objectTransform: true,
  },
];

/** Continuous pixel coordinate of a world x, measured from the left edge. */
function pixelX(x) {
  return (x + HALF_WIDTH) * UNIT;
}

/** Continuous pixel coordinate of a world y, measured from the bottom edge. */
function pixelY(y) {
  return (y + HALF_HEIGHT) * UNIT;
}

/**
 * The row's per-point world centers, with the `positionNode` offset and the
 * object transform applied. r187 reads the node's model matrix, so an
 * `Object3D.position` translates every center and an `Object3D.scale`
 * multiplies it — the packaged helpers must reproduce both or the row fails.
 */
export function rowCenters(row) {
  const base =
    row.objectTransform === true
      ? row.family === "points"
        ? OBJECT_POINT_CENTERS
        : OBJECT_SPRITE_CENTERS
      : row.family === "points"
        ? POINT_CENTERS
        : SPRITE_CENTERS;
  const scale = row.objectScale ?? 1;
  const translate = row.objectOffset ? OBJECT_OFFSET_X : 0;
  const centers = [];
  for (let i = 0; i < base.length; i += 3) {
    centers.push([
      base[i] * scale + translate + (row.offset ? POSITION_OFFSET[0] : 0),
      base[i + 1] * scale,
      base[i + 2],
    ]);
  }
  return centers;
}

/**
 * The row's covered-quad half extent in pixels.
 *
 * A point's pixel size is a screen-space constant in r187: the model matrix
 * moves the center but never `sizeNode`. A sprite's corner, by contrast, is
 * scaled by the object's own scale inside r187's `setupPositionView`.
 */
export function rowHalfExtent(row) {
  const base = row.family === "points" ? POINT_PIXEL_SIZE / 2 : 0.5 * UNIT;
  const object = row.family === "sprites" ? (row.objectScale ?? 1) : 1;
  return base * object * (row.scale ?? 1);
}

/** The row's covered-texel RGBA: the override result over the background. */
export function rowColor(row) {
  const color = row.color
    ? OVERRIDE_COLOR
    : row.materialColor
      ? MATERIAL_COLOR
      : [1, 1, 1];
  const opacity = row.opacity ? OVERRIDE_OPACITY : 1;
  return color.map(
    (channel, i) => opacity * channel + (1 - opacity) * BACKGROUND[i],
  );
}

/**
 * Expected RGBA of one texel as a float in the target's linear space — the
 * value a half-float readback decodes to within one rounding step.
 */
function texelCovered(row, px, py) {
  const half = rowHalfExtent(row);
  return rowCenters(row).some(([cx, cy]) => {
    const lx = px - pixelX(cx);
    const ly = py - pixelY(cy);
    if (!row.rotation)
      return Math.abs(lx) < half && Math.abs(ly) < half;
    const c = Math.cos(-OVERRIDE_ROTATION);
    const s = Math.sin(-OVERRIDE_ROTATION);
    const rx = c * lx - s * ly;
    const ry = s * lx + c * ly;
    return Math.abs(rx) < half && Math.abs(ry) < half;
  });
}

export function expectedTexel(row, bx, by) {
  const px = bx + 0.5;
  const py = by + 0.5;
  if (!texelCovered(row, px, py)) return [...BACKGROUND];
  return [...rowColor(row), 1];
}
