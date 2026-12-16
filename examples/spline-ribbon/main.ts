import { extrudeGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { catmullRom, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Spline ribbon",
  "Sweep a rectangular strip along a Catmull–Rom spline. Roll the ribbon to reveal its cross section.",
  "Roll",
  (scene) => {
    const heights = [0, -0.9, 1.1, -1, 1, -0.85, 0];
    function getPointAt(t: number) {
      const u = t * 4,
        i = Math.min(3, Math.floor(u));
      return new Vector3(
        4 * t - 2,
        catmullRom(
          u - i,
          heights[i],
          heights[i + 1],
          heights[i + 2],
          heights[i + 3],
        ),
        0.48 * Math.sin(2 * Math.PI * t),
      );
    }
    const extrudePath = {
      getPointAt,
      getTangentAt(t: number) {
        return getPointAt(Math.min(1, t + 0.001))
          .sub(getPointAt(Math.max(0, t - 0.001)))
          .normalize();
      },
    };
    const strip = extrudeGeometry({
      steps: 180,
      extrudePath,
      shape: [
        { x: -0.32, y: -0.055 },
        { x: 0.32, y: -0.055 },
        { x: 0.32, y: 0.055 },
        { x: -0.32, y: 0.055 },
      ],
    });
    const ribbon = new Renderable(
      strip,
      new LitMaterial({ color: [0.96, 0.43, 0.8, 1] }),
    );
    scene.add(ribbon);
    const axis = new Vector3(1, 0, 0);
    return (seconds, value) => {
      ribbon.rotation.setFromAxisAngle(
        axis,
        (value - 0.5) * Math.PI + 0.4 * Math.sin(seconds),
      );
    };
  },
);
