import { heightFieldGeometry, boxGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Quaternion, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Terrain atlas",
  "Raise a volcanic island above the sea. Interference between waves carves ridges into the slopes.",
  "Elevation",
  (scene) => {
    const columns = 97;
    const heights = Array.from({ length: columns ** 2 }, (_, i) => {
      const x = ((i % columns) - 48) / 48,
        z = (Math.floor(i / columns) - 48) / 48;
      const r = Math.hypot(x, z);
      const ridge =
        Math.sin(12 * x + 3 * Math.sin(7 * z)) * Math.cos(11 * z) +
        0.35 * Math.sin(31 * x + 26 * z);
      return (
        Math.max(0, 1 - r) * (1.35 + 0.33 * ridge) -
        0.75 * Math.exp(-75 * r * r)
      );
    });
    const island = new Renderable(
      heightFieldGeometry({
        heights,
        columns,
        rows: columns,
        width: 3.7,
        depth: 3.7,
      }),
      new LitMaterial({ color: [0.53, 0.84, 0.37, 1] }),
    );
    const sea = new Renderable(
      boxGeometry({ width: 3.7, height: 0.24, depth: 3.7 }),
      new LitMaterial({ color: [0.07, 0.58, 0.87, 1] }),
    );
    sea.position.y = -0.55;
    island.position.y = -0.53;

    const spin = new Quaternion();
    const y = new Vector3(0, 1, 0),
      x = new Vector3(1, 0, 0);
    scene.add(island, sea);
    return (seconds, value) => {
      island.scale.y = 0.35 + 1.5 * value;
      island.rotation
        .setFromAxisAngle(x, 0.36)
        .multiply(spin.setFromAxisAngle(y, seconds * 0.22));
      sea.rotation.copy(island.rotation);
    };
  },
);
