import { compareSceneCones } from "./vxgi-scene-trace.mjs";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Box3, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { DirectionalLight, PointLight, SpotLight, Scene } from "@fourjs/scene";
import { createSceneVoxelVolume } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/vxgi-scene-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(
  solid = false,
  lit = false,
  bounces = 0,
  directional = false,
) {
  const key = `${solid} ${lit} ${bounces} ${directional}`;
  const r187 = recorded.inOrder(key);
  const native = new Scene();
  const positions = bounces
    ? Float32Array.of(-0.7, -0.7, 0, 0.7, -0.7, 0, 0, 0.7, 0)
    : solid
      ? r187<Float32Array>("cube positions")
      : new Float32Array([
          -0.38, -0.23, 0.09, 0.31, -0.17, 0.13, 0.08, 0.29, 0.26,
        ]);
  const geom = new BufferGeometry({ positions }),
    mat =
      lit || bounces
        ? new StandardMaterial({ baseColor: [0.5, 0.25, 1, 1] })
        : new UnlitMaterial({ color: [0.5, 0.25, 1, 1] });
  const mesh = new Mesh(geom, mat);
  native.add(mesh);
  if (lit) {
    // A separate color channel for each emitter makes a missing branch observable.
    const sun = new DirectionalLight({ color: [1, 0, 0] }),
      lamp = new PointLight({ color: [0, 1, 0], range: 2, decay: 1.5 }),
      spot = new SpotLight({
        color: [0, 0, 1],
        innerConeAngle: 0.3,
        outerConeAngle: 0.6,
        range: 2,
      });
    lamp.position.set(0.5, 0.2, 1);
    spot.position.set(0, 0, 1);
    native.add(sun);
    native.add(lamp);
    native.add(spot);
  }
  const glow = new UnlitMaterial({ color: [0.5, 0.25, 1, 1] });
  if (bounces) {
    const emitter = new Mesh(geom, glow);
    emitter.position.z = 0.65;
    native.add(emitter);
    // The wall faces both the source and the lower receiver. Secondary
    // reflection from it contributes to the second bounce.
    const wall = new Mesh(geom, mat);
    // Separate surfaces in the finer directional fixture. The r187 voxelizer
    // permits concurrent triangle ID writes when two materials share a voxel.
    wall.position.set(directional ? -0.875 : -0.5, 0, 0.3);
    wall.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    native.add(wall);
  }
  const resolution = directional ? 32 : 16;
  const volume = createSceneVoxelVolume(native, {
    bounds: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
    resolution,
    directionalRadiance: directional,
    bounces,
  });
  try {
    const errors: number[] = [];
    const fields = [
      ["opacity", volume.opacity],
      ["radiance", volume.radiance!],
      ...(volume.directionalRadiance
        ? [["directional", volume.directionalRadiance] as const]
        : []),
    ] as const;
    for (const [name, levels] of fields) {
      for (const field of levels) {
        const values = r187<Float32Array>(name);
        errors.push(
          field.data.reduce(
            (max, value, j) => Math.max(max, Math.abs(value - values[j])),
            0,
          ),
        );
      }
    }
    const fine = volume.opacity[0];
    const [cx, cy, cz] = volume.boundsMin.map((min) =>
      Math.floor(-min / volume.voxelSize),
    );
    const center = 4 * (cx + fine.width * (cy + fine.height * cz));
    return {
      directionalWidths: volume.directionalRadiance?.map(
        (level) => level.width,
      ),
      peak: [0, 1, 2].map((k) =>
        volume.radiance![0].data.reduce(
          (v, x, i) => (i % 4 === k ? Math.max(v, x) : v),
          0,
        ),
      ),
      receiver: volume.radiance![0].data[center + 2],
      cones: await compareSceneCones(key, volume),
      inside: volume.opacity[0].data.slice(center, center + 4),
      innerEmission: volume.radiance![0].data[center + 3],
      errors,
      occupied: volume.opacity[0].data.filter((v) => v > 0).length,
      bounds: r187<number[]>("bounds"),
      expected: volume.boundsMin,
    };
  } finally {
    glow.dispose();
    geom.dispose();
    mat.dispose();
  }
}
declare global {
  interface Window {
    vxgiSceneProbe: typeof probe;
  }
}
window.vxgiSceneProbe = probe;
document.body.dataset.vxgiScene = "ready";
