import { Matrix4 } from "../../math.js";

/** Structured RFC 0012 screen-space reprojection velocity descriptor (`VelocityShader`). */
export const VelocityShader = {
  name: "VelocityShader",
  rfc0012ClosedIR: true,
  defines: {
    DEPTH_PACKING: 0,
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tDepth: { value: null as unknown },
    cameraNear: { value: 1 },
    cameraFar: { value: 100 },
    clipToWorldMatrix: { value: new Matrix4() },
    previousWorldToClipMatrix: { value: new Matrix4() },
    velocityFactor: { value: 1 },
  },
} as const;
