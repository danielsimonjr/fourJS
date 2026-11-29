import {
  exportMeshHierarchyGlb,
  type GlbMeshNode,
  type GlbSurface,
  type GlbSkin,
} from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import type { Node, Skeleton } from "@fourjs/scene";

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
    transparent: material.transparent,
    alphaCutoff: material.alphaCutoff,
    vertexColors: material.vertexColors,
  };
}

/** Exports the mesh geometry, morph weights, names and local transforms of a native subtree.
 * Set materials to export untextured standard materials. Lights, cameras and animation clips are
 * outside this geometry-only export. Non-mesh nodes preserve their transform and children.
 */
export function exportMeshSceneGlb(
  root: Node,
  options: MeshSceneGlbOptions = {},
): ArrayBuffer {
  const surfaces = new Map<StandardMaterial, GlbSurface>();
  const ordered: Node[] = [root];
  const indices = new Map<Node, number>([[root, 0]]);
  const skins = new Map<Skeleton, GlbSkin>();
  const nodes: GlbMeshNode[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const node = ordered[i];
    for (const child of node.children) {
      indices.set(child, ordered.length);
      ordered.push(child);
    }
  }
  for (const node of ordered) {
    const children = node.children.map((child) => indices.get(child)!);
    node.transform.updateLocalMatrix();
    let skin: GlbSkin | undefined;
    if (node instanceof Mesh && node.skeleton) {
      const rig = node.skeleton;
      skin = skins.get(rig);
      if (!skin) {
        const joints = rig.bones.map((bone) => {
          const index = indices.get(bone);
          if (index === undefined)
            throw new RangeError(
              "A skeleton bone lies outside the exported subtree.",
            );
          return index;
        });
        skin = { joints, inverseBindMatrices: rig.inverseBindMatrices };
        skins.set(rig, skin);
      }
    }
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
      skin,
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
