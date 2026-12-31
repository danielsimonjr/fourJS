import {
  createThreeMfLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateThreeMf } from "../../../three-mf.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Load 3MF manufacturing packages backed by native createThreeMfLoader and instantiateThreeMf. */
export class ThreeMFLoader extends ModelLoader<Group> {
  protected discard(model: Group): void {
    disposeCompatTree(model);
  }

  async parseAsync(data: ArrayBuffer | ArrayBufferView): Promise<Group> {
    const asset = await createThreeMfLoader().parse(toResponseBody(data));
    const instance = instantiateThreeMf(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }

  parse(data: ArrayBuffer | ArrayBufferView): Promise<Group> {
    return this.parseAsync(data);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const asset = await assets.load(url, createThreeMfLoader(), options);
    const instance = instantiateThreeMf(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }
}
