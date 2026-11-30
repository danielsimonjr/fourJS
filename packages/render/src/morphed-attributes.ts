import type { Material } from "@fourjs/materials";
import type { Mesh } from "./mesh.js";

/** Bind streams and independent local-space pose snapshots in vertex-index order. */
export interface MorphedAttributes {
  readonly positionAttribute: Float32Array;
  readonly normalAttribute: Float32Array | undefined;
  readonly morphedPositionAttribute: Float32Array;
  readonly morphedNormalAttribute: Float32Array | undefined;
}

/** Samples every vertex after active morphs and skinning, regardless of rendering mode or draw range. */
export function computeMorphedAttributes(
  mesh: Mesh<Material | readonly Material[]>,
): MorphedAttributes {
  const source = mesh.bindGeometry;
  const pose = mesh.updateCpuGeometry(undefined, undefined, true);
  return {
    positionAttribute: source.positions,
    normalAttribute: source.normals,
    morphedPositionAttribute: pose.positions.slice(),
    morphedNormalAttribute: pose.normals?.slice(),
  };
}
