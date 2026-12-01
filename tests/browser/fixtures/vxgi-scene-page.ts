import { compareSceneCones } from "./vxgi-scene-trace.mjs";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Box3, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { DirectionalLight, PointLight, SpotLight, Scene } from "@fourjs/scene";
import { createSceneVoxelVolume } from "fourJS";
import * as T from "three/webgpu";
import { Fn, storage, texture3D, instanceIndex, uvec3, uint } from "three/tsl";
import { VXGIVolume } from "three/addons/lighting/vxgi/VXGIVolume.js";

async function probe(
  solid = false,
  lit = false,
  bounces = 0,
  directional = false,
) {
  const native = new Scene(),
    scene = new T.Scene();
  const cube = new T.BoxGeometry(0.75, 0.75, 0.75).toNonIndexed();
  const positions = bounces
    ? Float32Array.of(-0.7, -0.7, 0, 0.7, -0.7, 0, 0, 0.7, 0)
    : solid
      ? new Float32Array(cube.attributes.position.array)
      : new Float32Array([
          -0.38, -0.23, 0.09, 0.31, -0.17, 0.13, 0.08, 0.29, 0.26,
        ]);
  cube.dispose();
  const geom = new BufferGeometry({ positions }),
    mat =
      lit || bounces
        ? new StandardMaterial({ baseColor: [0.5, 0.25, 1, 1] })
        : new UnlitMaterial({ color: [0.5, 0.25, 1, 1] });
  const mesh = new Mesh(geom, mat);
  native.add(mesh);
  const geometry = new T.BufferGeometry().setAttribute(
    "position",
    new T.BufferAttribute(positions, 3),
  );
  const Material =
    lit || bounces ? T.MeshStandardMaterial : T.MeshBasicMaterial;
  const material = new Material({
    color: new T.Color(0.5, 0.25, 1),
  });
  scene.add(new T.Mesh(geometry, material));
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
    const sunRef = new T.DirectionalLight(0xff0000, 1),
      lampRef = new T.PointLight(0x00ff00, 1, 2, 1.5),
      spotRef = new T.SpotLight(0x0000ff, 1, 2, 0.6, 0.5);
    sunRef.position.set(0, 0, 1);
    lamp.position.set(0.5, 0.2, 1);
    lampRef.position.set(0.5, 0.2, 1);
    spot.position.set(0, 0, 1);
    spotRef.position.set(0, 0, 1);
    native.add(sun);
    native.add(lamp);
    native.add(spot);
    scene.add(sunRef, lampRef, spotRef);
    scene.updateMatrixWorld();
  }
  const glow = new UnlitMaterial({ color: [0.5, 0.25, 1, 1] }),
    glowRef = new T.MeshBasicMaterial({ color: new T.Color(0.5, 0.25, 1) });
  if (bounces) {
    const emitter = new Mesh(geom, glow),
      emitterRef = new T.Mesh(geometry, glowRef);
    emitter.position.z = emitterRef.position.z = 0.65;
    native.add(emitter);
    scene.add(emitterRef);
    // The wall faces both the source and the lower receiver. Secondary
    // reflection from it contributes to the second bounce.
    const wall = new Mesh(geom, mat),
      wallRef = new T.Mesh(geometry, material);
    // Separate surfaces in the finer directional fixture. The r187 voxelizer
    // permits concurrent triangle ID writes when two materials share a voxel.
    wall.position.set(directional ? -0.875 : -0.5, 0, 0.3);
    wallRef.position.set(directional ? -0.875 : -0.5, 0, 0.3);
    wall.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    wallRef.rotation.y = Math.PI / 2;
    native.add(wall);
    scene.add(wallRef);
    scene.updateMatrixWorld();
  }
  const resolution = directional ? 32 : 16;
  const volume = createSceneVoxelVolume(native, {
    bounds: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
    resolution,
    directionalRadiance: directional,
    bounces,
  });
  const renderer = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  const upstream = new VXGIVolume(resolution);
  try {
    await renderer.init();
    upstream.bounds.set(new T.Vector3(-1, -1, -1), new T.Vector3(1, 1, 1));
    upstream.bounces = bounces;
    upstream.directionalRadiance = directional;
    upstream.update(renderer, scene);
    const errors: number[] = [];
    const fields = [
      [volume.opacity, upstream.opacityTexture],
      [volume.radiance!, upstream.radianceTexture],
      ...(volume.directionalRadiance
        ? [[volume.directionalRadiance, upstream.directionalTexture] as const]
        : []),
    ] as const;
    for (const [levels, texture] of fields) {
      for (const [level, field] of levels.entries()) {
        const count = field.width * field.height * field.depth;
        const result = new T.StorageBufferAttribute(count, 4);
        const out = storage(result, "vec4", count);
        const kernel = Fn(() => {
          const coord = uvec3(
            instanceIndex.mod(uint(field.width)),
            instanceIndex.div(uint(field.width)).mod(uint(field.height)),
            instanceIndex.div(uint(field.width * field.height)),
          );
          out
            .element(instanceIndex)
            .assign(texture3D(texture!).load(coord).level(uint(level)));
        })().compute(count);
        await renderer.compute(kernel);
        const values = new Float32Array(
          await renderer.getArrayBufferAsync(result),
        );
        errors.push(
          field.data.reduce(
            (max, value, j) => Math.max(max, Math.abs(value - values[j])),
            0,
          ),
        );
        kernel.dispose();
        result.dispose();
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
      cones: await compareSceneCones(renderer, volume, upstream),
      inside: volume.opacity[0].data.slice(center, center + 4),
      innerEmission: volume.radiance![0].data[center + 3],
      errors,
      occupied: volume.opacity[0].data.filter((v) => v > 0).length,
      bounds: upstream.worldBounds.min.toArray(),
      expected: volume.boundsMin,
    };
  } finally {
    upstream.dispose();
    geometry.dispose();
    material.dispose();
    glow.dispose();
    glowRef.dispose();
    geom.dispose();
    mat.dispose();
    await renderer.dispose();
  }
}
declare global {
  interface Window {
    vxgiSceneProbe: typeof probe;
  }
}
window.vxgiSceneProbe = probe;
document.body.dataset.vxgiScene = "ready";
