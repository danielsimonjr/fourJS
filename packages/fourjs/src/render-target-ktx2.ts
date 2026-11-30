import { exportKtx2 } from "@fourjs/assets";
import { encodeFloat16 } from "@fourjs/core";
import type { Renderer, RenderTarget } from "@fourjs/render";

/** Reads a native color attachment into a bottom-row-first KTX2 file, preserving its component precision. */
export async function exportRenderTargetKtx2(
  renderer: Pick<Renderer, "readPixels">,
  target: RenderTarget,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!renderer.readPixels)
    throw new Error("KTX2 export requires render target readback.");
  const { width, height, format, colorSpace } = target;
  const pixels = await renderer.readPixels(target);
  const data =
    format === "rgba8" ? new Uint8Array(pixels) : new Float32Array(pixels);
  return exportKtx2({
    width,
    height,
    colorSpace,
    data:
      format === "rgba16float" ? Uint16Array.from(data, encodeFloat16) : data,
  });
}
