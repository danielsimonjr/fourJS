import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { PointLight, Scene } from "@fourjs/scene";

/** Small r187 calibration room with three colored, white-emitting panels for HDR cube capture. */
export class DebugEnvironment extends Scene {
  readonly #box = boxGeometry();
  readonly #materials: StandardMaterial[] = [];
  constructor() {
    super();
    const wall = new StandardMaterial({
      side: "back",
      metalness: 0,
      roughness: 1,
    });
    this.#materials.push(wall);
    const room = new Mesh(this.#box, wall);
    room.scale.setScalar(10);
    // Convert the reference 50-candela light to the native diffuse-light scale (Lambertian 1/pi).
    this.add(room, new PointLight({ intensity: 50 / Math.PI }));
    // Position and dimensions of the red, green and blue panels in the reference room.
    for (const [axis, layout] of [
      [-5, 2, 0, 0.1, 1, 1],
      [0, 5, 0, 1, 0.1, 1],
      [2, 1, 5, 1.5, 2, 0.1],
    ].entries()) {
      const color: [number, number, number, number] = [0, 0, 0, 1];
      color[axis] = 1;
      const mat = new StandardMaterial({
        baseColor: color,
        emissive: [10, 10, 10],
        roughness: 1,
        metalness: 0,
        specularIntensity: 0,
      });
      this.#materials.push(mat);
      const panel = new Mesh(this.#box, mat);
      const [x, y, z, sx, sy, sz] = layout;
      panel.position.set(x, y, z);
      panel.scale.set(sx, sy, sz);
      this.add(panel);
    }
  }
  /** Releases the shared box geometry and all four materials owned by the room. */
  dispose(): void {
    this.#box.dispose();
    for (const material of this.#materials) material.dispose();
  }
}
