import { Matrix4, Vector3 } from "@fourjs/math";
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
  mode: "mip" | "isosurface" | "emission";
  colorLimits?: readonly [number, number];
  threshold?: number;
  matrixWorld?: Matrix4;
  /** Emission–absorption sample count along the camera-to-exit ray, 1 to 887 like the bounded march. */
  steps?: number;
  /** Per-channel density multiplier applied to the sampled field in emission mode; defaults to grey. */
  scattering?: readonly [number, number, number];
}

const EMISSION_SCATTERING_ERROR =
  "Emission volume needs integer steps in [1, 887] and a finite scattering tint.";

/** Reads an optional emission tint: exactly three finite numbers, array or array-like. */
function finiteScatteringTriple(
  scattering: ScalarVolume["scattering"],
): readonly [number, number, number] | undefined {
  if (scattering === undefined) return undefined;
  if (
    scattering === null ||
    (typeof scattering !== "object" && typeof scattering !== "function")
  )
    throw new RangeError(EMISSION_SCATTERING_ERROR);
  const { length } = scattering as { length?: unknown };
  if (length !== 3) throw new RangeError(EMISSION_SCATTERING_ERROR);
  const like = scattering as ArrayLike<number>;
  const triple: [number, number, number] = [
    Number(like[0]),
    Number(like[1]),
    Number(like[2]),
  ];
  if (!triple.every(Number.isFinite))
    throw new RangeError(EMISSION_SCATTERING_ERROR);
  return triple;
}

/**
 * Uniform world scale per axis; refuses shear and non-uniform scale for emission
 * marching. Both shaders pack one scalar (`worldStep = delta * p[8].z`). r187's
 * `VolumetricLightingModel` instead marches camera→fragment in world space
 * (`stepSize = length(endPos - startPos) / steps`), so a general affine mesh
 * still has a correct world-length step. That case is tracked as #1508; this
 * packet keeps the similarity refusal the challenger tests pin.
 */
function emissionVoxelWorldScale(matrix: Matrix4): number {
  const axes = [0, 1, 2].map((i) =>
    new Vector3().setFromMatrixColumn(matrix, i),
  );
  const scales = axes.map((axis) => axis.lengthSq());
  const max = Math.max(...scales);
  const min = Math.min(...scales);
  const tolerance = max * 1e-10;
  if (
    !Number.isFinite(max) ||
    min <= Number.EPSILON ||
    max - min > tolerance ||
    axes.some((a, i) =>
      axes.slice(i + 1).some((b) => Math.abs(a.dot(b)) > tolerance),
    )
  )
    throw new RangeError(
      "Emission volume marching needs a uniformly scaled matrixWorld.",
    );
  return Math.sqrt((scales[0] + scales[1] + scales[2]) / 3);
}

/** Packs a camera ray transform and rendering parameters for the native scalar-volume shaders.
 *
 * The packed layout is eleven `vec4`s: the clip matrix, the field size and mode,
 * the color limits, the exit-face reprojection, the depth-composite flag, the
 * emission-march step count and voxel world scale, the per-channel scattering
 * tint, and the camera position in voxel space. The emission march spans the
 * camera-to-exit ray so its optical depth matches a camera-anchored reference
 * march, not just the near-plane clip origin.
 */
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
    steps,
    scattering,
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
    (mode !== "mip" && mode !== "isosurface" && mode !== "emission") ||
    ![low, high, threshold].every(Number.isFinite) ||
    !(high > low)
  )
    throw new RangeError(
      "Invalid scalar volume mode, threshold or color limits.",
    );
  const emission = mode === "emission";
  if (!emission && (steps !== undefined || scattering !== undefined))
    throw new RangeError("Volume steps and scattering require emission mode.");
  if (
    emission &&
    !(Number.isInteger(steps) && (steps ?? 0) >= 1 && (steps ?? 0) <= 887)
  )
    throw new RangeError(EMISSION_SCATTERING_ERROR);
  const scatteringTint = emission
    ? finiteScatteringTriple(scattering)
    : undefined;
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
  const values = new Float32Array(44);
  // Reproject the exit face into the target convention after ray-box intersection.
  const e = clip.elements;
  values.set([e[2], e[6], e[10], e[14], e[3], e[7], e[11], e[15]], 24);
  values[32] = volume.depthComposite ? (reversedDepth ? -1 : 1) : 0;
  if (emission) {
    const local = (volume.matrixWorld ?? new Matrix4()).clone();
    const voxel = emissionVoxelWorldScale(local);
    values[33] = steps ?? 0;
    values[34] = voxel;
    const [r, g, b] = scatteringTint ?? [1, 1, 1];
    values.set([r, g, b], 36);
    // Camera position in voxel space, so the march can span camera to exit.
    const world = local.invert();
    const w = camera.getViewWorldMatrix(new Matrix4()).elements;
    const [x, y, z] = [w[12], w[13], w[14]];
    values.set(
      [
        world.elements[0] * x +
          world.elements[4] * y +
          world.elements[8] * z +
          world.elements[12],
        world.elements[1] * x +
          world.elements[5] * y +
          world.elements[9] * z +
          world.elements[13],
        world.elements[2] * x +
          world.elements[6] * y +
          world.elements[10] * z +
          world.elements[14],
      ],
      40,
    );
  }
  values.set(clip.invert().elements);
  values.set(
    [
      data.width,
      data.height,
      data.depth,
      mode === "mip" ? 0 : mode === "isosurface" ? 1 : 2,
      low,
      high,
      threshold,
      colorMap.width,
    ],
    16,
  );
  return values;
}
