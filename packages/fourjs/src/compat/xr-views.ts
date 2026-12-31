import type {
  WebXRFrame,
  WebXRLayer,
  WebXRSession,
  WebXRTransform,
} from "../webxr-types.js";
import { ArrayCamera, type Camera, PerspectiveCamera } from "./cameras.js";
import { Matrix4, Vector4 } from "./math.js";

type Viewer = NonNullable<ReturnType<WebXRFrame["getViewerPose"]>> & {
  transform?: WebXRTransform;
};

function setPose(camera: Camera, transform: WebXRTransform) {
  const { position: p, orientation: q } = transform;
  camera.position.set(p.x, p.y, p.z);
  camera.quaternion.set(q.x, q.y, q.z, q.w);
  camera.updateMatrix();
}

/** Keep compositor poses separate from the application's locomotion rig.
 * Repeated draws in one frame must apply the rig exactly once per eye. */
export class XRViews {
  readonly camera = new ArrayCamera();
  readonly #eyes: PerspectiveCamera[] = [];
  readonly #local: Matrix4[] = [];
  readonly #head = new Matrix4();
  #near?: number;
  #far?: number;
  #user?: Camera;
  readonly #projection = new Matrix4();

  /** Read the device's asymmetric projections and physical layer rectangles. */
  sample(pose: Viewer, layer: WebXRLayer, session: WebXRSession) {
    const camera = this.camera;
    const { depthNear: near, depthFar: far } = session.renderState;
    camera.near = near;
    camera.far = far;
    camera.cameras.length = 0;
    for (const view of pose.views) {
      const rect = layer.getViewport(view);
      if (!rect) continue;
      const index = camera.cameras.length;
      const eye = (this.#eyes[index] ??= new PerspectiveCamera());
      setPose(eye, view.transform);
      (this.#local[index] ??= new Matrix4()).copy(eye.matrix);
      eye.near = near;
      eye.far = far;
      eye.projectionMatrix.fromArray(view.projectionMatrix);
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      (eye.viewport ??= new Vector4()).set(
        rect.x,
        rect.y,
        rect.width,
        rect.height,
      );
      eye.layers.set(0);
      eye.layers.enable(index + 1);
      eye.updateMatrixWorld();
      camera.cameras.push(eye);
    }
    const first = camera.cameras[0];
    if (!first) return;
    if (pose.transform) setPose(camera, pose.transform);
    else {
      camera.quaternion.copy(first.quaternion);
      camera.position.set(0, 0, 0);
      for (const eye of camera.cameras) camera.position.add(eye.position);
      camera.position.multiplyScalar(1 / camera.cameras.length);
      camera.updateMatrix();
    }
    this.#head.copy(camera.matrix);
    camera.projectionMatrix.copy(first.projectionMatrix);
    camera.projectionMatrixInverse.copy(first.projectionMatrixInverse);
    camera.updateMatrixWorld();
  }

  /** Apply the parent rig and synchronize a user camera in reference coordinates. */
  update(user: Camera, session: WebXRSession) {
    if (!this.camera.cameras.length || user === this.camera) return;
    const { near, far } = user.native;
    if (near !== this.#near || far !== this.#far) {
      this.#near = near;
      this.#far = far;
      if (
        near !== session.renderState.depthNear ||
        far !== session.renderState.depthFar
      )
        (
          session as {
            updateRenderState(options: {
              depthNear: number;
              depthFar: number;
            }): void;
          }
        ).updateRenderState({ depthNear: near, depthFar: far });
    }
    if (this.#user !== user) {
      this.#restore();
      this.#user = user;
      this.#projection.copy(user.projectionMatrix);
    }
    this.#head.decompose(user.position, user.quaternion, user.scale);
    user.updateMatrix();
    user.updateWorldMatrix(true, true);
    const rig = user.parent?.matrixWorld;
    const camera = this.camera;
    camera.layers.mask = user.layers.mask;
    user.matrixWorld.decompose(
      camera.position,
      camera.quaternion,
      camera.scale,
    );
    camera.updateMatrixWorld();
    user.projectionMatrix.copy(camera.projectionMatrix);
    user.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    for (const [index, eye] of camera.cameras.entries()) {
      eye.layers.mask = (user.layers.mask & ~6) | (1 << (index + 1));
      eye.matrix.copy(this.#local[index]);
      if (rig) eye.matrix.premultiply(rig);
      eye.matrix.decompose(eye.position, eye.quaternion, eye.scale);
      eye.updateMatrixWorld();
    }
  }

  #restore() {
    const camera = this.#user;
    if (camera) {
      camera.projectionMatrix.copy(this.#projection);
      camera.projectionMatrixInverse.copy(this.#projection).invert();
      this.#user = undefined;
    }
  }

  /** Forget device projections when returning to the application's desktop loop. */
  reset() {
    this.#near = this.#far = undefined;
    this.camera.cameras.length = 0;
    this.#restore();
  }
}
