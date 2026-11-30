import type { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Renderer } from "@fourjs/render";
import { GL, type WebglContext } from "./gl-program.js";

/** EXT_clip_control state for a context that supports zero-to-one clip depth. */
export interface GlClipControl {
  LOWER_LEFT_EXT: number;
  ZERO_TO_ONE_EXT: number;
  NEGATIVE_ONE_TO_ONE_EXT: number;
  clipControlEXT(origin: number, depth: number): void;
}

/** Requests zero-to-one clipping only when the application selects reverse depth. */
export function readClipControl(
  gl: WebglContext,
  requested: boolean,
): GlClipControl | null {
  return requested
    ? ((gl.getExtension?.("EXT_clip_control") as GlClipControl | null) ?? null)
    : null;
}

/** Switches the context at the camera pass boundary; lights and effects retain forward clipping. */
export function setClipControl(
  extension: GlClipControl | null | undefined,
  reversed: boolean,
): void {
  extension?.clipControlEXT(
    extension.LOWER_LEFT_EXT,
    reversed ? extension.ZERO_TO_ONE_EXT : extension.NEGATIVE_ONE_TO_ONE_EXT,
  );
}

/** Maps only ordered comparisons when the depth attachment stores near at one. */
export function glDepthFunc(compare: number, reversed: boolean): number {
  if (!reversed) return compare;
  switch (compare) {
    case GL.LESS:
      return GL.GREATER;
    case GL.LEQUAL:
      return GL.GEQUAL;
    case GL.GREATER:
      return GL.LESS;
    case GL.GEQUAL:
      return GL.LEQUAL;
    default:
      return compare;
  }
}

type ViewCamera = Parameters<Renderer["render"]>[1][number]["camera"];
/** Returns the authored matrix if possible, otherwise a float64 pass-local projection. */
export function glProjection(
  camera: ViewCamera,
  out: Matrix4,
  reversed: boolean,
): Matrix4 {
  const target = reversed ? "reversed-zero-to-one" : "negative-one-to-one";
  return (camera.projectionDepthRange ?? "negative-one-to-one") === target
    ? camera.projectionMatrix
    : copyCameraProjection(camera, out, target);
}
