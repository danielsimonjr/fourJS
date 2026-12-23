import { srgbToLinear } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import {
  requirePositive,
  requireSegments,
  requireVertexCount,
} from "./primitive-support.js";

type Rgb = readonly [number, number, number];

const dark = /* @__PURE__ */ srgbToLinear(0x44 / 255);
const light = /* @__PURE__ */ srgbToLinear(0x88 / 255);
const darkGrid: Rgb = [dark, dark, dark];
const lightGrid: Rgb = [light, light, light];

/** Color-coded line segments for a native vertex-color unlit mesh. */
class GuideLines {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  private count = 0;

  constructor(segments: number) {
    requireVertexCount(2 * segments);
    this.positions = new Float32Array(segments * 6);
    this.colors = new Float32Array(segments * 8);
  }

  /** Appends a segment with linear endpoint colors. */
  line(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    w: number,
    rgb: Rgb,
    endColor: Rgb = rgb,
  ): void {
    this.positions.set([x, y, z, u, v, w], this.count * 6);
    this.colors.set([...rgb, 1, ...endColor, 1], this.count * 8);
    this.count++;
  }

  /** Transfers the finished streams to the standard native line-list geometry. */
  geometry(): BufferGeometry {
    return new BufferGeometry({
      mode: "lines",
      positions: this.positions,
      colors: this.colors,
    });
  }
}

/** Recolors a three-axis line guide in place using linear RGB values. */
export function setAxesColors(
  geometry: BufferGeometry,
  x: Rgb,
  y: Rgb,
  z: Rgb,
): BufferGeometry {
  const colors = geometry.colors;
  if (
    geometry.disposed ||
    geometry.mode !== "lines" ||
    geometry.vertexCount !== 6 ||
    !colors
  )
    throw new RangeError("Expected a live six-vertex colored axes guide.");
  const axes = [x, y, z];
  if (
    !axes.every(
      (rgb) =>
        rgb.length === 3 &&
        rgb.every((value) => Number.isFinite(Math.fround(value))),
    )
  )
    throw new RangeError("Axis colors must fit finite Float32 storage.");
  for (const [i, rgb] of axes.entries()) {
    colors.set(rgb, 8 * i);
    colors.set(rgb, 8 * i + 4);
  }
  geometry.markDirty();
  return geometry;
}

/** Positive X, Y and Z axes in red, green and blue. */
export function axesGeometry(size = 1): BufferGeometry {
  requirePositive("size", size);
  const lines = new GuideLines(3);
  lines.line(0, 0, 0, size, 0, 0, [1, 0, 0], [1, 0.6, 0]);
  lines.line(0, 0, 0, 0, size, 0, [0, 1, 0], [0.6, 1, 0]);
  lines.line(0, 0, 0, 0, 0, size, [0, 0, 1], [0, 0.6, 1]);
  return lines.geometry();
}

/** Size, subdivision count and linear RGB colors of an XZ Cartesian grid. */
export interface GridGuideOptions {
  readonly size?: number;
  readonly divisions?: number;
  readonly color?: Rgb;
  readonly centerColor?: Rgb;
}

/** Centered square XZ grid. Even subdivision counts include the two central axes. */
export function gridGeometry(options: GridGuideOptions = {}): BufferGeometry {
  const half = requirePositive("size", options.size ?? 10) / 2;
  const divisions = requireSegments("divisions", options.divisions ?? 10, 1);
  const lines = new GuideLines(2 * (divisions + 1));
  for (let i = 0; i <= divisions; i++) {
    const offset = half * ((2 * i) / divisions - 1);
    const color =
      i * 2 === divisions
        ? (options.centerColor ?? darkGrid)
        : (options.color ?? lightGrid);
    lines.line(-half, 0, offset, half, 0, offset, color);
    lines.line(offset, 0, -half, offset, 0, half, color);
  }
  return lines.geometry();
}

/** Radius, concentric rings, radial spokes and ring tessellation of an XZ polar grid. */
export interface PolarGridGuideOptions {
  readonly radius?: number;
  readonly rings?: number;
  readonly spokes?: number;
  readonly segments?: number;
  readonly color?: Rgb;
  readonly alternateColor?: Rgb;
}

/** Concentric polygonal rings and optional spokes with alternating linear RGB colors. */
export function polarGridGeometry(
  options: PolarGridGuideOptions = {},
): BufferGeometry {
  const radius = requirePositive("radius", options.radius ?? 10);
  const rings = requireSegments("rings", options.rings ?? 8, 0);
  const spokes = requireSegments("spokes", options.spokes ?? 16, 0);
  const segments = requireSegments("segments", options.segments ?? 64, 3);
  const lines = new GuideLines(rings * segments + spokes);
  const colors: readonly Rgb[] = [
    options.color ?? lightGrid,
    options.alternateColor ?? darkGrid,
  ];
  for (let i = 0; i < spokes; i++) {
    const angle = (i * 2 * Math.PI) / spokes;
    lines.line(
      0,
      0,
      0,
      radius * Math.cos(angle),
      0,
      radius * Math.sin(angle),
      colors[i % 2],
    );
  }
  for (let i = 1; i <= rings; i++) {
    const r = radius * (i / rings);
    let x = r,
      z = 0;
    for (let j = 1; j <= segments; j++) {
      const angle = ((j % segments) * 2 * Math.PI) / segments;
      const nextX = r * Math.cos(angle),
        nextZ = r * Math.sin(angle);
      lines.line(x, 0, z, nextX, 0, nextZ, colors[(rings - i) % 2]);
      x = nextX;
      z = nextZ;
    }
  }
  return lines.geometry();
}
