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

/** Optional mesh clipping installed when a material or group first supplies planes. */
export const worldClipping: {
  apply?: (
    node: import("@fourjs/scene").Node,
    item: WorldClipDraw & { castShadow: boolean },
    material: Material,
    poses?: WeakMap<import("@fourjs/scene").Node, { matrix: Matrix4 }>,
  ) => WorldClipDraw | undefined;
} = {};
