import type {
  VrmlAsset,
  VrmlCamera,
  VrmlBackgroundLayer,
  VrmlPixelImage,
  VrmlAppearance,
  VrmlSceneNode,
  VrmlTransform,
  VrmlGeometry,
  VrmlPrimitive,
} from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { vrmlBackgroundMesh } from "./vrml-background.js";
import { primitiveMesh } from "./vrml-primitive.js";
import { StandardMaterial, type MaterialTexture } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { Mesh, Texture } from "@fourjs/render";
import { Group, PerspectiveCamera, OrthographicCamera } from "@fourjs/scene";

/** Native VRML scene with shared geometry and appearance resources. */
export interface VrmlInstance {
  scene: Group;
  meshes: readonly Mesh<StandardMaterial>[];
  /** Cameras in depth-first document order, including separate USE instances. */
  cameras: readonly (PerspectiveCamera | OrthographicCamera)[];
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
function cameraFor(source: VrmlCamera, aspect: number) {
  const half = source.vertical / 2;
  const camera =
    source.projection === "perspective"
      ? new PerspectiveCamera({
          fieldOfView: source.vertical,
          aspect,
          near: 0.1,
          far: 2000,
        })
      : new OrthographicCamera({
          left: -half * aspect,
          right: half * aspect,
          top: half,
          bottom: -half,
          near: 0.1,
          far: 2000,
        });
  camera.transform.position.set(...source.position);
  const [x, y, z, angle] = source.orientation;
  camera.transform.rotation.setFromAxisAngle(new Vector3(x, y, z), angle);
  if (source.focalDistance !== undefined) {
    camera.metadata.focalDistance = source.focalDistance;
    if (camera instanceof PerspectiveCamera)
      camera.focus = source.focalDistance;
  }
  return camera;
}
/** Instantiate VRML resources. Texture keys are authored URLs, and cameraAspect is the output width divided by height. */
export function instantiateVrml(
  asset: VrmlAsset,
  textures: ReadonlyMap<string, MaterialTexture> = new Map(),
  cameraAspect = 1,
): VrmlInstance {
  if (!(Number.isFinite(cameraAspect) && cameraAspect > 0))
    throw new RangeError("VRML camera aspect must be finite and positive.");
  const scene = new Group(),
    cameras: (PerspectiveCamera | OrthographicCamera)[] = [],
    meshes: Mesh<StandardMaterial>[] = [],
    backgrounds = new Map<
      VrmlBackgroundLayer,
      ReturnType<typeof vrmlBackgroundMesh>
    >(),
    images = new Map<VrmlPixelImage, Texture>(),
    geometry = new Map<VrmlGeometry | VrmlPrimitive, BufferGeometry>(),
    materials = new Map<VrmlAppearance, Map<string, StandardMaterial>>();
  let backdropLayer = Number.MIN_SAFE_INTEGER;
  if (asset.worldInfo)
    scene.metadata.worldInfo = {
      ...asset.worldInfo,
      ...(asset.worldInfo.info && { info: [...asset.worldInfo.info] }),
    };
  function dispose() {
    scene.parent?.remove(scene);
    for (const mesh of meshes) mesh.dispose();
    for (const { geometry, material } of backgrounds.values()) {
      geometry.dispose();
      material.dispose();
    }
    for (const image of images.values()) image.dispose();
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
        const image = a.pixelImage;
        let map: MaterialTexture | undefined;
        if (image) {
          map = images.get(image);
          if (!map) {
            const owned = new Texture({
              width: image.width,
              height: image.height,
              data: image.data,
              role: "color",
              filter: "nearest",
              wrapS: a.repeatS ? "repeat" : "clamp-to-edge",
              wrapT: a.repeatT ? "repeat" : "clamp-to-edge",
            });
            images.set(image, owned);
            map = owned;
          }
        } else
          map = a.urls
            .map((url) => textures.get(url))
            .find((t) => t !== undefined);
        const alphaImage = image?.components === 2 || image?.components === 4;
        const opacity = alphaImage ? 1 : a.opacity;
        const tint = image && image.components >= 3 ? [1, 1, 1] : rgb;
        mat = new StandardMaterial({
          side,
          baseColor: [tint[0], tint[1], tint[2], opacity],
          emissive: unlitPrimitive ? [0, 0, 0] : a.emissive,
          unlit: unlitPrimitive || a.unlit,
          vertexColors: !!geom.colors,
          metalness: 0,
          textureTransforms: a.textureTransform
            ? { map: a.textureTransform }
            : undefined,
          roughness: Math.sqrt(2 / (2 + 128 * a.shininess)),
          specularColor: a.specular,
          transparent: opacity < 1 || alphaImage,
          map,
        });
        variants.set(variant, mat);
      }
      const mesh = new Mesh(geom, mat);
      mesh.name = n.name;
      parent.add(mesh);
      meshes.push(mesh);
    } else if (n.camera) {
      const camera = cameraFor(n.camera, cameraAspect);
      camera.name = n.name;
      parent.add(camera);
      cameras.push(camera);
    } else {
      const group = new Group();
      group.name = n.name;
      if (n.transform) {
        group.transform.matrixAutoUpdate = false;
        group.transform.setLocalMatrix(matrix(n.transform));
      }
      parent.add(group);
      for (const layer of n.background ?? []) {
        const resources = backgrounds.get(layer) ?? vrmlBackgroundMesh(layer);
        backgrounds.set(layer, resources);
        const mesh = new Mesh(resources.geometry, resources.material);
        mesh.renderLayer = backdropLayer++;
        group.add(mesh);
        meshes.push(mesh);
      }
      for (const child of n.children) visit(child, group);
    }
  }
  try {
    for (const n of asset.nodes) visit(n, scene);
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, meshes, cameras, dispose };
}
