import { Matrix4, parseColorRGB, srgbToLinearRGB } from "@fourjs/math";
import {
  createWoodSampler,
  StandardMaterial,
  woodPresets,
  type WoodParameters,
  type WoodSpecies,
} from "@fourjs/materials";
import { Texture } from "./texture.js";
import { woodFieldShader } from "./wood-field-shader.js";
import { setWoodShaders, woodShaders } from "./wood-shader-registration.js";

/** Authored grain and clearcoat for a fragment-evaluated local-space wood surface. */
export interface LiveWoodOptions {
  species?: WoodSpecies;
  finish?: "raw" | "matte" | "semigloss" | "gloss";
  parameters?: Partial<WoodParameters>;
  matrix?: Matrix4;
}
/** Installs the native wood shaders before the first Standard material draw on each renderer. */
export function registerLiveWood(): void {
  if (!woodShaders)
    setWoodShaders({
      glsl: woodFieldShader(false),
      wgsl: woodFieldShader(true),
    });
}

/** Evaluates the grain at every visible fragment through the Standard PBR pipeline. */
export class LiveWoodMaterial extends StandardMaterial {
  override readonly liveWood = true;
  readonly #grain: Texture;
  constructor(options: LiveWoodOptions = {}) {
    const texture = new Texture({
      width: 34,
      height: 2,
      data: new Uint8Array(34 * 2 * 4),
      role: "data",
      colorSpace: "linear",
      filter: "nearest",
    });
    super({ map: texture, roughness: 1, metalness: 0 });
    this.#grain = texture;
    this.setGrain(options);
    registerLiveWood();
  }
  /** Replaces the species, authored parameters and grain transform without recreating the material or program. */
  setGrain({
    species = "teak",
    parameters = {},
    matrix = new Matrix4(),
    finish = "raw",
  }: LiveWoodOptions = {}): void {
    // Reuse the sampler's parameter/color validation before mutating the live state.
    createWoodSampler(species, parameters);
    const p = { ...woodPresets[species], ...parameters },
      m = matrix.elements;
    const values = [
      m[0],
      m[4],
      m[8],
      m[12],
      m[1],
      m[5],
      m[9],
      m[13],
      m[2],
      m[6],
      m[10],
      m[14],
      p.centerSize,
      p.largeWarpScale,
      p.largeGrainStretch,
      p.smallWarpStrength,
      p.smallWarpScale,
      p.fineWarpStrength,
      p.fineWarpScale,
      p.ringThickness,
      p.ringBias,
      p.ringSizeVariance,
      p.ringVarianceScale,
      p.barkThickness,
      p.splotchScale,
      p.splotchIntensity,
      p.cellScale,
      p.cellSize,
      ...srgbToLinearRGB(parseColorRGB(p.darkGrainColor), [0, 0, 0]),
      ...srgbToLinearRGB(parseColorRGB(p.lightGrainColor), [0, 0, 0]),
    ];
    if (values.some((x) => !Number.isFinite(Math.fround(x))))
      throw new RangeError(
        "Wood grain parameters must fit finite shader floats.",
      );
    // Keep both texel rows opaque for depth and picking passes that sample the albedo alpha.
    const scalar = new DataView(new ArrayBuffer(4)),
      bytes = this.#grain.data!;
    for (let i = 0; i < values.length; i++) {
      scalar.setFloat32(0, values[i], true);
      const lo = i * 4,
        hi = (values.length + i) * 4;
      bytes[lo] = scalar.getUint8(0);
      bytes[lo + 1] = scalar.getUint8(1);
      bytes[lo + 2] = scalar.getUint8(2);
      bytes[lo + 3] = 255;
      bytes[hi] = scalar.getUint8(3);
      bytes[hi + 3] = 255;
    }
    this.#grain.markDirty();
    this.clearcoat = finish === "raw" ? 0 : 1;
    this.clearcoatRoughness = { raw: 0, matte: 1, semigloss: 0.4, gloss: 0.1 }[
      finish
    ];
  }
  /** Releases the small parameter texture with this material. */
  override dispose(): void {
    this.#grain.dispose();
    super.dispose();
  }
}
