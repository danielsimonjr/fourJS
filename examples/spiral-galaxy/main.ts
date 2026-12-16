import { SeededRandom } from "fourJS/core";
import { BufferGeometry } from "fourJS/geometry";
import { PointMaterial } from "fourJS/materials";
import { PointCloud } from "fourJS/render";
import { registerStandardPipeline } from "fourJS/render-webgl";
import { Vector3 } from "fourJS/math";
import { show } from "../study.js";

registerStandardPipeline();
show(
  "Spiral galaxy",
  "Separate two tilted stellar disks. The inner stars circle faster than the outer stars.",
  "Separation",
  (scene) => {
    const random = new SeededRandom(1487);
    const disks = [-1, 1].map((side) => {
      const count = 7200;
      const positions = new Float32Array(count * 3),
        colors = new Float32Array(count * 4);
      const stars = Array.from({ length: count }, (_, i) => {
        const r = random.nextFloat01() ** 1.4;
        const phase =
          (i % 2) * Math.PI + 5.2 * r + random.nextRange(-1, 1) ** 3 * 1.4;
        const brightness = random.nextRange(0.32, 1);
        const fade = r ** 0.45;
        colors.set(
          [
            brightness * (side === 1 ? 1 : 1 - 0.85 * fade),
            brightness * (1 - 0.45 * fade),
            brightness * (side === 1 ? 1 - 0.86 * fade : 1),
            1,
          ],
          4 * i,
        );
        positions[3 * i + 2] = random.nextRange(-1, 1) ** 3 * (0.15 - 0.12 * r);
        return { radius: r * 1.18, phase, speed: 0.64 / (0.48 + r) };
      });
      const geometry = new BufferGeometry({
        positions,
        colors,
        mode: "points",
      });
      const cloud = new PointCloud(
        geometry,
        new PointMaterial({
          vertexColors: true,
          size: 2,
          sizeAttenuation: false,
        }),
      );
      cloud.rotation.setFromAxisAngle(
        new Vector3(1, 0.5, 0).normalize(),
        side === 1 ? 0.66 : -0.92,
      );
      scene.add(cloud);
      return { side, geometry, cloud, stars, positions };
    });
    return (seconds, value) => {
      for (const { side, geometry, cloud, stars, positions } of disks) {
        cloud.position.set(
          side * (0.12 + value),
          side * (0.12 + value * 0.59),
          side * 0.22,
        );
        for (let i = 0; i < stars.length; i++) {
          const { phase, speed, radius } = stars[i];
          const angle = phase + seconds * speed;
          positions[i * 3] = radius * Math.cos(angle);
          positions[i * 3 + 1] = radius * Math.sin(angle);
        }
        geometry.markDirty();
      }
    };
  },
);
