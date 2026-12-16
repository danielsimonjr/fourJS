import {
  dashedLineGeometry,
  sphereGeometry,
  tubeGeometry,
} from "fourJS/geometry";
import { UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Phase tracer",
  "Trace a three-dimensional Lissajous curve. Compare each moving bead with its dashed reference orbit.",
  "Phase spread",
  (scene) => {
    function sample(t: number) {
      return {
        x: 1.86 * Math.sin(3 * t),
        y: 1.54 * Math.sin(4 * t + 0.7),
        z: 0.65 * Math.sin(5 * t),
      };
    }
    const points = Array.from({ length: 601 }, (_, i) =>
      sample((Math.PI * i) / 300),
    );
    const dashed = dashedLineGeometry(points, {
      dashSize: 0.083,
      gapSize: 0.046,
    });
    scene.add(
      new Renderable(dashed, new UnlitMaterial({ color: [0.9, 0.94, 1, 1] })),
    );
    const tube = tubeGeometry({
      path: points,
      radialSegments: 6,
      radius: 0.013,
    });
    const bead = sphereGeometry({ radius: 0.089 });
    const colors = [
      [1, 0.28, 0.44, 1],
      [0.21, 0.93, 0.95, 1],
      [1, 0.76, 0.23, 1],
    ] as const;
    const orbits = colors.map((color) => {
      const ink = new UnlitMaterial({ color });
      const line = new Renderable(tube, ink),
        marker = new Renderable(bead, ink);
      line.add(marker);
      scene.add(line);
      return { line, marker };
    });
    const axis = new Vector3(0.4, 0.9, 0.6).normalize();
    return (seconds, value) => {
      for (let i = 0; i < orbits.length; i++) {
        const { line, marker } = orbits[i];
        line.rotation.setFromAxisAngle(axis, (i - 1) * value * 1.3 + 0.18);
        const p = sample(0.55 * seconds + i * 1.9);
        marker.position.set(p.x, p.y, p.z);
      }
    };
  },
);
