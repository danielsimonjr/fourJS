import { Texture } from "fourJS/render";

/** Rasterize a texture once at load time. The first row corresponds to v = 0. */
export function paint(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  draw(ctx);
  const data = ctx.getImageData(0, 0, width, height).data;
  return new Texture({
    width,
    height,
    data: new Uint8Array(data.buffer),
    filter: "linear",
    mipmaps: true,
    minFilter: "linear-mipmap-linear",
  });
}
