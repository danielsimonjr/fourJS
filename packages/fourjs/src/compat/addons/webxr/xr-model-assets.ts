import type { Object3D } from "../../object3d.js";
import { GLTFLoader } from "../loaders/GLTFLoader.js";

/** A loaded controller or hand scene with its resource release callback. */
export interface XRModelAsset {
  readonly scene: Object3D;
  dispose(): void;
}

/** Asset loader accepted by the WebXR model factories. */
export interface XRModelAssetLoader {
  loadAsync(url: string): Promise<XRModelAsset>;
}

/** Selects the supplied loader or a glTF loader for an explicit asset path. */
export function xrModelLoader(
  loader: unknown,
  path: string | null,
): XRModelAssetLoader | undefined {
  if (loader == null) return path ? new GLTFLoader() : undefined;
  if (typeof (loader as Partial<XRModelAssetLoader>).loadAsync !== "function") {
    throw new TypeError("XR model loaders must provide loadAsync().");
  }
  return loader as XRModelAssetLoader;
}

/** Joins an asset directory and a profile-relative file name. */
export function xrModelUrl(path: string | null, file: string): string {
  return path ? `${path.replace(/\/+$/, "")}/${file}` : file;
}
