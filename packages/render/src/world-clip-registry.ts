import type { BufferGeometry } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import type { Matrix4 } from "@fourjs/math";

/** Mutable surface state prepared before the native color, depth, shadow and ID passes. */
export interface WorldClipDraw {
  geometry: BufferGeometry;
  worldMatrix: Matrix4;
  morphWeights: Float32Array | null;
  kind: string;
  jointMatrices: Float32Array;
}

/** Only materials with an attached clipping controller enter the geometry path. */
export const materialClippers = new WeakMap<
  Material,
  (node: object, draw: WorldClipDraw) => void
>();

/** Optional scene-group clipping installed by the first ClippingGroup. */
export const groupClipping: {
  apply?: (
    node: import("@fourjs/scene").Node,
    item: import("./render-list.js").RenderItem & WorldClipDraw,
    worldOf: (node: import("@fourjs/scene").Node) => Matrix4,
  ) => void;
} = {};
