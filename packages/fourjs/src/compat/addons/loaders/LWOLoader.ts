import {
  binaryLoader,
  createLwoLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateLwo } from "../../../lwo.js";
import type { Material } from "../../material.js";
import { Mesh } from "../../mesh.js";
import type { Object3D } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

function isCompatMaterial(value: unknown): value is Material {
  return (
    typeof value === "object" &&
    value !== null &&
    "isMaterial" in value &&
    value.isMaterial === true
  );
}

function collectedMaterial(value: unknown): Material {
  // Keep every truthy entry the original collector kept, including one that
  // does not carry the isMaterial brand.
  if (isCompatMaterial(value)) return value;
  return value as Material;
}

function isCompatMesh(node: Object3D): node is Mesh {
  return "isMesh" in node && node.isMesh === true;
}

/** Parsed LightWave object result matching Three.js r187 LWOLoader. */
export interface LWOLoaderResult {
  readonly materials: Material[];
  readonly meshes: Mesh[];
}

/** Load LightWave `.lwo` (LWO2/LWO3) meshes backed by native createLwoLoader and instantiateLwo. */
export class LWOLoader extends ModelLoader<LWOLoaderResult> {
  protected override discard(model: LWOLoaderResult): void {
    for (const mesh of model.meshes) disposeCompatTree(mesh);
  }

  async parseAsync(
    iffBuffer: ArrayBuffer | ArrayBufferView,
    _path = "",
    modelName = "model.lwo",
  ): Promise<LWOLoaderResult> {
    const loader = createLwoLoader();
    const asset = await loader.load(
      new Response(toResponseBody(iffBuffer)),
      modelName,
    );
    const instance = instantiateLwo(asset);
    try {
      const group = convertNativeScene(instance.scene);
      const meshes: Mesh[] = [];
      const materials: Material[] = [];
      const seenMaterials = new Set<Material>();
      group.traverse((child) => {
        if (isCompatMesh(child)) {
          meshes.push(child);
          const rawMaterial: unknown = child.material;
          const list: readonly unknown[] = Array.isArray(rawMaterial)
            ? rawMaterial
            : [rawMaterial];
          for (const mat of list) {
            if (mat && !seenMaterials.has(collectedMaterial(mat))) {
              const material = collectedMaterial(mat);
              seenMaterials.add(material);
              materials.push(material);
            }
          }
        }
      });
      return { materials, meshes };
    } finally {
      instance.dispose();
    }
  }

  parse(
    iffBuffer: ArrayBuffer | ArrayBufferView,
    path = "",
    modelName = "model.lwo",
  ): Promise<LWOLoaderResult> {
    return this.parseAsync(iffBuffer, path, modelName);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<LWOLoaderResult> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.parseAsync(bytes, this.resourcePath, url);
  }
}
