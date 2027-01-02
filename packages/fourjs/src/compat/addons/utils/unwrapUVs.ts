import type { UvAtlasOptions } from "@fourjs/geometry";
import { unwrapMeshUVs, type SceneUvAtlas } from "../../../unwrap-mesh-uvs.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";

function isCompatMesh(node: Object3D): node is Mesh {
  return "isMesh" in node && node.isMesh === true;
}

/** Unwrap UVs across a compatibility scene or subtree via native {@link unwrapMeshUVs}. */
export function unwrapUVs(
  root: Object3D,
  options: UvAtlasOptions = {},
): SceneUvAtlas | null {
  root.updateMatrixWorld(true);
  const atlas = unwrapMeshUVs(root.native, options);
  if (!atlas) return null;
  const byNative = new Map<object, Mesh>();
  root.traverse((obj) => {
    if (isCompatMesh(obj)) byNative.set(obj.native, obj);
  });
  for (const entry of atlas.meshes) {
    const compatMesh = byNative.get(entry.mesh);
    if (!compatMesh) continue;
    const next = new BufferGeometry(entry.geometry.clone());
    if (entry.geometry.uvs) {
      next.setAttribute(
        "uv",
        new BufferAttribute(entry.geometry.uvs.slice(), 2),
      );
    }
    compatMesh.geometry = next;
  }
  return atlas;
}
