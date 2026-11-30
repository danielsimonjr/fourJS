import { geometryPrimitiveRange } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import type { Mesh } from "./mesh.js";

/** Bind streams and independent local-space pose snapshots in vertex-index order. */
export interface MorphedAttributes {
  readonly positionAttribute: Float32Array;
  readonly normalAttribute: Float32Array | undefined;
  readonly morphedPositionAttribute: Float32Array;
  readonly morphedNormalAttribute: Float32Array | undefined;
}

/** Samples the local pose after morphs and skinning. The drawn scope leaves vertices outside complete submitted primitives zero. */
export function computeMorphedAttributes(
  mesh: Mesh<Material | readonly Material[]>,
  scope: "all" | "drawn" = "all",
): MorphedAttributes {
  const source = mesh.bindGeometry;
  const pose = mesh.updateCpuGeometry(undefined, undefined, true);
  let positions: Float32Array;
  let normals: Float32Array | undefined;
  if (scope === "drawn") {
    positions = new Float32Array(pose.positions.length);
    normals = pose.normals && new Float32Array(pose.normals.length);
    const groups = Array.isArray(mesh.material) ? source.groups : [undefined];
    for (const group of groups) {
      const material = group
        ? (mesh.material as readonly Material[])[group.materialIndex]
        : (mesh.material as Material);
      if (!material || material.visible === false) continue;
      const { start, count } = geometryPrimitiveRange(source, group);
      for (let i = start; i < start + count; i++) {
        const offset = (source.indices?.[i] ?? i) * 3;
        for (let j = offset; j < offset + 3; j++) {
          positions[j] = pose.positions[j]!;
          if (normals) normals[j] = pose.normals![j]!;
        }
      }
    }
  } else {
    positions = pose.positions.slice();
    normals = pose.normals?.slice();
  }
  return {
    positionAttribute: source.positions,
    normalAttribute: source.normals,
    morphedPositionAttribute: positions,
    morphedNormalAttribute: normals,
  };
}
