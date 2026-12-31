import { BufferGeometry } from "fourJS/geometry";
import { StandardMaterial } from "fourJS/materials";
import { parseColor, srgbToLinearRGBA } from "fourJS/math";
import { Mesh } from "fourJS/render";
import { Bone, Group, Skeleton, type Node } from "fourJS/scene";
import { morphBuffers, bindMorphs } from "./morph-targets.js";
import type { Item, MeshData } from "./types.js";

/** Prepare validated project buffers for display or geometry operations. */
export function meshBuffers(data: MeshData): BufferGeometry {
  let colors: Float32Array | undefined;
  if (data.colors?.length === data.positions.length) {
    const rgb = data.colors;
    colors = new Float32Array((rgb.length / 3) * 4);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
      colors[j] = rgb[i];
      colors[j + 1] = rgb[i + 1];
      colors[j + 2] = rgb[i + 2];
      colors[j + 3] = 1;
    }
  } else if (data.colors) colors = new Float32Array(data.colors);
  const geometry = new BufferGeometry({
    positions: new Float32Array(data.positions),
    mode: data.mode ?? "triangles",
    indices: data.indices ? new Uint32Array(data.indices) : undefined,
    normals: data.normals ? new Float32Array(data.normals) : undefined,
    tangents: data.tangents ? new Float32Array(data.tangents) : undefined,
    uvs: data.uvs ? new Float32Array(data.uvs) : undefined,
    uvs1: data.uvs1 ? new Float32Array(data.uvs1) : undefined,
    colors,
    ...morphBuffers(data),
    joints: data.skin ? new Uint16Array(data.skin.joints) : undefined,
    weights: data.skin ? new Float32Array(data.skin.weights) : undefined,
  });
  if (!geometry.normals && geometry.mode === "triangles")
    geometry.computeVertexNormals();
  return geometry;
}

/** Rebuild editable project buffers with the same paint slot as built-in shapes. */
export function buildImportedMesh(item: Item): Group {
  const data = item.mesh;
  if (!data) throw new Error("The imported object has no geometry.");
  const geometry = meshBuffers(data);
  const material = new StandardMaterial({
    baseColor: srgbToLinearRGBA(parseColor(item.color), [0, 0, 0, 1]),
    metalness: item.metalness,
    roughness: item.roughness,
    vertexColors: !!data.colors,
    side: item.side ?? "front",
  });
  const mesh = new Mesh(geometry, material);
  bindMorphs(mesh, data);
  mesh.name = "Paint";
  const root = new Group();
  root.add(mesh);
  return root;
}

/** Bind project joint IDs after all scene nodes have been created and parented. */
export function bindSkins(
  items: readonly Item[],
  lookup: (id: string) => Node | undefined,
) {
  for (const item of items) {
    const skin = item.mesh?.skin;
    if (!skin) continue;
    const child = lookup(item.id)?.children[0];
    if (!(child instanceof Mesh))
      throw new Error("Cannot bind a missing skin mesh.");
    const current = child.skeleton;
    if (
      current &&
      current.bones.length === skin.bones.length &&
      current.bones.every((bone, i) => bone === lookup(skin.bones[i]))
    )
      continue;
    const bones = skin.bones.map((id) => {
      const bone = lookup(id);
      if (!(bone instanceof Bone))
        throw new Error("Cannot bind a missing bone.");
      return bone;
    });
    child.skinningMode = "cpu";
    child.skeleton = new Skeleton(
      bones,
      new Float32Array(skin.inverseBindMatrices),
    );
  }
}
