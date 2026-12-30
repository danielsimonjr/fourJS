import { expect, it } from "vitest";
import { Capsule } from "@fourjs/math";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import {
  ConvexHull,
  Face,
  HalfEdge,
  VertexNode,
  VertexList,
} from "../src/compat/addons/math/ConvexHull.js";
import { Octree } from "../src/compat/addons/math/Octree.js";

const v = (...args) => new F.Vector3(...args);
const floor = (y = 0, x = 0) =>
  new F.Triangle(v(x - 5, y, -5), v(x, y, 5), v(x + 5, y, -5));
const wall = () => new F.Triangle(v(0, -5, -5), v(0, 5, -5), v(0, 0, 5));
const down = (x = 0, y = 3) => new F.Ray(v(x, y, 0), v(0, -2, 0));
const xyz = (actual, expected) =>
  expect(actual.toArray()).toEqual(expected.map((x) => expect.closeTo(x, 9)));

it("matches the recorded r187 point cloud and exposes connected oriented faces", () => {
  const reference = recorded(
    new URL("../../geometry/tests/convex-hull.test.ts", import.meta.url).href,
  );
  const ref = reference("cloud 0");
  let state = 9187;
  const random = () =>
    (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 31 - 1;
  const cloud = Array.from({ length: 90 }, () =>
    v(2 * random(), random() + 0.15, 0.6 * random()),
  );
  const hull = new ConvexHull().setFromPoints(cloud);
  expect(hull.tolerance).toBeGreaterThan(0);
  expect(hull.native.faces).toHaveLength(hull.faces.length);
  expect(hull.faces.reduce((sum, f) => sum + f.area, 0)).toBeCloseTo(
    ref.area,
    6,
  );
  const extreme = new Set();
  for (const face of hull.faces) {
    expect(face.getEdge(-1)).toBe(face.getEdge(5));
    expect(face.distanceToPoint(face.midpoint)).toBeCloseTo(0, 10);
    expect(face.distanceToPoint(v())).toBeLessThan(0);
    for (let i = 0; i < 3; i++) {
      const edge = face.getEdge(i);
      expect(edge.twin.twin).toBe(edge);
      expect(edge.twin.tail()).toBe(edge.head());
      expect(edge.next.prev).toBe(edge);
      expect(edge.lengthSquared()).toBeCloseTo(edge.length() ** 2, 10);
      extreme.add(hull.vertices.indexOf(edge.vertex));
    }
  }
  expect(extreme).toEqual(new Set(ref.vertices));
  const inside = new Set(ref.inside);
  for (let i = 0; i < 200; i++)
    expect(hull.containsPoint(v(2 * random(), random(), random()))).toBe(
      inside.has(i),
    );
});

it("snapshots source points and preserves the previous hull if a replacement is invalid", () => {
  const cloud = [v(), v(1), v(0, 1), v(0, 0, 1), v(0, 0, 1)];
  const hull = new ConvexHull().setFromPoints(cloud);
  cloud[1].x = -1;
  const ray = new F.Ray(v(2, 0.1, 0.1), v(-2, 0, 0)),
    target = v();
  expect(hull.intersectRay(ray, target)).toBe(target);
  xyz(target, [0.8, 0.1, 0.1]);
  expect(() => hull.faces[0].getEdge(Infinity)).toThrow(RangeError);
  expect(() => hull.setFromPoints(cloud.slice(0, 3))).toThrow();
  expect(() => hull.setFromPoints(new Array(16385))).toThrow(/16,384/);
  expect(hull.intersectsRay(ray)).toBe(true);
  expect(hull.containsPoint(v(0.2, 0.2, 0.2))).toBe(true);
  expect(hull.makeEmpty().vertices).toEqual([]);
  expect(hull.containsPoint(v())).toBe(false);
  expect(hull.intersectsRay(ray)).toBe(false);
  expect(hull.intersectRay(ray, target)).toBeNull();
});

it("moves linked vertex ranges without stale endpoints or cyclic traversal", () => {
  const [a, b, c, d] = [0, 1, 2, 3].map((value) => new VertexNode(v(value)));
  const list = new VertexList()
    .append(a)
    .insertAfter(a, c)
    .insertBefore(c, b)
    .append(d);
  expect(list.first()).toBe(a);
  expect(list.last()).toBe(d);
  expect(list.isEmpty()).toBe(false);
  list.removeSubList(b, c);
  expect(a.next).toBe(d);
  expect(c.next).toBeNull();
  expect(b.prev).toBeNull();
  list.remove(d).appendChain(b);
  expect(c.prev).toBe(b);
  expect(list.last()).toBe(c);
  c.next = a;
  expect(() => list.appendChain(b)).toThrow(/chain/);
  expect(list.clear().isEmpty()).toBe(true);
  const edge = new HalfEdge(a, new Face());
  expect(edge.length()).toBe(-1);
  expect(edge.lengthSquared()).toBe(-1);
  expect(edge.tail()).toBeNull();
});

it("uses parent and instance transforms, indexed triangles, layer filtering and static snapshots", () => {
  const group = new F.Group(),
    root = new F.Group();
  root.position.x = 7;
  root.add(group);
  const mesh = new F.InstancedMesh(
    new F.BoxGeometry(2, 2, 2),
    new F.MeshBasicMaterial(),
    2,
  );
  mesh.setMatrixAt(1, new F.Matrix4().makeTranslation(10, 0, 0));
  mesh.position.y = 2;
  mesh.layers.set(2);
  group.add(mesh, new F.Mesh());
  const hull = new ConvexHull().setFromObject(group);
  expect(hull.containsPoint(v(12, 2, 0))).toBe(true);
  expect(hull.containsPoint(v(18.01, 2, 0))).toBe(false);
  const tree = new Octree().fromGraphNode(group);
  expect(tree.rayIntersect(down(7, 6))).toBe(false);
  tree.layers.set(2);
  tree.fromGraphNode(group);
  xyz(tree.bounds.min, [6, 1, -1]);
  xyz(tree.bounds.max, [18, 3, 1]);
  root.position.x = 20;
  for (const x of [7, 17]) {
    const hit = tree.rayIntersect(down(x, 6));
    expect(hit.distance).toBe(3);
    xyz(hit.position, [x, 3, 0]);
  }
  expect(tree.rayIntersect(down(12, 6))).toBe(false);
  tree.fromGraphNode(group);
  expect(tree.rayIntersect(down(7, 6))).toBe(false);
  expect(tree.rayIntersect(down(20, 6)).distance).toBe(3);
  mesh.geometry.index.setX(0, 100);
  expect(() => tree.fromGraphNode(group)).toThrow(/index/);
  expect(tree.rayIntersect(down(20, 6)).distance).toBe(3);
});

it("accepts unindexed meshes for collision and non-mesh point clouds for hulls", () => {
  const { a, b, c } = floor();
  const mesh = new F.Mesh(new F.BufferGeometry().setFromPoints([a, b, c]));
  expect(new Octree().fromGraphNode(mesh).rayIntersect(down()).distance).toBe(
    3,
  );
  const points = new F.Points(
    new F.BufferGeometry().setFromPoints([a, b, c, v(0, 2, 0)]),
  );
  expect(new Octree().fromGraphNode(points).bounds.isEmpty()).toBe(true);
  expect(new ConvexHull().setFromObject(points).containsPoint(v(0, 1, 0))).toBe(
    true,
  );
  mesh.geometry = points.geometry;
  expect(() => new Octree().fromGraphNode(mesh)).toThrow(/triples/);
  const many = new F.InstancedMesh(
    new F.BoxGeometry(),
    new F.MeshBasicMaterial(),
    11000,
  );
  expect(() => new Octree().fromGraphNode(many)).toThrow(/budget/);
  expect(() => new ConvexHull().setFromObject(many)).toThrow(/budget/);
});

it("prunes octants without duplicating candidates and keeps source identity across rebuilds", () => {
  const tree = new Octree(),
    first = floor();
  tree.trianglesPerLeaf = 1;
  tree.addTriangle(first);
  for (let x = 1; x <= 30; x++) tree.addTriangle(floor(0, x * 20));
  tree.build();
  expect(tree.subTrees.length).toBeGreaterThan(1);
  expect(tree.subTrees.some((c) => c.subTrees.length > 0)).toBe(true);
  const seen = [first];
  expect(tree.getRayTriangles(down(), seen)).toBe(seen);
  expect(seen).toEqual([first]);
  const high = floor(2);
  tree.addTriangle(high).build().split();
  const ray = down();
  expect(tree.rayIntersect(ray).triangle).toBe(high);
  expect(tree.getSphereTriangles(new F.Sphere(v(0, 1, 0), 4))).toHaveLength(2);
  expect(
    tree.getCapsuleTriangles(new Capsule(v(0, -1), v(0, 3), 1)),
  ).toHaveLength(2);
  expect(tree.rayIntersect(new F.Ray(v(0, -1), v(0, 1)))).toBe(false);
  expect(tree.rayIntersect(new F.Ray(v(), v()))).toBe(false);
  expect(tree.clear().build().rayIntersect(ray)).toBe(false);
});

it("stops splitting overlapping geometry and rejects non-finite bounds or excess depth", () => {
  const tree = new Octree();
  tree.trianglesPerLeaf = 1;
  for (let i = 0; i < 128; i++) tree.addTriangle(floor());
  tree.build();
  expect(tree.subTrees).toHaveLength(0);
  expect(tree.rayIntersect(down()).distance).toBe(3);
  expect(() => tree.addTriangle(floor(NaN))).toThrow(/finite/);
  expect(() => tree.split(-1)).toThrow(/depth/);
  tree.maxLevel = 17;
  expect(() => tree.build()).toThrow(/depth/);
  tree.maxLevel = 0;
  expect(tree.build().subTrees).toHaveLength(0);
  const triangle = floor();
  tree.clear();
  for (let i = 0; i < 131072; i++) tree.addTriangle(triangle);
  expect(() => tree.addTriangle(triangle)).toThrow(/131,072/);
});

it("agrees with recorded r187 sphere separation and corrects capsule contacts without moving inputs", () => {
  const tree = new Octree().addTriangle(floor()).addTriangle(wall()).build();
  const p = v(0.25, 0.2, 0),
    sphere = new F.Sphere(p, 0.5),
    capsule = new Capsule(p, v(0.25, 1, 0), 0.5);
  for (const hit of [
    tree.sphereIntersect(sphere),
    tree.capsuleIntersect(capsule),
  ]) {
    // r187 Octree.sphereIntersect floor/wall recording in scene-collision.test.ts.
    expect(hit.depth).toBeCloseTo(0.3905124837953327, 10);
    xyz(hit.normal, [0.6401843996644799, 0.7682212795973759, 0]);
  }
  xyz(p, [0.25, 0.2, 0]);
  xyz(capsule.axis.end, [0.25, 1, 0]);
  expect(tree.sphereIntersect(new F.Sphere(v(1, 1, 0), 0.5))).toBe(false);
  expect(tree.capsuleIntersect(new Capsule(v(1, 1), v(1, 2), 0.5))).toBe(false);
});

it("reports face, edge and tangent witnesses and culls back-facing capsule contacts", () => {
  const tree = new Octree(),
    tri = floor();
  const edge = v(0, 0.3, 5.4);
  for (const hit of [
    tree.triangleSphereIntersect(new F.Sphere(edge, 0.6), tri),
    tree.triangleCapsuleIntersect(new Capsule(edge, v(0, 2, 5.4), 0.6), tri),
  ]) {
    expect(hit.depth).toBeCloseTo(0.1);
    xyz(hit.point, [0, 0, 5]);
    xyz(hit.normal, [0, 0.6, 0.8]);
  }
  const center = v(0, 0.5, 0);
  expect(
    tree.triangleCapsuleIntersect(new Capsule(center, center, 0.5), tri).depth,
  ).toBe(0);
  xyz(
    tree.triangleSphereIntersect(new F.Sphere(center, 0.6), tri).point,
    [0, 0, 0],
  );
  expect(
    tree.triangleCapsuleIntersect(new Capsule(v(0, -1), v(0, -0.1), 0.5), tri),
  ).toBe(false);
  expect(tree.triangleCapsuleIntersect(new Capsule(edge, edge, 0.4), tri)).toBe(
    false,
  );
  expect(tree.triangleSphereIntersect(new F.Sphere(edge, 0.4), tri)).toBe(
    false,
  );
  expect(tree.triangleSphereIntersect(new F.Sphere(center, 0.1), tri)).toBe(
    false,
  );
});

it("matches recorded r187 triangle witnesses and order-sensitive box separations", () => {
  const reference = recorded(
    new URL("../../input/tests/static-box-query.test.ts", import.meta.url).href,
  );
  let state = 720184;
  const random = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const tree = new Octree();
  const faces = Array.from({ length: 36 }, (_, i) => {
    const x = Math.round(10 * random()),
      y = Math.round(7 * random()),
      z = Math.round(6 * random()),
      d = i % 2 ? -1 : 1;
    const t = new F.Triangle(
      v(x - 1, y, z),
      v(x + 2, y + d, z - (i % 3)),
      v(x + d, y - 1, z + 2),
    );
    tree.addTriangle(t);
    return t;
  });
  tree.build().build();
  for (let i = 0; i < 100; i++) {
    const min = v(12 * random() - 1, 9 * random() - 1, 8 * random() - 1),
      size = 0.1 + 2 * random();
    const box = new F.Box3(min, min.clone().addScalar(size)),
      saved = box.clone();
    const ref = reference("box " + i);
    const result = tree.boxIntersect(box);
    if (ref.correction)
      xyz(result.normal.multiplyScalar(result.depth), ref.correction);
    else expect(result).toBe(false);
    expect(box.equals(saved)).toBe(true);
    const candidates = tree.getBoxTriangles(box);
    for (const expected of ref.contacts) {
      const face = faces[expected.face];
      expect(candidates).toContain(face);
      const hit = tree.triangleBoxIntersect(box, face);
      xyz(hit.point, expected.point);
      xyz(hit.normal, expected.normal);
      expect(hit.depth).toBeCloseTo(expected.depth, 9);
    }
  }
  expect(tree.boxIntersect(new F.Box3())).toBe(false);
  const contact = new Octree()
    .addTriangle(floor())
    .build()
    .boxIntersect(new F.Box3(v(), v(1, 1, 1)));
  expect(contact.depth).toBe(0);
  xyz(contact.normal, [0, 0, 0]);
});
