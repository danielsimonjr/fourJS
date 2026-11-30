/** Minimal 2D capture surface on the drawable element's own canvas. */
export interface HtmlReadbackContext {
  readonly canvas: { readonly width: number; readonly height: number };
  save(): void;
  restore(): void;
  resetTransform(): void;
  globalAlpha: number;
  globalCompositeOperation: string;
  shadowColor: string;
  filter: string;
  clearRect(x: number, y: number, width: number, height: number): void;
  getImageData(
    x: number,
    y: number,
    width: number,
    height: number,
  ): { readonly data: Uint8ClampedArray };
  putImageData(
    image: { readonly data: Uint8ClampedArray },
    x: number,
    y: number,
  ): void;
  drawElementImage?(element: object, x: number, y: number): unknown;
}
/** Reads straight-alpha, bottom-first texels and restores the original drawing state and pixels. */
export function readDrawable(
  ctx: HtmlReadbackContext,
  host: object,
  image: object,
  w: number,
  h: number,
): Uint8Array {
  if (
    ctx.canvas !== host ||
    !ctx.drawElementImage ||
    w > ctx.canvas.width ||
    h > ctx.canvas.height
  )
    throw new Error(
      "HTMLTexture readback needs its own sufficiently sized, unclipped 2D canvas.",
    );
  const saved = ctx.getImageData(0, 0, w, h);
  ctx.save();
  try {
    ctx.resetTransform();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowColor = "transparent";
    ctx.filter = "none";
    ctx.clearRect(0, 0, w, h);
    ctx.drawElementImage(image, 0, 0);
    const src = ctx.getImageData(0, 0, w, h).data,
      out = new Uint8Array(w * h * 4),
      stride = 4 * w;
    for (let y = 0; y < h; y++)
      out.set(src.subarray(y * stride, (y + 1) * stride), (h - 1 - y) * stride);
    return out;
  } finally {
    try {
      ctx.putImageData(saved, 0, 0);
    } finally {
      ctx.restore();
    }
  }
}
