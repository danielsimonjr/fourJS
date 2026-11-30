import { describe, it, expect } from "vitest";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import {
  createPrimitivePickable,
  PrimitivePickGeometry,
  pick,
  pickFromNode,
  type Pickable,
  type PickPrimitiveKind,
  type PrimitivePickOptions,
  type PickHit,
} from "../src/index.js";
function candidate(
  kind: PickPrimitiveKind,
  xyz: number[],
  options: PrimitivePickOptions = {},
  indices?: number[],
): Pickable {
  const positions = Float32Array.from(xyz);
  const lo = new Vector3(Infinity, Infinity, Infinity),
    hi = new Vector3(-Infinity, -Infinity, -Infinity),
    p = new Vector3();
  for (let i = 0; i < xyz.length; i += 3) {
    p.fromArray(positions, i);
    lo.min(p);
    hi.max(p);
  }
  return {
    node: new Group(),
    boundsMin: lo,
    boundsMax: hi,
    primitives: new PrimitivePickGeometry(
      kind,
      { positions, indices: indices ? Uint16Array.from(indices) : undefined },
      options,
    ),
  };
}
describe("point and line picking", () => {
  it("returns all point hits with source indices and nearest positions, sorted by world distance", () => {
    const c = candidate(
      "points",
      [0.25, 0, -8, 0.5, 0, -3, 2, 0, -1],
      { threshold: 0.75 },
      [2, 0, 1, 1],
    );
    const ray = new Group();
    const hits = pickFromNode(ray, [c]);
    expect(hits.map((h) => h.primitive!.index)).toEqual([1, 1, 0]);
    expect(hits[0].distance).toBe(3);
    expect(hits[0].point.toArray()).toEqual([0, 0, -3]);
    expect(hits[0].primitive!.pointOnPrimitive.toArray()).toEqual([0.5, 0, -3]);
    expect(hits[0].primitive!.distanceToRay).toBe(0.5);
    const first = hits[0];
    pickFromNode(ray, [c], hits);
    expect(hits[0]).toBe(first);
    expect(
      pickFromNode(ray, [candidate("points", [1, 0, -3], { threshold: 1 })]),
    ).toHaveLength(0);
    const camera = new OrthographicCamera({ near: 1, far: 100 });
    expect(pick(camera, 0, 0, [c])[0].distance).toBeCloseTo(2);
  });
  it("distinguishes disjoint, strip and loop segments and honors the stream draw range", () => {
    const xyz = [-3, 0, -2, -3, 3, -2, 3, 3, -2, 3, 0, -2],
      ray = new Group();
    for (const kind of ["line-strip", "line-segments"] as const)
      expect(
        pickFromNode(ray, [candidate(kind, xyz, { threshold: 0.1 })]),
      ).toHaveLength(0);
    const [hit] = pickFromNode(ray, [
      candidate(
        "line-loop",
        xyz,
        { start: 1, threshold: 0.1 },
        [2, 0, 1, 2, 3],
      ),
    ]);
    expect(hit.primitive!.index).toBe(4);
    expect([hit.primitive!.vertexA, hit.primitive!.vertexB]).toEqual([3, 0]);
  });
  it("retains indexed segment offsets, surface locations, clipping distances and exact threshold contact", () => {
    const c = candidate(
        "line-segments",
        [0.5, -2, -5, 0.5, 2, -5, 4, 0, -8, 5, 0, -8],
        { start: 2, count: 2, near: 5, far: 5, threshold: 0.5 },
        [2, 3, 1, 0],
      ),
      ray = new Group();
    const [hit] = pickFromNode(ray, [c]);
    expect([
      hit.distance,
      hit.primitive!.index,
      hit.primitive!.vertexA,
      hit.primitive!.vertexB,
    ]).toEqual([5, 2, 1, 0]);
    expect(hit.point.toArray()).toEqual([0.5, 0, -5]);
    expect(hit.primitive!.pointOnRay.toArray()).toEqual([0, 0, -5]);
    for (const options of [{ near: 6 }, { far: 4 }, { start: 3 }, { count: 0 }])
      expect(
        pickFromNode(ray, [
          candidate("line-segments", [0, 0, -5, 0, 1, -5], options),
        ]),
      ).toHaveLength(0);
  });
  it("applies the tolerance in world space under reflected, nonuniform and collapsed parent transforms", () => {
    const c = candidate("points", [0.25, 2, -1]),
      parent = new Group(),
      ray = new Group();
    parent.add(c.node);
    parent.transform.scale.set(-3, 0.1, 6);
    expect(pickFromNode(ray, [c])[0].primitive!.distanceToRay).toBeCloseTo(
      Math.hypot(0.75, 0.2),
    );
    parent.transform.scale.set(-5, 0.1, 6);
    expect(pickFromNode(ray, [c])).toHaveLength(0);
    parent.transform.scale.set(0, 0, 6);
    expect(pickFromNode(ray, [c])[0].distance).toBe(6);
    c.node.hitTestMode = "gpu";
    expect(pickFromNode(ray, [c])).toHaveLength(0);
  });
  it("composes default-mode alpha at the closest source position and keeps explicit bounds and geometry selection", () => {
    const c = candidate("line-segments", [-1, 0, -3, 1, 0, -3]),
      ray = new Group();
    c.alphaMask = { width: 1, height: 1, data: new Uint8Array(4) };
    expect(pickFromNode(ray, [c])).toHaveLength(0);
    c.alphaMask.data[3] = 255;
    expect(pickFromNode(ray, [c])).toHaveLength(1);
    c.node.hitTestMode = "geometry";
    c.alphaMask.data[3] = 0;
    expect(pickFromNode(ray, [c])[0].primitive).toBeDefined();
    const out: PickHit[] = [];
    c.node.hitTestMode = "bounds";
    expect(pickFromNode(ray, [c], out)[0].primitive).toBeUndefined();
    const p = candidate("points", [0, 0, -2]);
    p.alphaMask = c.alphaMask;
    expect(pickFromNode(ray, [p])).toHaveLength(0);
  });
  it("derives native mode and bounds, rejecting invalid ranges", () => {
    const positions = Float32Array.of(0, 0, -2, 0, 1, -2),
      geometry = {
        mode: "points",
        positions,
        computeBounds: () => ({
          min: new Vector3(0, 0, -2),
          max: new Vector3(0, 1, -2),
        }),
      };
    const n = Object.assign(new Group(), { geometry });
    expect(createPrimitivePickable(n).primitives.kind).toBe("points");
    geometry.mode = "lines";
    expect(createPrimitivePickable(n).primitives.kind).toBe("line-segments");
    geometry.mode = "triangles";
    expect(() => createPrimitivePickable(n)).toThrow();
    expect(
      createPrimitivePickable(n, { kind: "line-loop" }).primitives.kind,
    ).toBe("line-loop");
    for (const options of [
      { threshold: -1 },
      { threshold: NaN },
      { near: -1 },
      { near: Infinity },
      { far: NaN },
      { start: -1 },
      { start: 0.2 },
      { count: -2 },
      { count: 0.5 },
    ])
      expect(
        () => new PrimitivePickGeometry("points", geometry, options),
      ).toThrow();
  });
});

it("intersects live geometry draw ranges with the caller's pick interval", () => {
  const node = Object.assign(new Group(), {
    geometry: {
      mode: "points",
      positions: Float32Array.of(0, 0, -3, 0, 0, -2, 0, 0, -1),
      indices: Uint16Array.of(2, 1, 0, 2),
      drawRange: { start: 0, count: 2 },
      computeBounds: () => ({
        min: new Vector3(0, 0, -3),
        max: new Vector3(0, 0, -1),
      }),
    },
  });
  const points = createPrimitivePickable(node, { start: 1, count: 2 });
  const ray = new Group();
  const ids = () => pickFromNode(ray, [points]).map((h) => h.primitive!.index);
  expect(ids()).toEqual([1]);
  Object.assign(node.geometry.drawRange, { start: 2, count: Infinity });
  expect(ids()).toEqual([0]);
  node.geometry.drawRange.count = 0;
  expect(ids()).toEqual([]);
  node.geometry.drawRange.count = 1.5;
  expect(ids).toThrow(RangeError);
});
it("closes a line loop at the first vertex of the current geometry range", () => {
  const g = {
    mode: "lines",
    positions: Float32Array.of(
      9,
      9,
      -2,
      -3,
      0,
      -2,
      -3,
      3,
      -2,
      3,
      3,
      -2,
      3,
      0,
      -2,
    ),
    drawRange: { start: 1, count: 4 },
    computeBounds: () => ({
      min: new Vector3(-3, 0, -2),
      max: new Vector3(9, 9, -2),
    }),
  };
  const node = Object.assign(new Group(), { geometry: g });
  const line = createPrimitivePickable(node, {
    kind: "line-loop",
    threshold: 0.1,
  });
  const hits = pickFromNode(new Group(), [line]);
  expect(hits.map((h) => [h.primitive!.vertexA, h.primitive!.vertexB])).toEqual(
    [[4, 1]],
  );
  g.drawRange.count = 2;
  expect(pickFromNode(new Group(), [line])).toHaveLength(0);
});
