import { streetlightGeometry } from "../../../../city-furniture.js";
import { BufferGeometry } from "../../../geometry.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { InstancedMeshGenerator } from "./InstancedMeshGenerator.js";

/** Options accepted by {@link StreetlightGenerator}. */
export interface StreetlightGeneratorOptions {
  height?: number;
  reach?: number;
  radius?: number;
}

/** Procedural cobra-head streetlight generator backed by native fourJS geometry. */
export class StreetlightGenerator extends InstancedMeshGenerator {
  constructor(options: StreetlightGeneratorOptions = {}) {
    super(
      () => new BufferGeometry(streetlightGeometry(options)),
      () =>
        new MeshStandardMaterial({
          color: 0x48524f,
          roughness: 0.4,
          metalness: 0.75,
        }),
      { ...options },
      "Streetlight",
    );
  }
}
