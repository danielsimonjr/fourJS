import { Matrix4, Vector2 } from "../../math.js";

/** Structured RFC 0012 Screen-Space Ambient Occlusion main pass descriptor. */
export const SSAOShader = {
  name: "SSAOShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    PERSPECTIVE_CAMERA: 1,
    KERNEL_SIZE: 32,
  },
  uniforms: {
    tDiffuse: { value: null as unknown },
    tNormal: { value: null as unknown },
    tDepth: { value: null as unknown },
    tNoise: { value: null as unknown },
    kernel: { value: null as unknown },
    cameraNear: { value: null as unknown },
    cameraFar: { value: null as unknown },
    resolution: { value: new Vector2() },
    cameraProjectionMatrix: { value: new Matrix4() },
    cameraInverseProjectionMatrix: { value: new Matrix4() },
    kernelRadius: { value: 8 },
    minDistance: { value: 0.005 },
    maxDistance: { value: 0.05 },
  },
};

/** Structured RFC 0012 SSAO depth visualization pass descriptor. */
export const SSAODepthShader = {
  name: "SSAODepthShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tDepth: { value: null as unknown },
    cameraNear: { value: null as unknown },
    cameraFar: { value: null as unknown },
  },
};

/** Structured RFC 0012 SSAO box-blur pass descriptor. */
export const SSAOBlurShader = {
  name: "SSAOBlurShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    tDiffuse: { value: null as unknown },
    resolution: { value: new Vector2() },
  },
};
