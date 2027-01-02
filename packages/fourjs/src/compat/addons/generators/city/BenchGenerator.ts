import { benchGeometry } from "../../../../city-furniture.js";
import { BufferGeometry } from "../../../geometry.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { InstancedMeshGenerator } from "./InstancedMeshGenerator.js";

/** Options accepted by {@link BenchGenerator}. */
export interface BenchGeneratorOptions {
  length?: number;
  seatHeight?: number;
  seatDepth?: number;
}

/** Procedural city bench generator backed by native fourJS street furniture geometry. */
export class BenchGenerator extends InstancedMeshGenerator {
  constructor(options: BenchGeneratorOptions = {}) {
    super(
      () => new BufferGeometry(benchGeometry(options)),
      () =>
        new MeshStandardMaterial({
          color: 0x856141,
          roughness: 0.8,
          metalness: 0.1,
        }),
      { ...options },
      "Bench",
    );
  }
}
