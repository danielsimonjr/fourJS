import { tubeGeometry } from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Color loom",
  "Rotate copies of a sinusoidal thread around a common axis to weave a band of color.",
  "Twist",
  (scene) => {
    const path = Array.from({ length: 97 }, (_, i) => {
      const t = i / 96;
      return {
        x: 4.2 * t - 2.1,
        y: 0.82 * Math.sin(2 * Math.PI * t),
        z: 0.48 * Math.sin(4 * Math.PI * t),
      };
    });
    const thread = tubeGeometry({ path, radius: 0.013, radialSegments: 6 });
    const strands = Array.from({ length: 48 }, (_, i) => {
      const t = i / 47;
      const node = new Renderable(
        thread,
        new UnlitMaterial({
          color: [
            0.15 + 0.85 * t,
            0.9 - 0.7 * Math.sin(t * Math.PI),
            1 - 0.75 * t,
            1,
          ],
        }),
      );
      node.position.y = (t - 0.5) * 2.2;
      scene.add(node);
      return node;
    });
    const axis = new Vector3(1, 0, 0);
    return (seconds, value) => {
      for (let i = 0; i < strands.length; i++)
        strands[i].rotation.setFromAxisAngle(
          axis,
          seconds * 0.7 + i * value * 0.26,
        );
    };
  },
);
