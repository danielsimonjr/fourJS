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
import { BackSide, MeshBasicMaterial } from "../../basic.js";
import { BoxGeometry } from "../../geometry.js";
import { PointLight } from "../../lights.js";
import { Mesh } from "../../mesh.js";
import { Scene } from "../../object3d.js";
import { MeshStandardMaterial } from "../../standard.js";

type RoomSurface = MeshBasicMaterial | MeshStandardMaterial;

// Position, scale and yaw of each prop in room-local coordinates.
const PROPS = [
  [-10.906, 2.009, 1.846, 2.328, 7.905, 4.651, -0.195],
  [-5.607, -0.754, -0.758, 1.97, 1.534, 3.955, 0.994],
  [6.167, 0.857, 7.803, 3.927, 6.285, 3.687, 0.561],
  [-2.017, 0.018, 6.124, 2.002, 4.566, 2.064, 0.333],
  [2.291, -0.756, -2.621, 1.546, 1.552, 1.496, -0.286],
  [-2.193, -0.369, -5.547, 3.875, 3.487, 2.986, 0.516],
] as const;

// Position, scale and linear radiance of each rectangular emitter.
const PANELS = [
  [-16.116, 14.37, 8.208, 0.1, 2.428, 2.739, 50],
  [-16.109, 18.021, -8.207, 0.1, 2.425, 2.751, 50],
  [14.904, 12.198, -1.832, 0.15, 4.265, 6.331, 17],
  [-0.462, 8.89, 14.52, 4.38, 5.441, 0.088, 43],
  [3.235, 11.486, -12.541, 2.5, 2, 0.1, 20],
  [0, 20, 0, 1, 0.1, 1, 100],
] as const;

/** Indoor studio scene for image-based lighting through PMREMGenerator.fromScene. */
export class RoomEnvironment extends Scene {
  readonly #geometry = new BoxGeometry();
  readonly #materials = new Set<RoomSurface>();

  constructor() {
    super();
    this.position.y = -3.5;

    const mainLight = new PointLight(0xffffff, 900, 28, 2);
    mainLight.position.set(0.418, 16.199, 0.3);
    this.add(mainLight);

    const roomMaterial = new MeshStandardMaterial({
      side: BackSide,
      roughness: 1,
    });
    const room = this.#mesh(roomMaterial);
    room.position.set(-0.757, 13.219, 0.717);
    room.scale.set(31.713, 28.305, 28.591);

    const boxMaterial = new MeshStandardMaterial({ roughness: 1 });
    for (const [x, y, z, sx, sy, sz, yaw] of PROPS) {
      const prop = this.#mesh(boxMaterial);
      prop.position.set(x, y, z);
      prop.scale.set(sx, sy, sz);
      prop.rotation.set(0, yaw, 0);
    }

    for (const [x, y, z, sx, sy, sz, radiance] of PANELS) {
      const material = new MeshBasicMaterial();
      material.color.setScalar(radiance);
      const panel = this.#mesh(material);
      panel.position.set(x, y, z);
      panel.scale.set(sx, sy, sz);
    }
  }

  #mesh<M extends RoomSurface>(material: M): Mesh<BoxGeometry, M> {
    const mesh = new Mesh(this.#geometry, material);
    this.#materials.add(material);
    this.add(mesh);
    return mesh;
  }

  /** Releases the shared box geometry and all materials owned by this scene. */
  override dispose(): void {
    this.#geometry.dispose();
    for (const material of this.#materials) material.dispose();
    super.dispose();
  }
}
