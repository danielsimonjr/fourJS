import { CpuSkinning } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import type { Mesh } from "@fourjs/render";

/** Returns posed local coordinates when skinning or morph weights deform the authored mesh. */
export function posedPositions(
  node: Mesh<Material>,
  geometry = node.bindGeometry,
): Float32Array | undefined {
  const weights = node.morphTargetWeights;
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
  return positions;
}
