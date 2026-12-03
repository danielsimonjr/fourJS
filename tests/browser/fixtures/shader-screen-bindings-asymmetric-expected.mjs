/**
 * Independent expected values for the **asymmetric-rect** screen-metric
 * comparison. Plain arithmetic on the pass geometry: no renderer, no fourJS.
 */

/** The r187 render-target viewport y that places the same rectangle a fourJS effect rect places. */
export function referenceViewportY(rect, h) {
  return h - rect.y - rect.height;
}

/** Whether a readback texel (row 0 = bottom) lies inside the rectangle. */
export function insideRect(rect, bx, by) {
  return (
    bx >= rect.x &&
    bx < rect.x + rect.width &&
    by >= rect.y &&
    by < rect.y + rect.height
  );
}

/**
 * Expected RGBA for one texel of a screen row, or `null` outside the rect.
 * The third channel of the coordinate row is `2*y`, a non-constant padding
 * lane that makes the row change along the axis it is testing.
 */
export function expectedAsymmetricRow(op, pass, bx, by) {
  const { w, h, rect } = pass;
  if (!insideRect(rect, bx, by)) return null;
  const cx = bx + 0.5;
  const cy = h - 1 - by + 0.5;
  if (op === "screenCoordinate") return [cx, cy, cy * 2, 1];
  if (op === "screenSize") return [w, h, 0, 1];
  if (op === "screenUV") return [cx / w, cy / h, 0, 1];
  return null;
}

/**
 * Expected `viewportUV` for one texel, in the engine's own convention.
 *
 * r187 documents `viewportUV = (screenCoordinate - viewport.xy) / viewport.zw`,
 * so the quotient is evaluated against the `viewport` that engine reports: a
 * bottom-left `viewport` produces `(cy - rect.y) / height` and a top-left one
 * produces `(cy - (h - rect.y - height)) / height`. The two agree only when
 * 2*y + height == h, which no pass here satisfies — so this row is a second
 * reading of the y-origin question rather than a restatement of the first.
 */
export function expectedViewportUv(op, pass, bx, by, engine) {
  if (op !== "viewportUV") return null;
  if (!insideRect(pass.rect, bx, by)) return null;
  const cx = bx + 0.5;
  const cy = pass.h - 1 - by + 0.5;
  const [vx, vy, vw, vh] = expectedViewport(pass, engine);
  return [(cx - vx) / vw, (cy - vy) / vh, 0, 1];
}

/** Each engine's `viewport`, in that engine's own y convention. */
export function expectedViewport(pass, engine) {
  const { h, rect } = pass;
  const y = engine === "reference" ? referenceViewportY(rect, h) : rect.y;
  return [rect.x, y, rect.width, rect.height];
}

/** r187's `viewportUV.y` for a fragment `cy` pixels below the destination top. */
export function referenceViewportUvV(pass, cy) {
  return (cy - referenceViewportY(pass.rect, pass.h)) / pass.rect.height;
}
