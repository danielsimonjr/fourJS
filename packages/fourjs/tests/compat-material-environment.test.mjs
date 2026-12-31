import { expect, it } from "vitest";
import {
  getMaterialEnvironment,
  liveTextureCount,
  textureMemoryBytes,
} from "@fourjs/render";
import * as F from "../src/compat/three.js";

const memory = () => [liveTextureCount(), textureMemoryBytes()];
function face(i = 0) {
  return { width: 2, height: 2, data: new Uint8Array(16).fill(50 + i) };
}
function sky() {
  return new F.CubeTexture(Array.from({ length: 6 }, (_, i) => face(i)));
}

it("borrows an environment across material copies and restores scene inheritance independently", () => {
  const before = memory();
  const source = sky(),
    other = sky();
  const material = new F.MeshStandardMaterial();
  expect(material.envMap).toBeNull();
  expect(material.envMapIntensity).toBe(1);
  expect(getMaterialEnvironment(material.native)).toBeUndefined();
  const rotation = new F.Euler(0, 0, 0, "ZYX");
  material.setValues({
    envMap: source,
    envMapRotation: rotation,
    envMapIntensity: 2,
  });
  const copy = material.clone();
  const native = material.native;
  rotation.x = 1;
  expect(copy.envMap).toBe(source);
  expect(copy.envMapRotation).not.toBe(material.envMapRotation);
  expect(copy.envMapRotation.x).toBe(0);
  const initial = getMaterialEnvironment(native);
  expect(initial.texture).toBe(source.native);
  expect(initial.intensity).toBe(2);
  expect(getMaterialEnvironment(material.native)).toBe(initial);
  material.envMapRotation.y = Math.PI;
  material.envMapIntensity = 0;
  const changed = getMaterialEnvironment(material.native);
  expect(changed.orientation[1]).toBeCloseTo(-1);
  expect(changed.intensity).toBe(0);
  expect(getMaterialEnvironment(copy.native).intensity).toBe(2);
  expect(copy.envMapRotation.y).toBe(0);
  material.envMap = other;
  expect(getMaterialEnvironment(native).texture).toBe(other.native);
  material.envMap = null;
  expect(getMaterialEnvironment(native)).toBeUndefined();
  material.copy(copy);
  expect(getMaterialEnvironment(native).texture).toBe(source.native);
  material.dispose();
  expect(getMaterialEnvironment(material.native)).toBeUndefined();
  expect(source.disposed || other.disposed).toBe(false);
  source.dispose();
  expect(getMaterialEnvironment(copy.native)).toBeUndefined();
  copy.dispose();
  other.dispose();
  expect(memory()).toEqual(before);
});

it("persists a color map and a rotated cube on one physical surface with shared scene resources", () => {
  const before = memory();
  const scene = new F.Scene();
  const skybox = sky();
  const map = new F.DataTexture(face().data, 2, 2);
  const material = new F.MeshPhysicalMaterial({
    envMap: skybox,
    map,
    envMapIntensity: 0.25,
    envMapRotation: new F.Euler(0, 1, 2, "YZX"),
  });
  scene.environment = skybox;
  const mesh = new F.Mesh(new F.BoxGeometry(), material);
  scene.add(mesh);
  const doc = JSON.parse(JSON.stringify(material));
  expect(doc.textures).toHaveLength(2);
  expect(doc.images).toHaveLength(2);
  const standalone = new F.MaterialLoader().parse(doc);
  expect(standalone.envMapRotation.toArray()).toEqual([0, 1, 2, "YZX"]);
  expect(standalone.envMapIntensity).toBe(0.25);
  expect(standalone.envMap.native.data).toEqual(skybox.native.data);
  const project = scene.toJSON();
  expect(project.textures).toHaveLength(2);
  const loaded = new F.ObjectLoader().parse(project);
  const restored = loaded.children[0];
  expect(restored.material.envMap).toBe(loaded.environment);
  expect(getMaterialEnvironment(restored.material.native).texture).toBe(
    loaded.environment.nativeCube,
  );
  for (const m of [material, standalone, restored.material]) {
    m.dispose();
    m.map.dispose();
    m.envMap.dispose();
  }
  for (const item of [mesh, restored]) {
    item.native.dispose();
    item.geometry.dispose();
  }
  expect(memory()).toEqual(before);
});

it("re-resolves a derived panorama after updates and fails closed for invalid map assignments and JSON", () => {
  const before = memory();
  const skybox = new F.DataTexture(new Uint8Array(32), 4, 2);
  skybox.mapping = F.EquirectangularReflectionMapping;
  const material = new F.MeshStandardMaterial({ envMap: skybox });
  const first = getMaterialEnvironment(material.native).texture;
  skybox.needsUpdate = true;
  const current = getMaterialEnvironment(material.native);
  expect(current.texture).not.toBe(first);
  expect(first.disposed).toBe(true);
  expect(() => {
    material.envMap = new F.Texture();
  }).toThrow(/mapping/);
  expect(() => {
    material.envMap = {};
  }).toThrow(/mapping/);
  for (const bad of [NaN, -1, Infinity])
    expect(() => {
      material.envMapIntensity = bad;
    }).toThrow(/intensity/);
  expect(getMaterialEnvironment(material.native)).toBe(current);
  const doc = material.toJSON();
  const loader = new F.MaterialLoader();
  for (const extra of [
    { envMapIntensity: -1 },
    { envMapRotation: [0, 0, 0, "BAD"] },
    { type: "MeshBasicMaterial" },
  ])
    expect(() => loader.parse({ ...doc, ...extra })).toThrow();
  doc.textures[0].mapping = F.UVMapping;
  expect(() => loader.parse(doc)).toThrow(/mapping/);
  material.dispose();
  skybox.dispose();
  expect(() => new F.MeshStandardMaterial({ envMap: skybox })).toThrow(
    /disposed/,
  );
  expect(memory()).toEqual(before);
});
