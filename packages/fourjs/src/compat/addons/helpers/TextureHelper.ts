import { TextureHelper as NativeTextureHelper } from "../../../texture-helper.js";
import { Object3D } from "../../object3d.js";
import type { Texture } from "../../texture.js";

/** Visualizes a 2D, cube, array, or 3D texture in the scene, backed by native {@link NativeTextureHelper}. */
export class TextureHelper extends Object3D {
  readonly isTextureHelper = true;
  readonly texture: Texture;
  readonly #helper: NativeTextureHelper;

  constructor(texture: Texture, width = 1, height = 1, depth = 1) {
    const helper = new NativeTextureHelper(
      texture.native,
      width,
      height,
      depth,
    );
    super(helper);
    this.type = "TextureHelper";
    this.texture = texture;
    this.#helper = helper;
  }

  override dispose(): void {
    this.#helper.dispose();
    super.dispose();
  }
}
