import { SphericalHarmonics3, Vector3, srgbToLinear } from "@fourjs/math";
import { decodeFloat16, float16Words } from "./float16.js";
import { SHADOW_CUBE_FACES } from "./shadow-atlas.js";
import {
  isNormalizedByteFormat,
  textureTexelBytes,
  type Texture,
} from "./texture.js";

// Integral of the cube-face solid-angle density from (0,0) to (x,y).
function area(x: number, y: number): number {
  return Math.atan2(x * y, Math.sqrt(1 + x * x + y * y));
}

/** Projects a linear float32 radiance cube or a CPU-backed native cube texture into nine world-space RGB coefficients. */
export function projectCubeToSH(
  cube:
    | Texture
    | {
        readonly width: number;
        readonly height: number;
        readonly data: Float32Array;
      },
  out = new SphericalHarmonics3(),
  weighting: "center" | "exact" = "center",
): SphericalHarmonics3 {
  const { width: size, height, data } = cube;
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size !== height ||
    data === null ||
    ("dimension" in cube && cube.dimension !== "cube")
  ) {
    throw new RangeError("Expected a CPU-backed cube with six square faces.");
  }
  let read: (index: number) => number;
  let components = data.length;
  let channels = 4;
  if (data instanceof Float32Array) {
    read = (i) => data[i];
  } else if ("format" in cube && cube.format === "rgba16float") {
    const words = float16Words(data);
    components = words.length;
    read = (i) => decodeFloat16(words[i]);
  } else if ("format" in cube && isNormalizedByteFormat(cube.format)) {
    channels = textureTexelBytes(cube.format);
    read =
      cube.colorSpace === "srgb"
        ? (i) => srgbToLinear(data[i] / 255)
        : (i) => data[i] / 255;
  } else {
    throw new RangeError("Unsupported cube radiance format.");
  }
  if (components !== size * size * 6 * channels)
    throw new RangeError("Invalid cube radiance length.");

  const coefficients = new Float64Array(27);
  const basis = new Float64Array(9);
  const direction = new Vector3();
  let totalWeight = 0,
    texel = 0;
  for (const { forward, right, up } of SHADOW_CUBE_FACES) {
    for (let row = 0; row < size; row++) {
      const t = 1 - (2 * (row + 0.5)) / size;
      for (let col = 0; col < size; col++, texel += channels) {
        const s = 1 - (2 * (col + 0.5)) / size;
        direction.set(
          forward[0] + right[0] * s + up[0] * t,
          forward[1] + right[1] * s + up[1] * t,
          forward[2] + right[2] * s + up[2] * t,
        );
        // The cube-to-sphere solid-angle Jacobian at the texel centre.
        // The constant texel area cancels in the final 4π normalization.
        const length = direction.length();
        const half = 1 / size;
        const weight =
          weighting === "exact"
            ? area(s + half, t + half) -
              area(s - half, t + half) -
              area(s + half, t - half) +
              area(s - half, t - half)
            : 1 / (length * length * length);
        totalWeight += weight;
        direction.scale(1 / length);
        SphericalHarmonics3.getBasisAt(direction, basis);
        const r = read(texel),
          g = channels > 1 ? read(texel + 1) : 0,
          b = channels > 2 ? read(texel + 2) : 0;
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
          throw new RangeError("Cube radiance components must be finite.");
        }
        for (let k = 0; k < 9; k++) {
          const w = weight * basis[k];
          coefficients[3 * k] += r * w;
          coefficients[3 * k + 1] += g * w;
          coefficients[3 * k + 2] += b * w;
        }
      }
    }
  }
  return out.fromArray(coefficients).scale((4 * Math.PI) / totalWeight);
}
