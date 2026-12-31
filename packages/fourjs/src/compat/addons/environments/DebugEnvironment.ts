import { BackSide } from "../../basic.js";
import { BoxGeometry } from "../../geometry.js";
import { PointLight } from "../../lights.js";
import { Mesh } from "../../mesh.js";
import { Scene } from "../../object3d.js";
import { MeshStandardMaterial } from "../../standard.js";

const PANELS = [
  [0xff0000, -5, 2, 0, 0.1, 1, 1],
  [0x00ff00, 0, 5, 0, 1, 0.1, 1],
  [0x0000ff, 2, 1, 5, 1.5, 2, 0.1],
] as const;

/** Calibration room with three colored emissive panels for HDR environment capture. */
export class DebugEnvironment extends Scene {
  readonly #geometry = new BoxGeometry();
  readonly #materials: MeshStandardMaterial[] = [];

  constructor() {
    super();

    const wall = new MeshStandardMaterial({
      side: BackSide,
      metalness: 0,
      roughness: 1,
    });
    this.#materials.push(wall);
    const room = new Mesh(this.#geometry, wall);
    room.scale.setScalar(10);
    this.add(room);

    const light = new PointLight(0xffffff, 50, 0, 2);
    this.add(light);

    for (const [color, x, y, z, sx, sy, sz] of PANELS) {
      const material = new MeshStandardMaterial({
        color,
        emissive: 0xffffff,
        emissiveIntensity: 10,
        roughness: 1,
        metalness: 0,
      });
      this.#materials.push(material);
      const panel = new Mesh(this.#geometry, material);
      panel.position.set(x, y, z);
      panel.scale.set(sx, sy, sz);
      this.add(panel);
    }
  }

  /** Releases the shared box geometry and all four materials owned by this scene. */
  override dispose(): void {
    this.#geometry.dispose();
    for (const material of this.#materials) material.dispose();
    super.dispose();
  }
}
