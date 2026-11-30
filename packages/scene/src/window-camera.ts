import { Matrix4, Vector3 } from "@fourjs/math";
import { PerspectiveCamera } from "./camera.js";

/** Fits a native perspective lens to a rectangle seen from an off-axis eye. Supply all points in the camera parent's coordinate system. */
export function frameCameraWindow(
  camera: PerspectiveCamera,
  eye: Vector3,
  bottomLeft: Vector3,
  bottomRight: Vector3,
  topLeft: Vector3,
): void {
  const right = new Vector3().subVectors(bottomRight, bottomLeft);
  const up = new Vector3().subVectors(topLeft, bottomLeft);
  const width = right.length(),
    height = up.length();
  right.normalize();
  up.normalize();
  const back = new Vector3().crossVectors(right, up).normalize();
  const corner = new Vector3().subVectors(bottomLeft, eye);
  const distance = -back.dot(corner);
  if (
    ![width, height, distance].every((v) => Number.isFinite(v) && v > 0) ||
    Math.abs(right.dot(up)) > 1e-8
  )
    throw new RangeError(
      "Camera framing requires perpendicular rectangle edges and an eye in front of the window.",
    );
  const basis = new Matrix4().makeBasis(right, up, back);
  if (camera.transform.matrixAutoUpdate) {
    camera.position.copy(eye);
    camera.rotation.setFromRotationMatrix(basis);
    camera.scale.set(1, 1, 1);
  } else {
    camera.transform.setLocalMatrix(basis.setPosition(eye));
  }
  // The full lens has the window's dimensions. Translating an equal-sized
  // image tile sets both principal-point offsets and survives a backend change.
  camera.autoAspect = false;
  camera.zoom = 1;
  camera.filmOffset = 0;
  camera.fieldOfView = 2 * Math.atan2(height / 2, distance);
  camera.setViewOffset(
    width,
    height,
    right.dot(corner) + width / 2,
    -up.dot(corner) - height / 2,
    width,
    height,
  );
  camera.updateViewMatrix();
}

/** Estimates the vertical field of view in radians for culling an off-axis display with the given viewport aspect ratio. */
export function estimateCameraWindowFieldOfView(
  eye: Vector3,
  bottomLeft: Vector3,
  bottomRight: Vector3,
  topLeft: Vector3,
  aspect: number,
): number {
  if (!Number.isFinite(aspect) || aspect <= 0)
    throw new RangeError("Viewport aspect must be finite and positive.");
  const width = bottomLeft.distanceTo(bottomRight);
  const height = bottomLeft.distanceTo(topLeft);
  return (
    Math.atan((width + height) / bottomLeft.distanceTo(eye)) /
    Math.min(1, aspect)
  );
}
