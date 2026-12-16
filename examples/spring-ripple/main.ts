import { EASINGS } from "fourJS/animation";
import { boxGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { DampedSpringTrajectory } from "fourJS/motion";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { show } from "../study.js";

show(
  "Spring ripple",
  "Release concentric rows of columns from rest. Increase damping to suppress the rebound.",
  "Damping",
  (scene) => {
    const grid = new Group();
    grid.rotation.setFromEuler({ x: 0.48, y: 0.62, z: 0, order: "XYZ" });
    scene.add(grid);
    const tile = boxGeometry({ width: 0.225, height: 1, depth: 0.225 });
    const columns: { column: Renderable; delay: number }[] = [];
    for (let x = -6; x <= 6; x++) {
      for (let z = -6; z <= 6; z++) {
        const radius = Math.hypot(x, z);
        if (radius > 6.4) continue;
        const column = new Renderable(
          tile,
          new LitMaterial({
            color: [0.15 + radius * 0.08, 1 - radius * 0.12, 0.95, 1],
          }),
        );
        column.position.set(x * 0.27, 0, z * 0.27);
        grid.add(column);
        columns.push({ column, delay: radius * 0.17 });
      }
    }
    const point = new Vector3();
    let spring: DampedSpringTrajectory;
    let previous = -1;
    return (seconds, value) => {
      if (previous !== value) {
        spring = new DampedSpringTrajectory({
          from: new Vector3(0, 0.95, 0),
          to: new Vector3(),
          frequencyHz: 1.35,
          dampingRatio: 0.05 + value * 0.95,
        });
        previous = value;
      }
      for (const { column, delay } of columns) {
        const phase = (seconds + 3.6 - delay) % 3;
        // Raise each column before release and fade the residual motion before the next cycle.
        const height =
          phase < 0.4
            ? 0.95 * EASINGS["sine-in-out"](phase / 0.4)
            : spring.samplePosition(phase - 0.4, point).y *
              Math.min(1, (3 - phase) / 0.4);
        column.scale.set(1, 1 + height, 1);
        column.position.y = height / 2;
      }
    };
  },
);
