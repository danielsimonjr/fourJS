import {
  samplePathContours,
  svgGradientPaint,
  type SvgDocument,
  type SvgDocumentPath,
} from "@fourjs/geometry";
import { Matrix3, parseColorRGB } from "@fourjs/math";
import { Texture } from "@fourjs/render";

interface StopList {
  addColorStop(offset: number, css: string): void;
}
interface Surface {
  width: number;
  height: number;
  getContext(kind: "2d"): {
    fillStyle: unknown;
    createLinearGradient(
      x: number,
      y: number,
      x2: number,
      y2: number,
    ): StopList;
    createRadialGradient(
      x: number,
      y: number,
      r: number,
      x2: number,
      y2: number,
      r2: number,
    ): StopList;
    setTransform(
      a: number,
      b: number,
      c: number,
      d: number,
      e: number,
      f: number,
    ): void;
    fillRect(x: number, y: number, w: number, h: number): void;
    getImageData(
      x: number,
      y: number,
      w: number,
      h: number,
    ): { data: Uint8ClampedArray };
  } | null;
}
function point(x: number, y: number, m: Matrix3) {
  const e = m.elements;
  return [e[0] * x + e[3] * y + e[6], e[1] * x + e[4] * y + e[7]] as const;
}

/** Bakes a local SVG gradient fill into an owned sRGB texture and a matrix mapping document XY to its UVs. Requires a browser or worker 2D canvas. */
export function bakeSvgFillTexture(
  doc: SvgDocument,
  entry: SvgDocumentPath,
  resolution = 256,
): { texture: Texture; matrix: Matrix3 } | undefined {
  if (!Number.isInteger(resolution) || resolution < 1 || resolution > 2048)
    throw new RangeError(
      "SVG gradient resolution must be an integer from 1 through 2048.",
    );
  const g = svgGradientPaint(doc.gradients, entry.fill);
  if (!g?.stops.length) return undefined;
  const world = entry.transform ?? new Matrix3(),
    inverse = world.clone().invert();
  let left = 0,
    top = 0,
    w = 1,
    h = 1;
  if (g.gradientUnits === "objectBoundingBox") {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const contour of samplePathContours(entry.path))
      for (const p of contour) {
        const [x, y] = point(p.x, p.y, inverse);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    if (!Number.isFinite(minX)) return undefined;
    left = minX;
    top = minY;
    w = maxX - minX;
    h = maxY - minY;
  }
  function local(x: number, y: number) {
    const [u, v] = g!.gradientTransform
      ? point(x, y, g!.gradientTransform)
      : [x, y];
    return [left + u * w, top + v * h] as const;
  }
  const host = globalThis as {
    document?: { createElement(tag: "canvas"): Surface };
    OffscreenCanvas?: new (w: number, h: number) => Surface;
  };
  const height = g.type === "linearGradient" ? 1 : resolution;
  const canvas =
    host.document?.createElement("canvas") ??
    (host.OffscreenCanvas && new host.OffscreenCanvas(resolution, height));
  if (!canvas) throw new Error("SVG gradient baking requires a 2D canvas.");
  canvas.width = resolution;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("SVG gradient baking requires a 2D context.");
  const matrix = new Matrix3();
  let paint: StopList;
  let rect: readonly [number, number, number, number];
  if (g.type === "linearGradient") {
    const [x, y] = point(...local(g.x1, g.y1), world);
    const [x2, y2] = point(...local(g.x2, g.y2), world);
    const dx = x2 - x,
      dy = y2 - y,
      denom = dx * dx + dy * dy || 1e-20;
    const a = dx / denom,
      b = dy / denom;
    matrix.fromArray([a, 0, 0, b, 0, 0, -a * x - b * y, 0.5, 1]);
    paint = ctx.createLinearGradient(0, 0, resolution, 0);
    rect = [0, 0, resolution, 1];
  } else {
    const [cx, cy] = local(g.cx, g.cy),
      [fx, fy] = local(g.fx, g.fy);
    const r = g.r * Math.sqrt((w * w + h * h) / 2);
    if (r <= 0) return undefined;
    const span = 2 * r,
      x = cx - r,
      y = cy - r,
      scale = resolution / span;
    ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    paint = ctx.createRadialGradient(fx, fy, 0, cx, cy, r);
    rect = [x, y, span, span];
    matrix
      .fromArray([1 / span, 0, 0, 0, 1 / span, 0, -x / span, -y / span, 1])
      .multiply(inverse);
  }
  for (const stop of g.stops) {
    const css =
      stop.opacity < 1
        ? `rgba(${parseColorRGB(stop.color)
            .map((v) => Math.round(v * 255))
            .join(",")},${stop.opacity})`
        : stop.color;
    paint.addColorStop(stop.offset, css);
  }
  ctx.fillStyle = paint;
  ctx.fillRect(...rect);
  const pixels = ctx.getImageData(0, 0, resolution, height).data;
  const wrap =
    g.spreadMethod === "reflect"
      ? "mirrored-repeat"
      : g.spreadMethod === "repeat"
        ? "repeat"
        : "clamp-to-edge";
  return {
    texture: new Texture({
      width: resolution,
      height,
      colorSpace: "srgb",
      wrap,
      data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    }),
    matrix,
  };
}
