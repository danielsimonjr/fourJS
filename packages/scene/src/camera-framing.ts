import { Vector2 } from "@fourjs/math";
import type { PerspectiveCamera, OrthographicCamera } from "./camera.js";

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
