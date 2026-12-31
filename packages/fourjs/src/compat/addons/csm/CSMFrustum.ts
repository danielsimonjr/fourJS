import { Matrix4, Vector3 } from "../../math.js";

/** Configuration for {@link CSMFrustum}. */
export interface CSMFrustumParameters {
  readonly webGL?: boolean;
  readonly projectionMatrix?: Matrix4;
  readonly maxFar?: number;
}

const inverseProjectionMatrix = new Matrix4();

/** View-space frustum corners and split utilities for Cascaded Shadow Maps. */
export class CSMFrustum {
  zNear: number;
  vertices: {
    near: [Vector3, Vector3, Vector3, Vector3];
    far: [Vector3, Vector3, Vector3, Vector3];
  };

  constructor(data: CSMFrustumParameters = {}) {
    this.zNear = data.webGL === true ? -1 : 0;
    this.vertices = {
      near: [new Vector3(), new Vector3(), new Vector3(), new Vector3()],
      far: [new Vector3(), new Vector3(), new Vector3(), new Vector3()],
    };
    if (data.projectionMatrix !== undefined) {
      this.setFromProjectionMatrix(data.projectionMatrix, data.maxFar ?? 10000);
    }
  }

  /** Unprojects clip corners into view space and clamps far depth to {@link maxFar}. */
  setFromProjectionMatrix(
    projectionMatrix: Matrix4,
    maxFar: number,
  ): this["vertices"] {
    const isOrthographic = projectionMatrix.elements[2 * 4 + 3] === 0;
    inverseProjectionMatrix.copy(projectionMatrix).invert();

    this.vertices.near[0].set(1, 1, this.zNear);
    this.vertices.near[1].set(1, -1, this.zNear);
    this.vertices.near[2].set(-1, -1, this.zNear);
    this.vertices.near[3].set(-1, 1, this.zNear);
    for (const v of this.vertices.near) {
      v.applyMatrix4(inverseProjectionMatrix);
    }

    this.vertices.far[0].set(1, 1, 1);
    this.vertices.far[1].set(1, -1, 1);
    this.vertices.far[2].set(-1, -1, 1);
    this.vertices.far[3].set(-1, 1, 1);
    for (const v of this.vertices.far) {
      v.applyMatrix4(inverseProjectionMatrix);
      const absZ = Math.abs(v.z);
      if (isOrthographic) {
        v.z *= Math.min(maxFar / absZ, 1);
      } else {
        v.multiplyScalar(Math.min(maxFar / absZ, 1));
      }
    }

    return this.vertices;
  }

  /** Subdivides this frustum along normalized break ratios into target cascade frusta. */
  split(breaks: readonly number[], target: CSMFrustum[]): void {
    while (breaks.length > target.length) {
      target.push(new CSMFrustum());
    }
    target.length = breaks.length;

    for (let i = 0; i < breaks.length; i++) {
      const cascade = target[i];
      if (i === 0) {
        for (let j = 0; j < 4; j++) {
          cascade.vertices.near[j].copy(this.vertices.near[j]);
        }
      } else {
        for (let j = 0; j < 4; j++) {
          cascade.vertices.near[j].lerpVectors(
            this.vertices.near[j],
            this.vertices.far[j],
            breaks[i - 1],
          );
        }
      }
      if (i === breaks.length - 1) {
        for (let j = 0; j < 4; j++) {
          cascade.vertices.far[j].copy(this.vertices.far[j]);
        }
      } else {
        for (let j = 0; j < 4; j++) {
          cascade.vertices.far[j].lerpVectors(
            this.vertices.near[j],
            this.vertices.far[j],
            breaks[i],
          );
        }
      }
    }
  }

  /** Transforms every frustum corner by {@link cameraMatrix} into {@link target}. */
  toSpace(cameraMatrix: Matrix4, target: CSMFrustum): void {
    for (let i = 0; i < 4; i++) {
      target.vertices.near[i]
        .copy(this.vertices.near[i])
        .applyMatrix4(cameraMatrix);
      target.vertices.far[i]
        .copy(this.vertices.far[i])
        .applyMatrix4(cameraMatrix);
    }
  }
}
