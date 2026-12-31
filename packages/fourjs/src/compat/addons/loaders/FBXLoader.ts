import {
  createFbxLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateFbx } from "../../../fbx.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Load ASCII or binary FBX scenes backed by native createFbxLoader and instantiateFbx. */
export class FBXLoader extends ModelLoader<Group> {
  protected discard(model: Group): void {
    disposeCompatTree(model);
  }

  async parseAsync(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.fbx",
  ): Promise<Group> {
    const loader = createFbxLoader();
    const asset = await loader.load(new Response(toResponseBody(data)), path);
    const instance = instantiateFbx(asset);
    try {
      const group = convertNativeScene(instance.scene);
      group.animations = [...instance.clips];
      return group;
    } finally {
      instance.dispose();
    }
  }

  parse(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.fbx",
  ): Promise<Group> {
    return this.parseAsync(data, path);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const asset = await assets.load(url, createFbxLoader(), options);
    const instance = instantiateFbx(asset);
    try {
      const group = convertNativeScene(instance.scene);
      group.animations = [...instance.clips];
      return group;
    } finally {
      instance.dispose();
    }
  }
}
