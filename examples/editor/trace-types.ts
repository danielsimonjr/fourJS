import type { Vec } from "./types.js";

/** Contiguous world-space triangle geometry and one surface evaluated in linear RGB. */
export interface TraceMesh {
  positions: Float32Array;
  indices?: Uint32Array | Uint16Array;
  normals?: Float32Array;
  uvs?: Float32Array;
  colors?: Float32Array;
  color: Vec;
  emission: Vec;
  roughness: number;
  metalness: number;
  opacity: number;
  alphaCutoff?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  texture?: { width: number; height: number; rgba: Uint8Array };
}
/** Radiance and emission geometry of a native scene light. Direction points away from a light. */
export interface TraceLight {
  groundColor?: Vec;
  innerAngle?: number;
  shadowIntensity?: number;
  kind: "point" | "directional" | "spot" | "ambient" | "hemisphere";
  color: Vec;
  position: Vec;
  direction: Vec;
  intensity: number;
  distance?: number;
  angle?: number;
  decay?: number;
}
/** Ray origin and direction at the top left of the image with deltas over normalized X and Y. */
export interface TraceCamera {
  near?: number;
  far?: number;
  origin: Vec;
  originX: Vec;
  originY: Vec;
  direction: Vec;
  directionX: Vec;
  directionY: Vec;
}
/** A snapshot for CPU rendering. No live scene nodes or device objects are retained. */
export interface TraceScene {
  meshes: TraceMesh[];
  camera: TraceCamera;
  lights: TraceLight[];
}
