import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Peak-normalized linear photometric intensity, with polar angle across X and azimuth across Y. */
export interface IesProfile {
  readonly width: 180;
  readonly height: 1 | 360;
  readonly data: Float32Array;
  readonly peakCandela: number;
  readonly photometricType: 1 | 2 | 3;
  readonly tilt?: {
    readonly geometry: number;
    readonly angles: Float64Array;
    readonly multipliers: Float64Array;
  };
}

function invalid(reason: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", reason, {
    context: { loader: "ies" },
  });
}

/** Loads LM-63 photometric distributions with symmetric, mirrored and full-azimuth measurements. */
export function createIesLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<IesProfile> {
  const settings = meshLoaderSettings(options, "IES");
  return {
    name: "ies",
    async load(response) {
      const bytes = await readBoundedBytes(
        response,
        settings.maximumBytes,
        () => invalid("IES exceeds maximumBytes."),
      );

      if (!settings.decode)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          "IES requires a text decoder.",
        );
      const text = settings.decode(bytes);
      const tiltLine = /^\s*TILT\s*=\s*([^\r\n]+?)\s*$/im.exec(text);
      if (!tiltLine) invalid("Missing IES TILT directive.");
      const tokens = /[^\s,]+/g;
      tokens.lastIndex = tiltLine.index + tiltLine[0].length;
      function number(): number {
        const value = tokens.exec(text)?.[0];
        if (
          !value ||
          !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
          !Number.isFinite(Number(value))
        )
          invalid("Invalid or missing IES numeric field.");
        return Number(value);
      }
      function count(): number {
        const n = number();
        if (!Number.isSafeInteger(n) || n < 1)
          invalid("Invalid IES sample count.");
        return n;
      }
      let remaining = settings.maximumDecodedBytes;
      function reserve(n: number) {
        if (n > remaining) invalid("IES exceeds maximumDecodedBytes.");
        remaining -= n;
      }
      function values(n: number, ordered: boolean): Float64Array {
        reserve(8 * n);
        const result = new Float64Array(n);
        for (let i = 0; i < n; i++) {
          result[i] = number();
          if (ordered && i && result[i] <= result[i - 1])
            invalid("IES angles must increase.");
        }
        return result;
      }
      let tilt: IesProfile["tilt"];
      const mode = tiltLine[1].toUpperCase();
      if (mode === "INCLUDE") {
        const geometry = count(),
          n = count();
        if (geometry > 3) invalid("Invalid IES tilt geometry.");
        tilt = {
          geometry,
          angles: values(n, true),
          multipliers: values(n, false),
        };
      } else if (mode !== "NONE")
        invalid("External IES tilt data requires a separate file.");
      count();
      number();
      const multiplier = number(),
        verticalCount = count(),
        horizontalCount = count(),
        photometricType = count();
      if (
        photometricType !== 1 &&
        photometricType !== 2 &&
        photometricType !== 3
      )
        invalid("Invalid IES photometric type.");
      for (let i = 0; i < 4; i++) number();
      const scale = multiplier * number() * number();
      number();
      const vertical = values(verticalCount, true),
        horizontal = values(horizontalCount, true);
      const intensities = values(verticalCount * horizontalCount, false);
      if (tokens.exec(text))
        invalid("Unexpected IES data after candela table.");
      let peakCandela = 0;
      for (let i = 0; i < intensities.length; i++) {
        intensities[i] *= scale;
        if (!Number.isFinite(intensities[i]) || intensities[i] < 0)
          invalid("Invalid IES candela value.");
        peakCandela = Math.max(peakCandela, intensities[i]);
      }
      const base = horizontal[0],
        span = horizontal[horizontalCount - 1] - base;
      if (span > 360) invalid("IES horizontal range exceeds 360 degrees.");
      const height = horizontalCount === 1 ? 1 : 360;
      reserve(180 * height * 4);
      const data = new Float32Array(180 * height);
      function lower(angles: Float64Array, v: number): number {
        let lo = 0,
          hi = angles.length - 1;
        while (hi - lo > 1) {
          const mid = Math.floor((lo + hi) / 2);
          if (angles[mid] <= v) lo = mid;
          else hi = mid;
        }
        return lo;
      }
      for (let y = 0; y < height; y++) {
        let azimuth = y;
        if (span > 0 && span <= 180) {
          azimuth %= 2 * span;
          azimuth = Math.min(azimuth, 2 * span - azimuth);
        }
        const wrap = azimuth > span && span > 180;
        const a = wrap
          ? horizontalCount - 1
          : lower(horizontal, base + azimuth);
        const b = wrap ? 0 : Math.min(a + 1, horizontalCount - 1);
        const mix =
          a === b
            ? 0
            : (azimuth - (horizontal[a] - base)) /
              ((wrap ? 360 : horizontal[b] - base) - (horizontal[a] - base));
        for (let x = 0; x < 180; x++) {
          const angle = (x * 180) / 179;
          if (
            !peakCandela ||
            angle < vertical[0] ||
            angle > vertical[verticalCount - 1]
          )
            continue;
          const i = lower(vertical, angle),
            j = Math.min(i + 1, verticalCount - 1);
          const t =
            i === j ? 0 : (angle - vertical[i]) / (vertical[j] - vertical[i]);
          const v0 =
            intensities[a * verticalCount + i] * (1 - t) +
            intensities[a * verticalCount + j] * t;
          const v1 =
            intensities[b * verticalCount + i] * (1 - t) +
            intensities[b * verticalCount + j] * t;
          data[y * 180 + x] = (v0 + (v1 - v0) * mix) / peakCandela;
        }
      }
      return {
        width: 180,
        height,
        data,
        peakCandela,
        photometricType,
        ...(tilt ? { tilt } : {}),
      };
    },
  };
}
