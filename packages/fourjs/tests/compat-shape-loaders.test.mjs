import { expect, it } from "vitest";
import * as T from "three";
import { ObjectLoader } from "../src/compat/loaders.js";
import {
  ShapeGeometry,
  ExtrudeGeometry,
  Shape,
  Path,
} from "../src/compat/shapes.js";

function fixture() {
  const panel = new T.Shape();
  panel.moveTo(0, 0).lineTo(0, 4).lineTo(4, 4).lineTo(4, 0);
  panel.closePath();
  const opening = new T.Path();
  opening.moveTo(1, 1).lineTo(2, 1).lineTo(2, 2).lineTo(1, 2);
  opening.closePath();
  panel.holes.push(opening);
  const mark = new T.Shape();
  mark.moveTo(5, 0).lineTo(5, 1).lineTo(6, 0);
  mark.closePath();
  const flat = new T.ShapeGeometry([panel, mark], 5);
  flat.name = "profile";
  flat.userData = { type: "cut" };
  const solid = new T.ExtrudeGeometry(panel, {
    depth: 2,
    steps: 2,
    bevelEnabled: false,
  });
  const root = new T.Group(),
    material = new T.MeshBasicMaterial();
  root.add(
    new T.Mesh(flat, material),
    new T.Mesh(solid, material),
    new T.Mesh(flat, material),
  );
  return JSON.parse(JSON.stringify(root.toJSON()));
}

// The native tessellator can choose a different diagonal for the same face.
function area(g) {
  const p = g.getAttribute("position");
  const vertex = (i) =>
    new T.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i) : i);
  let total = 0;
  for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
    total += new T.Triangle(vertex(i), vertex(i + 1), vertex(i + 2)).getArea();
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
  const source = fixture(),
    loader = new ObjectLoader(),
    reference = new T.ObjectLoader();
  const result = loader.parse(source),
    expected = reference.parse(source);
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
    const ref = expected.children[i].geometry;
    expect(area(g)).toBeCloseTo(area(ref));
    expect(g.groups).toEqual(ref.groups);
    expect(g.parameters.shapes.map((s) => s.uuid)).toEqual(
      ref.parameters.shapes.map((s) => s.uuid),
    );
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
  const reload = reference.parse(edited);
  expect(area(reload.children[0].geometry)).toBeCloseTo(16.5);
  expect(area(reload.children[1].geometry)).toBeCloseTo(64);
  release(result);
  release(expected);
  release(reload);
});

it("keeps curved path records, an elliptical opening and table object identity through parseShapes and parseGeometries", () => {
  const contour = new T.Shape();
  contour
    .moveTo(0, 0)
    .lineTo(0, 4)
    .quadraticCurveTo(2, 5, 4, 4)
    .bezierCurveTo(4.5, 3, 4.5, 1, 4, 0);
  contour.closePath();
  contour.autoClose = true;
  const hole = new T.Path();
  hole.absellipse(2, 2, 0.6, 0.5, 0, 2 * Math.PI, false, 0.3);
  contour.holes.push(hole);
  const geometry = new T.ShapeGeometry(contour, 8);
  const json = new T.Mesh(geometry, new T.MeshBasicMaterial()).toJSON();
  const loader = new ObjectLoader(),
    ref = new T.ObjectLoader();
  const table = loader.parseShapes(json.shapes),
    baseline = ref.parseShapes(json.shapes);
  const key = contour.uuid;
  expect(table[key].toJSON()).toEqual(baseline[key].toJSON());
  const surface = loader.parseGeometries(json.geometries, table)[geometry.uuid];
  const expected = ref.parseGeometries(json.geometries, baseline)[
    geometry.uuid
  ];
  expect(surface.parameters.shapes[0]).toBe(table[key]);
  expect(area(surface)).toBeCloseTo(area(expected), 4);
  surface.dispose();
  expected.dispose();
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
  const expected = new T.ExtrudeGeometry(
    new T.Shape().fromJSON({ ...contour, autoClose: false }),
  );
  expect(shapes[contour.uuid].autoClose).toBe(false);
  expect(solid.parameters.options).toEqual({});
  expect(area(solid)).toBeCloseTo(area(expected), 4);
  solid.dispose();
  expected.dispose();
});
