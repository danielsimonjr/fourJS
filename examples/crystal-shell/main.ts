import { mergeGeometries, octahedronGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Crystal shell",
  "Morph a Fibonacci sphere into a cube. Each band combines 150 octahedra into a single mesh.",
  "Cube blend",
  (scene) => {
    const crystal = octahedronGeometry({ radius: 0.068 });
    const bands = Array.from({ length: 8 }, (_, band) => {
      const geometry = mergeGeometries(
        Array.from({ length: 150 }, () => crystal),
      );
      const mesh = new Renderable(
        geometry,
        new LitMaterial({
          color: [1 - 0.09 * band, 0.35 - 0.035 * band, 0.075 + 0.13 * band, 1],
        }),
      );
      scene.add(mesh);
      const samples = Array.from({ length: 150 }, (_, j) => {
        const i = band * 150 + j;
        const y = 1 - (2 * (i + 0.5)) / 1200;
        const radius = Math.sqrt(1 - y * y);
        const angle = i * Math.PI * (3 - Math.sqrt(5));
        const direction = new Vector3(
          radius * Math.cos(angle),
          y,
          radius * Math.sin(angle),
        );
        const extent = Math.max(
          Math.abs(direction.x),
          Math.abs(y),
          Math.abs(direction.z),
        );
        return {
          sphere: direction.clone().scale(1.8),
          cube: direction.scale(1.27 / extent),
        };
      });
      return { geometry, mesh, samples };
    });
    let previous = -1;
    const center = new Vector3();
    return (seconds, value) => {
      for (const { geometry, mesh, samples } of bands) {
        mesh.rotation.setFromEuler({
          x: 0.25,
          y: 0.35 * seconds,
          z: 0.17,
          order: "XYZ",
        });
        if (previous === value) continue;
        const base = crystal.positions;
        let offset = 0;
        for (const { sphere, cube } of samples) {
          center.copy(sphere).lerp(cube, value);
          for (let k = 0; k < base.length; k += 3) {
            geometry.positions[offset++] = base[k] + center.x;
            geometry.positions[offset++] = base[k + 1] + center.y;
            geometry.positions[offset++] = base[k + 2] + center.z;
          }
        }
        geometry.markDirty();
      }
      previous = value;
    };
  },
);
