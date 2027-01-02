import { TubeBrush } from "@fourjs/geometry";
import { BufferAttribute } from "../../attributes.js";
import type { Color } from "../../basic.js";
import { BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import type { Vector3 } from "../../math.js";
import { MeshStandardMaterial } from "../../standard.js";

/** Interactive 3D ribbon/tube painter backed by native `@fourjs/geometry` {@link TubeBrush}. */
export class TubePainter {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  readonly #brush = new TubeBrush({ radialSegments: 10, capSegments: 2 });
  #dirty = false;

  constructor() {
    const geometry = new BufferGeometry();
    const material = new MeshStandardMaterial({ vertexColors: true });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  stroke(position1: Vector3, position2: Vector3): void {
    this.#brush.moveTo(position1);
    this.#brush.lineTo(position2);
    this.#dirty = true;
  }

  moveTo(position: Vector3): void {
    this.#brush.moveTo(position);
  }

  lineTo(position: Vector3): void {
    this.#brush.lineTo(position);
    this.#dirty = true;
  }

  setSize(value: number): void {
    if (!Number.isFinite(value) || value <= 0)
      throw new RangeError("TubePainter size must be finite and positive.");
    this.#brush.radius = value * 0.01;
  }

  /** Copies the linear RGB color for subsequent stroke samples. */
  setColor(color: Color): void {
    this.#brush.color = [color.r, color.g, color.b, 1];
  }

  update(): void {
    if (!this.#dirty) return;
    const built = this.#brush.buildGeometry();
    try {
      const target = this.mesh.geometry;
      target.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(built.positions), 3),
      );
      if (built.normals) {
        target.setAttribute(
          "normal",
          new BufferAttribute(new Float32Array(built.normals), 3),
        );
      }
      if (built.colors) {
        const count = built.colors.length / 4;
        const rgb = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          rgb[i * 3] = built.colors[i * 4];
          rgb[i * 3 + 1] = built.colors[i * 4 + 1];
          rgb[i * 3 + 2] = built.colors[i * 4 + 2];
        }
        target.setAttribute("color", new BufferAttribute(rgb, 3));
      }
      if (built.indices) {
        target.setIndex(
          new BufferAttribute(
            built.indices instanceof Uint32Array
              ? new Uint32Array(built.indices)
              : new Uint16Array(built.indices),
            1,
          ),
        );
      }
      this.#dirty = false;
    } finally {
      built.dispose();
    }
  }
}
