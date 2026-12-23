import {
  DEFAULT_MAXIMUM_BYTES,
  createLwoLoader,
  type AssetLoader,
  type AssetLoadContext,
  type DecodedTexels,
  type LwoAsset,
  type LwoLoaderOptions,
} from "@fourjs/assets";
import { lwoMaterialFactory, type LwoMaterialOptions } from "./lwo-material.js";
import { resolveModelResource } from "./resource-uri.js";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, type Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
/** Native LightWave layer groups and their owned mesh resources. */
export interface LwoInstance {
  readonly scene: Group;
  readonly meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}
/** Instantiates LightWave geometry while retaining each layer's local rotation and scaling pivot. */
export function instantiateLwo(
  asset: LwoAsset,
  options: LwoMaterialOptions = {},
): LwoInstance {
  const scene = new Group(),
    groups = new Map<number, Group>(),
    meshes: Mesh<StandardMaterial>[] = [],
    geometries: BufferGeometry[] = [],
    materials = new Map<string, StandardMaterial>();
  const textures: Texture[] = [],
    createMaterial = lwoMaterialFactory(options, textures);
  function dispose() {
    scene.parent?.remove(scene);
    for (const m of meshes) m.dispose();
    for (const g of geometries) g.dispose();
    for (const m of materials.values()) m.dispose();
    for (const texture of textures) texture.dispose();
  }
  try {
    for (const layer of asset.layers) {
      const group = new Group();
      group.name = layer.name;
      group.transform.pivot.set(...layer.pivot);
      groups.set(layer.id, group);
      for (const part of layer.primitives) {
        const g = new BufferGeometry(part);
        geometries.push(g);
        if (part.mode === "triangles") g.computeVertexNormals();
        let material = materials.get(part.surface);
        if (!material) {
          const c = asset.surfaces.get(part.surface) ?? [1, 1, 1];
          material = createMaterial(asset.surfaceNodes?.get(part.surface), c);
          materials.set(part.surface, material);
        }
        const mesh = new Mesh(g, material);
        mesh.name = part.surface;
        group.add(mesh);
        meshes.push(mesh);
      }
    }
    for (const layer of asset.layers) {
      const parent =
        layer.parent === undefined ? scene : groups.get(layer.parent)!;
      parent.add(groups.get(layer.id)!);
    }
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, meshes, dispose };
}

/** Resolves declared image paths through the caller's image decoder or asset transport. */
export interface NativeLwoLoaderOptions extends LwoLoaderOptions {
  /** Optional LightWave content directory URL with a trailing slash, e.g. "/models/lwo/". */
  readonly resourcePath?: string;
  /** Follow image paths that carry a scheme, host, root or drive. Refused by default. */
  readonly allowAbsoluteUris?: boolean;
  readImage?(url: string, context?: AssetLoadContext): Promise<DecodedTexels>;
}
/** Loads and instantiates a layered LightWave scene with its connected material images. */
export function createNativeLwoLoader(
  options: NativeLwoLoaderOptions = {},
): AssetLoader<LwoInstance> {
  const geometry = createLwoLoader(options);
  return {
    name: "lwo-scene",
    async load(response, url, context) {
      const asset = await geometry.load(response, url, context),
        images = new Map<string, DecodedTexels>();
      let remaining = options.maximumDecodedBytes ?? DEFAULT_MAXIMUM_BYTES;
      if (options.readImage)
        for (const surface of asset.surfaceNodes!.values())
          for (const map of surface.maps.values()) {
            if (images.has(map.path)) continue;
            const path = resolveModelResource(
              options.resourcePath ?? url,
              map.path,
              options.allowAbsoluteUris,
              "image",
            );
            const pixels = await options.readImage(path, context);
            remaining -= pixels.data.byteLength;
            if (remaining < 0)
              throw new RangeError(
                "Decoded LightWave images exceed maximumDecodedBytes.",
              );
            images.set(map.path, pixels);
          }
      return instantiateLwo(asset, {
        images,
        maximumTextureBytes: options.maximumDecodedBytes,
      });
    },
  };
}
