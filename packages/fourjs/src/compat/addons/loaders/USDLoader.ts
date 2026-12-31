import type { AssetLoadOptions, AssetManager } from "@fourjs/assets";
import { createUsdSceneLoader } from "../../../usd-loader.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Load USDA, USDC, and USDZ scenes backed by native createUsdSceneLoader. */
export class USDLoader extends ModelLoader<Group> {
  protected discard(model: Group): void {
    disposeCompatTree(model);
  }

  async parseAsync(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.usda",
  ): Promise<Group> {
    const loader = createUsdSceneLoader();
    const instance = await loader.load(
      new Response(toResponseBody(data)),
      path,
    );
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }

  parse(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.usda",
  ): Promise<Group> {
    return this.parseAsync(data, path);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const instance = await assets.load(url, createUsdSceneLoader(), options);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }
}
