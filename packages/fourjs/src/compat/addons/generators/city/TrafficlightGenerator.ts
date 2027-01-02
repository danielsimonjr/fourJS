import { trafficlightGeometry } from "../../../../city-furniture.js";
import { BufferGeometry } from "../../../geometry.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { InstancedMeshGenerator } from "./InstancedMeshGenerator.js";

/** Options accepted by {@link TrafficlightGenerator}. */
export interface TrafficlightGeneratorOptions {
  height?: number;
  reach?: number;
  radius?: number;
}

/** Procedural mast-arm traffic signal generator backed by native fourJS geometry. */
export class TrafficlightGenerator extends InstancedMeshGenerator {
  constructor(options: TrafficlightGeneratorOptions = {}) {
    super(
      () => new BufferGeometry(trafficlightGeometry(options)),
      () =>
        new MeshStandardMaterial({
          color: 0xd1a24c,
          roughness: 0.45,
          metalness: 0.6,
        }),
      { ...options },
      "Trafficlight",
    );
  }
}
