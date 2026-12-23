import * as F from "../src/compat/three.js";
import { Group as NativeGroup } from "@fourjs/scene";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("computes actual geometry bounds lazily for Mesh frustum tests", () => {
  const r187 = recording.inOrder("computes actual geometry bounds lazily");

  const mesh = new F.Mesh(new F.SphereGeometry(1, 8, 6));
  const frustum = new F.Frustum().setFromProjectionMatrix(new F.Matrix4());
  for (const x of [0, 1.8, 2.2]) {
    mesh.position.x = x;
    mesh.updateMatrixWorld();
    expect(frustum.intersectsObject(mesh)).toBe(r187("intersectsObject"));
  }
  expect(mesh.geometry.boundingSphere.radius).toBeCloseTo(r187("radius"), 6);
  expect(
    frustum.intersectsObject({
      matrixWorld: mesh.matrixWorld,
      boundingSphere: null,
      computeBoundingSphere() {},
    }),
  ).toBe(false);
  expect(() => frustum.setFromProjectionMatrix(mesh.matrixWorld, -1)).toThrow(
    RangeError,
  );
  const g = new F.BufferGeometry();
  g.computeBoundingSphere();
  expect(g.boundingSphere.toJSON()).toEqual({ radius: -1, center: [0, 0, 0] });
  g.setAttribute(
    "position",
    new F.Float32BufferAttribute([2, 3, 4, 5, 6, 7, 5, 3, 7], 3),
  );
  g.computeBoundingSphere();
  expect(g.boundingSphere.center.toArray()).toEqual([3.5, 4.5, 5.5]);
});
it("updates inverse projection for manual cameras and preserves reversed perspective depth", () => {
  const r187 = recording.inOrder("updates inverse projection for manual");

  const camera = new F.Camera();
  camera.projectionMatrix.makeScale(2, 4, 8);
  camera.native.updateProjectionMatrix();
  expect(camera.projectionMatrixInverse.toArray()).toEqual(r187("makeScale"));
  const view = new F.PerspectiveCamera(50, 2, 0.5, 31);
  view.native.projectionDepthRange = "reversed-zero-to-one";
  view.updateProjectionMatrix();
  view.projectionMatrix
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(r187("projectionMatrix"), 10));
});
it("serializes sky and area lights and keeps native attenuation defaults", () => {
  const r187 = recording.inOrder("serializes sky and area lights and keeps");

  for (const light of [
    new F.HemisphereLight(0xaaaaaa, 0x668811, 2),
    new F.RectAreaLight(0x444444, 0.2, 6, 8),
  ]) {
    light.uuid = r187("uuid");
    expect(light.toJSON()).toEqual(r187("toJSON"));
  }
  for (const light of [new F.PointLight(), new F.SpotLight()]) {
    light.native.decay = undefined;
    expect(light.decay).toBe(2);
    expect(() => light.shadow.mapSize.set(0, 256)).toThrow(RangeError);
    expect(() => (light.shadow.mapSize.x = 3.1)).toThrow(RangeError);
    expect(light.native.shadow.mapSize).toBe(512);
  }
  const sun = new F.DirectionalLight();
  sun.lookAt(2, 1, 0);
  sun.quaternion
    .toArray()
    .forEach((v, i) => expect(v).toBeCloseTo(r187("quaternion"), 10));
});
it("keeps one facade per native node and walks through unwrapped native groups", () => {
  const root = new F.Group(),
    child = new F.Group(),
    native = new NativeGroup();
  root.native.add(native);
  native.add(child.native);
  expect(child.parent).toBeNull();
  expect(root.children).toEqual([]);
  const visits = [];
  root.traverse((node) => visits.push(node));
  expect(visits).toEqual([root, child]);
  expect(() => new F.Object3D(child.native)).toThrow(/already/);
  expect(root.hasEventListener("unknown", () => {})).toBe(false);
});
it("respects removal listeners that reparent an object and ignores unrelated removals", () => {
  const a = new F.Group(),
    b = new F.Group(),
    c = new F.Group(),
    child = new F.Object3D();
  a.add(child);
  b.remove(child);
  b.add(b);
  expect(child.parent).toBe(a);
  child.addEventListener("removed", () => c.add(child));
  b.add(child);
  expect(child.parent).toBe(c);
  expect(b.children).toEqual([]);
  const fresh = new F.Object3D();
  fresh.matrixAutoUpdate = false;
  fresh.userData = { nested: [2] };
  b.attach(fresh);
  b.updateMatrixWorld();
  fresh.updateWorldMatrix(false, false);
  expect(fresh.parent).toBe(b);
  expect(b.toJSON().object.children[0].userData).toEqual(fresh.userData);
});
