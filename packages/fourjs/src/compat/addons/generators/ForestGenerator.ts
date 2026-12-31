import {
  forestCanopyGeometry,
  placeForest,
  type ForestPlacement,
  type ForestPlacementOptions,
  type ForestTerrain,
} from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import { Matrix4, Vector3 } from "../../math.js";
import {
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
} from "../../standard.js";
import {
  createInstances,
  type InstancedMeshBatch,
} from "./city/InstancedMeshGenerator.js";

/** Options accepted by {@link ForestGenerator}. */
export type ForestGeneratorOptions = ForestPlacementOptions & {
  canopyRadius?: number;
  canopyHeight?: number;
  canopyDetail?: number;
  canopyDistortion?: number;
};

/** Creates a foliage surface material for {@link ForestGenerator}. */
export function createForestMaterial(
  options: MeshStandardMaterialParameters = {},
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: 0x355e36,
    roughness: 0.88,
    metalness: 0.02,
    ...options,
  });
}

/**
 * Procedural terrain-scattered forest generator backed by native
 * `@fourjs/geometry` {@link forestCanopyGeometry} and {@link placeForest}.
 */
export class ForestGenerator {
  readonly parameters: ForestGeneratorOptions;
  readonly cameraPosition = new Vector3();
  placement: ForestPlacement | null = null;
  #terrain: ForestTerrain | null;
  #geometry: BufferGeometry | null = null;
  #material: MeshStandardMaterial | null = null;
  #mesh: InstancedMeshBatch | null = null;

  constructor(
    terrain: ForestTerrain | null = null,
    options: ForestGeneratorOptions = {},
  ) {
    this.#terrain = terrain;
    this.parameters = { ...options };
  }

  /** Updates the camera focus position used for distance-aware forest culling. */
  setCameraPosition(
    xOrPosition: number | { x: number; y: number; z: number },
    y = 0,
    z = 0,
  ): this {
    if (typeof xOrPosition === "number") {
      this.cameraPosition.set(xOrPosition, y, z);
    } else {
      this.cameraPosition.set(xOrPosition.x, xOrPosition.y, xOrPosition.z);
    }
    return this;
  }

  /** Places and builds canopy instances across the terrain surface. */
  build(
    terrain: ForestTerrain | null = this.#terrain,
    material?: MeshStandardMaterial,
  ): InstancedMeshBatch {
    if (!terrain) {
      throw new TypeError("ForestGenerator.build requires a terrain source.");
    }
    this.dispose();
    this.#terrain = terrain;
    const placement = placeForest(terrain, this.parameters);
    this.placement = placement;
    const geometry = new BufferGeometry(
      forestCanopyGeometry({
        radius: this.parameters.canopyRadius,
        height: this.parameters.canopyHeight,
        detail: this.parameters.canopyDetail,
        distortion: this.parameters.canopyDistortion,
      }),
    );
    const resolvedMaterial = material ?? createForestMaterial();
    if (!material) this.#material = resolvedMaterial;
    this.#geometry = geometry;

    const matrices: Matrix4[] = [];
    for (let i = 0; i < placement.count; i++) {
      const m = new Matrix4();
      m.fromArray(placement.matrices, i * 16);
      matrices.push(m);
    }
    const batch = createInstances(geometry, resolvedMaterial, matrices);
    batch.name = "Forest";
    this.#mesh = batch;
    return batch;
  }

  /** Releases generated forest canopy geometry, material, and placed meshes. */
  dispose(): void {
    this.#mesh?.dispose();
    this.#mesh = null;
    this.#geometry?.dispose();
    this.#geometry = null;
    this.#material?.dispose();
    this.#material = null;
    this.placement = null;
  }
}
