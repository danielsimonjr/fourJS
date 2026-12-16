import { EASINGS } from "fourJS/animation";
import { boxGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { show } from "../study.js";

show(
  "Elastic tower",
  "Stagger a quarter turn across stacked plates. Blend smooth easing with elastic overshoot.",
  "Elasticity",
  (scene) => {
    const tower = new Group();
    tower.rotation.setFromEuler({ x: 0.26, y: 0.5, z: -0.2, order: "XYZ" });
    scene.add(tower);
    const axis = new Vector3(0, 1, 0);
    const plate = boxGeometry({ width: 1.95, height: 0.105, depth: 1.95 });
    const layers = Array.from({ length: 21 }, (_, i) => {
      const layer = new Renderable(
        plate,
        new LitMaterial({ color: [1, 0.15 + i * 0.03, 0.65 - i * 0.028, 1] }),
      );
      layer.position.y = (i - 10) * 0.16;
      tower.add(layer);
      return layer;
    });
    return (seconds, value) => {
      layers.forEach((layer, i) => {
        const t = ((seconds + 2.4 - i * 0.07) % 2) / 2;
        const smooth = EASINGS["sine-in-out"](t);
        const elastic = EASINGS["elastic-out"](t);
        // Square plates look identical after each quarter turn.
        layer.rotation.setFromAxisAngle(
          axis,
          ((smooth + value * (elastic - smooth)) * Math.PI) / 2,
        );
      });
    };
  },
);
