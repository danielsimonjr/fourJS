/**
 * Independent expected values for the r187 screen factory comparisons.
 *
 * This file imports no renderer. Coordinates are plain arithmetic on the pass
 * geometry: `bx` and `by` address a texel in readback order, which is
 * bottom-up on every path this fixture reads (fourJS `readPixels` returns row
 * 0 as the bottom row on both backends, and r187's half-float readback is
 * flipped to the same order for WebGPU in the page).
 *
 * Screen coordinates use the top-left origin both engines expose: r187's
 * GLSL builder rewrites gl_FragCoord.y as size.y - y (isFlipY is true for
 * GLSL and false for WGSL, whose framebuffer coordinates are already
 * top-left), and fourJS emits the same top-left form on WebGL and reads
 * WebGPU's top-left position directly.
 *
 * The `viewport` factory reports r187's render-target viewport: `y` from the
 * destination top. fourJS converts authored effect-rect `y` (bottom origin)
 * with y' = targetHeight - y - height before binding the uniform. Every rect
 * in this fixture also satisfies 2*y + height == target height, so y' equals
 * the authored y for these passes; asymmetric coverage lives in the
 * `shader-screen-bindings-asymmetric-*` probe.
 */

/** Expected RGBA for one texel of a screen-metric row, or null outside the drawn rect. */
export function expectedScreenRow(op, pass, bx, by) {
  const { w, h, rect } = pass;
  const insideX = bx >= rect.x && bx < rect.x + rect.width;
  const insideY = by >= rect.y && by < rect.y + rect.height;
  if (!insideX || !insideY) return null;
  const cx = bx + 0.5;
  const cy = h - 1 - by + 0.5;
  if (op === "screenCoordinate") return [cx, cy, cy - rect.y, 1];
  if (op === "screenSize") return [w, h, 0, 1];
  if (op === "screenUV")
    return [cx / w, cy / h, (cy - rect.y) / rect.height, 1];
  if (op === "viewport")
    return [rect.x, h - rect.y - rect.height, rect.width, rect.height];
  return null;
}

/**
 * Expected RGBA for a front-facing row. The green constant keeps the back
 * face off the clear color so a zero facing value is still a drawn texel.
 */
export function expectedFacing(front) {
  return front ? [1, 0.5, 0, 1] : [0, 0.5, 0, 1];
}
