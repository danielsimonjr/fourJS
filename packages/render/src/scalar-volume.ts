import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { Texture } from "./texture.js";

/** Scalar field in red, a linear color lookup table, and its native voxel-to-world transform.
 * Texel centers use the reference volume's coordinate system: the first voxel is centered at zero.
 */
export interface ScalarVolume {
  /** Load scene color/depth and depth-test/write the proxy box exit face, matching r187. */
  depthComposite?: boolean;
  data: Texture;
  colorMap: Texture;
  mode: "mip" | "isosurface";
  colorLimits?: readonly [number, number];
  threshold?: number;
  matrixWorld?: Matrix4;
}

/** Packs a camera ray transform and rendering parameters for the native scalar-volume shaders. */
export function scalarVolumeParameters(
  volume: ScalarVolume,
  camera: Camera,
  reversedDepth = false,
): Float32Array {
  const {
    data,
    colorMap,
    mode,
    threshold = 0.5,
    colorLimits: [low, high] = [0, 1],
  } = volume;
  const formats = ["r8unorm", "rg8unorm", "rgba8unorm", "rgba16float"];
  if (
    data.disposed ||
    data.dimension !== "3d" ||
    !formats.includes(data.format) ||
    data.colorSpace === "srgb"
  )
    throw new RangeError(
      "Expected a live linear, filterable scalar 3D texture.",
    );
  if (
    colorMap.disposed ||
    colorMap.dimension !== "2d" ||
    !formats.includes(colorMap.format)
  )
    throw new RangeError("Expected a live filterable 2D colormap.");
  if (
    (mode !== "mip" && mode !== "isosurface") ||
    ![low, high, threshold].every(Number.isFinite) ||
    !(high > low)
  )
    throw new RangeError(
      "Invalid scalar volume mode, threshold or color limits.",
    );
  camera.updateViewMatrix();
  const clip = copyCameraProjection(
    camera,
    new Matrix4(),
    "negative-one-to-one",
  ).multiply(camera.viewMatrix);
  if (volume.matrixWorld) clip.multiply(volume.matrixWorld);
  const determinant = clip.determinant();
  if (!Number.isFinite(determinant) || determinant === 0)
    throw new RangeError("Singular volume projection.");
  const values = new Float32Array(36);
  // Reproject the exit face into the target convention after ray-box intersection.
  const e = clip.elements;
  values.set([e[2], e[6], e[10], e[14], e[3], e[7], e[11], e[15]], 24);
  values[32] = volume.depthComposite ? (reversedDepth ? -1 : 1) : 0;
  values.set(clip.invert().elements);
  values.set(
    [
      data.width,
      data.height,
      data.depth,
      mode === "mip" ? 0 : 1,
      low,
      high,
      threshold,
      colorMap.width,
    ],
    16,
  );
  return values;
}
