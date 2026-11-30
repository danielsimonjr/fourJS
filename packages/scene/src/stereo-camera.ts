import {
  Matrix4,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
  type DepthRange,
} from "@fourjs/math";
import { Camera, type PerspectiveCamera } from "./camera.js";

/** Display and lens settings for a parallel-axis stereo pair. */
export interface StereoCameraOptions {
  /** Eye-to-eye distance in source-camera units. Defaults to 0.064. */
  eyeSeparation?: number;
  /** Distance at which both eyes project a point to the same position. Defaults to 10. Infinity gives parallel frusta. */
  convergence?: number;
  /** Multiplier on the source image aspect for one eye. Defaults to 0.5 for two equal side-by-side views. */
  aspect?: number;
}

class StereoEye extends Camera {
  left = -1;
  right = 1;
  top = 1;
  bottom = -1;

  override updateProjectionMatrix(
    depthRange: DepthRange = "negative-one-to-one",
  ): void {
    this.projectionDepthRange = depthRange;
    this.projectionMatrix.makePerspective(
      this.left,
      this.right,
      this.top,
      this.bottom,
      this.near,
      this.far,
      depthRange !== "negative-one-to-one"
        ? WebGPUCoordinateSystem
        : WebGLCoordinateSystem,
      depthRange === "reversed-zero-to-one",
    );
    this.inverseProjectionMatrix.copy(this.projectionMatrix).invert();
  }
}

/** Derives two persistent native cameras from an authored perspective camera. Call update after moving or editing the source, then render left and right in separate viewports. */
export class StereoCamera {
  /** Eye-to-eye distance in source-camera units. */
  eyeSeparation: number;
  /** Zero-disparity distance along the source camera's forward axis. */
  convergence: number;
  /** Ratio of one eye viewport's aspect to the source viewport's aspect. */
  aspect: number;
  readonly #left = new StereoEye();
  readonly #right = new StereoEye();
  readonly #world = new Matrix4();
  readonly #eyeWorld = new Matrix4();

  constructor(options: StereoCameraOptions = {}) {
    this.eyeSeparation = options.eyeSeparation ?? 0.064;
    this.convergence = options.convergence ?? 10;
    this.aspect = options.aspect ?? 0.5;
    this.#left.transform.matrixAutoUpdate =
      this.#right.transform.matrixAutoUpdate = false;
  }

  /** The left eye, ready for a native render viewport after update. */
  get left(): Camera {
    return this.#left;
  }
  /** The right eye, ready for a native render viewport after update. */
  get right(): Camera {
    return this.#right;
  }

  /** Refreshes both eye poses, masks, and frusta from the source, including any active image tile. */
  update(
    source: PerspectiveCamera,
    depthRange: DepthRange = "negative-one-to-one",
  ): void {
    if (
      !(this.convergence > 0) ||
      !(this.aspect > 0 && Number.isFinite(this.aspect)) ||
      !(this.eyeSeparation >= 0 && Number.isFinite(this.eyeSeparation))
    ) {
      throw new RangeError(
        "Stereo cameras require positive convergence and aspect, and finite nonnegative eye separation.",
      );
    }
    source.updateProjectionMatrix(depthRange);
    source.getViewWorldMatrix(this.#world);
    this.#updateEye(this.#left, source, -this.eyeSeparation / 2, depthRange);
    this.#updateEye(this.#right, source, this.eyeSeparation / 2, depthRange);
  }

  #updateEye(
    eye: StereoEye,
    source: PerspectiveCamera,
    offset: number,
    depthRange: DepthRange,
  ): void {
    const p = source.projectionMatrix.elements;
    const halfWidth = (source.near * this.aspect) / p[0];
    const halfHeight = source.near / p[5];
    const shift = (offset * source.near) / this.convergence;
    eye.left = (p[8] - 1) * halfWidth - shift;
    eye.right = (p[8] + 1) * halfWidth - shift;
    eye.top = (p[9] + 1) * halfHeight;
    eye.bottom = (p[9] - 1) * halfHeight;
    eye.near = source.near;
    eye.far = source.far;
    eye.layers = source.layers;
    this.#eyeWorld.makeTranslation(offset, 0, 0).premultiply(this.#world);
    eye.transform.setLocalMatrix(this.#eyeWorld);
    eye.updateViewMatrix();
    eye.updateProjectionMatrix(depthRange);
  }
}
