import {
  pedestrianGeometry,
  pedestrianInstances,
} from "../../../../city-pedestrian.js";
import { BufferGeometry } from "../../../geometry.js";
import { Matrix4 } from "../../../math.js";
import { Group } from "../../../object3d.js";
import { MeshStandardMaterial } from "../../../standard.js";
import {
  createInstances,
  type InstancedMeshBatch,
} from "./InstancedMeshGenerator.js";

/** Placement entry accepted by {@link PersonGenerator.build}. */
export type PersonPlacement =
  | Matrix4
  | {
      matrix: Matrix4;
      pose?: "walk" | "stand";
      seed?: number;
    };

/**
 * Procedural pedestrian generator backed by native fourJS
 * {@link pedestrianGeometry} and {@link pedestrianInstances}.
 */
export class PersonGenerator {
  readonly #geometries: BufferGeometry[] = [];
  readonly #materials: MeshStandardMaterial[] = [];
  readonly #batches: InstancedMeshBatch[] = [];

  /** Builds standing and walking pedestrian instance groups. */
  build(placements: readonly PersonPlacement[] = [new Matrix4()]): Group {
    this.dispose();
    const group = new Group();
    group.name = "People";

    const walkMatrices: Matrix4[] = [];
    const standMatrices: Matrix4[] = [];
    const rawMatrices: Matrix4[] = [];

    for (const entry of placements) {
      if (entry instanceof Matrix4) {
        rawMatrices.push(entry);
      } else if (entry.pose === "stand") {
        standMatrices.push(entry.matrix);
      } else if (entry.pose === "walk") {
        walkMatrices.push(entry.matrix);
      } else {
        rawMatrices.push(entry.matrix);
      }
    }

    if (rawMatrices.length > 0) {
      const split = pedestrianInstances(rawMatrices);
      for (const m of split.walk.matrices)
        walkMatrices.push(new Matrix4().copy(m));
      for (const m of split.stand.matrices)
        standMatrices.push(new Matrix4().copy(m));
    }

    for (const [pose, matrices, color] of [
      ["walk", walkMatrices, 0x53657c],
      ["stand", standMatrices, 0x65604c],
    ] as const) {
      if (matrices.length === 0) continue;
      const geometry = new BufferGeometry(pedestrianGeometry(pose));
      const material = new MeshStandardMaterial({
        color,
        roughness: 0.85,
        metalness: 0.02,
      });
      const batch = createInstances(geometry, material, matrices);
      batch.name = pose;
      this.#geometries.push(geometry);
      this.#materials.push(material);
      this.#batches.push(batch);
      group.add(batch);
    }

    return group;
  }

  /** Releases generated pedestrian geometries, materials, and batches. */
  dispose(): void {
    for (const batch of this.#batches) batch.dispose();
    for (const geometry of this.#geometries) geometry.dispose();
    for (const material of this.#materials) material.dispose();
    this.#batches.length = 0;
    this.#geometries.length = 0;
    this.#materials.length = 0;
  }
}
