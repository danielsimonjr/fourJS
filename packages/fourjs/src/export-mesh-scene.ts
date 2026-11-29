import {
  exportMeshHierarchyGlb,
  type GlbMeshNode,
  type GlbSurface,
  type GlbSkin,
} from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import type { Node, Skeleton } from "@fourjs/scene";

import {
  exportTransformClips,
  type MeshSceneClip,
} from "./export-transform-clips.js";

/** Controls whether the geometry export also writes native untextured standard surfaces. */
export interface MeshSceneGlbOptions {
  readonly materials?: boolean;
  readonly animations?: readonly MeshSceneClip[];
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
  };
}

/** Exports the mesh geometry, morph weights, names and local transforms of a native subtree.
 * Set materials to export untextured standard materials. Lights and cameras are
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
  const animations = exportTransformClips(
    options.animations ?? [],
    root,
    indices,
  );
  const animatedNodes = new Set(
    animations.flatMap((clip) => clip.channels.map((channel) => channel.node)),
  );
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
    let trs: GlbMeshNode["trs"];
    if (animatedNodes.has(indices.get(node)!)) {
      const { matrixAutoUpdate, pivot, position, rotation, scale } =
        node.transform;
      if (!matrixAutoUpdate || pivot.x || pivot.y || pivot.z)
        throw new RangeError(
          "Animated glTF nodes require authored TRS and a zero pivot.",
        );
      trs = {
        translation: [position.x, position.y, position.z],
        rotation: [rotation.x, rotation.y, rotation.z, rotation.w],
        scale: [scale.x, scale.y, scale.z],
      };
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
      trs,
      matrix: trs ? undefined : Array.from(node.transform.localMatrix.elements),
      children,
    });
  }
  return exportMeshHierarchyGlb(nodes, [0], animations);
}
