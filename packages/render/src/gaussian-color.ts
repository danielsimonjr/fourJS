import { srgbToLinear, type Vector3 } from "@fourjs/math";
import type { GaussianRasterSource } from "./gaussian-raster.js";

/** Creates a reusable evaluator for native RGB DC and view-dependent degree 1–3 Gaussian harmonics. */
export function gaussianColor(
  source: GaussianRasterSource,
  eye?: Readonly<Pick<Vector3, "x" | "y" | "z">>,
) {
  const floats = source.sphericalHarmonics;
  const degree = source.sphericalHarmonicsDegree ?? source.harmonicDegree ?? 0,
    stride = 3 * degree * (degree + 2),
    coefficients = source.harmonics;
  if (
    !Number.isInteger(degree) ||
    degree < 0 ||
    degree > 4 ||
    (floats
      ? floats.length !== ((stride + 3) * source.positions.length) / 3 ||
        degree > 3
      : (coefficients?.length ?? 0) !== (stride * source.positions.length) / 3)
  )
    throw new RangeError("Invalid Gaussian harmonic stream.");
  if (degree && !eye)
    throw new RangeError(
      "Directional Gaussian colors require a local camera position.",
    );
  const weights = new Float64Array(15),
    rgb = new Float64Array(3);
  return (i: number) => {
    let count = 0;
    if (eye && degree) {
      const k = 3 * i;
      let x = source.positions[k] - eye.x,
        y = source.positions[k + 1] - eye.y,
        z = source.positions[k + 2] - eye.z;
      const length = Math.hypot(x, y, z);
      if (length) {
        x /= length;
        y /= length;
        z /= length;
        weights[0] = -0.4886025 * y;
        weights[1] = 0.4886025 * z;
        weights[2] = -0.4886025 * x;
        count = 3;
        if (degree >= 2) {
          const xx = x * x,
            yy = y * y,
            zz = z * z;
          weights[3] = 1.0925484 * x * y;
          weights[4] = -1.0925484 * y * z;
          weights[5] = 0.3153915 * (2 * zz - xx - yy);
          weights[6] = -1.0925484 * x * z;
          weights[7] = 0.5462742 * (xx - yy);
          count = 8;
          if (degree >= 3) {
            weights[8] = -0.5900436 * y * (3 * xx - yy);
            weights[9] = 2.8906114 * x * y * z;
            weights[10] = -0.4570458 * y * (4 * zz - xx - yy);
            weights[11] = 0.3731763 * z * (2 * zz - 3 * xx - 3 * yy);
            weights[12] = -0.4570458 * x * (4 * zz - xx - yy);
            weights[13] = 1.4453057 * z * (xx - yy);
            weights[14] = -0.5900436 * x * (xx - 3 * yy);
            count = 15;
          }
        }
      }
    }
    for (let c = 0; c < 3; c++) {
      const dc = i * (stride + 3) + c;
      let color = floats
        ? 0.5 + 0.2820947917738781 * floats[dc]
        : source.colors[i * 4 + c] / 255;
      for (let h = 0; h < count; h++)
        color +=
          weights[h] *
          (floats
            ? floats[dc + 3 * (h + 1)]
            : (coefficients![i * stride + 3 * h + c] - 128) / 128);
      const channel = Math.max(0, color);
      rgb[c] =
        source.colorSpace === "lin_rec709_display"
          ? channel
          : srgbToLinear(Math.min(1, channel));
    }
    return rgb;
  };
}
