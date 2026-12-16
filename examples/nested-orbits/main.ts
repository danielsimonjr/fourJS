import { torusGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Quaternion, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Nested orbits",
  "Tilt concentric tori in sequence to open a rotating shell.",
  "Tilt",
  (scene) => {
    const rings = Array.from({ length: 12 }, (_, i) => {
      const geometry = torusGeometry({
        radius: 0.28 + i * 0.16,
        tubeRadius: 0.055,
        tubularSegments: 96,
      });
      const material = new LitMaterial({ color: [1, 0.8 - 0.055 * i, 0.4, 1] });
      const ring = new Renderable(geometry, material);
      scene.add(ring);
      return ring;
    });
    const x = new Vector3(1, 0, 0);
    const y = new Vector3(0, 1, 0);
    const yaw = new Quaternion();
    return (seconds, value) => {
      for (let i = 0; i < rings.length; i++) {
        const phase = seconds + i * 0.32;
        yaw.setFromAxisAngle(y, value * 1.6 * Math.cos(phase));
        rings[i].rotation
          .setFromAxisAngle(x, 1.1 + value * 1.6 * Math.sin(phase))
          .multiply(yaw);
      }
    };
  },
);
