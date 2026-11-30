import type { RenderTarget } from "./render-target.js";

/** Values for a full-target clear. Each omitted attachment keeps its contents. */
export interface AttachmentClear {
  readonly color?: readonly [number, number, number, number];
  /** Raw stored depth in [0,1]. Far is one for forward depth and zero for reversed depth. */
  readonly depth?: number;
  /** Eight-bit unsigned stencil reference. */
  readonly stencil?: number;
}

/** Validate formats and finite clear values before modifying any attachment. */
export function validateAttachmentClear(
  target: RenderTarget,
  { color, depth, stencil }: AttachmentClear,
): void {
  if (target.disposed)
    throw new Error("Cannot clear a disposed render target.");
  if (color && (color.length !== 4 || !color.every(Number.isFinite)))
    throw new RangeError("Color clear requires four finite RGBA values.");
  if (
    depth !== undefined &&
    (!target.depth || !Number.isFinite(depth) || depth < 0 || depth > 1)
  )
    throw new RangeError(
      "Depth clear requires a depth attachment and a value in [0,1].",
    );
  if (
    stencil !== undefined &&
    (!target.stencil ||
      !Number.isInteger(stencil) ||
      stencil < 0 ||
      stencil > 255)
  )
    throw new RangeError(
      "Stencil clear requires a stencil attachment and an unsigned byte.",
    );
}
