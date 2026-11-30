import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { TrianglePickSurface, StaticMeshContact } from "@fourjs/input";
import { Capsule, Sphere, Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { SceneCollisionIndex } from "../src/index.js";

function face(points: number[]) {
  return new Mesh(
    new BufferGeometry({
      positions: new Float32Array(points),
      indices: new Uint16Array([0, 1, 2]),
    }),
    new UnlitMaterial(),
  );
}
it("snapshots transformed scene triangles, maps source faces, and retains precision far from zero", () => {
  const group = new Group(),
    floor = face([-5, 0, -5, 0, 0, 5, 5, 0, -5]),
    wall = face([0, -5, -5, 0, 5, -5, 0, 0, 5]);
  group.transform.position.set(1e10, 0, 0);
  group.add(floor, wall);
  const index = new SceneCollisionIndex(group),
    surface = new TrianglePickSurface(),
    hit = new StaticMeshContact();
  const start = new Vector3(1e10 + 0.25, 0.2, 0);
  expect(index.intersectRay(start, new Vector3(0, -2, 0), surface)).toBeCloseTo(
    0.1,
  );
  expect(index.sourceOf(surface.faceIndex)).toEqual({
    node: floor,
    faceIndex: 0,
  });
  expect(index.sourceOf(1)).toEqual({ node: wall, faceIndex: 0 });
  expect(index.intersectSphere(new Sphere(start, 0.4), hit)?.depth).toBeCloseTo(
    0.2,
  );
  expect(hit.pointOnTriangle.x).toBeCloseTo(start.x);
  group.transform.position.set(0, 30, 0);
  expect(
    index.intersectCapsule(new Capsule(start, start.clone(), 0.4), hit),
  ).toBe(hit);
  expect(index.sourceOf(-1)).toBeNull();
  expect(index.sourceOf(2)).toBeNull();
});
it("resolves two simultaneous wall contacts and reports insufficient correction budgets", () => {
  const group = new Group();
  group.add(
    face([-5, 0, -5, 0, 0, 5, 5, 0, -5]),
    face([0, -5, -5, 0, 5, -5, 0, 0, 5]),
  );
  const index = new SceneCollisionIndex(group),
    p = new Vector3(0.25, 0.2, 0),
    capsule = new Capsule(p, p.clone(), 0.5),
    move = new Vector3();
  expect(index.resolveCapsule(capsule, move, 1)).toBe(false);
  expect(index.resolveCapsule(capsule, move)).toBe(true);
  expect(move.x).toBeCloseTo(0.25);
  expect(move.y).toBeCloseTo(0.3);
  expect(p.x).toBe(0.25);
  expect(p.y).toBe(0.2);
  expect(() => index.resolveCapsule(capsule, move, -1)).toThrow();
  const empty = new SceneCollisionIndex(group, () => false);
  expect(empty.resolveCapsule(capsule, move, 0)).toBe(true);
  expect(move.lengthSq()).toBe(0);
  expect(
    empty.intersectSphere(new Sphere(p, 1), new StaticMeshContact()),
  ).toBeNull();
});

it("matches r187 sphere separation against a floor and wall without moving the query", async () => {
  const { Octree } = await import("three/addons/math/Octree.js");
  const three = await import("three");
  const tris = [
    [-5, 0, -5, 0, 0, 5, 5, 0, -5],
    [0, -5, -5, 0, 5, -5, 0, 0, 5],
  ];
  const tree = new Octree(),
    root = new Group();
  for (const xyz of tris) {
    root.add(face(xyz));
    tree.addTriangle(
      new three.Triangle(
        new three.Vector3().fromArray(xyz, 0),
        new three.Vector3().fromArray(xyz, 3),
        new three.Vector3().fromArray(xyz, 6),
      ),
    );
  }
  tree.build();
  const index = new SceneCollisionIndex(root);
  for (const [x, y] of [
    [0.25, 0.2],
    [0.35, 1.2],
    [1, 1],
  ]) {
    const sphere = new Sphere(new Vector3(x, y, 0), 0.5),
      correction = new Vector3(9, 9, 9);
    const ref = tree.sphereIntersect(
      new three.Sphere(new three.Vector3(x, y, 0), 0.5),
    );
    expect(index.resolveSphere(sphere, correction)).toBe(true);
    if (ref) {
      expect(correction.length()).toBeCloseTo(ref.depth, 8);
      expect(correction.clone().normalize().toArray()).toEqual(
        ref.normal.toArray().map((v) => expect.closeTo(v, 8)),
      );
    } else expect(correction.lengthSq()).toBe(0);
    expect(sphere.center.toArray()).toEqual([x, y, 0]);
  }
  const corner = new Sphere(new Vector3(0.25, 0.2, 0), 0.5),
    partial = new Vector3();
  expect(index.resolveSphere(corner, partial, 1)).toBe(false);
  expect(partial.length()).toBeCloseTo(0.3);
  expect(index.resolveSphere(corner, partial, 0, 0.31)).toBe(true);
  expect(partial.lengthSq()).toBe(0);
});

it("resolves transformed scene boxes and reports world-space source geometry", async () => {
  const { Box3 } = await import("@fourjs/math"),
    { StaticBoxContact } = await import("@fourjs/input");
  const root = new Group(),
    floor = face([-5, 0, -5, 0, 0, 5, 5, 0, -5]),
    wall = face([0, -5, -5, 0, 5, -5, 0, 0, 5]);
  root.position.set(1e10, -5, 2);
  floor.scale.set(2, 1, 1);
  root.add(floor, wall);
  const index = new SceneCollisionIndex(root),
    b = new Box3(
      new Vector3(1e10 - 0.25, -5.5, 1),
      new Vector3(1e10 + 0.25, -4.5, 3),
    ),
    delta = new Vector3(),
    out = new StaticBoxContact();
  expect(index.intersectBox(b, out)).toBe(out);
  expect(out.depth).toBe(0.5);
  expect(index.sourceOf(out.triangleIndex)).toEqual({
    node: floor,
    faceIndex: 0,
  });
  expect(out.point.y).toBe(-5);
  expect(out.point.x).toBe(1e10 + 0.25);
  expect(index.resolveBox(b, delta)).toBe(true);
  expect(delta.toArray()).toEqual([0.25, 0.5, 0]);
  expect(index.intersectBox(new Box3(), out)).toBeNull();
  const filtered = new SceneCollisionIndex(root, (n) => n === wall);
  expect(filtered.resolveBox(b, delta)).toBe(true);
  expect(delta.toArray()).toEqual([0.25, 0, 0]);
});

it("enumerates transformed world triangles with original mesh/face identity far from the origin", () => {
  const root = new Group(),
    first = face([0, 0, 0, 2, 0, 0, 0, 2, 0]),
    second = face([0, 0, 0, 2, 0, 0, 0, 2, 0]);
  root.position.set(1e10, 3, -4);
  second.position.set(8, 1, 2);
  second.scale.set(-2, 3, 1);
  root.add(first, second);
  const index = new SceneCollisionIndex(root),
    sphere = new Sphere(new Vector3(1e10 + 8, 4, -2), 1),
    found: string[] = [];
  index.forEachCandidate(sphere, (t, source) => {
    if (source.node !== second) return;
    expect(t.a.toArray()).toEqual([1e10 + 8, 4, -2]);
    expect(t.b.toArray()).toEqual([1e10 + 4, 4, -2]);
    expect(t.c.toArray()).toEqual([1e10 + 8, 10, -2]);
    expect(source.faceIndex).toBe(0);
    index.forEachCandidate(sphere, (inner) => {
      inner.a.set(0, 0, 0);
    });
    expect(t.a.x).toBe(1e10 + 8);
    found.push("second");
  });
  expect(found).toEqual(["second"]);
});
