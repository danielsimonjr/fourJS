import * as THREE from "three";
import { expect, it } from "vitest";
import { parseThreeObject } from "../src/three-object.js";
import { decodeThreeShapeGeometry } from "../src/three-shape.js";

const outline = new THREE.Shape();
outline.moveTo(-2, -2);
outline.lineTo(2, -2);
outline.lineTo(2, 2);
outline.lineTo(-2, 2);
outline.closePath();
const hole = new THREE.Path();
hole.moveTo(-0.6, -0.5);
hole.lineTo(-0.6, 0.5);
hole.lineTo(0.6, 0.5);
hole.lineTo(0.6, -0.5);
hole.closePath();
outline.holes.push(hole);
const curved = new THREE.Shape();
curved.moveTo(4, 0);
curved.quadraticCurveTo(4, -1, 5, -1);
curved.bezierCurveTo(6, -1, 7, -0.5, 7, 0);
curved.splineThru([new THREE.Vector2(6.5, 0.8), new THREE.Vector2(6, 1)]);
curved.absellipse(5, 1, 1, 0.4, 0, Math.PI, false, 0.15);
curved.closePath();
const path = new THREE.CubicBezierCurve3(
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(1, 2, 1),
  new THREE.Vector3(2, 1, 3),
  new THREE.Vector3(1, 0, 5),
);
it("preserves a narrow r187 ArcCurve sweep during shape import", () => {
  // Scaling the angle by this radius makes the tiny arc span two world units.
  const narrow = new THREE.Shape();
  const radius = 2 ** 53;
  const arc = new THREE.ArcCurve(-radius, 0, radius, 0, Number.EPSILON);
  narrow.add(arc);
  narrow.currentPoint.copy(arc.getPoint(1));
  narrow.lineTo(3, 2);
  narrow.lineTo(3, 0);
  narrow.closePath();
  const geometry = new THREE.ShapeGeometry(narrow, 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const asset = parseThreeObject(JSON.parse(JSON.stringify(mesh.toJSON())));
  try {
    const imported = asset.geometries.get(geometry.uuid)!.geometry;
    // Native triangulation skips collinear points when indexing the sampled contour.
    expect(imported.positions).toEqual(geometry.attributes.position.array);
  } finally {
    asset.dispose();
  }
});
const cases = [
  new THREE.ShapeGeometry([]),
  new THREE.ExtrudeGeometry([]),
  new THREE.ShapeGeometry([new THREE.Shape(), outline, new THREE.Shape()]),
  new THREE.ExtrudeGeometry([new THREE.Shape(), outline, new THREE.Shape()], {
    bevelEnabled: false,
  }),
  new THREE.ShapeGeometry([outline, curved], 5),
  new THREE.ExtrudeGeometry(outline, {
    depth: 2.3,
    steps: 3,
    bevelEnabled: false,
  }),
  new THREE.ExtrudeGeometry(outline, {
    depth: 1.6,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 3,
  }),
  new THREE.ExtrudeGeometry(outline, { steps: 7, extrudePath: path }),
  new THREE.ExtrudeGeometry(outline, {
    steps: 11,
    extrudePath: new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(6, 2, 1),
        new THREE.Vector3(3, 8, -1),
        new THREE.Vector3(-3, 6, 5),
        new THREE.Vector3(-4, -1, 2),
      ],
      true,
    ),
  }),
];
function keys(
  position: ArrayLike<number>,
  normal: ArrayLike<number>,
  uv: ArrayLike<number>,
) {
  const tuples = new Set<string>();
  for (let i = 0; i < uv.length / 2; i++) {
    const v = [
      position[3 * i],
      position[3 * i + 1],
      position[3 * i + 2],
      normal[3 * i],
      normal[3 * i + 1],
      normal[3 * i + 2],
      uv[2 * i],
      uv[2 * i + 1],
    ];
    tuples.add(v.map((x) => Math.round(x * 1000)).join(","));
  }
  return [...tuples].sort();
}
it.each(cases)(
  "reconstructs $type with real serialized Shape references",
  (geo) => {
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial()),
      doc = JSON.parse(JSON.stringify(mesh.toJSON())),
      ref = (new THREE.ObjectLoader().parse(structuredClone(doc)) as THREE.Mesh)
        .geometry,
      native = parseThreeObject(doc),
      g = native.geometries.get(geo.uuid)!.geometry;
    expect(g.groups).toEqual(ref.groups);
    expect(Boolean(g.indices)).toBe(Boolean(ref.index));
    const ours = keys(g.positions, g.normals!, g.uvs!),
      theirs = keys(
        ref.getAttribute("position").array,
        ref.getAttribute("normal").array,
        ref.getAttribute("uv").array,
      );
    expect(ours).toEqual(theirs);
    function area(
      p: ArrayLike<number>,
      indices: ArrayLike<number> | undefined,
      count: number,
    ) {
      let sum = 0;
      for (let i = 0; i < count; i += 3) {
        const vertex = (j: number) =>
          new THREE.Vector3().fromArray(p, (indices?.[j] ?? j) * 3);
        const a = vertex(i),
          b = vertex(i + 1),
          c = vertex(i + 2);
        sum += b.sub(a).cross(c.sub(a)).length() / 2;
      }
      return sum;
    }
    expect(area(g.positions, g.indices, g.drawCount)).toBeCloseTo(
      area(
        ref.getAttribute("position").array,
        ref.index?.array,
        ref.index?.count ?? ref.getAttribute("position").count,
      ),
      3,
    );
    native.dispose();
  },
);
it("rejects absent identifiers, invalid paths, profile arrays and excessive shape samples", () => {
  const make = (shape: Record<string, unknown>, segments = 2) =>
    decodeThreeShapeGeometry(
      { type: "ShapeGeometry", shapes: ["p"], curveSegments: segments },
      new Map([["p", shape]]),
    );
  for (const shape of [
    {},
    { curves: [null] },
    { curves: [{ type: "Other" }] },
    { curves: [{ type: "LineCurve", v1: [0, NaN] }] },
    { curves: [{ type: "SplineCurve", points: [] }] },
    { curves: [], holes: "bad" },
  ])
    expect(() => make(shape)).toThrow();
  expect(() => make({ curves: [{ type: "EllipseCurve" }] }, 1e8)).toThrow();
  expect(() =>
    decodeThreeShapeGeometry(
      { type: "ShapeGeometry", shapes: ["absent"] },
      new Map(),
    ),
  ).toThrow();
  expect(() =>
    decodeThreeShapeGeometry({ type: "ShapeGeometry" }, new Map()),
  ).toThrow();
});
