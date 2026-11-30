import {
  createObjLoader,
  createMtlLoader,
  resolveAssetUri,
  type AssetLoader,
  type FetchResponse,
  type AssetLoadContext,
  type ObjLoaderOptions,
  type MtlMaterial,
} from "@fourjs/assets";
import { instantiateObj, type ObjTextureResolver } from "./obj-import.js";

/** Reads external libraries through the caller's transport. Texture URIs passed to the resolver are relative to their declaring MTL file and resolved against its URL. */
export interface NativeObjLoaderOptions extends ObjLoaderOptions {
  readLibrary?(url: string, context?: AssetLoadContext): Promise<FetchResponse>;
  resolveTexture?: ObjTextureResolver;
}

/** Loads native OBJ draws, applying later material library definitions in declaration order. */
export function createNativeObjLoader(
  options: NativeObjLoaderOptions = {},
): AssetLoader<ReturnType<typeof instantiateObj>> {
  const objLoader = createObjLoader(options),
    mtlLoader = createMtlLoader(options);
  return {
    name: "obj-scene",
    async load(response, url, context) {
      const obj = await objLoader.load(response, url, context);
      const materials = new Map<string, MtlMaterial>();
      if (options.readLibrary) {
        const libraries = new Map<string, ReadonlyMap<string, MtlMaterial>>();
        for (const path of obj.materialLibraries) {
          const source = resolveAssetUri(url, path);
          let library = libraries.get(source);
          if (!library) {
            const file = await options.readLibrary(source, context);
            if (!file.ok)
              throw new Error(
                "Cannot load OBJ material library " +
                  source +
                  " (" +
                  file.status +
                  ").",
              );
            library = await mtlLoader.load(file, source, context);
            for (const material of library.values())
              for (const binding of Object.values(material.maps))
                binding.uri = resolveAssetUri(source, binding.uri);
            libraries.set(source, library);
          }
          for (const [name, material] of library) materials.set(name, material);
        }
      }
      return instantiateObj(obj, materials, options.resolveTexture);
    },
  };
}
