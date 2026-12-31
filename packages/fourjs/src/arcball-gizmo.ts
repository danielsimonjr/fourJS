import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import type { ArcballControls } from "./arcball-controls.js";

/** Three native line rings around an arcball pivot. Attach alongside the camera and update before rendering. */
export class ArcballGizmo extends Group {
  readonly #geometry: BufferGeometry;
  readonly #rings: Mesh<UnlitMaterial>[] = [];
  constructor(readonly controls: ArcballControls) {
    super();
    const segments = 128,
      positions = new Float32Array(segments * 3),
      indices = new Uint16Array(segments * 2);
    for (let i = 0; i < segments; i++) {
      const angle = (i * 2 * Math.PI) / segments;
      positions[i * 3] = Math.cos(angle);
      positions[i * 3 + 1] = Math.sin(angle);
      indices[i * 2] = i;
      indices[i * 2 + 1] = (i + 1) % segments;
    }
    this.#geometry = new BufferGeometry({ positions, indices, mode: "lines" });
    const pastel = 0.2158605;
    for (let axis = 0; axis < 3; axis++) {
      const color: [number, number, number, number] = [
        pastel,
        pastel,
        pastel,
        0.6,
      ];
      color[axis] = 1;
      const ring = new Mesh(
        this.#geometry,
        new UnlitMaterial({ color, transparent: true }),
      );
      this.#rings.push(ring);
      this.add(ring);
    }
    this.#rings[0].rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    this.#rings[1].rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    this.update();
  }
  /** Synchronizes placement, apparent radius and drag or inertia highlighting. */
  update(highlighted = this.controls.rotating): void {
    this.position.copy(this.controls.rig.target);
    this.scale.setScalar(this.controls.gizmoRadius);
    const opacity = highlighted ? 1 : 0.6;
    for (const ring of this.#rings) {
      const m = ring.material;
      if (m.color[3] !== opacity) {
        m.color[3] = opacity;
        m.markDirty();
      }
    }
  }
  /** Releases the shared line geometry and three ring materials. */
  dispose(): void {
    this.#geometry.dispose();
    for (const ring of this.#rings) ring.material.dispose();
    this.parent?.remove(this);
    this.visible = false;
  }
}
