import { boxGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { show } from "../study.js";

show(
  "Ripple grid",
  "Each column samples a traveling wave. Distance from the center sets its phase and color.",
  "Frequency",
  (scene) => {
    const grid = new Group();
    scene.add(grid);
    const shape = boxGeometry({ width: 0.103, depth: 0.103 });
    const palette = Array.from(
      { length: 8 },
      (_, i) =>
        new LitMaterial({
          color: [0.04 + i * 0.024, 0.96 - 0.11 * i, 0.58 + 0.06 * i, 1],
        }),
    );
    const cells = Array.from({ length: 625 }, (_, i) => {
      const x = ((i % 25) - 12) * 0.12;
      const z = (Math.floor(i / 25) - 12) * 0.12;
      const radius = Math.hypot(x, z);
      const cell = new Renderable(shape, palette[Math.floor(radius * 3.8)]);
      grid.add(cell);
      cell.position.set(x, 0, z);
      return { cell, radius };
    });
    return (seconds, value) => {
      grid.rotation.setFromEuler({
        x: 0.47,
        y: seconds * 0.16 + 0.65,
        z: 0,
        order: "XYZ",
      });
      for (const { cell, radius } of cells) {
        const height =
          0.57 + 0.48 * Math.cos(radius * (3 + 10 * value) - seconds * 3);
        cell.scale.set(1, height, 1);
        cell.position.y = height / 2 - 0.5;
      }
    };
  },
);
