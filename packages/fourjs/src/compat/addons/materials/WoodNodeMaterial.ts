import {
  createWoodSampler,
  woodPresets,
  type WoodParameters,
  type WoodSpecies,
} from "@fourjs/materials";
import type { ColorRGB } from "@fourjs/math";
import { LiveWoodMaterial } from "@fourjs/render";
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
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
};

/** The r187 clearcoat of each finish. */
const FINISH_SURFACE: Readonly<
  Record<WoodFinish, { clearcoat: number; clearcoatRoughness: number }>
> = {
  raw: { clearcoat: 0, clearcoatRoughness: 0 },
  matte: { clearcoat: 1, clearcoatRoughness: 1 },
  semigloss: { clearcoat: 1, clearcoatRoughness: 0.4 },
  gloss: { clearcoat: 1, clearcoatRoughness: 0.1 },
};

/** Returns the r187 grain preset of a species and the clearcoat of a finish. */
export function GetWoodPreset(
  genus: WoodSpecies = "teak",
  finish: WoodFinish = "raw",
): WoodPresetParameters {
  return {
    ...(woodPresets[genus] ?? woodPresets.teak),
    genus,
    finish,
    ...(FINISH_SURFACE[finish] ?? FINISH_SURFACE.raw),
  };
}

/** Constructor options for {@link WoodNodeMaterial}. */
export type WoodNodeMaterialParameters = Omit<
  MeshPhysicalMaterialParameters,
  "map"
> &
  Partial<WoodParameters> & {
    genus?: WoodSpecies;
    finish?: WoodFinish;
  };

const grainKeys = Object.keys(woodPresets.teak) as (keyof WoodParameters)[];

/** The grain parameters that `source` sets. */
function pickGrain(source: Partial<WoodParameters>): Partial<WoodParameters> {
  return Object.fromEntries(
    grainKeys
      .filter((key) => source[key] !== undefined)
      .map((key) => [key, source[key]]),
  );
}

/**
 * Procedural wood physical material. The native {@link LiveWoodMaterial}
 * evaluates the grain for each visible fragment. {@link setGrain} changes the
 * grain of a material that is already in use.
 */
export class WoodNodeMaterial extends MeshPhysicalMaterial {
  static readonly type = "WoodNodeMaterial";
  readonly isWoodNodeMaterial = true;
  #genus: WoodSpecies;
  #finish: WoodFinish;
  readonly #live: LiveWoodMaterial;
  #grain: WoodParameters;
  #sampler: ReturnType<typeof createWoodSampler>;

  constructor(parameters: WoodNodeMaterialParameters = {}) {
    const { genus = "teak", finish = "raw" } = parameters;
    const preset = GetWoodPreset(genus, finish);
    const grain = { ...woodPresets[genus], ...pickGrain(parameters) };
    const live = new LiveWoodMaterial({
      species: genus,
      finish,
      parameters: grain,
    });
    live.blendMode = "source-over";
    super(
      {
        clearcoat: preset.clearcoat,
        clearcoatRoughness: preset.clearcoatRoughness,
        roughness: 1,
        metalness: 0,
        ...parameters,
      },
      live,
    );
    this.#live = live;
    this.#genus = genus;
    this.#finish = finish;
    this.#grain = grain;
    this.#sampler = createWoodSampler(genus, grain);
  }

  /** The species of the grain. {@link copy} can change it. */
  get genus(): WoodSpecies {
    return this.#genus;
  }

  /** The surface finish. {@link copy} can change it. */
  get finish(): WoodFinish {
    return this.#finish;
  }

  /** The grain parameters in use. Call {@link setGrain} to change them. */
  get woodParameters(): Readonly<WoodParameters> {
    return this.#grain;
  }

  /** The grain occupies the color map, so this material accepts no other map. */
  override get map(): null {
    return null;
  }
  override set map(value: MeshPhysicalMaterial["map"]) {
    if (value !== null)
      throw new Error("WoodNodeMaterial draws its grain and accepts no map.");
  }

  /** Changes grain parameters. Parameters that `parameters` omits keep their values. */
  setGrain(parameters: Partial<WoodParameters>): this {
    const grain = { ...this.#grain, ...pickGrain(parameters) };
    const { clearcoat, clearcoatRoughness } = this;
    this.#live.setGrain({
      species: this.genus,
      finish: this.finish,
      parameters: grain,
    });
    // The native call also resets the coat to the finish.
    this.clearcoat = clearcoat;
    this.clearcoatRoughness = clearcoatRoughness;
    this.#grain = grain;
    this.#sampler = createWoodSampler(this.genus, grain);
    return this;
  }

  /** Copies the material values, and the species, finish and grain of a wood `source`. */
  override copy(source: MeshPhysicalMaterial): this {
    if (source instanceof WoodNodeMaterial && source !== this) {
      const changed =
        source.genus !== this.#genus ||
        source.finish !== this.#finish ||
        grainKeys.some((key) => source.#grain[key] !== this.#grain[key]);
      if (changed) {
        this.#genus = source.genus;
        this.#finish = source.finish;
        this.setGrain(source.#grain);
      }
    }
    return super.copy(source);
  }

  override clone(): WoodNodeMaterial {
    const copy = new WoodNodeMaterial({
      ...this.#grain,
      genus: this.genus,
      finish: this.finish,
    });
    copy.copy(this);
    return copy;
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
