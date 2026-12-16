import { tubeGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Trefoil knot",
  "Sweep a tube around a trefoil path. Stretch its depth to separate the crossings.",
  "Depth",
  (scene) => {
    // Two turns around the centre and three turns around the tube axis close the knot.
    const path = Array.from({ length: 361 }, (_, i) => {
      const angle = (2 * Math.PI * i) / 360;
      const radius = 1.38 + 0.55 * Math.cos(3 * angle);
      return {
        x: radius * Math.cos(2 * angle),
        y: radius * Math.sin(2 * angle),
        z: 0.55 * Math.sin(3 * angle),
      };
    });
    const knot = new Renderable(
      tubeGeometry({ path, radius: 0.23, radialSegments: 32 }),
      new LitMaterial({ color: [0.26, 0.93, 0.84, 1] }),
    );
    scene.add(knot);
    const axis = new Vector3(0.3, 1, 0.5).normalize();
    return (seconds, value) => {
      knot.scale.z = 0.2 + value * 1.5;
      knot.rotation.setFromAxisAngle(axis, seconds * 0.5);
    };
  },
);
