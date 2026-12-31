import {
  createVrmlLoader,
  type AssetLoadOptions,
  type AssetManager,
} from "@fourjs/assets";
import { instantiateVrml } from "../../../vrml.js";
import type { Group } from "../../object3d.js";
import { ModelLoader } from "./geometry-loader.js";
import { convertNativeScene, disposeCompatTree } from "./native-scene.js";

/** Load VRML 2.0 (.wrl) scenes backed by native createVrmlLoader and instantiateVrml. */
export class VRMLLoader extends ModelLoader<Group> {
  protected discard(model: Group): void {
    disposeCompatTree(model);
  }

  parse(text: string, _path?: string): Group {
    const asset = createVrmlLoader().parse(text);
    const instance = instantiateVrml(asset);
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
    const asset = await assets.load(url, createVrmlLoader(), options);
    const instance = instantiateVrml(asset);
    try {
      return convertNativeScene(instance.scene);
    } finally {
      instance.dispose();
    }
  }
}
