import {
  CpuSkinning,
  type BufferGeometry,
  unwrapUVs,
  type UvAtlas,
  type UvAtlasOptions,
  type UvAtlasInput,
} from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import { resolveWorldTransforms, type Node } from "@fourjs/scene";

/** Builds a shared atlas in the current world-space pose and replaces each triangle mesh's authored geometry on success. */
export function unwrapMeshUVs(
  root: Node,
  options: UvAtlasOptions = {},
): UvAtlas | null {
  resolveWorldTransforms(root);
  const meshes: { geometry: BufferGeometry }[] = [],
    inputs: UvAtlasInput[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh) || node.bindGeometry.mode !== "triangles")
      return;
    const geometry = node.bindGeometry,
      weights = node.morphTargetWeights;
    let positions: Float32Array | undefined;
    if (node.skeleton && geometry.joints && geometry.weights) {
      const pose = new CpuSkinning(geometry);
      try {
        node.skeleton.update(node);
        positions = pose
          .update(node.skeleton.jointMatrices, weights)
          .positions.slice();
      } finally {
        pose.dispose();
      }
    } else if (weights) {
      for (let i = 0; i < weights.length; i++) {
        const target =
          i === 0
            ? geometry.positions1
            : geometry.extraMorphTargets?.[i - 1]?.positions;
        if (!target || !weights[i]) continue;
        positions ??= geometry.positions.slice();
        for (let j = 0; j < positions.length; j++)
          positions[j] += (target[j] - geometry.positions[j]) * weights[i];
      }
    }
    inputs.push({ geometry, positions, transform: node.transform.worldMatrix });
    meshes.push(node);
  });
  const atlas = unwrapUVs(inputs, options);
  if (atlas)
    meshes.forEach((mesh, i) => {
      mesh.geometry = atlas.meshes[i].geometry;
    });
  return atlas;
}
