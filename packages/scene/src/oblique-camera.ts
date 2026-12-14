import type { DepthRange } from "@fourjs/math";
import {
  OrthographicCamera,
  type OrthographicCameraOptions,
} from "./camera.js";

/** §47 parallel projection with camera-space displacement per unit of positive view distance. */
export interface ObliqueCameraOptions extends OrthographicCameraOptions {
  shearX?: number;
  shearY?: number;
}

/** Parallel oblique lens. Offset does not alter the authored depth range.
 * Change the shear and call updateProjectionMatrix to rebuild both matrices. */
export class ObliqueCamera extends OrthographicCamera {
  shearX: number;
  shearY: number;
  constructor(options: ObliqueCameraOptions = {}) {
    super(options);
    this.shearX = options.shearX ?? 0.5;
    this.shearY = options.shearY ?? 0.5;
    this.updateProjectionMatrix();
  }
  override updateProjectionMatrix(
    range: DepthRange = this.projectionDepthRange,
  ): void {
    if (!Number.isFinite(this.shearX) || !Number.isFinite(this.shearY))
      throw new RangeError("Oblique camera shear must be finite");
    super.updateProjectionMatrix(range);
    // Compose the lens with (x - z*sx, y - z*sy, z), preserving tile offsets.
    const e = this.projectionMatrix.elements;
    e[8] = -this.shearX * e[0];
    e[9] = -this.shearY * e[5];
    this.inverseProjectionMatrix.copy(this.projectionMatrix).invert();
  }
}
