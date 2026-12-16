import { parametricGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Tide surface",
  "Two circular waves meet on a square mesh. A color scale maps the troughs to indigo and the crests to gold.",
  "Wavelength",
  (scene) => {
    const mesh = parametricGeometry(
      (u, v, out) => out.set(3.6 * u - 1.8, 0, 1.8 - 3.6 * v),
      100,
      100,
    );
    const p = mesh.positions;
    const colors = new Float32Array(mesh.vertexCount * 4);
    mesh.colors = colors;
    const water = new Renderable(
      mesh,
      new UnlitMaterial({ vertexColors: true }),
    );
    water.rotation.setFromAxisAngle(new Vector3(1, 0, 0), 0.57);
    scene.add(water);
    const distances = Array.from({ length: mesh.vertexCount }, (_, i) => {
      const x = p[3 * i],
        z = p[3 * i + 2];
      return [Math.hypot(x - 0.85, z + 0.36), Math.hypot(x + 0.85, z - 0.36)];
    });
    const palette = [
      [0.09, 0.06, 0.32],
      [0.12, 0.27, 0.83],
      [0.02, 0.83, 0.81],
      [0.98, 0.97, 0.57],
      [1, 0.54, 0.1],
    ];
    return (seconds, value) => {
      const frequency = 16 - 11 * value;
      for (let i = 0; i < mesh.vertexCount; i++) {
        const d = distances[i];
        const h =
          Math.cos(d[0] * frequency - 2 * seconds) +
          Math.cos(d[1] * frequency - 2 * seconds);
        p[i * 3 + 1] = 0.25 * h;
        const index = Math.min(3, Math.floor(h + 2));
        const t = h + 2 - index;
        for (let j = 0; j < 3; j++)
          colors[i * 4 + j] =
            palette[index][j] * (1 - t) + palette[index + 1][j] * t;
        colors[i * 4 + 3] = 1;
      }
      mesh.markDirty();
    };
  },
);
