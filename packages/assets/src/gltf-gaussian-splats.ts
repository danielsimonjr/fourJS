import {
  writeGaussianCovariance,
  type GaussianSplatAsset,
} from "./gaussian-splat.js";
import { asObject, readFloats, refuse, type ParseContext } from "./gltf.js";

/** Local-space Gaussian splats and the authored display encoding of their reconstructed colors. */
export interface GltfGaussianSplats extends GaussianSplatAsset {
  readonly colorSpace: "srgb_rec709_display" | "lin_rec709_display";
  readonly sphericalHarmonicsDegree: number;
  /** Per-splat, increasing real SH order, RGB triplets including unquantized DC. */
  readonly sphericalHarmonics: Float32Array;
}
const extension = "KHR_gaussian_splatting";

/** Opt-in decoder for ellipse primitives. Pass as createGltfLoader's gaussianSplats option. */
export function decodeGltfGaussianSplats(
  context: ParseContext,
  record: Record<string, unknown>,
  positions: Float32Array,
  indices: Uint16Array | Uint32Array | undefined,
  attributeIndex: (key: string) => number | null,
  where: string,
): GltfGaussianSplats | undefined {
  const { url } = context;
  if (record.extensions === undefined) return;
  const def = asObject(record.extensions, url, where + ".extensions")[
    extension
  ];
  if (def === undefined) return;
  const path = where + ".extensions." + extension;
  const spec = asObject(def, url, path);
  const { colorSpace } = spec;
  if (
    record.mode !== 0 ||
    spec.kernel !== "ellipse" ||
    (colorSpace !== "lin_rec709_display" &&
      colorSpace !== "srgb_rec709_display") ||
    (spec.projection ?? "perspective") !== "perspective" ||
    (spec.sortingMethod ?? "cameraDistance") !== "cameraDistance"
  )
    refuse(
      url,
      path,
      "expected POINTS with an ellipse kernel, Rec.709 display space, perspective projection and cameraDistance sorting.",
    );
  const attrs = asObject(record.attributes, url, where + ".attributes");
  let degree = 0;
  for (const key of Object.keys(attrs)) {
    if (!key.startsWith(extension + ":SH_")) continue;
    const match =
      /^KHR_gaussian_splatting:SH_DEGREE_([0-3])_COEF_([0-6])$/.exec(key);
    if (!match || +match[2] > 2 * +match[1])
      refuse(url, path, "invalid spherical harmonic coefficient semantic.");
    degree = Math.max(degree, +match[1]);
  }
  const count = indices?.length ?? positions.length / 3,
    stride = 3 * (degree + 1) ** 2;
  // Reserve all retained outputs and temporary decoded attribute storage before reading an accessor.
  const bytes =
    count * ((indices ? 12 : 0) + 28 + 4 * stride) +
    (positions.length / 3) * (32 + 4 * stride) +
    72;
  if (bytes > context.remainingAssemblyBytes)
    refuse(
      url,
      path,
      "Gaussian splats exceed the document assembly byte budget.",
    );
  context.remainingAssemblyBytes -= bytes;
  function read(
    name: string,
    type: string,
    policy: "none" | "scale" | "unsigned" | "all",
  ) {
    const semantic = extension + ":" + name;
    const index = attributeIndex(semantic);
    if (index === null) refuse(url, path, "missing " + semantic + ".");
    const accessor = context.accessors[index];
    if (
      name === "ROTATION" &&
      ![5126, 5120, 5122].includes(accessor.componentType)
    )
      refuse(
        url,
        path,
        "rotation requires FLOAT or signed normalized components.",
      );
    return readFloats(
      context,
      index,
      [type],
      policy,
      where + ".attributes." + semantic,
    );
  }
  const scale = read("SCALE", "VEC3", "scale"),
    rotate = read("ROTATION", "VEC4", "all"),
    alpha = read("OPACITY", "SCALAR", "unsigned");
  if (!scale.every((v) => v >= 0) || !alpha.every((v) => v >= 0 && v <= 1))
    refuse(
      url,
      path,
      "Gaussian scales must be nonnegative and opacity must be in [0, 1].",
    );
  const sh = new Float32Array(count * stride);
  for (let l = 0; l <= degree; l++)
    for (let k = 0; k < 2 * l + 1; k++) {
      const coeff = read(`SH_DEGREE_${l}_COEF_${k}`, "VEC3", "none");
      for (let i = 0; i < count; i++) {
        const offset = 3 * (indices?.[i] ?? i),
          dst = i * stride + 3 * (l * l + k);
        for (let c = 0; c < 3; c++) sh[dst + c] = coeff[offset + c];
      }
    }
  const centers = indices ? new Float32Array(count * 3) : positions,
    covariances = new Float32Array(count * 6),
    colors = new Uint8Array(count * 4),
    rgba = new Uint8ClampedArray(colors.buffer),
    basis = new Float64Array(9);
  for (let i = 0; i < count; i++) {
    const src = indices?.[i] ?? i,
      p = 3 * src,
      q = 4 * src;
    writeGaussianCovariance(
      covariances,
      6 * i,
      basis,
      scale[p],
      scale[p + 1],
      scale[p + 2],
      rotate[q],
      rotate[q + 1],
      rotate[q + 2],
      rotate[q + 3],
    );
    for (let c = 0; c < 3; c++) {
      if (indices) centers[3 * i + c] = positions[p + c];
      rgba[4 * i + c] = 255 * (0.5 + 0.2820947917738781 * sh[i * stride + c]);
    }
    rgba[4 * i + 3] = 255 * alpha[src];
  }
  if (!covariances.every(Number.isFinite))
    refuse(url, path, "Gaussian covariance exceeds float32 range.");
  return {
    positions: centers,
    covariances,
    colors,
    colorSpace,
    sphericalHarmonics: sh,
    sphericalHarmonicsDegree: degree,
  };
}
