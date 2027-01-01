import { Color } from "../../basic.js";
import { Matrix3, Matrix4 } from "../../math.js";

/**
 * Structured RFC 0012 mesh velocity descriptor (`VelocityShader`). The uniforms are those of r187:
 * `UniformsLib.common`, `UniformsLib.displacementmap` and the matrices of two frames.
 */
export const VelocityShader = {
  name: "VelocityShader",
  rfc0012ClosedIR: true,
  uniforms: {
    diffuse: { value: new Color(0xffffff) },
    opacity: { value: 1 },
    map: { value: null as unknown },
    mapTransform: { value: new Matrix3() },
    alphaMap: { value: null as unknown },
    alphaMapTransform: { value: new Matrix3() },
    alphaTest: { value: 0 },
    displacementMap: { value: null as unknown },
    displacementMapTransform: { value: new Matrix3() },
    displacementScale: { value: 1 },
    displacementBias: { value: 0 },
    modelMatrixPrev: { value: new Matrix4() },
    currentProjectionViewMatrix: { value: new Matrix4() },
    previousProjectionViewMatrix: { value: new Matrix4() },
  },
} as const;
