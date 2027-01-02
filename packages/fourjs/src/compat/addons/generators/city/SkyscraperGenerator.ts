import { skyscraperGeometry, type SkyscraperOptions } from "@fourjs/geometry";
import { skyscraperColor } from "../../../../skyscraper.js";
import { Color } from "../../../basic.js";
import { BufferGeometry } from "../../../geometry.js";
import { Mesh } from "../../../mesh.js";
import {
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from "../../../standard.js";

/** Reference packed sRGB building facade palette matching native fourJS skyscrapers. */
export const buildingPalette: readonly number[] = Object.freeze([
  0xa8553c, 0x9c4a34, 0x8a6a52, 0x7d6450, 0xc4a370, 0xb89a6f, 0xc2b183,
  0xc6c0b2, 0xc6c0b2, 0xbdb7a8, 0xd1ccbe, 0xb4afa1, 0x9a988f, 0x8b8983,
  0xa5a39a, 0xdbd6cb, 0x7c868d,
]);

/** Deterministically selects a building facade {@link Color} from a numeric seed. */
export function pickBuildingColor(seed = 35): Color {
  return new Color(skyscraperColor(seed));
}

/** Creates a standard skyscraper facade material. */
export function createSkyscraperMaterial(
  options: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: 0xc2b183,
    roughness: 0.72,
    metalness: 0.12,
    ...options,
  });
}

/**
 * Procedural skyscraper generator backed by native `@fourjs/geometry`
 * {@link skyscraperGeometry} and {@link skyscraperColor}.
 */
export class SkyscraperGenerator {
  parameters: SkyscraperOptions;
  #geometry: BufferGeometry | null = null;
  #material: MeshStandardMaterial | null = null;
  #mesh: Mesh<BufferGeometry, MeshStandardMaterial> | null = null;

  constructor(options: SkyscraperOptions = {}) {
    this.parameters = { ...options };
  }

  /** Merges updated architectural parameters for subsequent builds. */
  setParameters(options: Partial<SkyscraperOptions>): this {
    this.parameters = { ...this.parameters, ...options };
    return this;
  }

  /** Builds a skyscraper mesh from the current parameters. */
  build(
    material?: MeshStandardMaterial,
  ): Mesh<BufferGeometry, MeshStandardMaterial> {
    this.dispose();
    const geometry = new BufferGeometry(skyscraperGeometry(this.parameters));
    const resolvedMaterial =
      material ??
      createSkyscraperMaterial({
        color: pickBuildingColor(this.parameters.seed ?? 35),
      });
    this.#geometry = geometry;
    if (!material) this.#material = resolvedMaterial;
    const mesh = new Mesh(geometry, resolvedMaterial);
    mesh.name = "Skyscraper";
    this.#mesh = mesh;
    return mesh;
  }

  /** Updates optional parameters and rebuilds the skyscraper mesh in place. */
  rebuild(
    options?: Partial<SkyscraperOptions>,
  ): Mesh<BufferGeometry, MeshStandardMaterial> {
    if (options) this.setParameters(options);
    const mesh = this.#mesh;
    if (!mesh) return this.build();
    const geometry = new BufferGeometry(skyscraperGeometry(this.parameters));
    mesh.geometry = geometry;
    mesh.syncResources();
    this.#geometry?.dispose();
    this.#geometry = geometry;
    this.#material?.color.set(pickBuildingColor(this.parameters.seed ?? 35));
    return mesh;
  }

  /** Releases generated skyscraper geometry and owned material. */
  dispose(): void {
    this.#geometry?.dispose();
    this.#geometry = null;
    this.#material?.dispose();
    this.#material = null;
    this.#mesh = null;
  }
}
