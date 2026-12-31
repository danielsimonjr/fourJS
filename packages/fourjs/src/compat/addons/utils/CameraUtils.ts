import type { PerspectiveCamera } from "../../cameras.js";
import { Quaternion, Vector3 } from "../../math.js";

const _va = new Vector3();
const _vb = new Vector3();
const _vc = new Vector3();
const _vr = new Vector3();
const _vu = new Vector3();
const _vn = new Vector3();
const _vec = new Vector3();
const _q = new Quaternion();

/**
 * Configure a PerspectiveCamera's off-axis projection matrix and orientation so
 * its frustum exactly frames the world-space rectangle `(bottomLeft, bottomRight, topLeft)`.
 */
export function frameCorners(
  camera: PerspectiveCamera,
  bottomLeftCorner: Vector3,
  bottomRightCorner: Vector3,
  topLeftCorner: Vector3,
  estimateViewFrustum = false,
): void {
  const pa = bottomLeftCorner;
  const pb = bottomRightCorner;
  const pc = topLeftCorner;
  const pe = camera.position;
  const n = camera.near;
  const f = camera.far;

  _vr.copy(pb).sub(pa).normalize();
  _vu.copy(pc).sub(pa).normalize();
  _vn.crossVectors(_vr, _vu).normalize();

  _va.copy(pa).sub(pe);
  _vb.copy(pb).sub(pe);
  _vc.copy(pc).sub(pe);

  const d = -_va.dot(_vn);
  const l = (_vr.dot(_va) * n) / d;
  const r = (_vr.dot(_vb) * n) / d;
  const b = (_vu.dot(_va) * n) / d;
  const t = (_vu.dot(_vc) * n) / d;

  camera.projectionMatrix.makePerspective(l, r, t, b, n, f);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

  _q.setFromRotationMatrix(camera.matrixWorld.makeBasis(_vr, _vu, _vn));
  camera.quaternion.copy(_q);

  if (estimateViewFrustum) {
    camera.fov =
      (180 / Math.PI) *
      Math.min(
        3.2,
        Math.atan2(_vec.copy(pb).sub(pa).length() / 2, Math.abs(d)) * 2,
      );
  }
}
