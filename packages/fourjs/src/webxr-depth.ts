import { Matrix4 } from "@fourjs/math";
import type { Viewport } from "@fourjs/scene";
import type { WebXRFrame, WebXRView, WebXRSession } from "./webxr-types.js";

import type {
  WebXRDepthFormat,
  WebXRDepthBinding,
  WebXRRuntimeCpuDepth,
  WebXRRuntimeGpuDepth,
} from "./webxr-types.js";

type Surface = {
  readonly width: number;
  readonly height: number;
  readonly format: WebXRDepthFormat;
  readonly rawValueToMeters: number;
  readonly normDepthBufferFromNormView: Matrix4;
};

/** Per-view depth available during onFrame. CPU sampling accepts normalized view coordinates,
 * returns perpendicular depth in meters, and returns zero for an invalid runtime depth sample. */
export type WebXRDepth = Surface &
  (
    | {
        readonly usage: "cpu-optimized";
        sampleMeters(x: number, y: number): number;
      }
    | {
        readonly usage: "gpu-optimized";
        readonly texture: object;
        readonly textureType: "texture" | "texture-array";
        readonly imageIndex: number | null;
      }
  );

/** The native eye viewport and its optional frame-local depth information. */
export interface WebXRViewport extends Viewport {
  eye: string;
  depth: WebXRDepth | null;
}

/** Reads borrowed per-eye CPU or WebGL depth only for sessions configured for depth sensing. */
export function webXRDepthReader(
  session: WebXRSession,
  gl: object,
  enabled: boolean,
  suppliedBinding?: WebXRDepthBinding,
) {
  let usage: WebXRSession["depthUsage"],
    format: WebXRSession["depthDataFormat"];
  if (enabled) {
    try {
      usage = session.depthUsage;
      format = session.depthDataFormat;
    } catch (error) {
      // Older browsers may omit enabledFeatures and throw when depth was not granted.
      if (!(
        error instanceof Error &&
        (error.name === "InvalidStateError" ||
          error.name === "NotSupportedError")
      ))
        throw error;
    }
  }
  let epoch = 0;
  let binding: WebXRDepthBinding | null | undefined = suppliedBinding;
  function requireCurrent(token: number): void {
    if (token !== epoch)
      throw new Error(
        "XR depth is only available during its presentation frame.",
      );
  }
  return {
    clear(): void {
      epoch++;
    },
    read(frame: WebXRFrame, view: WebXRView): WebXRDepth | null {
      if (!usage || session.depthActive === false) return null;
      if (
        format !== "float32" &&
        format !== "unsigned-short" &&
        format !== "luminance-alpha"
      )
        return null;
      let info: WebXRRuntimeCpuDepth | WebXRRuntimeGpuDepth | null | undefined;
      if (usage === "cpu-optimized") info = frame.getDepthInformation?.(view);
      else if (usage === "gpu-optimized") {
        if (binding === undefined) {
          const host = globalThis as {
            XRWebGLBinding?: new (
              session: WebXRSession,
              gl: object,
            ) => WebXRDepthBinding;
          };
          binding = host.XRWebGLBinding
            ? new host.XRWebGLBinding(session, gl)
            : null;
        }
        info = binding?.getDepthInformation?.(view);
      }
      if (!info) return null;
      const { width, height, rawValueToMeters, normDepthBufferFromNormView } =
        info;
      if (
        !Number.isSafeInteger(width) ||
        !Number.isSafeInteger(height) ||
        width < 1 ||
        height < 1 ||
        !(rawValueToMeters > 0) ||
        !Number.isFinite(rawValueToMeters)
      )
        return null;
      const matrix = normDepthBufferFromNormView.matrix;
      if (matrix.length !== 16 || !matrix.every(Number.isFinite)) return null;
      const surface = {
        width,
        height,
        format,
        rawValueToMeters,
        normDepthBufferFromNormView: new Matrix4().fromArray(matrix),
      };
      const token = epoch;
      if ("data" in info) {
        const bytes = info.data;
        if (
          bytes.byteLength !==
          width * height * (format === "float32" ? 4 : 2)
        )
          return null;
        const data =
          format === "float32"
            ? new Float32Array(bytes)
            : new Uint16Array(bytes);
        return {
          ...surface,
          usage: "cpu-optimized",
          sampleMeters(x, y) {
            requireCurrent(token);
            if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1))
              throw new RangeError(
                "XR depth view coordinates must be within [0, 1].",
              );
            const e = surface.normDepthBufferFromNormView.elements;
            const u = e[0] * x + e[4] * y + e[12],
              v = e[1] * x + e[5] * y + e[13];
            const col = Math.max(0, Math.min(width - 1, Math.trunc(u * width)));
            const row = Math.max(
              0,
              Math.min(height - 1, Math.trunc(v * height)),
            );
            return data[row * width + col] * rawValueToMeters;
          },
        };
      }
      const { texture, textureType, imageIndex } = info;
      return {
        ...surface,
        usage: "gpu-optimized",
        textureType,
        imageIndex,
        get texture() {
          requireCurrent(token);
          return texture;
        },
      };
    },
  };
}
