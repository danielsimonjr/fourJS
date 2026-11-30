import type {
  VrmlAsset,
  VrmlAppearance,
  VrmlSceneNode,
  VrmlTransform,
  VrmlGeometry,
  VrmlPrimitive,
} from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { primitiveMesh } from "./vrml-primitive.js";
import { StandardMaterial, type MaterialTexture } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Native VRML scene with shared geometry and appearance resources. */
export interface VrmlInstance {
  scene: Group;
  meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}
function matrix(t: VrmlTransform) {
  const rotate = (v: VrmlTransform["rotation"], sign: number) => {
    const axis = new Vector3(v[0], v[1], v[2]);
    if (!axis.length() && v[3])
      throw new RangeError("Invalid VRML rotation axis.");
    return new Matrix4().makeRotationAxis(axis.normalize(), sign * v[3]);
  };
  const [x, y, z] = t.center;
  return new Matrix4()
    .makeTranslation(...t.translation)
    .multiply(new Matrix4().makeTranslation(x, y, z))
    .multiply(rotate(t.rotation, 1))
    .multiply(rotate(t.scaleOrientation, 1))
    .multiply(new Matrix4().makeScale(...t.scale))
    .multiply(rotate(t.scaleOrientation, -1))
    .multiply(new Matrix4().makeTranslation(-x, -y, -z));
}
/** Instantiate shared VRML shapes and materials. Texture map keys match authored image URLs. */
export function instantiateVrml(
  asset: VrmlAsset,
  textures: ReadonlyMap<string, MaterialTexture> = new Map(),
): VrmlInstance {
  const scene = new Group(),
    meshes: Mesh<StandardMaterial>[] = [],
    geometry = new Map<VrmlGeometry | VrmlPrimitive, BufferGeometry>(),
    materials = new Map<VrmlAppearance, Map<string, StandardMaterial>>();
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const g of geometry.values()) g.dispose();
    for (const variants of materials.values())
      for (const m of variants.values()) m.dispose();
  }
  function visit(n: VrmlSceneNode, parent: Group) {
    const g = n.geometry ?? n.primitive,
      a = n.appearance;
    if (g && a) {
      let geom = geometry.get(g);
      if (!geom) {
        geom = "kind" in g ? primitiveMesh(g) : new BufferGeometry(g);
        geometry.set(g, geom);
      }
      const variants = materials.get(a) ?? new Map<string, StandardMaterial>();
      materials.set(a, variants);
      const side = n.geometry?.solid === false ? "double" : "front";
      const variant = geom.mode + Boolean(geom.colors) + side;
      let mat = variants.get(variant);
      if (!mat) {
        const unlitPrimitive = geom.mode !== "triangles",
          rgb = unlitPrimitive
            ? geom.colors || a.unlit
              ? [1, 1, 1]
              : a.emissive
            : a.diffuse;
        mat = new StandardMaterial({
          side,
          baseColor: [rgb[0], rgb[1], rgb[2], a.opacity],
          emissive: unlitPrimitive ? [0, 0, 0] : a.emissive,
          unlit: unlitPrimitive || a.unlit,
          vertexColors: !!geom.colors,
          metalness: 0,
          textureTransforms: a.textureTransform
            ? { map: a.textureTransform }
            : undefined,
          roughness: Math.sqrt(2 / (2 + 128 * a.shininess)),
          specularColor: a.specular,
          transparent: a.opacity < 1,
          map: a.urls
            .map((url) => textures.get(url))
            .find((t) => t !== undefined),
        });
        variants.set(variant, mat);
      }
      const mesh = new Mesh(geom, mat);
      mesh.name = n.name;
      parent.add(mesh);
      meshes.push(mesh);
    } else {
      const group = new Group();
      group.name = n.name;
      if (n.transform) {
        group.transform.matrixAutoUpdate = false;
        group.transform.setLocalMatrix(matrix(n.transform));
      }
      parent.add(group);
      for (const child of n.children) visit(child, group);
    }
  }
  try {
    for (const n of asset.nodes) visit(n, scene);
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, meshes, dispose };
}
