import { sphereGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Golden spiral",
  "Arrange petals at the golden angle. Adjust the angle by a fraction of a degree to reveal different spirals.",
  "Divergence",
  (scene) => {
    const count = 377;
    const z = new Vector3(0, 0, 1);
    // Shared geometry and materials let the renderer batch matching petals.
    const seed = sphereGeometry({
      radius: 1,
      widthSegments: 12,
      heightSegments: 8,
    });
    const colors = [
      [1, 0.42, 0.11, 1],
      [1, 0.64, 0.12, 1],
      [1, 0.82, 0.22, 1],
      [1, 0.95, 0.54, 1],
    ] as const;
    const petals = colors.map((color) => new LitMaterial({ color }));
    const spiral = Array.from({ length: count }, (_, i) => {
      const t = Math.sqrt((i + 1) / count);
      const node = new Renderable(seed, petals[Math.floor((i * 4) / count)]);
      node.scale.set(0.068 + 0.083 * t, 0.049 + 0.027 * t, 0.055);
      scene.add(node);
      return { node, t };
    });
    return (seconds, value) => {
      const step = Math.PI * (3 - Math.sqrt(5)) + (value - 0.5) * 0.025;
      for (let i = 0; i < count; i++) {
        const { node, t } = spiral[i];
        const a = step * i + 0.17 * seconds;
        const r = 2.03 * t;
        node.position.set(
          r * Math.cos(a),
          r * Math.sin(a),
          0.72 * (1 - t * t) + 0.15 * Math.sin(14 * t - 2 * seconds),
        );
        node.rotation.setFromAxisAngle(z, a + 0.32);
      }
    };
  },
);
