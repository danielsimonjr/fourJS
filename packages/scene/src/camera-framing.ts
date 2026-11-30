import { Matrix4, Vector2, type Vector3 } from "@fourjs/math";
import type {
  Camera,
  PerspectiveCamera,
  OrthographicCamera,
} from "./camera.js";

/** Returns the camera-plane corners at a positive viewing distance using the current projection. */
export function getCameraViewBounds(
  camera: PerspectiveCamera | OrthographicCamera,
  distance: number,
  min: Vector2,
  max: Vector2,
): void {
  const p = camera.projectionMatrix.elements;
  const w = p[15] - distance * p[11];
  const x = distance * p[8] - p[12],
    y = distance * p[9] - p[13];
  min.set((x - w) / p[0], (y - w) / p[5]);
  max.set((x + w) / p[0], (y + w) / p[5]);
}

/** Returns the width and height visible at a viewing distance, including any active tile. */
export function getCameraViewSize(
  camera: PerspectiveCamera | OrthographicCamera,
  distance: number,
  out = new Vector2(),
): Vector2 {
  const p = camera.projectionMatrix.elements;
  const span = 2 * (p[15] - distance * p[11]);
  return out.set(span / p[0], span / p[5]);
}

const viewWorld = /* @__PURE__ */ new Matrix4();

/** Projects a world point to normalized device coordinates in the camera's current depth range. */
export function projectWorldToNdc(
  camera: Camera,
  point: Vector3,
  out: Vector3,
): Vector3 {
  camera.updateViewMatrix();
  return out
    .copy(point)
    .applyMatrix4(camera.viewMatrix)
    .applyProjection(camera.projectionMatrix);
}

/** Unprojects normalized device coordinates in the camera's current depth range to world space. */
export function unprojectNdcToWorld(
  camera: Camera,
  point: Vector3,
  out: Vector3,
): Vector3 {
  return out
    .copy(point)
    .applyProjection(camera.inverseProjectionMatrix)
    .applyMatrix4(camera.getViewWorldMatrix(viewWorld));
}
