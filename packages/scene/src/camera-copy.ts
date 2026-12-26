import { PerspectiveCamera, OrthographicCamera } from "./camera.js";

import { ObliqueCamera } from "./oblique-camera.js";

/** Copy a parallel oblique camera, including its shear. */
export function copyCamera(
  source: ObliqueCamera,
  destination?: ObliqueCamera,
): ObliqueCamera;
/** Copies a perspective camera's lens, transform and independent matrix state into an existing or newly allocated camera. */
export function copyCamera(
  source: PerspectiveCamera,
  destination?: PerspectiveCamera,
): PerspectiveCamera;
/** Copies an orthographic camera's projection, transform and independent matrix state. */
export function copyCamera(
  source: OrthographicCamera,
  destination?: OrthographicCamera,
): OrthographicCamera;
export function copyCamera(
  source: PerspectiveCamera | OrthographicCamera,
  destination?: PerspectiveCamera | OrthographicCamera,
): PerspectiveCamera | OrthographicCamera {
  if (source === destination) return source;
  let out: PerspectiveCamera | OrthographicCamera;
  if (source instanceof PerspectiveCamera) {
    const camera = destination ?? new PerspectiveCamera();
    if (!(camera instanceof PerspectiveCamera))
      throw new TypeError("Camera copy requires matching projection types.");
    camera.autoAspect = source.autoAspect;
    camera.fieldOfView = source.fieldOfView;
    camera.filmGauge = source.filmGauge;
    camera.filmOffset = source.filmOffset;
    camera.focus = source.focus;
    camera.aspect = source.aspect;
    out = camera;
  } else {
    const camera =
      destination ??
      (source instanceof ObliqueCamera
        ? new ObliqueCamera()
        : new OrthographicCamera());
    if (source instanceof ObliqueCamera && camera instanceof ObliqueCamera) {
      camera.shearX = source.shearX;
      camera.shearY = source.shearY;
    } else if (
      source instanceof ObliqueCamera ||
      camera instanceof ObliqueCamera
    )
      throw new TypeError("Camera copy requires matching projection types.");
    if (!(camera instanceof OrthographicCamera))
      throw new TypeError("Camera copy requires matching projection types.");
    camera.left = source.left;
    camera.right = source.right;
    camera.top = source.top;
    camera.bottom = source.bottom;
    out = camera;
  }
  out.near = source.near;
  out.far = source.far;
  out.zoom = source.zoom;
  out.view = source.view && { ...source.view };
  out.name = source.name;
  out.layers = source.layers;
  out.visible = source.visible;
  out.enabled = source.enabled;
  out.opacity = source.opacity;
  out.tags = new Set(source.tags);
  out.metadata = structuredClone(source.metadata);
  if (source.hasCustomUp || out.hasCustomUp) out.up.copy(source.up);
  if (source.normalMatrix) out.normalMatrix = source.normalMatrix.clone();
  else delete out.normalMatrix;
  out.ignoreViewScale = source.ignoreViewScale;
  out.projectionDepthRange = source.projectionDepthRange;
  out.projectionMatrix.copy(source.projectionMatrix);
  out.inverseProjectionMatrix.copy(source.inverseProjectionMatrix);
  out.viewMatrix.copy(source.viewMatrix);
  const from = source.transform,
    to = out.transform;
  to.position.copy(from.position);
  to.rotation.copy(from.rotation);
  to.scale.copy(from.scale);
  to.pivot.copy(from.pivot);
  to.matrixAutoUpdate = from.matrixAutoUpdate;
  to.setLocalMatrix(from.localMatrix);
  to.worldMatrix.copy(from.worldMatrix);
  out.transformAuthority = source.transformAuthority;
  return out;
}
