import { carGeometry, carInstances } from "../../../../city-car.js";
import { BufferGeometry } from "../../../geometry.js";
import { Matrix4 } from "../../../math.js";
import { Group } from "../../../object3d.js";
import { MeshStandardMaterial } from "../../../standard.js";
import {
  createInstances,
  type InstancedMeshBatch,
} from "./InstancedMeshGenerator.js";

/** Placement entry accepted by {@link CarGenerator.build}. */
export interface CarPlacement {
  matrix: Matrix4;
  color: number;
  type?: "sedan" | "suv" | "taxi";
}

/**
 * Procedural city vehicle generator backed by native fourJS {@link carGeometry}
 * and {@link carInstances}.
 */
export class CarGenerator {
  readonly #geometries: BufferGeometry[] = [];
  readonly #materials: MeshStandardMaterial[] = [];
  readonly #batches: InstancedMeshBatch[] = [];

  /** Builds grouped vehicle instances for sedans, SUVs, and taxis. */
  build(
    cars: readonly CarPlacement[] = [
      { matrix: new Matrix4(), color: 0xcc3322, type: "sedan" },
    ],
  ): Group {
    this.dispose();
    const group = new Group();
    group.name = "Cars";

    const explicit = cars.some((car) => car.type !== undefined);
    if (explicit) {
      const byType = new Map<
        "sedan" | "suv" | "taxi",
        { matrices: Matrix4[]; colors: number[] }
      >();
      for (const car of cars) {
        const kind = car.type ?? (car.color === 0xf5c518 ? "taxi" : "sedan");
        let bucket = byType.get(kind);
        if (!bucket) {
          bucket = { matrices: [], colors: [] };
          byType.set(kind, bucket);
        }
        bucket.matrices.push(car.matrix);
        bucket.colors.push(car.color);
      }
      for (const [kind, bucket] of byType) {
        const geometry = new BufferGeometry(carGeometry(kind));
        const material = new MeshStandardMaterial({
          color: kind === "taxi" ? 0xf5c518 : 0xffffff,
          roughness: 0.32,
          metalness: 0.55,
        });
        const batch = createInstances(
          geometry,
          material,
          bucket.matrices,
          bucket.colors,
        );
        batch.name = kind;
        this.#geometries.push(geometry);
        this.#materials.push(material);
        this.#batches.push(batch);
        group.add(batch);
      }
      return group;
    }

    // Copy each placement, so that placements that share one matrix keep their own color.
    const placed = cars.map((car) => ({
      ...car,
      matrix: new Matrix4().copy(car.matrix),
    }));
    const paint = new Map(
      placed.map((car) => [car.matrix, car.color] as const),
    );
    for (const [kind, bucket] of carInstances(placed)) {
      const geometry = new BufferGeometry(carGeometry(kind));
      const material = new MeshStandardMaterial({
        color: kind === "taxi" ? 0xf5c518 : 0xffffff,
        roughness: 0.32,
        metalness: 0.55,
      });
      const matrices = bucket.matrices.map((m) => new Matrix4().copy(m));
      // carInstances returns the matrices that it received.
      const colors = bucket.matrices.map((m) => paint.get(m) as number);
      const batch = createInstances(geometry, material, matrices, colors);
      batch.name = kind;
      this.#geometries.push(geometry);
      this.#materials.push(material);
      this.#batches.push(batch);
      group.add(batch);
    }
    return group;
  }

  /** Releases generated car geometries, materials, and batches. */
  dispose(): void {
    for (const batch of this.#batches) batch.dispose();
    for (const geometry of this.#geometries) geometry.dispose();
    for (const material of this.#materials) material.dispose();
    this.#batches.length = 0;
    this.#geometries.length = 0;
    this.#materials.length = 0;
  }
}
