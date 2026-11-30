import type { FbxShapeTarget } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
/** Allocates an independently deformable draw when the FBX shape count exceeds GPU attribute slots. */
export function fbxCpuMorph(
  base: BufferGeometry,
  source: Uint32Array | Uint16Array | undefined,
  targets: readonly FbxShapeTarget[],
  weights: Float32Array,
) {
  const geometry = new BufferGeometry({
    positions: base.positions.slice(),
    normals: base.normals?.slice(),
    uvs: base.uvs,
    uvs1: base.uvs1,
    colors: base.colors,
    indices: base.indices,
    joints: base.joints,
    weights: base.weights,
  });
  function update() {
    const positions = geometry.positions,
      normals = geometry.normals;
    positions.set(base.positions);
    if (normals && base.normals) normals.set(base.normals);
    for (let t = 0; t < targets.length; t++) {
      const w = weights[t];
      if (w === 0) continue;
      const target = targets[t];
      for (let j = 0; j < positions.length; j++) {
        const q = source ? source[Math.floor(j / 3)] * 3 + (j % 3) : j;
        positions[j] += w * (target.positions[q] - base.positions[j]);
        if (normals && base.normals && target.normals)
          normals[j] += w * (target.normals[q] - base.normals[j]);
      }
    }
    geometry.markDirty();
  }
  update();
  return { geometry, update };
}
