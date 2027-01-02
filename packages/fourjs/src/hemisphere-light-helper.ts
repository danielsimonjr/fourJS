import { BufferGeometry, octahedronGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type ColorRGB } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import {
  resolveWorldTransform,
  setNodeWorldMatrix,
  type HemisphereLight,
} from "@fourjs/scene";

/** Native indexed marker also used for the compatibility helper. */
export function hemisphereLines(radius: number): BufferGeometry {
  const solid = octahedronGeometry({ radius });
  const positions = solid.positions.slice();
  solid.dispose();
  const indices: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    positions[i] = positions[i + 2];
    positions[i + 2] = -x;
  }
  for (let i = 0; i < positions.length / 3; i += 3)
    indices.push(i, i + 1, i + 1, i + 2, i + 2, i);
  return new BufferGeometry({
    mode: "lines",
    positions,
    indices: new Uint16Array(indices),
    colors: new Float32Array((positions.length / 3) * 4),
  });
}

/** A two-color hemisphere light marker that faces the world origin and follows the emitter. */
export class HemisphereLightHelper extends Mesh<UnlitMaterial> {
  readonly #matrix = new Matrix4();
  readonly #origin = new Vector3();
  readonly #center = new Vector3();
  readonly #up = new Vector3(0, 1, 0);
  constructor(
    readonly light: HemisphereLight,
    radius = 1,
    public color?: ColorRGB,
  ) {
    super(hemisphereLines(radius), new UnlitMaterial({ vertexColors: true }));
    this.castShadow = this.receiveShadow = false;
    this.update();
  }
  /** Refreshes the sky and ground hemispheres, optional fixed color, and world pose. */
  update(): this {
    this.#center.setFromMatrixPosition(resolveWorldTransform(this.light));
    this.#matrix
      .lookAt(this.#origin, this.#center, this.#up)
      .setPosition(this.#center);
    setNodeWorldMatrix(this, this.#matrix);
    const colors = this.geometry.colors!;
    for (let i = 0; i < colors.length; i += 4) {
      colors.set(
        this.color ??
          (i < colors.length / 2 ? this.light.color : this.light.groundColor),
        i,
      );
      colors[i + 3] = 1;
    }
    this.geometry.markDirty();
    return this;
  }
  /** Releases the marker geometry and material. */
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
