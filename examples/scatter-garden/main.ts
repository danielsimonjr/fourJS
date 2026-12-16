import { MeshSurfaceSampler, sphereGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { createMulberry32, Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Scatter garden",
  "Sample a sphere by surface area. Each seed grows along the local surface normal.",
  "Growth",
  (scene) => {
    const globe = sphereGeometry({ radius: 1.12 });
    const garden = new Renderable(
      globe,
      new LitMaterial({ color: [0.06, 0.38, 0.32, 1] }),
    );
    scene.add(garden);
    const seedStream = createMulberry32(702);
    const random = () => seedStream.nextFloat01();
    const sampler = new MeshSurfaceSampler(globe, random);
    const seed = sphereGeometry({
      radius: 1,
      widthSegments: 10,
      heightSegments: 8,
    });
    const petals = [
      new LitMaterial({ color: [1, 0.34, 0.49, 1] }),
      new LitMaterial({ color: [1, 0.87, 0.31, 1] }),
      new LitMaterial({ color: [0.35, 1, 0.68, 1] }),
    ];
    const up = new Vector3(0, 1, 0);
    const buds = Array.from({ length: 220 }, () => {
      const node = new Renderable(
        seed,
        petals[Math.floor(random() * petals.length)],
      );
      const p = new Vector3();
      sampler.sample(p);
      node.position.copy(p);
      node.rotation.setFromUnitVectors(up, p.normalize());
      garden.add(node);
      return { node, length: 0.36 + random() * 0.67 };
    });
    return (seconds, value) => {
      garden.rotation.setFromAxisAngle(up, seconds * 0.27);
      for (const bud of buds) {
        const width = 0.055 + 0.064 * value;
        bud.node.scale.set(width, 0.08 + bud.length * value, width);
      }
    };
  },
);
