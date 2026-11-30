import { linearToSrgb, type Matrix4, type ColorRGB } from "@fourjs/math";
import {
  StandardMaterial,
  createWoodSampler,
  type WoodParameters,
  type WoodSpecies,
} from "@fourjs/materials";
import { Texture } from "./texture.js";

/** A local-space position and distance corresponding to the center of a UV texel. */
export type WoodProjection = (
  u: number,
  v: number,
) => readonly [number, number, number, number];
/** Wood texture projection, grain species and physical finish. */
export interface WoodMaterialOptions {
  species?: WoodSpecies;
  finish?: "raw" | "matte" | "semigloss" | "gloss";
  parameters?: Partial<WoodParameters>;
  matrix?: Matrix4;
  width?: number;
  height?: number;
  project?: WoodProjection;
}
/** Bakes a procedural wood surface into an owned sRGB map for standard PBR rendering on either backend. */
export class WoodMaterial extends StandardMaterial {
  readonly grainTexture: Texture;
  constructor(options: WoodMaterialOptions = {}) {
    const {
      width = 128,
      height = 128,
      project = (u, v) => [2 * u - 1, 2 * v - 1, 0, 2] as const,
      finish = "raw",
    } = options;
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width * height > 4194304
    )
      throw new RangeError("Invalid wood texture dimensions.");
    const sample = createWoodSampler(
      options.species,
      options.parameters,
      options.matrix,
    );
    const color: ColorRGB = [0, 0, 0],
      data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        sample(...project((x + 0.5) / width, (y + 0.5) / height), color);
        const offset = (y * width + x) * 4;
        for (let k = 0; k < 3; k++)
          data[offset + k] = Math.round(
            Math.max(0, Math.min(1, linearToSrgb(color[k]))) * 255,
          );
        data[offset + 3] = 255;
      }
    const texture = new Texture({ width, height, data, colorSpace: "srgb" });
    super({
      map: texture,
      roughness: 1,
      metalness: 0,
      clearcoat: finish === "raw" ? 0 : 1,
      clearcoatRoughness: { raw: 0, matte: 1, semigloss: 0.4, gloss: 0.1 }[
        finish
      ],
    });
    this.grainTexture = texture;
  }
  /** Releases the generated grain texture and the surface material. */
  override dispose(): void {
    this.grainTexture.dispose();
    super.dispose();
  }
}
