import { exportKtx2, exportExr, type ExrExportOptions } from "@fourjs/assets";
import { encodeFloat16 } from "@fourjs/core";
import { srgbToLinear } from "@fourjs/math";
import type { Renderer, RenderTarget } from "@fourjs/render";

/** Captures attachment metadata before asynchronous readback.
 * @internal
 */
export async function readTarget(
  renderer: Pick<Renderer, "readPixels">,
  target: RenderTarget,
) {
  if (!renderer.readPixels)
    throw new Error("Texture export requires render target readback.");
  const { width, height, format, colorSpace } = target;
  const pixels = await renderer.readPixels(target);
  const data =
    format === "rgba8" ? new Uint8Array(pixels) : new Float32Array(pixels);
  return { width, height, format, colorSpace, data };
}

/** Reads a native color attachment into a bottom-row-first KTX2 file, preserving its component precision. */
export async function exportRenderTargetKtx2(
  renderer: Pick<Renderer, "readPixels">,
  target: RenderTarget,
): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height, format, colorSpace, data } = await readTarget(
    renderer,
    target,
  );
  return exportKtx2({
    width,
    height,
    colorSpace,
    data:
      format === "rgba16float" ? Uint16Array.from(data, encodeFloat16) : data,
  });
}

/** Captures linear RGBA samples as OpenEXR. Encoded RGB is linearized while alpha retains its original coverage. */
export async function exportRenderTargetExr(
  renderer: Pick<Renderer, "readPixels">,
  target: RenderTarget,
  options: ExrExportOptions = {},
): Promise<ArrayBuffer> {
  const { width, height, format, colorSpace, data } = await readTarget(
    renderer,
    target,
  );
  const linear =
    data instanceof Uint8Array
      ? Float32Array.from(data, (value) => value / 255)
      : data;
  if (colorSpace === "srgb")
    for (let i = 0; i < linear.length; i += 4)
      for (let c = 0; c < 3; c++) linear[i + c] = srgbToLinear(linear[i + c]);
  return exportExr(
    { width, height, data: linear },
    { sampleType: format === "rgba32float" ? "float" : "half", ...options },
  );
}
