import { expect, it } from "vitest";
import * as T from "three";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, Renderable, setSceneBackgroundColor } from "@fourjs/render";
import {
  Group,
  Scene,
  Bone,
  PerspectiveCamera,
  PointLight,
} from "@fourjs/scene";
import { writeThreeObject, parseThreeObject } from "../src/index.ts";

it("loads shared material slots, indexed groups and authored matrices in r187 and fourJS", () => {
  const g = new BufferGeometry({
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint16Array([0, 1, 2]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
  });
  g.addGroup(0, 3, 0);
  const blue = new StandardMaterial({
      baseColor: [0, 0, 1, 1],
      roughness: 0.3,
    }),
    red = new UnlitMaterial({ color: [1, 0, 0, 1] });
  const scene = new Scene(),
    group = new Group(),
    a = new Mesh(g, [blue, red]),
    b = new Renderable(g, red);
  scene.add(group);
  group.add(a);
  group.add(b);
  group.add(new Bone());
  group.add(new PerspectiveCamera({ far: 100 }));
  setSceneBackgroundColor(scene, [0.5, 0, 0]);
  group.position.set(3, 4, 5);
  a.layers = 9;
  a.metadata = { example: [1] };
  const doc = writeThreeObject(scene);
  expect(doc.geometries).toHaveLength(1);
  expect(doc.materials).toHaveLength(2);
  const json = JSON.parse(JSON.stringify(doc));
  const ref = new T.ObjectLoader().parse(json);
  const [m, n, bone, cam] = ref.children[0].children;
  expect(m.geometry).toBe(n.geometry);
  expect(m.material[1]).toBe(n.material);
  expect(m.geometry.attributes.uv.array).toEqual(g.uvs);
  expect(m.geometry.groups).toEqual(g.groups);
  expect(m.material[0].roughness).toBe(0.3);
  expect(m.material[1].color.getHex()).toBe(0xff0000);
  expect(ref.background.getHex()).toBe(0xbc0000);
  expect(m.layers.mask).toBe(9);
  expect(m.userData).toEqual(a.metadata);
  expect(ref.children[0].position.toArray()).toEqual([3, 4, 5]);
  expect(bone.isBone).toBe(true);
  expect(cam.far).toBe(100);
  const native = parseThreeObject(json);
  expect(native.nodes.get(a.id).geometry).toBe(native.nodes.get(b.id).geometry);
  native.dispose();
});

it("supports external material definitions and rejects unrepresented node types", () => {
  const geometry = new BufferGeometry({
    positions: new Float32Array([0, 0, 0]),
    mode: "points",
  });
  const node = new Mesh(geometry, new UnlitMaterial());
  expect(new T.ObjectLoader().parse(writeThreeObject(node)).isPoints).toBe(
    true,
  );
  const doc = writeThreeObject(node, {
    material: () => ({ type: "PointsMaterial", size: 7 }),
  });
  expect(new T.ObjectLoader().parse(doc).material.size).toBe(7);
  expect(() => writeThreeObject(new PointLight())).toThrow(/Unsupported/);
});
