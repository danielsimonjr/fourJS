import { Matrix4, Vector2, Vector3 } from "../../math.js";
import {
  DataTexture,
  NearestFilter,
  RGBAFormat,
  RepeatWrapping,
  UnsignedByteType,
} from "../../texture.js";

/** Structured RFC 0012 Ground-Truth Ambient Occlusion main pass descriptor. */
export const GTAOShader = {
  name: "GTAOShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    PERSPECTIVE_CAMERA: 1,
    SAMPLES: 16,
    NORMAL_VECTOR_TYPE: 1,
    DEPTH_SWIZZLING: "x",
    SCREEN_SPACE_RADIUS: 0,
    SCREEN_SPACE_RADIUS_SCALE: 100.0,
    SCENE_CLIP_BOX: 0,
  },
  uniforms: {
    tNormal: { value: null as unknown },
    tDepth: { value: null as unknown },
    tNoise: { value: null as unknown },
    resolution: { value: new Vector2() },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 100 },
    cameraProjectionMatrix: { value: new Matrix4() },
    cameraProjectionMatrixInverse: { value: new Matrix4() },
    cameraWorldMatrix: { value: new Matrix4() },
    sceneBoxMin: { value: new Vector3(-1, -1, -1) },
    sceneBoxMax: { value: new Vector3(1, 1, 1) },
    radius: { value: 0.25 },
    distanceExponent: { value: 1.0 },
    thickness: { value: 1.0 },
    distanceFallOff: { value: 1.0 },
    scale: { value: 1.0 },
    samples: { value: 16 },
    screenSpaceRadius: { value: 0 },
  },
  /** Returns the clip parameters consumed by the native GTAO graph when clipping is enabled. */
  getClipBoxUniforms():
    { viewToWorld: number[]; boxMin: number[]; boxMax: number[] } | undefined {
    if (this.defines.SCENE_CLIP_BOX !== 1) return undefined;
    const { cameraWorldMatrix, sceneBoxMin, sceneBoxMax } = this.uniforms;
    const min = sceneBoxMin.value;
    const max = sceneBoxMax.value;
    return {
      viewToWorld: Array.from(cameraWorldMatrix.value.elements),
      boxMin: [min.x, min.y, min.z],
      boxMax: [max.x, max.y, max.z],
    };
  },
};

/** Structured RFC 0012 GTAO depth visualization descriptor. */
export const GTAODepthShader = {
  name: "GTAODepthShader" as const,
  rfc0012ClosedIR: true as const,
  defines: {
    PERSPECTIVE_CAMERA: 1,
  },
  uniforms: {
    tDepth: { value: null as unknown },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 100 },
  },
};

/** Structured RFC 0012 GTAO final blend descriptor. */
export const GTAOBlendShader = {
  name: "GTAOBlendShader" as const,
  rfc0012ClosedIR: true as const,
  uniforms: {
    tDiffuse: { value: null as unknown },
    intensity: { value: 1.0 },
  },
};

/**
 * Generates an odd-order Siamese magic-square 2D noise {@link DataTexture}
 * encoding the deterministic per-pixel GTAO rotations.
 */
export function generateMagicSquareNoise(size = 5): DataTexture {
  const n = Math.max(3, Math.floor(size) | 1);
  const order = n > size && size >= 3 ? Math.max(3, n - 2) : n;
  const total = order * order;
  const square = new Int32Array(total);
  let row = (order - 1) >> 1;
  let col = order - 1;
  for (let num = 1; num <= total; num++) {
    square[row * order + col] = num;
    const nextRow = (row - 1 + order) % order;
    const nextCol = (col + 1) % order;
    if (square[nextRow * order + nextCol] !== 0) {
      col = (col - 1 + order) % order;
    } else {
      row = nextRow;
      col = nextCol;
    }
  }

  const data = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const angle = (2 * Math.PI * square[i]) / total;
    data[i * 4] = (Math.cos(angle) * 0.5 + 0.5) * 255;
    data[i * 4 + 1] = (Math.sin(angle) * 0.5 + 0.5) * 255;
    data[i * 4 + 2] = 127;
    data[i * 4 + 3] = 255;
  }

  const texture = new DataTexture(
    data,
    order,
    order,
    RGBAFormat,
    UnsignedByteType,
  );
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
