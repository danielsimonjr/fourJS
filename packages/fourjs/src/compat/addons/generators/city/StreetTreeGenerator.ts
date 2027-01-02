import { streetTreeGeometry } from "../../../../city-street-tree.js";
import { BufferGeometry } from "../../../geometry.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { InstancedMeshGenerator } from "./InstancedMeshGenerator.js";

/** Options accepted by {@link StreetTreeGenerator}. */
export interface StreetTreeGeneratorOptions {
  trunkHeight?: number;
  trunkRadius?: number;
}

/** Procedural city street-tree generator backed by native fourJS geometry. */
export class StreetTreeGenerator extends InstancedMeshGenerator {
  constructor(options: StreetTreeGeneratorOptions = {}) {
    super(
      () => new BufferGeometry(streetTreeGeometry(options)),
      () =>
        new MeshStandardMaterial({
          color: 0x417542,
          roughness: 0.85,
          metalness: 0.05,
        }),
      { ...options },
      "StreetTree",
    );
  }
}
