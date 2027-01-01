import {
  generateTerrain,
  type GeneratedTerrain,
  type TerrainOptions,
} from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import {
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from "../../standard.js";

/** Options accepted by {@link TerrainGenerator}. */
export type TerrainGeneratorOptions = TerrainOptions & {
  material?: MeshStandardMaterialParameters;
};

/**
 * Procedural mountain-range terrain generator backed by native
 * `@fourjs/geometry` {@link generateTerrain}, with clamped bilinear height
 * and slope queries.
 */
export class TerrainGenerator {
  readonly parameters: Required<TerrainOptions>;
  #terrain: GeneratedTerrain | null = null;
  #geometry: BufferGeometry | null = null;
  #material: MeshStandardMaterial | null = null;
  readonly #options: TerrainGeneratorOptions;

  constructor(options: TerrainGeneratorOptions = {}) {
    this.#options = { ...options };
    this.parameters = {
      seed: options.seed ?? 1,
      size: options.size ?? 200,
      segments: options.segments ?? 192,
      heightScale: options.heightScale ?? 65,
      frequency: options.frequency ?? 0.01,
      octaves: options.octaves ?? 5,
      lacunarity: options.lacunarity ?? 1.97,
      gain: options.gain ?? 0.5,
      erosion: options.erosion ?? 0.7,
      warp: options.warp ?? 0.35,
      valleyBias: options.valleyBias ?? 1.2,
      seaLevel: options.seaLevel ?? 0.15,
      talus: options.talus ?? 1,
      talusPasses: options.talusPasses ?? 12,
    };
  }

  #ensureTerrain(): GeneratedTerrain {
    if (!this.#terrain) {
      this.#terrain = generateTerrain(this.parameters);
    }
    return this.#terrain;
  }

  /** Minimum baked terrain elevation in world units. */
  get minY(): number {
    return this.#ensureTerrain().minY;
  }

  /** Maximum baked terrain elevation in world units. */
  get maxY(): number {
    return this.#ensureTerrain().maxY;
  }

  /** Flat grid height samples in row-major order. */
  get heights(): Float32Array {
    return this.#ensureTerrain().heights;
  }

  /** Number of vertices along each terrain grid edge (`segments + 1`). */
  get gridSize(): number {
    return this.#ensureTerrain().gridSize;
  }

  /** Builds or rebuilds the terrain mesh. */
  build(): Mesh<BufferGeometry, MeshStandardMaterial> {
    this.dispose();
    const terrain = generateTerrain(this.parameters);
    this.#terrain = terrain;
    const geometry = new BufferGeometry(terrain.geometry);
    const material = new MeshStandardMaterial({
      color: 0x6b775b,
      roughness: 0.92,
      metalness: 0.02,
      ...this.#options.material,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = "Terrain";
    this.#geometry = geometry;
    this.#material = material;
    return mesh;
  }

  /** Samples terrain elevation at world coordinates `(x, z)`. */
  sampleHeight(x: number, z: number): number {
    return this.#ensureTerrain().sampleHeight(x, z);
  }

  /** Samples upward normal Y component (`1` flat, `0` vertical cliff) at `(x, z)`. */
  sampleSlope(x: number, z: number): number {
    return this.#ensureTerrain().sampleSlope(x, z);
  }

  /** Releases generated terrain geometry and material resources. */
  dispose(): void {
    // A height query bakes a native geometry that no BufferGeometry owns yet.
    if (this.#geometry) this.#geometry.dispose();
    else this.#terrain?.geometry.dispose();
    this.#geometry = null;
    this.#material?.dispose();
    this.#material = null;
    this.#terrain = null;
  }
}
