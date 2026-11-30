import { Ray, Vector3 } from "@fourjs/math";
import { Ray as ThreeRay, Vector3 as ThreeVector } from "three";
import { ConvexHull as ThreeHull } from "three/addons/math/ConvexHull.js";
import { ConvexGeometry as ThreeGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { expect, describe, it } from "vitest";
import { ConvexHull, convexGeometry, type Point3D } from "../src/index.js";

const point = (x = 0, y = 0, z = 0): Point3D => ({ x, y, z });
const ref = (p: Point3D) => new ThreeVector(p.x, p.y, p.z);
const cube: Point3D[] = [];
for (const x of [-1, 1])
  for (const y of [-1, 1]) for (const z of [-1, 1]) cube.push(point(x, y, z));
function metrics(values: ArrayLike<number>) {
  let area = 0,
    volume = 0;
  for (let i = 0; i < values.length; i += 9) {
    const vertex = (k: number) =>
      new ThreeVector(values[i + k], values[i + k + 1], values[i + k + 2]);
    const a = vertex(0),
      b = vertex(3),
      c = vertex(6);
    volume += a.dot(b.clone().cross(c)) / 6;
    area += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return { area, volume };
}

describe("native 3D convex hull construction", () => {
  it("triangulates a cube with outward flat normals and no inner, duplicate or face-interior vertices", () => {
    const inputs = [
      point(),
      point(0, 0, 1),
      ...cube,
      point(0, -1, -1),
      cube[1],
    ];
    const hull = new ConvexHull(inputs);
    expect(hull.faces).toHaveLength(12);
    expect(new Set(hull.faces.flatMap((f) => [f.a, f.b, f.c])).size).toBe(8);
    const mesh = convexGeometry(hull);
    expect(metrics(mesh.positions).area).toBeCloseTo(24);
    expect(metrics(mesh.positions).volume).toBeCloseTo(8);
    for (let i = 0; i < mesh.positions.length; i += 9) {
      const read = (offset: number) =>
        new ThreeVector().fromArray(mesh.positions, i + offset);
      const a = read(0),
        expected = read(3).sub(a).cross(read(6).sub(a)).normalize();
      for (const delta of [0, 3, 6])
        expect(
          new ThreeVector()
            .fromArray(mesh.normals!, i + delta)
            .distanceTo(expected),
        ).toBeLessThan(1e-6);
    }
    expect(hull.containsPoint(point(1, 1, 1))).toBe(true);
    expect(hull.containsPoint(point(1 + 1e-8, 0, 0))).toBe(false);
    expect(hull.containsPoint(point(NaN))).toBe(false);
    expect(mesh.computeBounds().min.toArray()).toEqual([-1, -1, -1]);
    expect(mesh.computeBounds().max.toArray()).toEqual([1, 1, 1]);
  });

  it("matches r187 area, signed volume, extreme vertices and containment on irregular point clouds", () => {
    let seed = 9187;
    const value = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 2 ** 32) * 2 - 1;
    };
    for (let trial = 0; trial < 5; trial++) {
      const cloud = Array.from({ length: 90 }, () =>
        point(2 * value(), value() + 0.15, 0.6 * value()),
      );
      const vs = cloud.map(ref),
        expected = new ThreeHull().setFromPoints(vs),
        referenceMesh = new ThreeGeometry(vs);
      const hull = new ConvexHull(cloud),
        mesh = convexGeometry(cloud);
      const actual = metrics(mesh.positions),
        expectedMetrics = metrics(referenceMesh.getAttribute("position").array);
      expect(actual.volume).toBeCloseTo(expectedMetrics.volume, 6);
      expect(actual.area).toBeCloseTo(expectedMetrics.area, 6);
      const vertices = new Set(
        hull.faces
          .flatMap((f) => [f.a, f.b, f.c])
          .map((p) => ref(p).toArray().join(",")),
      );
      const expectedVertices = new Set(
        expected.faces.flatMap((f) =>
          [0, 1, 2].map((i) => f.getEdge(i).head().point.toArray().join(",")),
        ),
      );
      expect(vertices).toEqual(expectedVertices);
      const edges = new Map<string, number>();
      for (const f of hull.faces) {
        const ids = [f.a, f.b, f.c].map((v) => ref(v).toArray().join(","));
        for (let i = 0; i < 3; i++) {
          const key = [ids[i], ids[(i + 1) % 3]].sort().join("/");
          edges.set(key, (edges.get(key) ?? 0) + 1);
        }
      }
      expect([...edges.values()].every((n) => n === 2)).toBe(true);
      for (const p of cloud) expect(hull.containsPoint(p)).toBe(true);
      for (let i = 0; i < 200; i++) {
        const p = point(2 * value(), value(), value());
        expect(hull.containsPoint(p)).toBe(expected.containsPoint(ref(p)));
      }
      referenceMesh.dispose();
    }
  });

  it("snapshots source data and accepts translated or uniformly rescaled hulls", () => {
    for (const [scale, shift] of [
      [1e-240, 0],
      [1e240, 0],
      [1, 1e14],
      [1e308, 0],
    ]) {
      const cloud = cube.map((p) => ({
        x: p.x * scale + shift,
        y: p.y * scale + shift,
        z: p.z * scale + shift,
      }));
      const hull = new ConvexHull(cloud);
      expect(hull.faces).toHaveLength(12);
      cloud[0].x = 0;
      expect(hull.containsPoint(point(shift, shift, shift))).toBe(true);
      expect(
        hull.containsPoint(point(1.25 * scale + shift, shift, shift)),
      ).toBe(false);
      expect(
        hull.containsPoint(point(shift - scale, shift - scale, shift - scale)),
      ).toBe(true);
    }
  });

  it("rejects missing volume and invalid coordinates", () => {
    const tetra = [point(), point(1), point(0, 1), point(0, 0, 1)];
    expect(new ConvexHull(tetra).faces).toHaveLength(4);
    for (const points of [
      [],
      [point(), point(), point(), point()],
      [point(2), point(2), point(2), point(2)],
      [point(), point(1), point(2), point(3)],
      [point(), point(1), point(0, 1), point(1, 1)],
      [...tetra, point(Infinity)],
    ])
      expect(() => convexGeometry(points)).toThrow(/noncoplanar finite points/);
  });
});

it("keeps opposite half-edges, outward normals and the Qhull volume for a nearly coplanar cap", () => {
  // Reduced from the positive half of a plane-clipped point cloud. The two
  // nearby vertices delimit a very narrow triangle on the clipping plane.
  const points = [
    point(-0.5953042944971965, 0.26105595132212245, 0.25667082206065495),
    point(-0.30898147837528034, 0.534466087315879, 0.8602271208291997),
    point(-0.3088044739568137, 0.5345284151101705, 0.8603692442401586),
    point(0.822451904173096, 0.007307911573784673, -0.23516670714040946),
    point(0.49777806105378897, -0.17660556525315324, -0.6465174731250467),
    point(-0.9229055889882147, -0.9533746624365449, 0.5121437557972968),
    point(0.08668841514736414, -0.49364088801667094, 0.8730099964886904),
  ];
  for (let start = 0; start < points.length; start++) {
    const order = points.slice(start).concat(points.slice(0, start));
    for (const cloud of [order, [...order].reverse()]) {
      const hull = new ConvexHull(cloud),
        faces = hull.faces;
      expect(faces).toHaveLength(10);
      expect(cloud.every((p) => hull.containsPoint(p))).toBe(true);
      const ids = new Map(
        faces.flatMap((f) => [f.a, f.b, f.c]).map((p, i) => [p, i]),
      );
      const directed = new Set<string>();
      let volume = 0;
      for (const { a, b, c, normal } of faces) {
        for (const [u, v] of [
          [a, b],
          [b, c],
          [c, a],
        ]) {
          const key = ids.get(u) + "," + ids.get(v);
          expect(directed.has(key)).toBe(false);
          directed.add(key);
        }
        const center = point(
          (a.x + b.x + c.x) / 3,
          (a.y + b.y + c.y) / 3,
          (a.z + b.z + c.z) / 3,
        );
        expect(
          hull.containsPoint(
            point(
              center.x + normal.x * 1e-8,
              center.y + normal.y * 1e-8,
              center.z + normal.z * 1e-8,
            ),
          ),
        ).toBe(false);
        volume +=
          (a.x * (b.y * c.z - b.z * c.y) +
            a.y * (b.z * c.x - b.x * c.z) +
            a.z * (b.x * c.y - b.y * c.x)) /
          6;
      }
      for (const edge of directed)
        expect(directed.has(edge.split(",").reverse().join(","))).toBe(true);
      // Independent scipy.spatial.ConvexHull result for these binary64 points.
      expect(volume).toBeCloseTo(0.68706093172352, 13);
    }
  }
});

it("preserves exact face membership for subnormal coordinates and mixed exponent ranges", () => {
  const tiny = Number.MIN_VALUE;
  for (const scale of [tiny, 1]) {
    const points = cube.map((p) =>
      point(p.x * scale, p.y * scale, p.z * scale),
    );
    const interior = point(tiny, 0, scale);
    const hull = new ConvexHull([...points, interior]);
    expect(hull.faces).toHaveLength(12);
    expect(hull.containsPoint(interior)).toBe(true);
    expect(hull.containsPoint(point(0, 0, scale * 2))).toBe(false);
  }
});

it("clips rays against the hull and matches r187 for inside and outside origins", () => {
  const hull = new ConvexHull(cube);
  const reference = new ThreeHull().setFromPoints(cube.map(ref));
  const target = new Vector3();
  for (let i = 0; i < 160; i++) {
    const origin = new Vector3(
      Math.cos(i) * 2,
      Math.sin(i * 2),
      Math.cos(i * 3),
    );
    const direction = new Vector3(
      Math.sin(i + 1),
      Math.cos(i),
      Math.cos(i * 5),
    );
    const ray = new Ray(origin, direction);
    const expected = reference.intersectRay(
      new ThreeRay(ref(origin), ref(direction)),
      new ThreeVector(),
    );
    expect(hull.intersectsRay(ray)).toBe(expected !== null);
    const actual = hull.intersectRay(ray, target);
    if (expected) expect(ref(actual!).distanceTo(expected)).toBeLessThan(1e-10);
    else expect(actual).toBeNull();
  }
  for (const d of [
    new Vector3(1, 0, 0),
    new Vector3(-1, 0, 0),
    new Vector3(0, 1, 0),
  ]) {
    expect(
      hull.intersectRay(new Ray(new Vector3(1, 0, 0), d), target)?.toArray(),
    ).toEqual([1, 0, 0]);
  }
  expect(hull.intersectsRay(new Ray(new Vector3(1, 0, 0), new Vector3()))).toBe(
    false,
  );
  target.set(4, 5, 6);
  expect(
    hull.intersectRay(
      new Ray(new Vector3(2, 0, 0), new Vector3(0, 1, 0)),
      target,
    ),
  ).toBeNull();
  expect(target.toArray()).toEqual([4, 5, 6]);
});

it("finds representable exit points even when the ray parameter exceeds double precision range", () => {
  const size = 1e308;
  const hull = new ConvexHull(
    cube.map(({ x, y, z }) => point(x * size, y * size, z * size)),
  );
  const target = new Vector3();
  const ray = new Ray(
    new Vector3(9e307, 0, 0),
    new Vector3(-Number.MIN_VALUE, 0, 0),
  );
  expect(hull.intersectsRay(ray)).toBe(true);
  expect(hull.intersectRay(ray, target)).toBe(target);
  expect(target.x / size).toBeCloseTo(-1, 14);
  expect([target.y, target.z]).toEqual([0, 0]);
});
