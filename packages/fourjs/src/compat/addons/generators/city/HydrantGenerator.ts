import { hydrantGeometry } from "../../../../city-furniture.js";
import { BufferGeometry } from "../../../geometry.js";
import { MeshStandardMaterial } from "../../../standard.js";
import { InstancedMeshGenerator } from "./InstancedMeshGenerator.js";

/** Options accepted by {@link HydrantGenerator}. */
export interface HydrantGeneratorOptions {
  height?: number;
  radius?: number;
}

/** Procedural fire hydrant generator backed by native fourJS street furniture geometry. */
export class HydrantGenerator extends InstancedMeshGenerator {
  constructor(options: HydrantGeneratorOptions = {}) {
    super(
      () => new BufferGeometry(hydrantGeometry(options)),
      () =>
        new MeshStandardMaterial({
          color: 0xb44539,
          roughness: 0.45,
          metalness: 0.35,
        }),
      { ...options },
      "Hydrant",
    );
  }
}
