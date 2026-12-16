import { SeededRandom } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { PointMaterial } from "fourJS/materials";
import { PointCloud } from "fourJS/render";
import { registerStandardPipeline } from "fourJS/render-webgl";
import { show } from "../study.js";

registerStandardPipeline();
show(
  "Pinwheel",
  "Twist four arms around a warm core. A fixed seed keeps each star in its orbit.",
  "Twist",
  (scene) => {
    const count = 9000;
    const random = new SeededRandom(73);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 4);
    const stars = Array.from({ length: count }, (_, i) => {
      const r = random.nextFloat01();
      const angle =
        ((i % 4) * Math.PI) / 2 + random.nextRange(-1, 1) ** 3 * (1.5 - r);
      positions[3 * i + 2] = random.nextRange(-0.16, 0.16) * (1 - r);
      const light = random.nextRange(0.25, 1);
      colors.set(
        [(1 - 0.94 * r) * light, 0.49 * light, (0.09 + 0.91 * r) * light, 1],
        4 * i,
      );
      return { r, angle };
    });
    const geometry = new BufferGeometry({ positions, colors, mode: "points" });
    const cloud = new PointCloud(
      geometry,
      new PointMaterial({
        vertexColors: true,
        size: 2,
        sizeAttenuation: false,
      }),
    );
    scene.add(cloud);
    let previous = -1;
    return (seconds, value) => {
      cloud.rotation.setFromEuler({
        x: -0.6,
        y: 0,
        z: 0.12 * seconds,
        order: "XYZ",
      });
      if (previous === value) return;
      previous = value;
      stars.forEach(({ r, angle }, i) => {
        const a = angle + 2 * Math.PI * r * value;
        positions[i * 3] = 2.25 * r * Math.cos(a);
        positions[i * 3 + 1] = 2.25 * r * Math.sin(a);
      });
      geometry.markDirty();
    };
  },
);
