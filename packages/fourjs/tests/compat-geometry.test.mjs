import * as T from "three";
import * as F from "../src/compat/three.js";
import { expect, it } from "vitest";

function checkStreams(geometry, reference) {
  expect(geometry.type).toBe(reference.type);
  for (const [key, attribute] of Object.entries(reference.attributes)) {
    const src = geometry.getAttribute(key);
    expect(src.itemSize).toBe(attribute.itemSize);
    expect(src.count).toBe(attribute.count);
    let error = 0;
    for (let i = 0; i < attribute.array.length; i++)
      error = Math.max(error, Math.abs(src.array[i] - attribute.array[i]));
    expect(error, key).toBeLessThan(0.00001);
  }
  expect(geometry.groups).toEqual(reference.groups);
  expect(geometry.index?.count).toBe(reference.index?.count);
}
function checkCopy(g, ref) {
  checkStreams(g, ref);
  const clone = g.clone();
  expect(clone.getAttribute("position").array).not.toBe(
    g.getAttribute("position").array,
  );
  expect(clone.uuid).not.toBe(g.uuid);
  checkStreams(clone, ref);
  clone.dispose();
  g.dispose();
}
const solids = [
  [
    new T.BoxGeometry(1, 2, 4, 2, 1, 3),
    (data) => T.BoxGeometry.fromJSON(data),
    (g) => new T.BoxGeometry().copy(g),
  ],
  [
    new T.PlaneGeometry(2, 3, 3, 2),
    (data) => T.PlaneGeometry.fromJSON(data),
    (g) => new T.PlaneGeometry().copy(g),
  ],
  [
    new T.CircleGeometry(2, 8, 0.5, 3),
    (data) => T.CircleGeometry.fromJSON(data),
    (g) => new T.CircleGeometry().copy(g),
  ],
  [
    new T.SphereGeometry(1, 6, 4, 0, 4, 0.1, 2),
    (data) => T.SphereGeometry.fromJSON(data),
    (g) => new T.SphereGeometry().copy(g),
  ],
  [
    new T.RingGeometry(0.3, 1, 5, 2),
    (data) => T.RingGeometry.fromJSON(data),
    (g) => new T.RingGeometry().copy(g),
  ],
  [
    new T.CapsuleGeometry(1, 2, 3, 6, 2),
    (data) => T.CapsuleGeometry.fromJSON(data),
    (g) => new T.CapsuleGeometry().copy(g),
  ],
  [
    new T.CylinderGeometry(0.3, 1, 2, 8, 2, true),
    (data) => T.CylinderGeometry.fromJSON(data),
    (g) => new T.CylinderGeometry().copy(g),
  ],
  [
    new T.ConeGeometry(1, 2, 8, 2),
    (data) => T.ConeGeometry.fromJSON(data),
    (g) => new T.ConeGeometry().copy(g),
  ],
  [
    new T.LatheGeometry([new T.Vector2(1, -1), new T.Vector2(2, 1)], 8),
    (data) => T.LatheGeometry.fromJSON(data),
    (g) => new T.LatheGeometry().copy(g),
  ],
  [
    new T.TorusGeometry(1, 0.3, 6, 9, 3),
    (data) => T.TorusGeometry.fromJSON(data),
    (g) => new T.TorusGeometry().copy(g),
  ],
  [
    new T.TorusKnotGeometry(1, 0.3, 12, 7),
    (data) => T.TorusKnotGeometry.fromJSON(data),
    (g) => new T.TorusKnotGeometry().copy(g),
  ],
  [
    new T.PolyhedronGeometry([1, 0, 0, 0, 1, 0, 0, 0, 1], [0, 1, 2], 2, 1),
    (data) => T.PolyhedronGeometry.fromJSON(data),
    (g) => new T.PolyhedronGeometry().copy(g),
  ],
  [
    new T.TetrahedronGeometry(2, 1),
    (data) => T.TetrahedronGeometry.fromJSON(data),
    (g) => new T.TetrahedronGeometry().copy(g),
  ],
  [
    new T.IcosahedronGeometry(2, 1),
    (data) => T.IcosahedronGeometry.fromJSON(data),
    (g) => new T.IcosahedronGeometry().copy(g),
  ],
  [
    new T.OctahedronGeometry(2, 1),
    (data) => T.OctahedronGeometry.fromJSON(data),
    (g) => new T.OctahedronGeometry().copy(g),
  ],
  [
    new T.DodecahedronGeometry(2, 1),
    (data) => T.DodecahedronGeometry.fromJSON(data),
    (g) => new T.DodecahedronGeometry().copy(g),
  ],
];
const constructors = { ...F };
for (const [initial, read, copy] of solids) {
  it("restores parameters and copies streams for " + initial.type, () => {
    const data = JSON.parse(JSON.stringify(initial.toJSON()));
    const actual = constructors[data.type].fromJSON(data);
    const reference = copy(read(actual.toJSON()));
    expect(JSON.parse(JSON.stringify(actual.parameters))).toEqual(
      JSON.parse(JSON.stringify(initial.parameters)),
    );
    checkStreams(actual, initial);
    checkCopy(actual, reference);
  });
}

it("copies both line constructions without sharing the triangle input", () => {
  const a = new F.BoxGeometry(),
    b = new T.BoxGeometry();
  const edges = new T.EdgesGeometry(b, 20);
  const wire = new T.WireframeGeometry(b);
  checkCopy(new F.EdgesGeometry(a, 20), new T.EdgesGeometry().copy(edges));
  checkCopy(new F.WireframeGeometry(a), new T.WireframeGeometry().copy(wire));
  a.dispose();
});
it("round trips a swept 3D path", () => {
  const path = new T.LineCurve3(new T.Vector3(1, 0, 1), new T.Vector3(2, 3, 1));
  const reference = new T.TubeGeometry(path, 6, 0.4, 7);
  const actual = F.TubeGeometry.fromJSON(reference.toJSON());
  const restored = T.TubeGeometry.fromJSON(actual.toJSON());
  checkCopy(actual, new T.TubeGeometry().copy(restored));
});
it("round trips flat and extruded shape tables", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0, y: 2 },
    { x: 1, y: 0 },
  ];
  const shape = new F.Shape(points);
  const refShape = new T.Shape(points.map((p) => new T.Vector2(p.x, p.y)));
  shape.uuid = refShape.uuid;
  const table = { [shape.uuid]: shape },
    refs = { [shape.uuid]: refShape };
  const ref = new T.ShapeGeometry(refShape, 4);
  const flat = F.ShapeGeometry.fromJSON(ref.toJSON(), table);
  const again = T.ShapeGeometry.fromJSON(flat.toJSON(), refs);
  checkCopy(flat, new T.ShapeGeometry().copy(again));
  const solid = new T.ExtrudeGeometry(refShape, {
    bevelEnabled: false,
    depth: 1.5,
  });
  const raised = F.ExtrudeGeometry.fromJSON(solid.toJSON(), table);
  const result = T.ExtrudeGeometry.fromJSON(raised.toJSON(), refs);
  const copy = new T.ExtrudeGeometry().copy(result);
  // Cap triangulation may choose another starting corner.
  expect(raised.native.vertexCount).toBe(copy.attributes.position.count);
  expect(raised.groups).toEqual(copy.groups);
  const xyz = (p) =>
    Array.from({ length: p.count }, (_, i) =>
      [p.getX(i), p.getY(i), p.getZ(i)].join(","),
    ).sort();
  expect(xyz(raised.attributes.position)).toEqual(
    xyz(copy.attributes.position),
  );
  raised.dispose();
  expect(() => F.ShapeGeometry.fromJSON(ref.toJSON(), {})).toThrow();
  expect(() => F.ShapeGeometry.fromJSON({}, table)).toThrow();
});
it("tracks edited positions, attributes, wireframe storage, groups and disposal", () => {
  const g = new F.BufferGeometry();
  const xyz = new F.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3);
  const raw = xyz.clone();
  expect(raw).toBeInstanceOf(F.Float32BufferAttribute);
  expect(raw.array).not.toBe(xyz.array);
  g.setAttribute("position", xyz).setIndex([0, 1, 2]);
  g.addGroup(0, 3);
  g.setDrawRange(0, 3);
  g.name = "panel";
  g.userData.a = 1;
  const first = g.native;
  expect(g.getIndex().array).toBe(first.indices);
  expect(g.drawRange.count).toBe(3);
  expect(g.groups).toHaveLength(1);
  g.clearGroups();
  const edge = g.wireframe();
  expect(g.wireframe()).toBe(edge);
  xyz.setXYZ(1, 2, 0, 0).setXY(2, 0, 2);
  expect(g.wireframe()).not.toBe(edge);
  expect(edge.disposed).toBe(true);
  const color = new F.Float32BufferAttribute(new Float32Array(9), 3);
  g.setAttribute("color", color);
  g.setAttribute("extra", new F.Float32BufferAttribute([1, 2, 3], 1));
  expect(g.native.colors[3]).toBe(1);
  color.setXYZ(0, 1, 0.5, 0);
  expect(g.native.colors[1]).toBe(0.5);
  expect(g.clone().getAttribute("color").itemSize).toBe(3);
  expect(first.disposed).toBe(true);
  expect(g.hasAttribute("extra")).toBe(true);
  expect(g.native.getAttribute("extra").getX(2)).toBe(3);
  g.deleteAttribute("extra");
  expect(g.native.getAttribute("extra")).toBeUndefined();
  g.computeVertexNormals();
  g.normalizeNormals();
  const ref = new T.BufferGeometryLoader().parse(g.toJSON());
  expect(ref.attributes.normal.getZ(1)).toBe(1);
  const flat = g.toNonIndexed();
  expect(flat.toNonIndexed()).toBe(flat);
  expect(flat.toJSON().data.index).toBeUndefined();
  expect(
    new F.BufferAttribute(new Float32Array(4), 4)
      .setXYZW(0, 2, 3, 4, 5)
      .set([1, 2])
      .getW(0),
  ).toBe(5);
  g.setIndex(null);
  expect(g.getIndex()).toBeNull();
  expect(() => g.setIndex([-1])).toThrow();
  expect(() => g.setIndex(xyz)).toThrow();
  expect(() => g.setAttribute("uv", xyz)).toThrow();
  expect(() => g.setAttribute("__proto__", xyz)).toThrow();
  g.setAttribute("sample", new F.Float32BufferAttribute([1], 1));
  expect(() => g.native).toThrow();
  flat.dispose();
  g.dispose();
});

it("retains path commands, holes and the drawing cursor when closing curved contours", () => {
  for (const draw of [
    (p) => p.moveTo(0, 0).quadraticCurveTo(1, 0, 2, 1).lineTo(3, 5),
    (p) => p.moveTo(0, 0).bezierCurveTo(1, 0, 2, 0, 3, 1),
    (p) => p.moveTo(0, 0).lineTo(0, 1).lineTo(0, 0),
  ]) {
    const p = draw(new F.Path()),
      q = draw(new T.Path());
    p.closePath();
    q.closePath();
    expect(p.toJSON()).toEqual(q.toJSON());
  }
  const p = new F.Path();
  expect(p.closePath()).toBe(p);
  expect(() => F.ExtrudeGeometry.fromJSON({}, {})).toThrow(/Missing/);
  expect(() => F.ShapeGeometry.fromJSON({ shapes: ["missing"] }, {})).toThrow(
    /Unknown/,
  );
});
