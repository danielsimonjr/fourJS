import type { Bindings } from "./texture-uv.js";
import type { Texture, TextureWrap, TextureFilter } from "fourJS/render";
import type { Node } from "fourJS/scene";
import type { Vec } from "./types.js";

/** Detached, bottom-up RGBA8 image shared across all uses in a frame. */
export interface TraceTexture {
  width: number;
  height: number;
  rgba: Uint8Array;
  wrapS?: TextureWrap;
  wrapT?: TextureWrap;
  filter?: TextureFilter;
  mipmaps?: boolean;
  uv1?: boolean;
  matrix?: readonly number[];
}
type TraceSlot =
  | "normal"
  | "bump"
  | "metalness"
  | "roughness"
  | "ao"
  | "light"
  | "emissive"
  | "alpha"
  | "specular"
  | "clearcoat"
  | "clearcoatRoughness"
  | "sheenColor"
  | "sheenRoughness"
  | "transmission"
  | "thickness"
  | "iridescence"
  | "iridescenceThickness";

/** Editor-only bindings absent from StandardMaterial. Captured before crossing to a worker. */
export interface TraceDetail {
  sampling?: Bindings;
  alpha?: Texture;
  bump?: Texture;
  bumpScale?: number;
  displacement?: Texture;
  displacementScale?: number;
  displacementBias?: number;
}

/** Contiguous world-space triangle geometry and one surface evaluated in linear RGB. */
export interface TraceMesh {
  positions: Float32Array;
  indices?: Uint32Array | Uint16Array;
  normals?: Float32Array;
  uvs?: Float32Array;
  uvs1?: Float32Array;
  colors?: Float32Array;
  color: Vec;
  emission: Vec;
  roughness: number;
  metalness: number;
  opacity: number;
  alphaCutoff?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  side?: "front" | "back" | "double";
  unlit?: boolean;
  transparent?: boolean;
  specularColor?: Vec;
  specularIntensity?: number;
  ior?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheenColor?: Vec;
  sheenRoughness?: number;
  transmission?: number;
  thickness?: number;
  attenuationColor?: Vec;
  attenuationDistance?: number;
  iridescence?: number;
  iridescenceIOR?: number;
  iridescenceThicknessRange?: readonly [number, number];
  texture?: TraceTexture;
  maps?: Partial<Record<TraceSlot, TraceTexture>>;
  aoIntensity?: number;
  lightIntensity?: number;
  normalScale?: number;
  normalScaleY?: number;
  bumpScale?: number;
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
  eye?: Vec;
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
  /** Owned image copies, transferred exactly once on submission to a worker. */
  materialBuffers?: ArrayBuffer[];
  meshes: TraceMesh[];
  camera: TraceCamera;
  lights: TraceLight[];
}

/** Borrowed, fully decoded frame resources. Never pass viewport textures to a worker. */
export interface TraceMaps {
  details?: ReadonlyMap<Node, TraceDetail>;
  background?: Texture | null;
  environment?: Texture | null;
  /** Active viewport preset sunlight, before integration over the hemisphere. */
  sun?: number;
}

/** Packed RGBA16F screen or cube image and at most one adjacent blur level. */
export interface TraceMap {
  cube: boolean;
  width: number;
  height: number;
  data: Uint16Array<ArrayBuffer>;
  next?: Uint16Array<ArrayBuffer>;
  blend: number;
  cos: number;
  sin: number;
  /** Optional row-major 3x3 inverse XYZ Euler rotation matrix for 3-axis cube rotations. */
  rotationMatrix?: readonly number[];
  intensity: number;
}

/** Static frame lighting. Only the backdrop and fog are in display space. */
export interface TraceWorld {
  backdrop?: TraceMap;
  light?: TraceMap;
  sky: Vec;
  ground: Vec;
  sun: number;
  fog?: {
    mode: "linear" | "exp2";
    color: Vec;
    near: number;
    span: number;
    density: number;
  };
}
