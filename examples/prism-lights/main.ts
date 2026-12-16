import { sphereGeometry } from "fourJS/geometry";
import { StandardMaterial, UnlitMaterial } from "fourJS/materials";
import { Renderable } from "fourJS/render";
import { registerStandardPipeline } from "fourJS/render-webgl";
import { PointLight } from "fourJS/scene";
import { show } from "../study.js";

registerStandardPipeline();
show(
  "Prism lights",
  "Move three colored point lights across polished spheres. Watch the reflected highlights follow each light.",
  "Orbit radius",
  (scene) => {
    const sphere = sphereGeometry({
      radius: 0.44,
      widthSegments: 36,
      heightSegments: 24,
    });
    const finish = new StandardMaterial({
      baseColor: [0.45, 0.46, 0.5, 1],
      roughness: 0.28,
      metalness: 0.36,
    });
    for (let i = 0; i < 16; i++) {
      const bead = new Renderable(sphere, finish);
      bead.position.set(
        ((i % 4) - 1.5) * 0.95,
        (Math.floor(i / 4) - 1.5) * 0.95,
        0,
      );
      scene.add(bead);
    }
    const marker = sphereGeometry({ radius: 0.095 });
    const colors = [
      [1, 0.04, 0.12],
      [0.05, 0.88, 1],
      [1, 0.64, 0.03],
    ] as const;
    const lamps = colors.map((color) => {
      const light = new PointLight({ color, intensity: 7 });
      light.add(
        new Renderable(marker, new UnlitMaterial({ color: [...color, 1] })),
      );
      scene.add(light);
      return light;
    });
    return (seconds, value) => {
      const r = 0.45 + 1.48 * value;
      for (let i = 0; i < lamps.length; i++) {
        const angle = seconds * 0.78 + (i * 2 * Math.PI) / 3;
        lamps[i].position.set(r * Math.cos(angle), r * Math.sin(angle), 1.05);
      }
    };
  },
);
