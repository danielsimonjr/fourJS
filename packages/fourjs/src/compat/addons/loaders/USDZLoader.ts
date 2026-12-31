import { USDLoader } from "./USDLoader.js";
import type { Group } from "../../object3d.js";

/** Load packaged USDZ scenes backed by native createUsdSceneLoader. */
export class USDZLoader extends USDLoader {
  override parseAsync(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.usdz",
  ): Promise<Group> {
    return super.parseAsync(data, path);
  }

  override parse(
    data: ArrayBuffer | ArrayBufferView | string,
    path = "scene.usdz",
  ): Promise<Group> {
    return super.parseAsync(data, path);
  }
}
