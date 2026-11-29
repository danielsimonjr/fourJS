import {
  exportMeshHierarchyGlb,
  type GlbMeshNode,
  type GlbSurface,
} from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";

/** Controls whether the geometry export also writes native untextured standard surfaces. */
export interface MeshSceneGlbOptions {
  readonly materials?: boolean;
}

/** Captures uniform standard material state, including authored HDR emission and opacity. */
function readSurface(material: StandardMaterial): GlbSurface {
  if (
    material.map ||
    material.normalMap ||
    material.metalRoughnessMap ||
    material.emissiveMap ||
    material.occlusionMap
  )
    throw new RangeError("Textured materials require image export.");
  if (material.transparent && material.blendMode !== "normal")
    throw new RangeError("glTF requires normal alpha blending.");
  const [r, g, b, a] = material.baseColor;
  return {
    color: [r, g, b, a * material.opacity],
    metalness: material.metalness,
    roughness: material.roughness,
    emissive: material.emissive,
    ior: material.ior,
    clearcoat: material.clearcoat,
    clearcoatRoughness: material.clearcoatRoughness,
    transparent: material.transparent,
    alphaCutoff: material.alphaCutoff,
  };
}

/** Exports the mesh geometry, morph weights, names and local transforms of a native subtree.
 * Set materials to export untextured standard materials. Lights, cameras, skins and animation clips are
 * outside this geometry-only export. Non-mesh nodes preserve their transform and children.
 */
export function exportMeshSceneGlb(
  root: Node,
  options: MeshSceneGlbOptions = {},
): ArrayBuffer {
  const surfaces = new Map<StandardMaterial, GlbSurface>();
  const ordered: Node[] = [root];
  const nodes: GlbMeshNode[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const node = ordered[i];
    const children: number[] = [];
    for (const child of node.children) {
      children.push(ordered.length);
      ordered.push(child);
    }
    node.transform.updateLocalMatrix();
    if (node instanceof Mesh && node.skeleton)
      throw new RangeError("Skinned mesh export requires a scene skeleton.");
    let surface: GlbSurface | undefined;
    if (options.materials && node instanceof Mesh) {
      const material: unknown = node.material;
      if (!(material instanceof StandardMaterial))
        throw new RangeError(
          "Material export requires an untextured StandardMaterial.",
        );
      surface = surfaces.get(material);
      if (!surface) {
        surface = readSurface(material);
        surfaces.set(material, surface);
      }
    }
    nodes.push({
      surface,
      name: node.name || undefined,
      geometry: node instanceof Mesh ? node.bindGeometry : undefined,
      weights:
        node instanceof Mesh && node.morphTargetWeights
          ? Array.from(node.morphTargetWeights)
          : undefined,
      matrix: Array.from(node.transform.localMatrix.elements),
      children,
    });
  }
  return exportMeshHierarchyGlb(nodes, [0]);
}
