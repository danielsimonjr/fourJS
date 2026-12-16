import { convexGeometry, edgesGeometry, sphereGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Convex lantern",
  "Wrap staggered rings of points in a convex hull. Gold seams trace the triangular facets.",
  "Width",
  (scene) => {
    const points = [
      { x: 0, y: -2, z: 0 },
      { x: 0, y: 2, z: 0 },
    ];
    for (let i = 0; i < 18; i++) {
      const angle = (i * Math.PI) / 9;
      points.push({
        x: Math.cos(angle),
        y: i % 2 ? 0.67 : -0.67,
        z: Math.sin(angle),
      });
    }
    const hull = convexGeometry(points);
    const shell = new Renderable(
      hull,
      new LitMaterial({ color: [1, 0.23, 0.075, 1] }),
    );
    const gold = new UnlitMaterial({ color: [1, 0.84, 0.34, 1] });
    const seams = new Renderable(edgesGeometry(hull), gold);
    seams.scale.set(1.005, 1.005, 1.005);
    shell.add(seams);
    const bead = sphereGeometry({ radius: 0.055 });
    for (const p of points) {
      const node = new Renderable(bead, gold);
      node.position.set(p.x, p.y, p.z);
      shell.add(node);
    }
    scene.add(shell);
    const y = new Vector3(0, 1, 0);
    return (seconds, value) => {
      const width = 0.52 + value * 1.36;
      shell.scale.set(width, 1, width);
      shell.rotation.setFromAxisAngle(y, seconds * 0.6);
    };
  },
);
