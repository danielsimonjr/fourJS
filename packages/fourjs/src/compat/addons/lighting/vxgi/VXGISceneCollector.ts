import { Vector3 as NativeVector3 } from "@fourjs/math";
import {
  collectVoxelSceneTriangles,
  voxelTriangleBounds,
  type VoxelSceneOptions,
  type VoxelSceneTriangle,
} from "../../../../voxel-scene.js";
import { voxelSolidInterior } from "../../../../voxel-solid.js";
import { Box3, Vector3 } from "../../../math.js";
import { Mesh } from "../../../mesh.js";
import type { Object3D } from "../../../object3d.js";

/** Number of float32 elements per packed triangle record (matches r187 5 x vec4 layout). */
export const TRIANGLE_STRIDE = 20;

/** Packed world-space scene triangles prepared for voxelization. */
export interface CollectedSceneTriangles {
  readonly data: Float32Array;
  readonly count: number;
  readonly triangles: readonly VoxelSceneTriangle[];
}

function syncCompatTree(root: Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh) obj.syncResources();
  });
}

/** Collects visible scene triangles into native descriptors and a packed Float32Array. */
export function collectSceneTriangles(
  root: Object3D,
  options: VoxelSceneOptions = {},
): CollectedSceneTriangles {
  syncCompatTree(root);
  const triangles = collectVoxelSceneTriangles(root.native, options);
  const data = new Float32Array(triangles.length * TRIANGLE_STRIDE);
  for (let i = 0; i < triangles.length; i++) {
    const tri = triangles[i];
    const base = i * TRIANGLE_STRIDE;
    for (let v = 0; v < 3; v++) {
      const p = tri.vertices[v];
      data[base + v * 4] = p.x;
      data[base + v * 4 + 1] = p.y;
      data[base + v * 4 + 2] = p.z;
    }
    data[base + 12] = tri.albedo[0] ?? 0;
    data[base + 13] = tri.albedo[1] ?? 0;
    data[base + 14] = tri.albedo[2] ?? 0;
    data[base + 15] = tri.side === "double" ? 2 : tri.side === "back" ? 1 : 0;
    data[base + 16] = tri.emissive[0] ?? 0;
    data[base + 17] = tri.emissive[1] ?? 0;
    data[base + 18] = tri.emissive[2] ?? 0;
  }
  return { data, count: triangles.length, triangles };
}

/** Computes tight world-space bounds for collected triangles or a compat scene subtree. */
export function computeSceneBounds(
  input: Object3D | readonly VoxelSceneTriangle[],
  options: VoxelSceneOptions = {},
): Box3 {
  const triangles = Array.isArray(input)
    ? (input as readonly VoxelSceneTriangle[])
    : collectSceneTriangles(input as Object3D, options).triangles;
  const nativeBounds = voxelTriangleBounds(triangles);
  return new Box3(
    new Vector3(nativeBounds.min.x, nativeBounds.min.y, nativeBounds.min.z),
    new Vector3(nativeBounds.max.x, nativeBounds.max.y, nativeBounds.max.z),
  );
}

/** Computes 2x2x2 sub-voxel interior occupancy masks for closed meshes in a scene subtree. */
export function computeSolidVoxels(
  root: Object3D,
  min: Vector3,
  voxelSize: number,
  dims: readonly number[],
  options: VoxelSceneOptions = {},
): Uint8Array {
  syncCompatTree(root);
  return voxelSolidInterior(
    root.native,
    options,
    new NativeVector3(min.x, min.y, min.z),
    voxelSize,
    dims,
  );
}
