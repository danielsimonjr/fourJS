import {
  createWoodSampler,
  woodPresets,
  type WoodParameters,
  type WoodSpecies,
} from "@fourjs/materials";
import type { ColorRGB } from "@fourjs/math";
import {
  MeshPhysicalMaterial,
  type MeshPhysicalMaterialParameters,
} from "../../standard.js";

/** Supported wood finish presets for {@link WoodNodeMaterial}. */
export type WoodFinish = "raw" | "matte" | "semigloss" | "gloss";

/** All supported wood genus identifiers matching Three.js r187 and native {@link woodPresets}. */
export const WoodGenuses: readonly WoodSpecies[] = Object.freeze([
  "teak",
  "walnut",
  "white_oak",
  "pine",
  "poplar",
  "maple",
  "red_oak",
  "cherry",
  "cedar",
  "mahogany",
]);

/** All supported wood surface finish identifiers. */
export const Finishes: readonly WoodFinish[] = Object.freeze([
  "raw",
  "matte",
  "semigloss",
  "gloss",
]);

/** Resolved procedural wood parameters combined with surface finish settings. */
export type WoodPresetParameters = WoodParameters & {
  readonly genus: WoodSpecies;
  readonly finish: WoodFinish;
  readonly roughness: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
};

const FINISH_SURFACE: Readonly<
  Record<
    WoodFinish,
    { roughness: number; clearcoat: number; clearcoatRoughness: number }
  >
> = {
  raw: { roughness: 0.85, clearcoat: 0, clearcoatRoughness: 0.8 },
  matte: { roughness: 0.65, clearcoat: 0.15, clearcoatRoughness: 0.45 },
  semigloss: { roughness: 0.4, clearcoat: 0.55, clearcoatRoughness: 0.25 },
  gloss: { roughness: 0.2, clearcoat: 0.9, clearcoatRoughness: 0.1 },
};

/** Returns the combined r187 species grain preset and finish roughness/clearcoat settings. */
export function GetWoodPreset(
  genus: WoodSpecies = "teak",
  finish: WoodFinish = "raw",
): WoodPresetParameters {
  const species = woodPresets[genus] ?? woodPresets.teak;
  const surface = FINISH_SURFACE[finish] ?? FINISH_SURFACE.raw;
  return {
    ...species,
    genus,
    finish,
    ...surface,
  };
}

/** Constructor options for {@link WoodNodeMaterial}. */
export type WoodNodeMaterialParameters = MeshPhysicalMaterialParameters &
  Partial<WoodParameters> & {
    genus?: WoodSpecies;
    finish?: WoodFinish;
  };

/** Procedural wood physical material backed by native `@fourjs/materials` wood grain presets and sampler. */
export class WoodNodeMaterial extends MeshPhysicalMaterial {
  static readonly type = "WoodNodeMaterial";
  readonly isWoodNodeMaterial = true;
  readonly genus: WoodSpecies;
  readonly finish: WoodFinish;
  readonly woodParameters: WoodParameters;
  readonly #sampler: (
    x: number,
    y: number,
    z: number,
    viewDistance: number,
    out: ColorRGB,
  ) => ColorRGB;

  constructor(parameters: WoodNodeMaterialParameters = {}) {
    const genus = parameters.genus ?? "teak";
    const finish = parameters.finish ?? "raw";
    const preset = GetWoodPreset(genus, finish);
    super({
      color: preset.lightGrainColor,
      roughness: parameters.roughness ?? preset.roughness,
      metalness: parameters.metalness ?? 0,
      clearcoat: parameters.clearcoat ?? preset.clearcoat,
      clearcoatRoughness:
        parameters.clearcoatRoughness ?? preset.clearcoatRoughness,
      ...parameters,
    });
    this.genus = genus;
    this.finish = finish;
    this.woodParameters = { ...woodPresets[genus], ...parameters };
    this.#sampler = createWoodSampler(genus, this.woodParameters);
  }

  /** Creates a {@link WoodNodeMaterial} configured from a named wood species and surface finish. */
  static fromPreset(
    genus: WoodSpecies = "teak",
    finish: WoodFinish = "raw",
    parameters: WoodNodeMaterialParameters = {},
  ): WoodNodeMaterial {
    return new WoodNodeMaterial({ ...parameters, genus, finish });
  }

  /** Evaluates the native procedural linear RGB wood color at local 3D coordinates `(x, y, z)`. */
  sampleColor(
    x: number,
    y: number,
    z: number,
    viewDistance = 1,
    out: ColorRGB = [0, 0, 0],
  ): ColorRGB {
    return this.#sampler(x, y, z, viewDistance, out);
  }
}
