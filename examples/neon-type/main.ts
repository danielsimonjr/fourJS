import { extrudeGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

// Each glyph uses an eight by twelve design grid. Inner contours cut out the counters.
const letters = [
  { outline: [0, 0, 2, 0, 2, 5, 7, 5, 7, 7, 2, 7, 2, 10, 8, 10, 8, 12, 0, 12] },
  {
    outline: [0, 2, 2, 0, 6, 0, 8, 2, 8, 10, 6, 12, 2, 12, 0, 10],
    hole: [2, 3, 2, 9, 3, 10, 5, 10, 6, 9, 6, 3, 5, 2, 3, 2],
  },
  {
    outline: [
      0, 2, 2, 0, 6, 0, 8, 2, 8, 12, 6, 12, 6, 3, 5, 2, 3, 2, 2, 3, 2, 12, 0,
      12,
    ],
  },
  {
    outline: [
      0, 0, 2, 0, 2, 5, 3, 5, 6, 0, 8, 0, 5, 5, 6, 5, 8, 7, 8, 10, 6, 12, 0, 12,
    ],
    hole: [2, 7, 2, 10, 5, 10, 6, 9, 6, 8, 5, 7],
  },
];
function contour(coords: number[]) {
  return Array.from({ length: coords.length / 2 }, (_, i) => ({
    x: (coords[i * 2] - 4) * 0.116,
    y: (coords[i * 2 + 1] - 6) * 0.116,
  }));
}
show(
  "Neon type",
  "Extrude four hand-drawn glyphs. Push the faces forward to see the letter walls and interior cutouts.",
  "Extrusion",
  (scene) => {
    const colors = [
      [1, 0.22, 0.45, 1],
      [1, 0.73, 0.15, 1],
      [0.21, 0.95, 0.8, 1],
      [0.49, 0.49, 1, 1],
    ] as const;
    const nodes = letters.map(({ outline, hole }, i) => {
      const shape = extrudeGeometry({
        shape: contour(outline),
        holes: hole ? [contour(hole)] : [],
        depth: 1,
      });
      const letter = new Renderable(
        shape,
        new LitMaterial({ color: colors[i] }),
      );
      letter.position.x = (i - 1.5) * 1.14;
      scene.add(letter);
      return letter;
    });
    const axis = new Vector3(1, 0.33, 0).normalize();
    return (seconds, value) => {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        node.scale.z = 0.08 + 0.92 * value;
        node.position.y = 0.23 * Math.sin(seconds * 1.4 + i * 1.2);
        node.rotation.setFromAxisAngle(
          axis,
          0.47 + 0.29 * Math.cos(seconds * 1.4 + i),
        );
      }
    };
  },
);
