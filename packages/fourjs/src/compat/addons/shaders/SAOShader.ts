import { Matrix4, Vector2 } from "../../math.js";

/** Structured RFC 0012 scalable ambient obscurance descriptor (`SAOShader`). */
export const SAOShader = {
  name: "SAOShader",
  rfc0012ClosedIR: true,
  defines: {
    NUM_SAMPLES: 7,
    NUM_RINGS: 4,
    NORMAL_TEXTURE: 0,
    DIFFUSE_TEXTURE: 0,
    DEPTH_PACKING: 1,
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tDepth: { value: null as unknown },
    tDiffuse: { value: null as unknown },
    tNormal: { value: null as unknown },
    size: { value: new Vector2(512, 512) },
    cameraNear: { value: 1 },
    cameraFar: { value: 100 },
    cameraProjectionMatrix: { value: new Matrix4() },
    cameraInverseProjectionMatrix: { value: new Matrix4() },
    scale: { value: 1.0 },
    intensity: { value: 0.1 },
    bias: { value: 0.5 },
    minResolution: { value: 0.0 },
    kernelRadius: { value: 100.0 },
    randomSeed: { value: 0.0 },
  },
} as const;
