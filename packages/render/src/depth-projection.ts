import { Matrix4 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { RenderTarget } from "./render-target.js";
/** Reads the four coefficients for reconstructing view-space depth from a sampled attachment. */
export function projectionUniform(camera: Camera, source: RenderTarget) {
  const matrix = [0, 0, 0, 0];
  const projection = new Matrix4();
  return () => {
    const e = copyCameraProjection(
      camera,
      projection,
      source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
    ).elements;
    matrix[0] = e[10];
    matrix[1] = e[14];
    matrix[2] = e[11];
    matrix[3] = e[15];
    return matrix;
  };
}
