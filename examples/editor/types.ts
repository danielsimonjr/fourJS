import type { MaterialFields } from "./material-options.js";
/** Shapes offered in the Add menu. */
export const primitives = [
  "Box",
  "Sphere",
  "Cylinder",
  "Cone",
  "Torus",
  "Plane",
  "Capsule",
  "Circle",
  "Dodecahedron",
  "Icosahedron",
  "Lathe",
  "Octahedron",
  "Ring",
  "Tetrahedron",
  "Text",
  "Torus Knot",
  "Tube",
  "Sprite",
] as const;
/** Light sources the scene can contain. */
export const lights = [
  "Ambient Light",
  "Directional Light",
  "Hemisphere Light",
  "Point Light",
  "Spot Light",
] as const;
/** Scene camera projections. */
export const cameras = ["Perspective Camera", "Orthographic Camera"] as const;
/** All supported item kinds, including the four rover assemblies. */
export const kinds = [
  "Body",
  "Cabin",
  "Wheels",
  "Antenna",
  "Group",
  "Mesh",
  ...primitives,
  ...lights,
  ...cameras,
] as const;
/** Geometry, light, camera or assembly used to build a scene item. */
export type Kind = (typeof kinds)[number];
/** Three numeric components in X, Y, Z order. */
export type Vec = [number, number, number];
/** Selection and transform modes available in the viewport. */
export type Tool = "select" | "translate" | "rotate" | "scale";
/** Project rendering preferences. Snap values of zero disable snapping. */
export interface ViewSettings {
  cameraId?: string | null;
  orthographic: boolean;
  shading: "solid" | "normals" | "wireframe" | "material" | "realistic";
  helpers: boolean;
  cameraHelpers: boolean;
  lightHelpers: boolean;
  skeletonHelpers: boolean;
  space: "world" | "local";
  translationSnap: number;
  rotationSnap: number;
  scaleSnap: number;
  background: string;
  backgroundImage?: string;
  backgroundMode?: "color" | "texture" | "equirectangular";
  backgroundColorSpace: "none" | "linear" | "srgb";
  backgroundBlur: number;
  backgroundRotation: number;
  backgroundRotationX?: number;
  backgroundRotationZ?: number;
  backgroundIntensity: number;
  environment:
    "studio" | "none" | "room" | "outdoor" | "background" | "equirectangular";
  environmentImage?: string;
  environmentColorSpace?: "none" | "linear" | "srgb";
  environmentIntensity: number;
  environmentRotation: number;
  environmentRotationX?: number;
  environmentRotationZ?: number;
  fog: "none" | "linear" | "exp2";
  fogColor: string;
  fogNear: number;
  fogFar: number;
  fogDensity: number;
  exposure: number;
  shadows: boolean;
  shadowResolution: "256" | "512" | "1024" | "2048";
  toneMapping:
    "none" | "linear" | "reinhard" | "aces" | "cineon" | "agx" | "neutral";
}
/** Initial settings for new projects and existing version one documents. */
export const defaults: ViewSettings = {
  orthographic: false,
  shading: "material",
  helpers: true,
  cameraHelpers: true,
  lightHelpers: true,
  skeletonHelpers: true,
  space: "world",
  translationSnap: 0,
  rotationSnap: 0,
  scaleSnap: 0,
  background: "#e8e9f1",
  backgroundColorSpace: "srgb",
  backgroundBlur: 0,
  backgroundRotation: 0,
  backgroundIntensity: 1,
  environment: "studio",
  environmentIntensity: 1,
  environmentRotation: 0,
  fog: "none",
  fogColor: "#e8e9f1",
  fogNear: 4,
  fogFar: 28,
  fogDensity: 0.04,
  exposure: 1,
  shadows: true,
  shadowResolution: "1024",
  toneMapping: "none",
};
/** Triangle buffers stored in portable project files. */
export interface MeshData {
  mode?: "triangles" | "points" | "lines";
  positions: number[];
  indices?: number[];
  normals?: number[];
  tangents?: number[];
  /** Four joint indices and weights per vertex, with one inverse bind matrix per bone. */
  skin?: {
    bones: string[];
    inverseBindMatrices: number[];
    joints: number[];
    weights: number[];
  };
  uvs?: number[];
  uvs1?: number[];
  colors?: number[];
  /** Absolute target buffers and editable blend weights. */
  morphs?: {
    name: string;
    weight: number;
    positions: number[];
    normals?: number[];
    tangents?: number[];
  }[];
}
// A list holds just those zero-based axes or morph slots until the next key.
type Hold = "step" | readonly number[];
/** Per-channel interpolation from this key up to the next one. Omitted channels are linear in the editor's coordinates. */
export interface KeyModes {
  position?: Hold;
  rotation?: Hold | "spherical";
  scale?: Hold;
  weights?: Hold;
  opacity?: "step";
  color?: "step";
}
/** A cubic interval pairs one key's outgoing derivative with the next key's incoming derivative. */
export type TransformChannel = "position" | "scale";
/** Editable slopes in local units per second, independent on the two sides of a key. */
export type KeyTangents = Partial<
  Record<TransformChannel, { in?: Vec; out?: Vec }>
>;
/** Local transform and optional per-target blend weights at a time in seconds. */
export interface Keyframe {
  time: number;
  position: Vec;
  rotation: Vec;
  scale: Vec;
  weights?: number[];
  /** Appearance channels are opt-in for the entire track. Visibility always holds. */
  appearance?: {
    visible?: boolean;
    opacity?: number;
    /** Linear RGB, independent of the inspector's 8-bit sRGB color picker. */
    color?: Vec;
  };
  interpolation?: KeyModes;
  tangents?: KeyTangents;
}
/** Editable scene object. Angles are in degrees. */
export interface Item extends MaterialFields {
  id: string;
  name: string;
  kind: Kind;
  position: Vec;
  rotation: Vec;
  scale: Vec;
  visible: boolean;
  color: string;
  roughness: number;
  metalness: number;
  parentId?: string;
  geometryId?: string;
  materialId?: string;
  geometryName?: string;
  geometryData?: Record<string, unknown>;
  /** A group that can be used as a joint in a skinned mesh. */
  bone?: boolean;
  userData?: Record<string, unknown>;
  renderOrder?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  frustumCulled?: boolean;
  showNormals?: boolean;
  geometry?: Record<string, string | number | boolean>;
  mesh?: MeshData;
  /** Evaluated by playback only. Mesh weights remain the editable rest pose. */
  sampledWeights?: number[];
  /** Transient preview data. Keep the static values out of keyframe edits. */
  sampledAppearance?: {
    base: Pick<Item, "visible" | "opacity" | "color">;
    rgb?: Vec;
  };
  light?: {
    intensity?: number;
    distance?: number;
    decay?: number;
    angle?: number;
    penumbra?: number;
    groundColor?: string;
    shadowIntensity?: number;
    shadowBias?: number;
    shadowNormalBias?: number;
    shadowRadius?: number;
  };
  camera?: {
    fov?: number;
    near?: number;
    far?: number;
    zoom?: number;
    size?: number;
    customFrustum?: boolean;
    left?: number;
    right?: number;
    top?: number;
    bottom?: number;
  };
  keyframes?: Keyframe[];
  scripts?: { name: string; source: string }[];
}

/** Ordered overlay. Source endpoints and blend weights are normalized to [0, 1]. */
export interface ClipLayer {
  /** Restrict playback to one stable project object. A missing target stays silent. */
  targetId?: string;
  /** A set of two or more stable object IDs, mutually exclusive with targetId. */
  targetIds?: readonly string[];
  /** Extend each selected root to its current descendants, including nested groups. */
  includeDescendants?: true;
  /** Add local transform and morph deltas relative to the source clip's first pose. */
  additive?: true;
  source: string;
  from: number;
  to: number;
  startWeight: number;
  endWeight: number;
}

/** A named interval on the project timeline, in seconds. */
export interface ClipRange {
  name: string;
  start: number;
  end: number;
  /** Overlay raw named ranges in order. Referenced layers are never evaluated recursively. */
  layers?: ClipLayer[];
  layersMuted?: boolean;
}

/** Persisted timeline and publication choices for this document. */
export interface EditorSettings extends ViewSettings {
  duration: number;
  clips?: ClipRange[];
  /** An absent name plays the complete timeline. */
  activeClip?: string;
  loop: boolean;
  timeScale: number;
  editable: boolean;
}
/** Rendering and playback defaults for legacy projects. */
export const initialSettings: EditorSettings = {
  ...defaults,
  duration: 10,
  loop: true,
  timeScale: 1,
  editable: false,
};
/** Interactive editing session shared across viewport, history and inspectors. */
export type Session = import("fourJS/ui/editor").SceneEditorSession<
  Item,
  EditorSettings
>;
