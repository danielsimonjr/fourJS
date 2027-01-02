import type { DirectionalLight as NativeDirectionalLight } from "@fourjs/scene";
import type { OrthographicCamera } from "../../cameras.js";
import { Frustum, Matrix4, Vector3 } from "../../math.js";
import { ShadowSettings } from "../../shadows.js";
import type { Object3D } from "../../object3d.js";

/** Light source accepted by {@link SunLightShadow.updateMatrices}. */
export interface SunLightShadowTarget extends Object3D {
  readonly target: Object3D;
}

const BIAS_MATRIX = /* @__PURE__ */ new Matrix4().set(
  0.5,
  0,
  0,
  0.5,
  0,
  0.5,
  0,
  0.5,
  0,
  0,
  0.5,
  0.5,
  0,
  0,
  0,
  1,
);

/** Orthographic shadow projection and frustum helper for {@link SunLight}. */
export class SunLightShadow extends ShadowSettings {
  readonly isSunLightShadow = true;
  readonly matrix = new Matrix4();
  readonly #frustum = new Frustum();
  readonly #projScreenMatrix = new Matrix4();
  readonly #lightPos = new Vector3();
  readonly #targetPos = new Vector3();

  constructor(light: NativeDirectionalLight) {
    super(light);
  }

  /** Returns the orthographic shadow camera owned by this shadow. */
  getCamera(): OrthographicCamera {
    return this.camera as OrthographicCamera;
  }

  /** Returns the light-space frustum computed by {@link updateMatrices}. */
  getFrustum(): Frustum {
    return this.#frustum;
  }

  /** Returns the biased world-to-shadow-map projection matrix. */
  getMatrix(): Matrix4 {
    return this.matrix;
  }

  /** Recomputes the shadow camera matrices, biased shadow matrix, and culling frustum. */
  updateMatrices(light: SunLightShadowTarget): void {
    const cam = this.getCamera();
    light.updateWorldMatrix(true, false);
    light.target.updateWorldMatrix(true, false);

    this.#lightPos.setFromMatrixPosition(light.matrixWorld);
    this.#targetPos.setFromMatrixPosition(light.target.matrixWorld);

    cam.position.copy(this.#lightPos);
    cam.lookAt(this.#targetPos);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    this.#projScreenMatrix.multiplyMatrices(
      cam.projectionMatrix,
      cam.matrixWorldInverse,
    );
    this.#frustum.setFromProjectionMatrix(this.#projScreenMatrix);
    this.matrix.multiplyMatrices(BIAS_MATRIX, this.#projScreenMatrix);
  }
}
