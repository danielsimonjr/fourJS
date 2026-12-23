import * as F from "../src/compat/three.js";
import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const recording = recorded(import.meta.url);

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
/** The JSON written for a restored geometry, under the identifier it came from. */
const rewritten = (geometry, { uuid }) =>
  JSON.parse(JSON.stringify({ ...geometry.toJSON(), uuid }));
const solids = recording("solids");
const constructors = { ...F };
for (const initial of solids) {
  it("restores parameters and copies streams for " + initial.type, () => {
    const actual = constructors[initial.type].fromJSON(initial.json);
    expect(rewritten(actual, initial.json)).toEqual(initial.json);
    checkCopy(actual, initial);
  });
}

it("copies both line constructions without sharing the triangle input", () => {
  const a = new F.BoxGeometry();
  checkCopy(new F.EdgesGeometry(a, 20), recording("edges"));
  checkCopy(new F.WireframeGeometry(a), recording("wireframe"));
  a.dispose();
});
it("round trips a swept 3D path", () => {
  const reference = recording("tube");
  const actual = F.TubeGeometry.fromJSON(reference.json);
  expect(rewritten(actual, reference.json)).toEqual(reference.json);
  checkCopy(actual, reference);
});
it("round trips flat and extruded shape tables", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0, y: 2 },
    { x: 1, y: 0 },
  ];
  const shape = new F.Shape(points);
  const ref = recording("shape");
  [shape.uuid] = ref.json.shapes;
  const table = { [shape.uuid]: shape };
  const flat = F.ShapeGeometry.fromJSON(ref.json, table);
  expect(rewritten(flat, ref.json)).toEqual(ref.json);
  checkCopy(flat, ref);
  const solid = recording("extrusion");
  const raised = F.ExtrudeGeometry.fromJSON(solid.json, table);
  expect(rewritten(raised, solid.json)).toEqual(solid.json);
  // Cap triangulation may choose another starting corner.
  expect(raised.native.vertexCount).toBe(solid.attributes.position.count);
  expect(raised.groups).toEqual(solid.groups);
  const xyz = ({ array, count }) =>
    Array.from({ length: count }, (_, i) =>
      array.slice(i * 3, i * 3 + 3).join(","),
    ).sort((a, b) => a.localeCompare(b));
  expect(xyz(raised.attributes.position)).toEqual(
    xyz(solid.attributes.position),
  );
  raised.dispose();
  expect(() => F.ShapeGeometry.fromJSON(ref.json, {})).toThrow();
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
  const { normal } = g.toJSON().data.attributes;
  expect(normal).toMatchObject({ itemSize: 3, type: "Float32Array" });
  expect(normal.array[5]).toBe(1);
  const read = readByThree(recording, "computed normals", {
    ...g.toJSON(),
    uuid: "panel",
  });
  expect(read.normal[5]).toBe(1);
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
  const r187 = recording.inOrder("retains path commands, holes and");

  for (const draw of [
    (p) => p.moveTo(0, 0).quadraticCurveTo(1, 0, 2, 1).lineTo(3, 5),
    (p) => p.moveTo(0, 0).bezierCurveTo(1, 0, 2, 0, 3, 1),
    (p) => p.moveTo(0, 0).lineTo(0, 1).lineTo(0, 0),
  ]) {
    const p = draw(new F.Path());
    p.closePath();
    expect(p.toJSON()).toEqual(r187("toJSON"));
  }
  const p = new F.Path();
  expect(p.closePath()).toBe(p);
  expect(() => F.ExtrudeGeometry.fromJSON({}, {})).toThrow(/Missing/);
  expect(() => F.ShapeGeometry.fromJSON({ shapes: ["missing"] }, {})).toThrow(
    /Unknown/,
  );
});
