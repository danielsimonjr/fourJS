import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  type GaussianSplatAsset,
  writeGaussianCovariance,
} from "./gaussian-splat.js";
import { meshLoaderSettings } from "./mesh-loader-support.js";
import {
  invalidPly,
  plyFloat,
  plyHeader,
  plyReader,
  type PlyLoaderOptions,
} from "./ply.js";

/** A 3DGS point cloud with the original float spherical harmonics. */
export interface GaussianSplatPlyAsset extends GaussianSplatAsset {
  readonly sphericalHarmonicsDegree: 0 | 1 | 2 | 3;
  /** Splat-major, then increasing real SH coefficient (including DC), then RGB. */
  readonly sphericalHarmonics: Float32Array;
}

const baseFields = [
  "x",
  "y",
  "z",
  "scale_0",
  "scale_1",
  "scale_2",
  "rot_0",
  "rot_1",
  "rot_2",
  "rot_3",
  "opacity",
  "f_dc_0",
  "f_dc_1",
  "f_dc_2",
];
const restCounts = [0, 9, 24, 45] as const;

/** Reads standard GraphDeco Gaussian PLY files in ASCII or either binary byte order. */
export function createGaussianSplatPlyLoader(
  options: PlyLoaderOptions = {},
): AssetLoader<GaussianSplatPlyAsset> {
  const { maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "gaussian-splat-ply",
  );
  return {
    name: "gaussian-splat-ply",
    async load(response) {
      const bytes = new Uint8Array(
        await readBoundedBytes(response, maximumBytes, () =>
          invalidPly("Gaussian PLY exceeds maximumBytes."),
        ),
      );

      const { elements, format, cursor } = plyHeader(bytes);
      const vertex = elements.find((e) => e.name === "vertex");
      if (!vertex) return invalidPly("Gaussian PLY requires a vertex element.");
      const restCount = vertex.properties.filter((p) =>
        /^f_rest_\d+$/.test(p.name),
      ).length;
      const degree = restCounts.findIndex((count) => count === restCount);
      if (degree < 0)
        invalidPly("Unsupported Gaussian spherical harmonics degree.");
      const fields = [
        ...baseFields,
        ...Array.from({ length: restCount }, (_, i) => `f_rest_${i}`),
      ];
      const targets = vertex.properties.map((p) =>
        p.countType ? -1 : fields.indexOf(p.name),
      );
      if (fields.some((_, i) => !targets.includes(i)))
        invalidPly("Missing scalar Gaussian vertex property.");
      const count = vertex.count,
        stride = 3 + restCount;
      if (
        count * (40 + 4 * stride) + 4 * fields.length + 72 >
        maximumDecodedBytes
      )
        invalidPly("Gaussian PLY exceeds maximumDecodedBytes.");
      const positions = new Float32Array(3 * count),
        covariances = new Float32Array(6 * count),
        colors = new Uint8Array(4 * count),
        rgba = new Uint8ClampedArray(colors.buffer);
      const sphericalHarmonics = new Float32Array(stride * count),
        values = new Float32Array(fields.length),
        basis = new Float64Array(9);
      const reader = plyReader(bytes, format, cursor);
      for (const element of elements) {
        for (let row = 0; row < element.count; row++) {
          for (let i = 0; i < element.properties.length; i++) {
            const p = element.properties[i];
            if (p.countType) {
              const length = reader.read(p.countType);
              if (length < 0 || length > bytes.length)
                invalidPly("Invalid Gaussian PLY list length.");
              for (let j = 0; j < length; j++) reader.read(p.type);
            } else {
              const value = reader.read(p.type);
              if (element === vertex && targets[i] >= 0)
                values[targets[i]] = plyFloat(value);
            }
          }
          if (element !== vertex) continue;
          const [x, y, z, lx, ly, lz, w, qx, qy, qz, opacity] = values;
          positions[3 * row] = x;
          positions[3 * row + 1] = y;
          positions[3 * row + 2] = z;
          writeGaussianCovariance(
            covariances,
            6 * row,
            basis,
            Math.exp(lx),
            Math.exp(ly),
            Math.exp(lz),
            qx,
            qy,
            qz,
            w,
          );
          rgba[4 * row + 3] = 255 / (1 + Math.exp(-opacity));
          for (let channel = 0; channel < 3; channel++) {
            const dc = values[11 + channel];
            rgba[4 * row + channel] = 255 * (0.5 + 0.2820947917738781 * dc);
            sphericalHarmonics[stride * row + channel] = dc;
            for (let k = 0; k < restCount / 3; k++) {
              sphericalHarmonics[stride * row + 3 * (k + 1) + channel] =
                values[14 + channel * (restCount / 3) + k];
            }
          }
        }
      }
      reader.finish();
      if (!covariances.every(Number.isFinite))
        invalidPly("Gaussian covariance exceeds float32 range.");
      return {
        positions,
        covariances,
        colors,
        sphericalHarmonics,
        sphericalHarmonicsDegree: degree as 0 | 1 | 2 | 3,
      };
    },
  };
}
