import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

const ref = (file) =>
  recorded(new URL("./" + file + ".test.mjs", import.meta.url));
function points(draw) {
  const { positions, indices } = draw.native.geometry;
  return Array.from(
    { length: indices?.length ?? positions.length / 3 },
    (_, i) =>
      new F.Vector3()
        .fromArray(positions, 3 * (indices?.[i] ?? i))
        .applyMatrix4(draw.matrixWorld),
  );
}

it("draws every frustum endpoint and recolors the five r187 line groups on both projection families", () => {
  const r = ref("camera-helper").inOrder("camera guide vertices");
  for (const camera of [
    new F.PerspectiveCamera(60, 1.4, 0.5, 12),
    new F.OrthographicCamera(-3, 2, 1, -2, 0.5, 12),
  ]) {
    const rig = new F.Group().add(camera);
    rig.position.set(3, -2, 1);
    rig.rotation.y = 0.4;
    camera.position.set(2, 1, -4);
    const helper = new F.CameraHelper(camera);
    const parent = new F.Group().add(helper);
    parent.position.set(-8, 5, 2);
    const g = helper.geometry;
    try {
      for (const [i, range] of [
        "negative-one-to-one",
        "zero-to-one",
        "reversed-zero-to-one",
      ].entries()) {
        camera.zoom = 1 + i * 0.2;
        camera.far = 12 + i;
        camera.setViewOffset(300, 200, 30, 20, 210, 160);
        camera.native.updateProjectionMatrix(range);
        helper.update();
        if (i === 1) {
          const palette = [
            [1, 0.1, 0],
            [0.4, 0.2, 0.3],
            [0.6, 0.3, 0.5],
            [0, 0.9, 0.4],
            [0.2, 0.3, 0.4],
          ];
          helper.setColors(...palette.map((c) => new F.Color(...c)));
        }
        parent.updateMatrixWorld();
        helper.syncResources();
        expect(helper.geometry).toBe(g);
        expect(points(helper)).toHaveLength(r("count"));
        const guide = r("guide");
        for (const [j, p] of points(helper).entries())
          expect(
            p.distanceTo(new F.Vector3().fromArray(guide.points, 3 * j)),
          ).toBeLessThan(0.0001);
        expect([...g.attributes.color.array]).toEqual([...guide.colors]);
        expect(
          helper.native.geometry.colors.filter((_, k) => k % 4 !== 3),
        ).toEqual(g.attributes.color.array);
      }
      const clone = helper.clone();
      expect(clone.camera).toBe(camera);
      expect(clone.geometry.attributes.color.array).toEqual(
        g.attributes.color.array,
      );
      clone.dispose();
      rig.position.x += 2;
      parent.updateMatrixWorld();
      expect(helper.matrixWorld.toArray()).toEqual(
        camera.matrixWorld.toArray(),
      );
    } finally {
      helper.dispose();
      expect(g.native.disposed).toBe(true);
      expect(helper.material.native.disposed).toBe(true);
      expect(camera.parent).toBe(rig);
    }
  }
});

it("refreshes a new lens and preserves manually authored camera projections", () => {
  const perspective = new F.PerspectiveCamera();
  perspective.far = 42;
  const helper = new F.CameraHelper(perspective);
  expect(helper.geometry.attributes.position.getZ(8)).toBeCloseTo(-42);
  helper.dispose();
  const camera = new F.Camera();
  camera.projectionMatrixInverse.makeScale(2, 3, 4);
  const manual = new F.CameraHelper(camera);
  expect(manual.geometry.attributes.position.getX(8)).toBe(-2);
  manual.dispose();
});

it("preserves the last finite frustum when an infinite projection loses its display distance", () => {
  const camera = new F.PerspectiveCamera(55, 1, 0.1, Infinity);
  const helper = new F.CameraHelper(camera, 25);
  expect(helper.geometry.attributes.position.getZ(8)).toBeCloseTo(-25);
  const positions = helper.geometry.attributes.position.array.slice();
  helper.farDistance = undefined;
  expect(() => helper.update()).toThrow(/farDistance/);
  expect(helper.geometry.attributes.position.array).toEqual(positions);
  helper.dispose();
});

it("tracks the directional emitter plane, target ray, new target and color overrides", () => {
  const expected = ref("directional-light-helper");
  const light = new F.DirectionalLight();
  const rig = new F.Group().add(light);
  light.position.set(2, 0, -1);
  const helper = new F.DirectionalLightHelper(light, 3);
  const parent = new F.Group().add(helper);
  parent.position.z = 6;
  expect(helper.lightPlane).toBeInstanceOf(F.Line);
  expect(helper.targetLine).toBeInstanceOf(F.Line);
  for (const t of [1, 3, 0]) {
    rig.position.set(t, 2, 4);
    rig.rotation.y = 0.4;
    light.target = new F.Object3D();
    light.target.position.set(-t, 3 * t, 1);
    light.color.g = 0.2 * t;
    helper.update();
    parent.updateMatrixWorld();
    const ends = [...points(helper.lightPlane), ...points(helper.targetLine)];
    const data = expected("segment ends " + String(t));
    expect(ends).toHaveLength(data.length);
    for (const [i, p] of ends.entries())
      expect(p.distanceTo(data[i])).toBeLessThan(0.00001);
    expect(helper.lightPlane.material.color.g).toBeCloseTo(0.2 * t);
  }
  helper.color = new F.Color(0xabc123);
  helper.update();
  const clone = helper.clone();
  expect(clone.light).toBe(light);
  expect(clone.color).not.toBe(helper.color);
  expect(clone.targetLine.material.color.getHex()).toBe(0xabc123);
  clone.dispose();
  expect(helper.lightPlane.material.native.disposed).toBe(false);
  helper.dispose();
  expect(helper.targetLine.native.geometry.disposed).toBe(true);
  expect(() => new F.DirectionalLightHelper(light, -1)).toThrow(RangeError);
});

it("retains all 37 cone segments when the world-space aim, range and angle change", () => {
  const expected = ref("spot-light-helper");
  const light = new F.SpotLight();
  const rig = new F.Group().add(light);
  rig.position.set(2, 1, -3);
  rig.rotation.y = 0.5;
  light.position.set(2, 3, 1);
  const helper = new F.SpotLightHelper(light);
  const parent = new F.Group().add(helper);
  parent.position.set(9, -2, 6);
  for (const distance of [7, 0]) {
    light.distance = distance;
    light.angle = distance ? 0.4 : 0.55;
    const ends = expected("cone with range " + String(distance));
    light.target.position.fromArray(ends[1]);
    helper.update();
    parent.updateMatrixWorld();
    expect(helper.cone).toBeInstanceOf(F.LineSegments);
    expect(points(helper.cone)).toHaveLength(74);
    for (const [i, p] of points(helper.cone).entries())
      expect(p.distanceTo(new F.Vector3(...ends[i]))).toBeLessThan(0.0002);
  }
  helper.color = 0;
  helper.update();
  const copy = helper.clone();
  expect(copy.cone.material.color.getHex()).toBe(0);
  copy.dispose();
  helper.dispose();
  expect(light.parent).toBe(rig);
});

it("tracks point markers through nonuniform rig transforms and independent helper parents", () => {
  const expected = ref("point-light-helper");
  const light = new F.PointLight();
  const rig = new F.Group().add(light);
  const helper = new F.PointLightHelper(light, 2);
  const parent = new F.Group().add(helper);
  parent.position.set(4, 5, 6);
  const key = (p) =>
    p
      .toArray()
      .map((x) => Math.round(x * 1e5))
      .join(",");
  for (const x of [0, 2]) {
    rig.position.set(x, 2, 1);
    rig.rotation.y = 0.3;
    rig.scale.set(1, 2, 3);
    light.position.set(0, 3, x);
    light.distance = x;
    light.color.r = 0.4;
    helper.update();
    parent.updateMatrixWorld();
    const vertices = points(helper);
    const edges = new Set();
    for (let i = 0; i < vertices.length; i += 2)
      edges.add(
        [key(vertices[i]), key(vertices[i + 1])]
          .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
          .join(";"),
      );
    const sample = expected("light at " + String(x));
    expect(edges).toEqual(new Set(sample.edges));
    expect(helper.material.color.r).toBe(sample.red);
  }
  const copy = helper.clone();
  expect(copy).toBeInstanceOf(F.Mesh);
  copy.color = "red";
  copy.update();
  expect(copy.material.color.getHex()).toBe(0xff0000);
  copy.dispose();
  expect(helper.native.geometry.disposed).toBe(false);
  helper.dispose();
  expect(helper.native.geometry.disposed).toBe(true);
});

it("preserves separate sky and ground colors all the way to the hemisphere wireframe draw", () => {
  const expected = ref("hemisphere-light-helper").inOrder("faces");
  const light = new F.HemisphereLight(0xffffff, 0);
  const rig = new F.Group().add(light);
  const helper = new F.HemisphereLightHelper(light, 3);
  const [mesh] = helper.children;
  for (const t of [1, -2, 4]) {
    rig.position.set(t, 2, 0);
    light.position.set(0, 3, t);
    rig.rotation.y = 0.3;
    light.color.g = 0.8;
    light.groundColor.b = 0.4;
    helper.update();
    helper.updateMatrixWorld();
    mesh.syncResources();
    const geometry = mesh.native.geometry;
    expect(geometry.mode).toBe("lines");
    expect(geometry.indices).toHaveLength(48);
    expect(mesh.material.vertexColors).toBe(true);
    for (let i = 0; i < 24; i++) {
      const p = new F.Vector3()
        .fromArray(geometry.positions, 3 * i)
        .applyMatrix4(mesh.matrixWorld);
      expect(p.distanceTo(expected("position"))).toBeLessThan(0.00001);
      expect([...geometry.colors.slice(4 * i, 4 * i + 3)]).toEqual(
        expected("color"),
      );
    }
  }
  const copy = helper.clone();
  copy.color = "#00ff00";
  copy.update();
  expect(copy.children[0].material.color.getHex()).toBe(0x00ff00);
  expect(copy.children[0].material.vertexColors).toBe(false);
  copy.dispose();
  expect(mesh.native.geometry.disposed).toBe(false);
  helper.dispose();
  expect(mesh.native.geometry.disposed).toBe(true);
});

it("matches arrow endpoints for default, oblique and antiparallel directions and copies edited parts", () => {
  const r = ref("arrow-guide-reference").inOrder(
    "default direction, tip, base, shaft",
  );
  const helper = new F.ArrowHelper();
  for (const opts of [null, [[1, -2, 4], 6], [[0, -1, 0], 2, 0.7, 0.3]]) {
    if (opts) {
      const [dir, ...dimensions] = opts;
      helper.setDirection(new F.Vector3(...dir));
      helper.setLength(...dimensions);
    }
    helper.updateMatrixWorld();
    for (const [part, y] of [
      [helper.line, 0],
      [helper.line, 1],
      [helper.cone, 0],
      [helper.cone, -1],
    ]) {
      const p = part.localToWorld(new F.Vector3(0, y, 0));
      expect(p.distanceTo(r("applyMatrix4"))).toBeLessThan(1e-7);
    }
    expect(helper.cone.scale.x).toBeCloseTo(r("scale.x"));
    const positions = helper.cone.geometry.attributes.position;
    const rim = new Set();
    for (let i = 0; i < positions.count; i++)
      if (
        positions.getY(i) === -1 &&
        Math.hypot(positions.getX(i), positions.getZ(i)) > 0.4
      )
        rim.add(
          [positions.getX(i), positions.getZ(i)]
            .map((x) => Math.round(x * 1e5))
            .join(","),
        );
    expect(rim.size).toBe(r("radialSegments"));
  }
  helper.setColor(0x666699);
  helper.add(new F.Group());
  const copy = helper.clone();
  const shallow = helper.clone(false);
  expect(shallow.children).toHaveLength(2);
  shallow.dispose();
  helper.setLength(9);
  expect(copy.cone.position.y).toBe(2);
  expect(copy.cone.material.color.getHex()).toBe(0x666699);
  expect(copy.children).toHaveLength(3);
  expect(copy.line.material).not.toBe(helper.line.material);
  copy.dispose();
  expect(helper.line.native.geometry.disposed).toBe(false);
  expect(() => helper.setLength(-1)).toThrow(RangeError);
  expect(() => helper.setDirection(new F.Vector3())).toThrow(RangeError);
  expect(
    () => new F.ArrowHelper(undefined, new F.Vector3(Infinity, 0, 0)),
  ).toThrow(RangeError);
  helper.dispose();
  expect(helper.line.material.native.disposed).toBe(true);
  expect(helper.cone.geometry.native.disposed).toBe(true);
});
