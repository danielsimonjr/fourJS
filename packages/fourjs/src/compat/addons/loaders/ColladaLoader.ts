import type { AssetLoadOptions, AssetManager } from "@fourjs/assets";
import { createNativeColladaLoader } from "../../../collada-images.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Parsed COLLADA scene wrapper matching Three.js ColladaLoader's result shape. */
export interface ColladaResult {
  readonly scene: Group;
  readonly animations: unknown[];
}

/** Load COLLADA (.dae) scenes backed by native createNativeColladaLoader. */
export class ColladaLoader extends ModelLoader<ColladaResult> {
  protected discard(model: ColladaResult): void {
    disposeCompatTree(model.scene);
  }

  async parseAsync(
    text: string | ArrayBuffer | ArrayBufferView,
    path = "scene.dae",
  ): Promise<ColladaResult> {
    const loader = createNativeColladaLoader();
    const instance = await loader.load(
      new Response(toResponseBody(text)),
      path,
    );
    try {
      const scene = convertNativeScene(instance.scene);
      return { scene, animations: [] };
    } finally {
      instance.dispose();
    }
  }

  parse(
    text: string | ArrayBuffer | ArrayBufferView,
    path = "scene.dae",
  ): Promise<ColladaResult> {
    return this.parseAsync(text, path);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<ColladaResult> {
    const instance = await assets.load(
      url,
      createNativeColladaLoader(),
      options,
    );
    try {
      const scene = convertNativeScene(instance.scene);
      return { scene, animations: [] };
    } finally {
      instance.dispose();
    }
  }
}
