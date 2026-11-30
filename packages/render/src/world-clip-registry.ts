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

type ApplyWorldClip = (
  node: import("@fourjs/scene").Node & { material: Material },
  item: WorldClipDraw & { castShadow: boolean },
  poses: WeakMap<import("@fourjs/scene").Node, { matrix: Matrix4 }> | null,
  material: Material,
) => WorldClipDraw | undefined;

/** The active clipping pass. Absent until an application enables mesh clipping. */
export let clipWorldDraw: ApplyWorldClip | undefined;

/** Registers a clipping pass for the native mesh traversal. */
export function registerWorldClip(apply: ApplyWorldClip): void {
  clipWorldDraw = apply;
}
