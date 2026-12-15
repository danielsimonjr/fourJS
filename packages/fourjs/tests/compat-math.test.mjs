import * as T from "three";
import { ImprovedNoise as RefNoise } from "three/addons/math/ImprovedNoise.js";
import { SimplexNoise as RefSimplex } from "three/addons/math/SimplexNoise.js";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Renderable } from "@fourjs/render";
import * as F from "../src/compat/three.js";
import { ImprovedNoise } from "../src/compat/addons/math/ImprovedNoise.js";
import { SimplexNoise } from "../src/compat/addons/math/SimplexNoise.js";
import { expect, it } from "vitest";

it("matches both r187 noise add-ons including generators using their receiver", () => {
  const rng = () => ({
    state: 3,
    random() {
      this.state = (Math.imul(1664525, this.state) + 1013904223) >>> 0;
      return this.state / 2 ** 32;
    },
  });
  const noise = new ImprovedNoise(),
    ref = new RefNoise();
  const simplex = new SimplexNoise(rng()),
    target = new RefSimplex(rng());
  for (const point of [
    [-1.2, 4.5, 9.1, 2.7],
    [0, 0, 0, 0],
    [6.5, -1.125, 3.14, 0.7],
  ]) {
    expect(noise.noise(...point)).toBeCloseTo(ref.noise(...point), 12);
    expect(simplex.noise(...point)).toBeCloseTo(target.noise(...point), 12);
    expect(simplex.noise3d(...point)).toBeCloseTo(target.noise3d(...point), 12);
    expect(simplex.noise4d(...point)).toBeCloseTo(target.noise4d(...point), 12);
  }
  expect(new SimplexNoise().noise(0.2, 0.4)).toBe(
    new SimplexNoise().noise(0.2, 0.4),
  );
});

it("limits Plane intersectsLine to strict crossings and delegates symmetric volume tests", () => {
  function evaluate(m) {
    const v = (x) => new m.Vector3(x, 0, 0);
    const plane = new m.Plane(v(1), 0);
    const box = new m.Box3(new m.Vector3(-1, -1, -1), new m.Vector3(1, 1, 1));
    const triangle = new m.Triangle(v(0), new m.Vector3(1, 1, 0), v(2));
    const sphere = new m.Sphere(v(2), 2);
    return [
      plane.intersectsLine(new m.Line3(v(-1), v(0))),
      plane.clone().intersectsLine(new m.Line3(v(-1), v(1))),
      plane.intersectsLine(new m.Line3(v(0), v(0))),
      box.intersectsPlane(plane),
      box.clone().intersectsTriangle(triangle),
      triangle.clone().intersectsBox(box),
      sphere.clone().intersectsPlane(plane),
      box.intersectsTriangle(new m.Triangle(v(10), v(11), v(12))),
    ];
  }
  expect(evaluate(F)).toEqual(evaluate(T));
});

it("projects r187 Frustum planes and tests live edits and bounds under both clip conventions", () => {
  for (const [system, reversed] of [
    [T.WebGLCoordinateSystem, false],
    [T.WebGPUCoordinateSystem, false],
    [T.WebGPUCoordinateSystem, true],
  ]) {
    const p = new T.Matrix4().makePerspective(
      -2,
      1,
      2,
      -1,
      0.5,
      100,
      system,
      reversed,
    );
    const ref = new T.Frustum().setFromProjectionMatrix(p, system, reversed);
    const f = new F.Frustum().setFromProjectionMatrix(
      new F.Matrix4().fromArray(p.elements),
      system,
      reversed,
    );
    for (const [i, plane] of f.planes.entries()) {
      expect(plane.constant).toBeCloseTo(ref.planes[i].constant, 10);
      expect(plane.normal.distanceTo(ref.planes[i].normal)).toBeLessThan(1e-10);
    }
    const copy = f.clone();
    for (const z of [-101, -8, 1]) {
      const center = new F.Vector3(0, 0, z),
        target = new T.Vector3(0, 0, z);
      expect(copy.containsPoint(center)).toBe(ref.containsPoint(target));
      expect(copy.intersectsSphere(new F.Sphere(center, 1))).toBe(
        ref.intersectsSphere(new T.Sphere(target, 1)),
      );
      const a = new F.Box3().setFromCenterAndSize(
        center,
        new F.Vector3(2, 2, 2),
      );
      const b = new T.Box3().setFromCenterAndSize(
        target,
        new T.Vector3(2, 2, 2),
      );
      expect(copy.intersectsBox(a)).toBe(ref.intersectsBox(b));
      const sprite = {
        center: new F.Vector2(0.2, 0.4),
        matrixWorld: new F.Matrix4().makeTranslation(0, 0, z),
      };
      expect(copy.intersectsSprite(sprite)).toBe(ref.intersectsSprite(sprite));
      const obj = {
        geometry: { boundingSphere: new F.Sphere(new F.Vector3(), 1) },
        matrixWorld: sprite.matrixWorld,
      };
      expect(copy.intersectsObject(obj)).toBe(ref.intersectsObject(obj));
    }
    copy.planes[0].constant = -1e4;
    expect(copy.containsPoint(new F.Vector3(0, 0, -4))).toBe(false);
    expect(f.containsPoint(new F.Vector3(0, 0, -4))).toBe(true);
  }
});
it("computes Box3 from native renderable descendants with cached or precise vertices", () => {
  const vertices = new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]);
  const geometry = new BufferGeometry({ positions: vertices });
  const mesh = new F.Object3D(new Renderable(geometry, new UnlitMaterial()));
  const group = new F.Group().add(mesh);
  const ref = new T.Mesh(
    new T.BufferGeometry().setAttribute(
      "position",
      new T.BufferAttribute(vertices, 3),
    ),
  );
  const parent = new T.Group().add(ref);
  group.position.x = parent.position.x = 4;
  mesh.rotateZ(0.7);
  ref.rotateZ(0.7);
  for (const precise of [true, false]) {
    const a = new F.Box3().setFromObject(group, precise);
    const b = new T.Box3().setFromObject(parent, precise);
    expect(a.min.distanceTo(b.min)).toBeLessThan(1e-10);
    expect(a.max.distanceTo(b.max)).toBeLessThan(1e-10);
    group.position.x = parent.position.x += 1;
    a.expandByObject(group, precise);
    b.expandByObject(parent, precise);
    expect(a.max.distanceTo(b.max)).toBeLessThan(1e-10);
  }
  geometry.dispose();
  ref.geometry.dispose();
  ref.material.dispose();
});
it("isolates random vector and quaternion convenience calls from seededRandom", () => {
  expect(F.MathUtils.seededRandom(1)).toBe(T.MathUtils.seededRandom(1));
  for (const Vector of [F.Vector2, F.Vector3, F.Vector4]) {
    const v = new Vector();
    expect(v.random()).toBe(v);
    expect(v.toArray().every((x) => x >= 0 && x < 1)).toBe(true);
  }
  expect(new F.Vector3().randomDirection().length()).toBeCloseTo(1, 12);
  expect(new F.Quaternion().random().length()).toBeCloseTo(1, 12);
  expect(F.MathUtils.randInt(3, 3)).toBe(3);
  expect(F.MathUtils.randFloat(-1, -1)).toBe(-1);
  expect(Math.abs(F.MathUtils.randFloatSpread(8))).toBeLessThanOrEqual(4);
  expect(F.MathUtils.seededRandom()).toBe(T.MathUtils.seededRandom());
});
