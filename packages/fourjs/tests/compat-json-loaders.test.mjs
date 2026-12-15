import { expect, it, vi } from "vitest";
import * as T from "three";
import { BufferGeometryLoader, ObjectLoader } from "../src/compat/loaders.js";
import { BoxGeometry, BufferGeometry } from "../src/compat/geometry.js";
import { Mesh } from "../src/compat/mesh.js";
import { Scene } from "../src/compat/object3d.js";
import { FogExp2 } from "../src/compat/lights.js";

function triangle() {
  const geometry = new T.BufferGeometry();
  geometry.name = "patch";
  geometry.userData = { tag: 4 };
  geometry.setIndex([0, 1, 2]);
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  geometry.setAttribute(
    "color",
    new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3),
  );
  geometry.setAttribute("quality", new T.Float32BufferAttribute([1, 2, 3], 1));
  geometry.addGroup(0, 3, 0);
  geometry.computeBoundingSphere();
  return geometry;
}
function sameValues(actual, expected) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 5));
}
it("parses and re-exports standalone r187 geometry, bounds, groups and custom channels", () => {
  const json = triangle().toJSON();
  const ref = new T.BufferGeometryLoader().parse(json);
  const g = new BufferGeometryLoader().parse(json);
  expect(g).toBeInstanceOf(BufferGeometry);
  expect(g.uuid).not.toBe(json.uuid);
  expect(g.userData).toEqual(ref.userData);
  expect(g.name).toBe(ref.name);
  expect(g.groups).toEqual(ref.groups);
  expect(g.boundingSphere.radius).toBeCloseTo(ref.boundingSphere.radius);
  const back = new T.BufferGeometryLoader().parse(g.toJSON());
  for (const key of Object.keys(ref.attributes)) {
    expect(g.attributes[key].itemSize).toBe(ref.attributes[key].itemSize);
    sameValues(g.attributes[key].array, ref.attributes[key].array);
    sameValues(back.attributes[key].array, ref.attributes[key].array);
  }
  expect([...g.native.indices]).toEqual([...ref.index.array]);
  expect(g.native.getAttribute("quality").getX(1)).toBe(2);
  g.dispose();
});

function fixture(Material = T.MeshBasicMaterial) {
  const scene = new T.Scene(),
    group = new T.Group();
  group.name = "parts";
  group.position.set(1, 2, 3);
  group.rotation.y = 0.2;
  scene.add(group);
  const geometry = new T.BoxGeometry(1, 2, 3);
  const material = new Material({
    color: 0xaa3377,
    transparent: true,
    opacity: 0.6,
    side: T.DoubleSide,
  });
  material.name = "paint";
  material.userData = { author: "Ada" };
  if (material.isMeshStandardMaterial) {
    material.roughness = 0.35;
    material.metalness = 0.8;
    material.emissive.setHex(0x123456);
  }
  if (material.isMeshPhysicalMaterial) {
    material.ior = 1.62;
    material.clearcoat = 0.75;
  }
  const a = new T.Mesh(geometry, material),
    b = new T.Mesh(geometry, material);
  a.layers.set(3);
  a.castShadow = true;
  a.scale.set(1, 2, 3);
  a.name = "first";
  b.position.set(3, 4, 5);
  b.name = "second";
  group.add(a, b);
  scene.updateMatrixWorld(true);
  return JSON.parse(JSON.stringify(scene.toJSON()));
}
it.each([T.MeshBasicMaterial, T.MeshStandardMaterial, T.MeshPhysicalMaterial])(
  "restores one shared live %s and parametric geometry per UUID",
  (Material) => {
    const json = fixture(Material);
    const expected = new T.ObjectLoader().parse(json);
    const onLoad = vi.fn();
    const scene = new ObjectLoader().parse(json, onLoad);
    expect(onLoad).toHaveBeenCalledWith(scene);
    expect(scene).toBeInstanceOf(Scene);
    const [a, b] = scene.getObjectByName("parts").children;
    const ref = expected.getObjectByName("first");
    expect(a).toBeInstanceOf(Mesh);
    expect(a.geometry).toBeInstanceOf(BoxGeometry);
    expect(a.geometry.uuid).toBe(ref.geometry.uuid);
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
    expect(a.material.uuid).toBe(ref.material.uuid);
    expect(a.material.name).toBe("paint");
    expect(a.material.userData).toEqual(ref.material.userData);
    expect(a.layers.mask).toBe(ref.layers.mask);
    expect(a.castShadow).toBe(true);
    sameValues(
      a.geometry.attributes.position.array,
      ref.geometry.attributes.position.array,
    );
    scene.updateMatrixWorld(true);
    expected.updateMatrixWorld(true);
    sameValues(
      b.matrixWorld.elements,
      expected.getObjectByName("second").matrixWorld.elements,
    );
    b.position.x = 10;
    expect(b.native.position.x).toBe(10);
    expect(a.material.color.getHex()).toBe(ref.material.color.getHex());
    if (ref.material.isMeshStandardMaterial)
      expect(a.material.roughness).toBeCloseTo(0.35);
    if (ref.material.isMeshPhysicalMaterial)
      expect(a.material.ior).toBeCloseTo(ref.material.ior);
    a.material.opacity = 0.25;
    expect(b.material.opacity).toBeCloseTo(0.25);
    expect(b.native.material).toBe(a.material.native);
    a.geometry.dispose();
    a.material.dispose();
  },
);

it("resolves later light targets, shadow lenses, scene fog and camera projection", async () => {
  const s = new T.Scene();
  s.background = new T.Color(0xff5533);
  s.fog = new T.FogExp2(0x112233, 0.09);
  const key = new T.DirectionalLight(0x123456, 2);
  key.shadow.bias = 0.003;
  key.shadow.mapSize.set(512, 1024);
  key.shadow.camera.left = -7;
  const camera = new T.PerspectiveCamera(64, 2, 0.2, 47);
  camera.zoom = 1.25;
  camera.updateProjectionMatrix();
  s.add(
    key,
    key.target,
    camera,
    new T.AmbientLight(0xffffff, 0.4),
    new T.PointLight(0xabcdef, 3, 9, 1),
  );
  s.updateMatrixWorld(true);
  const json = s.toJSON();
  const scene = await new ObjectLoader().parseAsync(json);
  const [light, target, view, ambient, point] = scene.children;
  expect(scene.background.getHex()).toBe(s.background.getHex());
  expect(scene.fog).toBeInstanceOf(FogExp2);
  expect(scene.fog.density).toBeCloseTo(0.09);
  expect(light.target).toBe(target);
  expect(light.shadow.camera.left).toBe(-7);
  expect(light.shadow.mapSize.y).toBe(1024);
  expect(light.shadow.bias).toBeCloseTo(0.003);
  expect(ambient.intensity).toBeCloseTo(0.4);
  expect(point.distance).toBe(9);
  sameValues(view.projectionMatrix.elements, camera.projectionMatrix.elements);
});

it("preserves manual transforms, embedded buffers and managed URL loading", async () => {
  const mesh = new T.Mesh(triangle(), new T.MeshBasicMaterial());
  mesh.matrixAutoUpdate = false;
  mesh.matrix.makeTranslation(7, 3, 2);
  const json = mesh.toJSON();
  const manager = new T.LoadingManager();
  manager.onProgress = vi.fn();
  const url =
    "data:application/json," + encodeURIComponent(JSON.stringify(json));
  const out = await new ObjectLoader(manager).loadAsync(url);
  expect(out.matrixAutoUpdate).toBe(false);
  expect(out.geometry.uuid).toBe(mesh.geometry.uuid);
  out.updateMatrixWorld(true);
  sameValues(out.matrixWorld.elements, mesh.matrix.elements);
  expect(manager.onProgress).toHaveBeenCalledWith(url, 1, 1);
  out.geometry.dispose();
  out.material.dispose();
});

it("fails before delivering an unsupported or unresolved scene", () => {
  const onLoad = vi.fn(),
    loader = new ObjectLoader();
  for (const change of [
    (d) => (d.materials[0].map = "missing"),
    (d) => (d.materials[0].type = "ShaderMaterial"),
    (d) => d.geometries.push(d.geometries[0]),
    (d) => (d.object.children[0].children[1].geometry = "missing"),
    (d) => (d.object.children[0].children[1].type = "SkinnedMesh"),
    (d) => (d.object.children[0].children[1].material = ["missing"]),
  ]) {
    const json = fixture();
    change(json);
    expect(() => loader.parse(json, onLoad)).toThrow();
  }
  expect(onLoad).not.toHaveBeenCalled();
});

it("reuses a rotated pivot and preserves parent transforms through a detached roundtrip", () => {
  const root = new T.Group();
  root.name = "stage";
  const obj = new T.Object3D();
  obj.pivot = new T.Vector3(2, -1, 1);
  obj.rotation.set(0.3, 0.1, -0.2);
  obj.position.set(1, 0, 3);
  root.scale.set(2, 3, 4);
  root.add(obj);
  root.updateMatrixWorld(true);
  const result = new ObjectLoader().parse(root.toJSON());
  result.updateMatrixWorld(true);
  sameValues(result.children[0].position.toArray(), obj.position.toArray());
  sameValues(result.children[0].matrixWorld.elements, obj.matrixWorld.elements);
  const again = new T.ObjectLoader().parse(result.toJSON());
  again.updateMatrixWorld(true);
  sameValues(again.children[0].matrixWorld.elements, obj.matrixWorld.elements);
});

it("restores an orthographic tile and a detached spot target with no external resource table", () => {
  const root = new T.Scene();
  const camera = new T.OrthographicCamera(-10, 5, 2, -2, 0.5, 100);
  camera.setViewOffset(800, 600, 200, 100, 200, 150);
  const spot = new T.SpotLight(0xabcdef, 1.5, 10, 0.6, 0.4, 2);
  root.fog = new T.Fog(0x333333, 1, 80);
  root.add(spot, camera, new T.HemisphereLight(0xeeeeee, 0x444444, 0.3));
  root.updateMatrixWorld(true);
  const scene = new ObjectLoader().parse(root.toJSON());
  const [light, view, sky] = scene.children;
  expect(light.angle).toBeCloseTo(spot.angle);
  expect(light.penumbra).toBeCloseTo(spot.penumbra);
  expect(light.target.parent).toBe(null);
  expect(scene.fog.far).toBe(80);
  expect(sky.groundColor.getHex()).toBe(0x444444);
  sameValues(view.projectionMatrix.elements, camera.projectionMatrix.elements);
});
