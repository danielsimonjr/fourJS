import { Matrix4, Vector2 } from "../../math.js";

/** Structured RFC 0012 Screen-Space Reflections main pass descriptor. */
export const SSRShader = {
  name: "SSRShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    MAX_STEP: 0,
    PERSPECTIVE_CAMERA: true,
    DISTANCE_ATTENUATION: true,
    FRESNEL: true,
    INFINITE_THICK: false,
    SELECTIVE: false,
  },
  uniforms: {
    tDiffuse: { value: null as unknown },
    tNormal: { value: null as unknown },
    tMetalness: { value: null as unknown },
    tDepth: { value: null as unknown },
    cameraNear: { value: null as unknown },
    cameraFar: { value: null as unknown },
    resolution: { value: new Vector2() },
    cameraProjectionMatrix: { value: new Matrix4() },
    cameraInverseProjectionMatrix: { value: new Matrix4() },
    opacity: { value: 0.5 },
    maxDistance: { value: 180 },
    cameraRange: { value: 0 },
    thickness: { value: 0.018 },
  },
};

/** Structured RFC 0012 SSR depth visualization pass descriptor. */
export const SSRDepthShader = {
  name: "SSRDepthShader" as const,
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

/** Structured RFC 0012 SSR blur pass descriptor. */
export const SSRBlurShader = {
  name: "SSRBlurShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    tDiffuse: { value: null as unknown },
    resolution: { value: new Vector2() },
    opacity: { value: 0.5 },
  },
};
