import { expect, it } from "vitest";
import { ObjectLoader } from "../src/compat/loaders.js";
import {
  ShapeGeometry,
  ExtrudeGeometry,
  Shape,
  Path,
} from "../src/compat/shapes.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const recording = recorded(import.meta.url);

/** Serialized r187 group: two flat meshes and an extrusion of one contour. */
const fixture = () => recording("cut profile");

// The native tessellator can choose a different diagonal for the same face.
function area(g) {
  const p = g.getAttribute("position");
  const vertex = (i) => {
    const k = g.index ? g.index.getX(i) : i;
    return [p.getX(k), p.getY(k), p.getZ(k)];
  };
  let total = 0;
  for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
    const [a, b, c] = [vertex(i), vertex(i + 1), vertex(i + 2)];
    const [ux, uy, uz] = b.map((v, axis) => v - a[axis]);
    const [vx, vy, vz] = c.map((v, axis) => v - a[axis]);
    total +=
      Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return total;
}
function release(root) {
  for (const mesh of root.children) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}

it("links a shared, editable contour across r187 flat and extruded geometries with holes", () => {
  const r187 = recording.inOrder("cut profile meshes");
  const source = fixture(),
    loader = new ObjectLoader();
  const result = loader.parse(source);
  const [flat, solid, copy] = result.children.map((node) => node.geometry);
  expect(flat).toBeInstanceOf(ShapeGeometry);
  expect(solid).toBeInstanceOf(ExtrudeGeometry);
  expect(copy).toBe(flat);
  expect(flat.name).toBe("profile");
  expect(flat.userData).toEqual({ type: "cut" });
  const panel = flat.parameters.shapes[0];
  expect(panel).toBeInstanceOf(Shape);
  expect(panel.holes[0]).toBeInstanceOf(Path);
  expect(panel).toBe(solid.parameters.shapes[0]);
  expect(panel.currentPoint.toArray()).toEqual([4, 0]);
  expect(area(flat)).toBeCloseTo(15.5);
  expect(area(solid)).toBeCloseTo(70);
  for (const [i, g] of [flat, solid].entries()) {
    expect(area(g)).toBeCloseTo(r187("area"));
    expect(g.groups).toEqual(r187("groups"));
    expect(g.parameters.shapes.map((s) => s.uuid)).toEqual(r187("shapes"));
  }
  const output = result.toJSON();
  expect(output.shapes).toEqual(source.shapes);
  expect(output.geometries).toEqual(source.geometries);
  panel.holes[0].curves[0].v1[0] = 0.75;
  expect(source.shapes[0].holes[0].curves[0].v1[0]).toBe(1);
  expect(solid.parameters.shapes[0].holes[0].curves[0].v1[0]).toBe(0.75);
  panel.holes.length = 0;
  const edited = result.toJSON();
  expect(edited.shapes).toHaveLength(2);
  const { areas } = readByThree(recording, "contour without its hole", edited);
  expect(areas[0]).toBeCloseTo(16.5);
  expect(areas[1]).toBeCloseTo(64);
  const reload = loader.parse(edited);
  expect(area(reload.children[0].geometry)).toBeCloseTo(16.5);
  expect(area(reload.children[1].geometry)).toBeCloseTo(64);
  release(result);
  release(reload);
});

it("keeps curved path records, an elliptical opening and table object identity through parseShapes and parseGeometries", () => {
  const r187 = recording.inOrder("curved contour");
  const json = r187("curved contour");
  const loader = new ObjectLoader();
  const table = loader.parseShapes(json.shapes);
  const [{ uuid: key }] = json.shapes,
    [{ uuid }] = json.geometries;
  expect(table[key].toJSON()).toEqual(r187("toJSON"));
  const surface = loader.parseGeometries(json.geometries, table)[uuid];
  expect(surface.parameters.shapes[0]).toBe(table[key]);
  expect(area(surface)).toBeCloseTo(r187("area"), 4);
  surface.dispose();
});

it("rejects ambiguous, missing or invalid contours and keeps UUID lookup independent from inherited keys", () => {
  const loader = new ObjectLoader(),
    json = fixture();
  const first = json.shapes[0];
  const table = loader.parseShapes([{ ...first, uuid: "__proto__" }]);
  expect(table.__proto__).toBeInstanceOf(Shape);
  expect(Object.getPrototypeOf(table)).toBeNull();
  expect(() => loader.parseShapes([first, first])).toThrow(/Duplicate/);
  expect(() =>
    loader.parseShapes([{ ...first, curves: [{ type: "CustomCurve" }] }]),
  ).toThrow(/Unsupported/);
  expect(() => loader.parseGeometries(json.geometries)).toThrow(
    /Missing shape/,
  );
  expect(() =>
    loader.parseGeometries([{ type: "ShapeGeometry", uuid: "shape" }]),
  ).toThrow(/identifiers/);
  expect(() => loader.parse({ ...json, skeletons: [{ uuid: "rig" }] })).toThrow(
    /skeletons/,
  );
  expect(loader.parseShapes()).toEqual({});
  expect(loader.parseGeometries()).toEqual({});
});

it("uses default path closure and extrusion settings when optional fields are omitted", () => {
  const loader = new ObjectLoader();
  const contour = fixture().shapes[1];
  delete contour.autoClose;
  const shapes = loader.parseShapes([contour]);
  const { solid } = loader.parseGeometries(
    [{ uuid: "solid", type: "ExtrudeGeometry", shapes: [contour.uuid] }],
    shapes,
  );
  expect(shapes[contour.uuid].autoClose).toBe(false);
  expect(solid.parameters.options).toEqual({});
  expect(area(solid)).toBeCloseTo(recording("default extrusion area"), 4);
  solid.dispose();
});
