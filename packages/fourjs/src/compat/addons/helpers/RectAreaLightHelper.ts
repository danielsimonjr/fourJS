import {
  BackSide,
  Color,
  MeshBasicMaterial,
  type ColorRepresentation,
} from "../../basic.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import type { RectAreaLight } from "../../lights.js";
import { Matrix4, Quaternion, Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { Line } from "../../primitives.js";

/** Visual rectangle outline and back-face plane tracking a {@link RectAreaLight}. */
export class RectAreaLightHelper extends Line<
  BufferGeometry,
  LineBasicMaterial
> {
  override type = "RectAreaLightHelper";
  light: RectAreaLight;
  color: ColorRepresentation | undefined;
  readonly #backFace: Mesh<BufferGeometry, MeshBasicMaterial>;
  readonly #pos = new Vector3();
  readonly #quat = new Quaternion();
  readonly #scale = new Vector3();
  readonly #invParent = new Matrix4();

  constructor(light: RectAreaLight, color?: ColorRepresentation) {
    const positions = new Float32Array([
      1, 1, 0, -1, 1, 0, -1, -1, 0, 1, -1, 0, 1, 1, 0,
    ]);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    const material = new LineBasicMaterial();

    super(geometry, material);
    this.light = light;
    this.color = color;

    const planePositions = new Float32Array([
      1, 1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, -1, -1, 0, 1, -1, 0,
    ]);
    const planeGeometry = new BufferGeometry();
    planeGeometry.setAttribute(
      "position",
      new BufferAttribute(planePositions, 3),
    );
    const planeMaterial = new MeshBasicMaterial({
      side: BackSide,
    });
    this.#backFace = new Mesh(planeGeometry, planeMaterial);
    this.add(this.#backFace);
  }

  override updateMatrixWorld(force?: boolean): void {
    if (this.color !== undefined) {
      this.material.color.set(this.color);
      this.#backFace.material.color.set(this.color);
    } else {
      const c = new Color()
        .copy(this.light.color)
        .multiplyScalar(this.light.intensity);
      const max = Math.max(c.r, c.g, c.b);
      if (max > 1) c.multiplyScalar(1 / max);
      this.material.color.copy(c);
      this.#backFace.material.color.copy(c);
    }

    this.light.matrixWorld.decompose(this.#pos, this.#quat, this.#scale);
    if (this.parent) {
      this.#invParent.copy(this.parent.matrixWorld).invert();
      this.#pos.applyMatrix4(this.#invParent);
    }
    this.position.copy(this.#pos);
    this.quaternion.copy(this.#quat);
    this.scale.set(0.5 * this.light.width, 0.5 * this.light.height, 1);
    super.updateMatrixWorld(force);
  }

  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.#backFace.geometry.dispose();
    this.#backFace.material.dispose();
    super.dispose();
  }
}
