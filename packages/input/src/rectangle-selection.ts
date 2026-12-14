import { Matrix4, type DepthRange } from "@fourjs/math";
import {
  isLODVisible,
  resolveWorldTransform,
  type Camera,
} from "@fourjs/scene";
import type { Pickable } from "./pick.js";

/** Local bounds for an object or an individual instance nested beneath its node. */
export interface RectangleCandidate extends Pick<
  Pickable,
  "node" | "boundsMin" | "boundsMax"
> {
  readonly instanceMatrix?: Matrix4;
}
/** Two opposite corners in normalized device coordinates (+Y up). */
export interface SelectionRectangle {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Selects candidate centers or complete local boxes within the camera's clipped screen rectangle.
 * Results retain the input order and candidate identity, including distinct instances on a shared node.
 */
export function selectRectangle<T extends RectangleCandidate>(
  camera: Camera,
  rect: SelectionRectangle,
  candidates: readonly T[],
  options: {
    readonly mode?: "center" | "enclosed";
    readonly depthRange?: DepthRange;
  } = {},
  out: T[] = [],
): T[] {
  if (candidates === out)
    throw new RangeError(
      "Selection results require independent output storage.",
    );
  out.length = 0;
  const left = Math.max(-1, Math.min(rect.x1, rect.x2)),
    right = Math.min(1, Math.max(rect.x1, rect.x2));
  const bottom = Math.max(-1, Math.min(rect.y1, rect.y2)),
    top = Math.min(1, Math.max(rect.y1, rect.y2));
  if (!(left <= right && bottom <= top)) return out;
  const clipFromWorld = new Matrix4(),
    clipFromLocal = new Matrix4();
  camera.getViewWorldMatrix(clipFromWorld);
  if (!clipFromWorld.determinant()) return out;
  clipFromWorld.invert().premultiply(camera.projectionMatrix);
  const e = clipFromLocal.elements,
    zeroDepth =
      (options.depthRange ?? camera.projectionDepthRange) !==
      "negative-one-to-one";
  function inside(x: number, y: number, z: number) {
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (!(w > 0 && Number.isFinite(w))) return false;
    const u = e[0] * x + e[4] * y + e[8] * z + e[12],
      v = e[1] * x + e[5] * y + e[9] * z + e[13],
      depth = e[2] * x + e[6] * y + e[10] * z + e[14];
    // Closed bounds include endpoints within the rounding error of a clip-space transform.
    const eps = 16 * Number.EPSILON * w;
    return (
      u >= left * w - eps &&
      u <= right * w + eps &&
      v >= bottom * w - eps &&
      v <= top * w + eps &&
      depth >= (zeroDepth ? 0 : -w) - eps &&
      depth <= w + eps
    );
  }
  for (const candidate of candidates) {
    const { node, boundsMin: min, boundsMax: max } = candidate;
    if (
      !(min.x <= max.x && min.y <= max.y && min.z <= max.z) ||
      !isLODVisible(node, camera)
    )
      continue;
    clipFromLocal.multiplyMatrices(clipFromWorld, resolveWorldTransform(node));
    if (candidate.instanceMatrix)
      clipFromLocal.multiply(candidate.instanceMatrix);
    if (options.mode === "enclosed") {
      let enclosed = true;
      for (let i = 0; i < 8 && enclosed; i++)
        enclosed = inside(
          i & 1 ? max.x : min.x,
          i & 2 ? max.y : min.y,
          i & 4 ? max.z : min.z,
        );
      if (enclosed) out.push(candidate);
    } else if (
      inside(
        min.x * 0.5 + max.x * 0.5,
        min.y * 0.5 + max.y * 0.5,
        min.z * 0.5 + max.z * 0.5,
      )
    )
      out.push(candidate);
  }
  return out;
}
