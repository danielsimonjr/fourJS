import { ShaderGraphBuilder, type ShaderGraph } from "@fourjs/materials";
import type { GraphEffect } from "./effect-pass.js";

/** Screen-space image edge detection kernels. */
export type ImageEdgeFilter = "sobel" | "frei-chen";

function edgeGraph(filter: ImageEdgeFilter): ShaderGraph {
  const b = new ShaderGraphBuilder("screen");
  const uv = b.uv();
  const texel = b.uniform("texel", "vec2");
  const intensity = (x: number, y: number) => {
    const sample = b.sampler("source", uv.add(texel.multiply([x, y])));
    return filter === "sobel"
      ? sample.swizzle("x")
      : sample.swizzle("xyz").length();
  };
  const leftTop = intensity(-1, -1),
    top = intensity(0, -1),
    rightTop = intensity(1, -1);
  const left = intensity(-1, 0),
    right = intensity(1, 0);
  const leftBottom = intensity(-1, 1),
    bottom = intensity(0, 1),
    rightBottom = intensity(1, 1);
  const diagonal = leftTop.subtract(rightBottom);
  const antiDiagonal = leftBottom.subtract(rightTop);
  const horizontal = left.subtract(right);
  const vertical = top.subtract(bottom);
  const square = (v: typeof top) => v.multiply(v);
  let magnitude;
  if (filter === "sobel") {
    const dx = horizontal.multiply(2).add(diagonal).add(antiDiagonal);
    const dy = vertical.multiply(2).add(diagonal).subtract(antiDiagonal);
    magnitude = b.vec2(dx, dy).length();
  } else {
    const k = Math.SQRT1_2 / 2;
    const dx = diagonal
      .add(antiDiagonal)
      .multiply(k)
      .add(horizontal.multiply(0.5));
    const dy = diagonal
      .subtract(antiDiagonal)
      .multiply(k)
      .add(vertical.multiply(0.5));
    const twistX = horizontal
      .subtract(vertical)
      .multiply(k)
      .subtract(antiDiagonal.multiply(0.5));
    const twistY = diagonal
      .multiply(0.5)
      .subtract(horizontal.add(vertical).multiply(k));
    const edgeEnergy = square(dx)
      .add(square(dy))
      .add(square(twistX))
      .add(square(twistY));
    // The nine Frei-Chen masks are orthonormal. The full response energy is the sum of squared input intensities.
    const energy = [
      leftTop,
      top,
      rightTop,
      left,
      intensity(0, 0),
      right,
      leftBottom,
      bottom,
      rightBottom,
    ]
      .map(square)
      .reduce((sum, n) => sum.add(n));
    magnitude = edgeEnergy.divide(energy.max(1e-30)).pow(0.5);
  }
  b.output.color = b.vec4(magnitude, magnitude, magnitude, 1);
  return b.graph();
}

const graphs: Partial<Record<ImageEdgeFilter, ShaderGraph>> = {};

/** Detects one-source-texel edges and produces an opaque grayscale image. Sobel uses red as grayscale input. Frei-Chen uses RGB vector length. */
export function createImageEdgeEffect(
  filter: ImageEdgeFilter,
  width: number,
  height: number,
): GraphEffect {
  validateSourceSize(width, height);
  if (filter !== "sobel" && filter !== "frei-chen")
    throw new RangeError("Unknown image edge filter.");
  return {
    kind: "graph",
    graph: (graphs[filter] ??= edgeGraph(filter)),
    uniforms: { texel: [1 / width, 1 / height] },
  };
}

function validateSourceSize(width: number, height: number): void {
  if (!(
    Number.isInteger(width) &&
    width > 0 &&
    Number.isInteger(height) &&
    height > 0
  ))
    throw new RangeError("Expected positive integer source dimensions.");
}

let heightNormals: ShaderGraph | undefined;

/** Encodes forward differences of red-channel heights as opaque tangent-space RGB normals. */
export function createHeightNormalEffect(
  width: number,
  height: number,
  normalZ = 0.05,
): GraphEffect {
  validateSourceSize(width, height);
  if (!Number.isFinite(normalZ))
    throw new RangeError("Height normal Z must be finite.");
  if (!heightNormals) {
    const b = new ShaderGraphBuilder("screen"),
      uv = b.uv(),
      texel = b.uniform("texel", "vec2");
    const center = b.sampler("source").swizzle("x");
    const right = b
      .sampler("source", uv.add(texel.multiply([1, 0])))
      .swizzle("x");
    const above = b
      .sampler("source", uv.add(texel.multiply([0, 1])))
      .swizzle("x");
    const vector = b.vec3(
      center.subtract(right),
      center.subtract(above),
      b.uniform("normalZ", "float"),
    );
    const rgb = vector
      .divide(vector.length().max(1e-20))
      .multiply(0.5)
      .add(0.5);
    b.output.color = b.vec4(
      rgb.swizzle("x"),
      rgb.swizzle("y"),
      rgb.swizzle("z"),
      1,
    );
    heightNormals = b.graph();
  }
  return {
    kind: "graph",
    graph: heightNormals,
    uniforms: { texel: [1 / width, 1 / height], normalZ },
  };
}
