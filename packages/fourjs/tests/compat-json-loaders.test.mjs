import { expect, it, vi } from "vitest";
import { LoadingManager } from "./fixtures/loading-manager.mjs";
import { BufferGeometryLoader, ObjectLoader } from "../src/compat/loaders.js";
import { BoxGeometry, BufferGeometry } from "../src/compat/geometry.js";
import { Mesh } from "../src/compat/mesh.js";
import { Scene } from "../src/compat/object3d.js";
import { FogExp2 } from "../src/compat/lights.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const recording = recorded(import.meta.url);

/** Serialized r187 triangle with colors, a custom channel, a group and bounds. */
const patch = () => recording("patch geometry");
function sameValues(actual, expected) {
  expect(actual.length).toBe(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, 5));
}
it("parses and re-exports standalone r187 geometry, bounds, groups and custom channels", () => {
  const r187 = recording.inOrder("standalone geometry");
  const json = patch();
  const g = new BufferGeometryLoader().parse(json);
  expect(g).toBeInstanceOf(BufferGeometry);
  expect(g.uuid).not.toBe(json.uuid);
  expect(g.userData).toEqual({ tag: 4 });
  expect(g.name).toBe("patch");
  expect(g.groups).toEqual([{ start: 0, count: 3, materialIndex: 0 }]);
  expect(g.boundingSphere.radius).toBeCloseTo(r187("radius"));
  const { attributes } = g.toJSON().data;
  const back = readByThree(recording, "standalone geometry export", {
    ...g.toJSON(),
    uuid: json.uuid,
  });
  for (const key of ["position", "color", "quality"]) {
    expect(g.attributes[key].itemSize).toBe(r187("itemSize"));
    sameValues(g.attributes[key].array, r187("array"));
    const { array, ...layout } = attributes[key];
    expect(layout).toEqual(r187("layout"));
    const expected = r187("ref.array");
    sameValues(array, expected);
    sameValues(back[key], expected);
  }
  expect([...g.native.indices]).toEqual([0, 1, 2]);
  expect(g.native.getAttribute("quality").getX(1)).toBe(2);
  g.dispose();
});

/** Serialized r187 scene with one box and material shared by two meshes. */
const fixture = (type = "MeshBasicMaterial") => recording(`parts with ${type}`);
it.each(["MeshBasicMaterial", "MeshStandardMaterial", "MeshPhysicalMaterial"])(
  "restores one shared live %s and parametric geometry per UUID",
  (type) => {
    const r187 = recording.inOrder(`restores one shared live ${type}`);

    const json = fixture(type);
    const onLoad = vi.fn();
    const scene = new ObjectLoader().parse(json, onLoad);
    expect(onLoad).toHaveBeenCalledWith(scene);
    expect(scene).toBeInstanceOf(Scene);
    const [a, b] = scene.getObjectByName("parts").children;
    expect(a).toBeInstanceOf(Mesh);
    expect(a.geometry).toBeInstanceOf(BoxGeometry);
    expect(a.geometry.uuid).toBe(r187("uuid"));
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
    expect(a.material.uuid).toBe(r187("ref.uuid"));
    expect(a.material.name).toBe("paint");
    expect(a.material.userData).toEqual(r187("userData"));
    expect(a.layers.mask).toBe(r187("mask"));
    expect(a.castShadow).toBe(true);
    sameValues(a.geometry.attributes.position.array, r187("array"));
    scene.updateMatrixWorld(true);
    sameValues(b.matrixWorld.elements, r187("matrixWorld"));
    b.position.x = 10;
    expect(b.native.position.x).toBe(10);
    expect(a.material.color.getHex()).toBe(r187("getHex"));
    if (type !== "MeshBasicMaterial")
      expect(a.material.roughness).toBeCloseTo(0.35);
    if (type === "MeshPhysicalMaterial")
      expect(a.material.ior).toBeCloseTo(r187("ior"));
    a.material.opacity = 0.25;
    expect(b.material.opacity).toBeCloseTo(0.25);
    expect(b.native.material).toBe(a.material.native);
    a.geometry.dispose();
    a.material.dispose();
  },
);

it("resolves later light targets, shadow lenses, scene fog and camera projection", async () => {
  const r187 = recording.inOrder("resolves later light targets, shadow");

  const scene = await new ObjectLoader().parseAsync(r187("json"));
  const [light, target, view, ambient, point] = scene.children;
  expect(scene.background.getHex()).toBe(r187("getHex"));
  expect(scene.fog).toBeInstanceOf(FogExp2);
  expect(scene.fog.density).toBeCloseTo(0.09);
  expect(light.target).toBe(target);
  expect(light.shadow.camera.left).toBe(-7);
  expect(light.shadow.mapSize.y).toBe(1024);
  expect(light.shadow.bias).toBeCloseTo(0.003);
  expect(ambient.intensity).toBeCloseTo(0.4);
  expect(point.distance).toBe(9);
  sameValues(view.projectionMatrix.elements, r187("projectionMatrix"));
});

it("preserves manual transforms, embedded buffers and managed URL loading", async () => {
  const r187 = recording.inOrder("preserves manual transforms, embedded");

  const manager = new LoadingManager();
  manager.onProgress = vi.fn();
  const url =
    "data:application/json," + encodeURIComponent(JSON.stringify(r187("json")));
  const out = await new ObjectLoader(manager).loadAsync(url);
  expect(out.matrixAutoUpdate).toBe(false);
  expect(out.geometry.uuid).toBe("b8507a06-86ca-4d56-9db0-3a5ed44954e2");
  out.updateMatrixWorld(true);
  sameValues(out.matrixWorld.elements, r187("matrix"));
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
  const r187 = recording.inOrder("rotated pivot");
  const json = r187("json");
  const result = new ObjectLoader().parse(json);
  result.updateMatrixWorld(true);
  sameValues(result.children[0].position.toArray(), [1, 0, 3]);
  sameValues(result.children[0].matrixWorld.elements, r187("matrixWorld"));
  const written = result.toJSON();
  const [node] = json.object.children,
    [copy] = written.object.children;
  sameValues(written.object.matrix, json.object.matrix);
  sameValues(copy.matrix, node.matrix);
  expect(copy.pivot).toEqual(node.pivot);
  const again = new ObjectLoader().parse(written);
  again.updateMatrixWorld(true);
  const expected = r187("obj.matrixWorld");
  sameValues(again.children[0].matrixWorld.elements, expected);
  const read = readByThree(recording, "rotated pivot export", written);
  sameValues(read.matrixWorld, expected);
});

it("restores an orthographic tile and a detached spot target with no external resource table", () => {
  const r187 = recording.inOrder("restores an orthographic tile and");

  const scene = new ObjectLoader().parse(r187("toJSON"));
  const [light, view, sky] = scene.children;
  expect(light.angle).toBeCloseTo(0.6);
  expect(light.penumbra).toBeCloseTo(0.4);
  expect(light.target.parent).toBe(null);
  expect(scene.fog.far).toBe(80);
  expect(sky.groundColor.getHex()).toBe(0x444444);
  sameValues(view.projectionMatrix.elements, r187("projectionMatrix"));
});
