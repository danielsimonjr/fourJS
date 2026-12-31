import {
  createAmfLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateAmf } from "../../../amf.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Load AMF additive-manufacturing models backed by native createAmfLoader and instantiateAmf. */
export class AMFLoader extends ModelLoader<Group> {
  protected discard(model: Group): void {
    disposeCompatTree(model);
  }

  async parseAsync(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.amf",
  ): Promise<Group> {
    const asset = await createAmfLoader().load(
      new Response(toResponseBody(data)),
      path,
    );
    const instance = instantiateAmf(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }

  parse(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.amf",
  ): Promise<Group> {
    return this.parseAsync(data, path);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const asset = await assets.load(url, createAmfLoader(), options);
    const instance = instantiateAmf(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }
}
