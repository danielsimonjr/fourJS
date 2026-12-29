import type { Matrix4, DepthRange, Vector3 } from "@fourjs/math";
import {
  RENDER_RADIX_SORT_WASM_THRESHOLD,
  runWasmRadixSortF64Indexed,
} from "@fourjs/wasm-kernels/render";
import type { GaussianRasterSource } from "./gaussian-source.js";

/** Reusable scratch buffers for zero-allocation visible-depth radix sorting. */
let visibleDepthScratch = new Float64Array(0);

/** Visits visible centers with their projected covariance in pixel units. */
export function projectGaussians(
  source: GaussianRasterSource,
  localToClip: Matrix4,
  width: number,
  height: number,
  depthRange: DepthRange | undefined,
  backToFront: boolean,
  visit: (
    index: number,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    det: number,
  ) => void,
  localEye?: Readonly<Pick<Vector3, "x" | "y" | "z">>,
  localToWorld?: Matrix4,
) {
  const { positions, covariances, colors } = source,
    n = positions.length / 3;
  if (
    !Number.isInteger(n) ||
    covariances.length !== 6 * n ||
    colors.length !== 4 * n
  )
    throw new RangeError("Gaussian raster streams have inconsistent lengths.");
  const e = localToClip.elements,
    depth = new Float64Array(n),
    order = new Uint32Array(n);
  const radial = source.sortingMethod === "cameraDistance";
  if (radial && !localEye)
    throw new RangeError(
      "Radial Gaussian sorting requires a local camera position.",
    );
  const world = localToWorld?.elements;
  const minZ =
    (depthRange ?? "negative-one-to-one") === "negative-one-to-one" ? -1 : 0;
  let visible = 0;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3],
      y = positions[i * 3 + 1],
      z = positions[i * 3 + 2],
      w = e[3] * x + e[7] * y + e[11] * z + e[15];
    const ndc = (e[2] * x + e[6] * y + e[10] * z + e[14]) / w;
    if (w > 0 && ndc >= minZ && ndc <= 1 && colors[4 * i + 3]) {
      if (radial) {
        const dx = x - localEye!.x,
          dy = y - localEye!.y,
          dz = z - localEye!.z;
        // Translation cancels for the displacement. Keep the world's metric under parent scale or shear.
        const wx = world ? world[0] * dx + world[4] * dy + world[8] * dz : dx;
        const wy = world ? world[1] * dx + world[5] * dy + world[9] * dz : dy;
        const wz = world ? world[2] * dx + world[6] * dy + world[10] * dz : dz;
        depth[i] = wx * wx + wy * wy + wz * wz;
      } else depth[i] = ndc;
      order[visible++] = i;
    }
  }
  const sorted = order.subarray(0, visible);
  if (visible >= RENDER_RADIX_SORT_WASM_THRESHOLD) {
    if (visibleDepthScratch.length < visible) {
      visibleDepthScratch = new Float64Array(visible);
    }
    for (let k = 0; k < visible; k += 1) {
      visibleDepthScratch[k] = depth[sorted[k]];
    }
    if (
      !runWasmRadixSortF64Indexed(visibleDepthScratch, sorted, visible, false)
    ) {
      sorted.sort((a, b) => depth[a] - depth[b]);
    }
  } else {
    sorted.sort((a, b) => depth[a] - depth[b]);
  }
  const jx = new Float64Array(3),
    jy = new Float64Array(3);
  function covariance(i: number, a: Float64Array, b: Float64Array) {
    const c = covariances,
      k = 6 * i;
    return (
      a[0] * (c[k] * b[0] + c[k + 1] * b[1] + c[k + 2] * b[2]) +
      a[1] * (c[k + 1] * b[0] + c[k + 3] * b[1] + c[k + 4] * b[2]) +
      a[2] * (c[k + 2] * b[0] + c[k + 4] * b[1] + c[k + 5] * b[2])
    );
  }
  if (backToFront !== (!radial && depthRange === "reversed-zero-to-one"))
    sorted.reverse();
  for (const i of sorted) {
    const x = positions[i * 3],
      y = positions[i * 3 + 1],
      z = positions[i * 3 + 2],
      w = e[3] * x + e[7] * y + e[11] * z + e[15];
    const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w,
      py = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
    // Pixel-space Jacobian of the homogeneous divide, including model transforms.
    for (let k = 0; k < 3; k++) {
      jx[k] = (width * 0.5 * (e[k * 4] - px * e[k * 4 + 3])) / w;
      jy[k] = (height * 0.5 * (e[k * 4 + 1] - py * e[k * 4 + 3])) / w;
    }
    const a = covariance(i, jx, jx) + 0.3,
      b = covariance(i, jx, jy),
      c = covariance(i, jy, jy) + 0.3,
      det = a * c - b * b;
    if (!(det > 0 && a > 0 && c > 0)) continue;
    const zNdc = radial
      ? (e[2] * x + e[6] * y + e[10] * z + e[14]) / w
      : depth[i];
    visit(i, px, py, zNdc, a, b, c, det);
  }
}
