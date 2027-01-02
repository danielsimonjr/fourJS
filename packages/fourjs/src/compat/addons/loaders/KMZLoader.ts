import type { AssetLoadOptions, AssetManager } from "@fourjs/assets";
import { createKmzSceneLoader } from "../../../collada-images.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Parsed KMZ scene wrapper matching Three.js KMZLoader's result shape. */
export interface KMZResult {
  readonly scene: Group;
}

/** Load packaged KMZ archives backed by native createKmzSceneLoader. */
export class KMZLoader extends ModelLoader<KMZResult> {
  protected discard(model: KMZResult): void {
    disposeCompatTree(model.scene);
  }

  async parseAsync(
    data: ArrayBuffer | ArrayBufferView,
    path = "scene.kmz",
  ): Promise<KMZResult> {
    const loader = createKmzSceneLoader();
    const instance = await loader.load(
      new Response(toResponseBody(data)),
      path,
    );
    try {
      return { scene: convertNativeScene(instance.scene) };
    } finally {
      instance.dispose();
    }
  }

  parse(
    data: ArrayBuffer | ArrayBufferView,
    path = "scene.kmz",
  ): Promise<KMZResult> {
    return this.parseAsync(data, path);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<KMZResult> {
    const instance = await assets.load(url, createKmzSceneLoader(), options);
    try {
      return { scene: convertNativeScene(instance.scene) };
    } finally {
      instance.dispose();
    }
  }
}
