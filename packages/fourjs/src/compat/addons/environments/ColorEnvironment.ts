import {
  BackSide,
  MeshBasicMaterial,
  type ColorRepresentation,
} from "../../basic.js";
import { SphereGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { Scene } from "../../object3d.js";

/** Uniform colored sphere environment for PMREMGenerator.fromScene. */
export class ColorEnvironment extends Scene {
  readonly #geometry = new SphereGeometry(1, 16, 8);
  readonly #material: MeshBasicMaterial;

  constructor(color: ColorRepresentation = 0xffffff) {
    super();
    this.#material = new MeshBasicMaterial({ color, side: BackSide });
    this.add(new Mesh(this.#geometry, this.#material));
  }

  /** Releases the sphere geometry and material owned by this scene. */
  override dispose(): void {
    this.#geometry.dispose();
    this.#material.dispose();
    super.dispose();
  }
}
