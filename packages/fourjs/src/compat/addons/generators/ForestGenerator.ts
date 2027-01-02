import {
  forestCanopyGeometry,
  placeForest,
  type ForestPlacement,
  type ForestPlacementOptions,
  type ForestTerrain,
} from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import { Matrix4, Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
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
  /**
   * Number of trees to place. The default is 5,000, not the
   * 500,000 of r187, because each tree is a separate scene node here.
   */
  count?: number;
  /** Distance from the camera within which every tree is visible. Default 300. */
  from?: number;
  /** Distance from the camera past which no tree is visible. Default 620. */
  to?: number;
  canopyRadius?: number;
  canopyHeight?: number;
  canopyDetail?: number;
  canopyDistortion?: number;
};

/** Number of trees to place when `count` is not set. */
const DEFAULT_COUNT = 5000;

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
  #trees: readonly Object3D[] = [];

  constructor(
    terrain: ForestTerrain | null = null,
    options: ForestGeneratorOptions = {},
  ) {
    this.#terrain = terrain;
    this.parameters = { ...options };
  }

  /**
   * Sets the camera position and updates which trees are visible. Every tree
   * nearer than `from` is visible, no tree past `to` is, and the trees between
   * them thin out with distance. Call this method when the camera moves.
   */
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
    this.#cull();
    return this;
  }

  /** Applies the r187 distance rule to the visibility of each tree. */
  #cull(): void {
    if (!this.placement) return;
    const { cull } = this.placement;
    const { from = 300, to = 620 } = this.parameters;
    const group = this.#mesh;
    group?.updateWorldMatrix(true, false);
    const position = new Vector3();
    this.#trees.forEach((tree, i) => {
      // The camera position is in world space, so move the placement there too.
      position.set(cull[i * 4], cull[i * 4 + 1], cull[i * 4 + 2]);
      if (group) position.applyMatrix4(group.matrixWorld);
      const distance = position.distanceTo(this.cameraPosition);
      tree.visible = cull[i * 4 + 3] >= (distance - from) / (to - from);
    });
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
    const placement = placeForest(terrain, {
      ...this.parameters,
      count: this.parameters.count ?? DEFAULT_COUNT,
    });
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
    this.#trees = batch.children;
    this.#cull();
    return batch;
  }

  /** Releases generated forest canopy geometry, material, and placed meshes. */
  dispose(): void {
    this.#mesh?.dispose();
    this.#mesh = null;
    this.#trees = [];
    this.#geometry?.dispose();
    this.#geometry = null;
    this.#material?.dispose();
    this.#material = null;
    this.placement = null;
  }
}
