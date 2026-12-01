import type { RhinoObject } from "@fourjs/assets";
import { SpriteMaterial } from "@fourjs/materials";
import { Texture } from "@fourjs/render";

interface Surface {
  width: number;
  height: number;
  getContext(type: "2d"): {
    font: string;
    textBaseline: string;
    textAlign: string;
    fillStyle: string;
    measureText(text: string): { width: number };
    setTransform(
      a: number,
      b: number,
      c: number,
      d: number,
      e: number,
      f: number,
    ): void;
    fillRect(x: number, y: number, w: number, h: number): void;
    fillText(text: string, x: number, y: number): void;
    getImageData(
      x: number,
      y: number,
      w: number,
      h: number,
    ): { data: Uint8ClampedArray };
  } | null;
}

/** Rasterizes the measured OpenNURBS text dot at the host pixel ratio, in a centered world-sized billboard. */
export function rasterRhinoTextDot(
  dot: NonNullable<RhinoObject["textDot"]>,
  maximumBytes: number,
) {
  const host = globalThis as {
    document?: { createElement(tag: "canvas"): Surface };
    OffscreenCanvas?: new (w: number, h: number) => Surface;
    devicePixelRatio?: number;
  };
  const canvas =
    host.document?.createElement("canvas") ??
    (host.OffscreenCanvas && new host.OffscreenCanvas(1, 1));
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx)
    throw Error("Rhino text dots require a 2D canvas for scene instantiation.");
  const font = `${dot.fontHeight}px ${dot.fontFace}`;
  ctx.font = font;
  const width = ctx.measureText(dot.text).width + 10,
    height = dot.fontHeight + 10;
  const ratio = host.devicePixelRatio ?? 1;
  const w = Math.trunc(width * ratio),
    h = Math.trunc(height * ratio);
  if (
    w < 1 ||
    h < 1 ||
    !Number.isSafeInteger(w * h * 4) ||
    w * h * 4 > maximumBytes
  )
    throw RangeError("3DM text dot raster exceeds maximumDecodedBytes.");
  canvas.width = w;
  canvas.height = h;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  // r187 passes the Rhino alpha byte straight to CSS, which clamps it to [0, 1].
  ctx.fillStyle = `rgba(${dot.background.join(",")})`;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "white";
  ctx.fillText(dot.text, width / 2, height / 2);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8Array(pixels.length);
  for (let y = 0; y < h; y++)
    data.set(pixels.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4);
  const texture = new Texture({
    width: w,
    height: h,
    data,
    filter: "linear",
    minFilter: "linear",
    mipmaps: false,
  });
  const material = new SpriteMaterial({
    texture,
    depthTest: false,
    transparent: true,
  });
  return { texture, material, width: width / 10, height: height / 10 };
}
