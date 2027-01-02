import { trashcanGeometry } from "../../../../city-furniture.js";
import { BufferGeometry } from "../../../geometry.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { InstancedMeshGenerator } from "./InstancedMeshGenerator.js";

/** Options accepted by {@link TrashcanGenerator}. */
export interface TrashcanGeneratorOptions {
  height?: number;
  radius?: number;
}

/** Procedural street litter-bin generator backed by native fourJS geometry. */
export class TrashcanGenerator extends InstancedMeshGenerator {
  constructor(options: TrashcanGeneratorOptions = {}) {
    super(
      () => new BufferGeometry(trashcanGeometry(options)),
      () =>
        new MeshStandardMaterial({
          color: 0x384b40,
          roughness: 0.5,
          metalness: 0.55,
        }),
      { ...options },
      "Trashcan",
    );
  }
}
