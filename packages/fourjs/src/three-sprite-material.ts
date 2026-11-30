import { SpriteMaterial, type SpriteMaterialOptions } from "@fourjs/materials";
import type { Matrix3 } from "@fourjs/math";
import { Texture } from "@fourjs/render";

/** Native sprite appearance and camera-facing settings shared by imported Three sprites. */
export class ThreeSpriteMaterial extends SpriteMaterial {
  readonly #white: Texture | undefined;
  constructor(
    options: Omit<SpriteMaterialOptions, "texture"> & {
      texture?: SpriteMaterialOptions["texture"];
    },
    readonly rotation: number,
    readonly sizeAttenuation: boolean,
    readonly uvMatrix?: Matrix3,
  ) {
    const white = options.texture
      ? undefined
      : new Texture({
          width: 1,
          height: 1,
          data: Uint8Array.of(255, 255, 255, 255),
        });
    super({ ...options, texture: options.texture ?? white! });
    this.#white = white;
  }
  override dispose(): void {
    this.#white?.dispose();
    super.dispose();
  }
}
