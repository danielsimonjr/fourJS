import {
  createTdsLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateTds } from "../../../tds.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import {
  convertNativeScene,
  disposeCompatTree,
  toResponseBody,
} from "./native-scene.js";

/** Load 3D Studio (.3ds) meshes backed by native createTdsLoader and instantiateTds. */
export class TDSLoader extends ModelLoader<Group> {
  protected discard(model: Group): void {
    disposeCompatTree(model);
  }

  parse(data: ArrayBuffer | ArrayBufferView, _path?: string): Group {
    const asset = createTdsLoader().parse(toResponseBody(data));
    const instance = instantiateTds(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<Group> {
    const asset = await assets.load(url, createTdsLoader(), options);
    const instance = instantiateTds(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }
}
