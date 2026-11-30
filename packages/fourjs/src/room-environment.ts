/* Room layout from Three.js r187 RoomEnvironment.
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
import { boxGeometry } from "@fourjs/geometry";
import {
  StandardMaterial,
  UnlitMaterial,
  type Material,
} from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { PointLight, Scene } from "@fourjs/scene";

// Position, scale and yaw of each prop in room-local coordinates.
const props = [
  [-10.906, 2.009, 1.846, 2.328, 7.905, 4.651, -0.195],
  [-5.607, -0.754, -0.758, 1.97, 1.534, 3.955, 0.994],
  [6.167, 0.857, 7.803, 3.927, 6.285, 3.687, 0.561],
  [-2.017, 0.018, 6.124, 2.002, 4.566, 2.064, 0.333],
  [2.291, -0.756, -2.621, 1.546, 1.552, 1.496, -0.286],
  [-2.193, -0.369, -5.547, 3.875, 3.487, 2.986, 0.516],
] as const;
// Position, scale and linear radiance of each rectangular emitter.
const panels = [
  [-16.116, 14.37, 8.208, 0.1, 2.428, 2.739, 50],
  [-16.109, 18.021, -8.207, 0.1, 2.425, 2.751, 50],
  [14.904, 12.198, -1.832, 0.15, 4.265, 6.331, 17],
  [-0.462, 8.89, 14.52, 4.38, 5.441, 0.088, 43],
  [3.235, 11.486, -12.541, 2.5, 2, 0.1, 20],
  [0, 20, 0, 1, 0.1, 1, 100],
] as const;

/** Indoor studio scene for image-based lighting. Capture from the world origin with an HDR CubeCamera. */
export class RoomEnvironment extends Scene {
  readonly #box = boxGeometry();
  readonly #materials = new Set<Material>();

  constructor() {
    super();
    this.transform.position.y = -3.5;
    const light = new PointLight({ intensity: 900, range: 28 });
    light.transform.position.set(0.418, 16.199, 0.3);
    this.add(light);
    const wall = this.#mesh(
      new StandardMaterial({ side: "back", roughness: 1 }),
    );
    wall.transform.position.set(-0.757, 13.219, 0.717);
    wall.transform.scale.set(31.713, 28.305, 28.591);
    const matte = new StandardMaterial({ roughness: 1 });
    for (const [x, y, z, sx, sy, sz, yaw] of props) {
      const prop = this.#mesh(matte);
      prop.transform.position.set(x, y, z);
      prop.transform.scale.set(sx, sy, sz);
      prop.transform.rotation.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    }
    for (const [x, y, z, sx, sy, sz, radiance] of panels) {
      const panel = this.#mesh(
        new UnlitMaterial({ color: [radiance, radiance, radiance, 1] }),
      );
      panel.transform.position.set(x, y, z);
      panel.transform.scale.set(sx, sy, sz);
    }
  }

  #mesh(material: Material): Mesh<Material> {
    const mesh = new Mesh(this.#box, material);
    this.#materials.add(material);
    this.add(mesh);
    return mesh;
  }

  /** Releases the shared box geometry and all materials created by this environment. */
  dispose(): void {
    this.#box.dispose();
    for (const material of this.#materials) material.dispose();
  }
}
