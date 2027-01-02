import {
  pedestrianGeometry,
  pedestrianInstances,
  type PedestrianInstanceOptions,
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
  Matrix4 | ({ matrix: Matrix4 } & PedestrianInstanceOptions);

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

    const explicit: (PedestrianInstanceOptions & { matrix: Matrix4 })[] = [];
    const automatic: (PedestrianInstanceOptions & { matrix: Matrix4 })[] = [];

    for (const entry of placements) {
      const placement = entry instanceof Matrix4 ? { matrix: entry } : entry;
      (placement.pose ? explicit : automatic).push(placement);
    }
    const buildPlacements = (entries: typeof explicit) =>
      pedestrianInstances(
        entries.map(({ matrix }) => matrix),
        entries,
      );
    const authored = buildPlacements(explicit);
    const generated = buildPlacements(automatic);

    for (const [pose, color] of [
      ["walk", 0x53657c],
      ["stand", 0x65604c],
    ] as const) {
      const matrices = [
        ...authored[pose].matrices,
        ...generated[pose].matrices,
      ];
      if (matrices.length === 0) continue;
      const geometry = new BufferGeometry(pedestrianGeometry(pose));
      const material = new MeshStandardMaterial({
        color,
        roughness: 0.85,
        metalness: 0.02,
      });
      const batch = createInstances(geometry, material, matrices);
      const seeds = [...authored[pose].seeds, ...generated[pose].seeds];
      batch.children.forEach((instance, i) => {
        instance.userData.seed = seeds[i];
      });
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
