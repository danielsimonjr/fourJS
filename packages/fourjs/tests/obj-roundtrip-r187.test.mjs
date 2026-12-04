import { expect, it } from "vitest";
import * as T from "three";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { createObjLoader } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, Renderable } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { instantiateObj } from "../src/obj-import.js";
import { exportMeshSceneObj } from "../src/obj-scene.js";

/**
 * Write-then-read round trip for OBJ (#1408d).
 *
 * The scene is written by the native `exportMeshSceneObj` and by the real
 * r187 add-on `OBJExporter.parse`, then read back by the native
 * `createObjLoader()` and by r187 `OBJLoader.parse`. Every row names the
 * compared fields — vertex count and each of the three positions — and is
 * checked against an arithmetic oracle computed in this file, so two readers
 * agreeing on a wrong file cannot pass.
 *
 * Seven divergences are asserted on both sides and quoted from the pinned
 * `three@0.187.0` add-ons rather than papered over: draw ranges in
 * `parseMesh`/`parseLine`, mirrored mesh winding, the single-`p` point
 * record, unnamed mesh `usemtl`, missing `mtllib`, line export without
 * `usemtl`, and line `vt`/`l` uv handling where only `addFace` sets
 * `hasUVIndices`.
 */

/**
 * The shared scene: one asymmetric triangle under a parent that is rotated
 * about an off-axis, scaled by three different factors and translated. Nothing
 * is axis aligned, so a transposed rotation, a swapped corner or a dropped
 * scale component all change the numbers.
 */
const AXIS = [0.36, -0.48, 0.8];
const ANGLE = 0.7;
const SCALE = [1.5, 0.75, 2];
const TRANSLATION = [0.4, -1.25, 2.5];
const LOCAL = [0.3, 0.2, 0.1, 1.1, -0.2, 0.4, -0.5, 1.3, 0.25];
const NORMALS = [0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8];
const UVS = [-0.25, 0.125, 1.25, 0.5, 0.75, -0.5];

/** The rotation the scene is authored with, as a unit quaternion. */
const QUATERNION = (() => {
  const length = Math.hypot(...AXIS);
  const s = Math.sin(ANGLE / 2) / length;
  return [AXIS[0] * s, AXIS[1] * s, AXIS[2] * s, Math.cos(ANGLE / 2)];
})();

/**
 * Rotates `(x, y, z)` by the authored quaternion, written here from the
 * rotation-matrix form instead of going through a fourJS or r187 matrix class.
 */
function rotate(x, y, z) {
  const [qx, qy, qz, qw] = QUATERNION;
  const xx = qx * qx,
    yy = qy * qy,
    zz = qz * qz;
  const xy = qx * qy,
    xz = qx * qz,
    yz = qy * qz;
  const wx = qw * qx,
    wy = qw * qy,
    wz = qw * qz;
  return [
    (1 - 2 * (yy + zz)) * x + 2 * (xy - wz) * y + 2 * (xz + wy) * z,
    2 * (xy + wz) * x + (1 - 2 * (xx + zz)) * y + 2 * (yz - wx) * z,
    2 * (xz - wy) * x + 2 * (yz + wx) * y + (1 - 2 * (xx + yy)) * z,
  ];
}

/** The oracle position: `translation + R · (scale ⊙ v)`. */
function worldPosition(x, y, z) {
  const rotated = rotate(
    Math.fround(x) * SCALE[0],
    Math.fround(y) * SCALE[1],
    Math.fround(z) * SCALE[2],
  );
  return [
    rotated[0] + TRANSLATION[0],
    rotated[1] + TRANSLATION[1],
    rotated[2] + TRANSLATION[2],
  ];
}

/**
 * The oracle world normal. For `M = R · S` with diagonal `S`, the inverse
 * transpose is `R · S⁻¹`, so a local `n` becomes `normalize(R · (n / s))`.
 */
function worldNormal(x, y, z) {
  const rotated = rotate(
    Math.fround(x) / SCALE[0],
    Math.fround(y) / SCALE[1],
    Math.fround(z) / SCALE[2],
  );
  const length = Math.hypot(...rotated);
  return rotated.map((value) => value / length);
}

/** The three world positions the shared scene must serialise, corner by corner. */
const WORLD = [
  worldPosition(LOCAL[0], LOCAL[1], LOCAL[2]),
  worldPosition(LOCAL[3], LOCAL[4], LOCAL[5]),
  worldPosition(LOCAL[6], LOCAL[7], LOCAL[8]),
];
/** Both engines store vertex attributes as float32. */
const WORLD_FLOAT32 = WORLD.flat().map(Math.fround);
/** The shared authored normal, transformed and normalised, per corner. */
const WORLD_NORMAL = worldNormal(NORMALS[0], NORMALS[1], NORMALS[2]);
/** `-0` and `0` are different to `toEqual`, so expectations normalise it away. */
const normaliseZero = (values) =>
  values.map((value) => (value === 0 ? 0 : value));

/**
 * Compares two number lists within `tolerance`. Used where a value is a
 * normalised direction, whose float32 rounding is a few ulps of the unit
 * length; positions are compared exactly.
 */
function expectSameNumbers(actual, expected, tolerance = 1e-7) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) =>
    expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(tolerance),
  );
}

/** The `v ` records of an OBJ text, as number triples. */
function vertexRecords(text) {
  return text
    .split("\n")
    .filter((line) => line.startsWith("v "))
    .map((line) => line.slice(2).split(" ").map(Number));
}

/** The records of one OBJ keyword, in file order. */
function records(text, keyword) {
  return text.split("\n").filter((line) => line.startsWith(keyword + " "));
}

/** The same triangle as an r187 `Mesh` under an identically posed `Group`. */
function r187Scene({ name = "hull", material = "paint" } = {}) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(LOCAL.slice(), 3),
  );
  geometry.setAttribute(
    "normal",
    new T.Float32BufferAttribute(NORMALS.slice(), 3),
  );
  geometry.setAttribute("uv", new T.Float32BufferAttribute(UVS.slice(), 2));
  const surface = new T.MeshBasicMaterial();
  surface.name = material;
  const mesh = new T.Mesh(geometry, surface);
  mesh.name = name;
  const parent = new T.Group();
  parent.position.fromArray(TRANSLATION);
  parent.quaternion.fromArray(QUATERNION);
  parent.scale.fromArray(SCALE);
  parent.add(mesh);
  parent.updateMatrixWorld(true);
  return parent;
}

/** The same triangle as a fourJS `Mesh` under an identically posed `Group`. */
function nativeScene({ name = "hull" } = {}) {
  const mesh = new Mesh(
    new BufferGeometry({
      positions: Float32Array.from(LOCAL),
      normals: Float32Array.from(NORMALS),
      uvs: Float32Array.from(UVS),
    }),
    new UnlitMaterial(),
  );
  mesh.name = name;
  const parent = new Group();
  parent.position.fromArray(TRANSLATION);
  parent.rotation.fromArray(QUATERNION);
  parent.scale.fromArray(SCALE);
  parent.add(mesh);
  return { parent, mesh };
}

/** Loads OBJ text through the native loader. */
function loadNative(text) {
  return createObjLoader().load(new Response(text), "scene.obj");
}

/**
 * Flattens an r187 `OBJLoader.parse` container into one record per drawable,
 * in file order — the same shape `nativeParts` gives the native `ObjAsset`.
 */
function r187Parts(group) {
  return group.children.map((child) => {
    const attributes = child.geometry.attributes;
    return {
      type: child.type,
      name: child.name,
      material: Array.isArray(child.material)
        ? child.material.map((material) => material.name)
        : child.material.name,
      positions: normaliseZero([...attributes.position.array]),
    };
  });
}

/** Flattens a native `ObjAsset` into one record per draw range, in write order. */
function nativeParts(asset) {
  const parts = [];
  for (const data of [asset, asset.lines, asset.points]) {
    if (!data) continue;
    const type =
      data === asset
        ? "Mesh"
        : data.mode === "lines"
          ? "LineSegments"
          : "Points";
    for (const range of data.ranges) {
      const first = range.firstVertex * 3;
      parts.push({
        type,
        name: range.objectName,
        material: range.material,
        positions: normaliseZero([
          ...data.positions.subarray(first, first + range.vertexCount * 3),
        ]),
      });
    }
  }
  return parts;
}

it("writes the world-space triangle r187's OBJExporter writes", () => {
  const { parent } = nativeScene();
  const nativeText = exportMeshSceneObj(parent, () => "paint");
  const referenceText = new OBJExporter().parse(r187Scene());

  const nativeVertices = vertexRecords(nativeText);
  const referenceVertices = vertexRecords(referenceText);
  expect(nativeVertices).toHaveLength(3);
  // Both writers print the float64 world position of the same float32 vertex
  // with `String(number)`, so the three `v` records agree exactly. Only the
  // order of the attribute blocks differs (fourJS interleaves v/vt/vn, r187
  // groups them), which is why the records are compared field by field.
  expect(nativeVertices).toEqual(referenceVertices);
  expectSameNumbers(nativeVertices.flat(), WORLD.flat(), 1e-12);
  // Rounding those records to float32, which is what a reader stores, gives
  // the oracle's three corners exactly.
  expect(nativeVertices.flat().map(Math.fround)).toEqual(WORLD_FLOAT32);
  // The probe is asymmetric: the three corners share no x value.
  expect(
    new Set(WORLD_FLOAT32.filter((_, index) => index % 3 === 0)).size,
  ).toBe(3);

  // Normals are written in world space by both writers, so they too agree.
  // fourJS prints the float32 normal (`objNumber` rounds before `String`),
  // r187 prints the float64 one, so the records are compared at 1e-7 — far
  // below one half-float step — and their float32 roundings exactly.
  const nativeNormals = records(nativeText, "vn").map((line) =>
    line.slice(3).split(" ").map(Number),
  );
  const referenceNormals = records(referenceText, "vn").map((line) =>
    line.slice(3).split(" ").map(Number),
  );
  expect(nativeNormals).toHaveLength(3);
  expect(referenceNormals).toHaveLength(3);
  nativeNormals.forEach((normal, index) => {
    expectSameNumbers(normal, referenceNormals[index], 1e-7);
    expect(normal).toEqual(referenceNormals[index].map(Math.fround));
    expectSameNumbers(normal, WORLD_NORMAL, 1e-7);
  });
});

it("reloads the native export with r187 OBJLoader and the native loader alike", async () => {
  const { parent, mesh } = nativeScene();
  const text = exportMeshSceneObj(parent, () => "paint");
  const asset = await loadNative(text);
  const reference = new OBJLoader().parse(text);
  const child = reference.children[0];

  // Vertex count and the three positions, named on both sides.
  expect(asset.positions.length / 3).toBe(3);
  expect(child.geometry.attributes.position.count).toBe(3);
  expect([...asset.positions]).toEqual(WORLD_FLOAT32);
  expect(normaliseZero([...child.geometry.attributes.position.array])).toEqual(
    WORLD_FLOAT32,
  );
  expect(nativeParts(asset)).toEqual(r187Parts(reference));
  expect(nativeParts(asset)).toEqual([
    { type: "Mesh", name: "hull", material: "paint", positions: WORLD_FLOAT32 },
  ]);

  // Named non-position fields.
  expectSameNumbers([...asset.normals].slice(0, 3), WORLD_NORMAL, 1e-7);
  expectSameNumbers(
    [...child.geometry.attributes.normal.array].slice(0, 3),
    WORLD_NORMAL,
    1e-7,
  );
  expect([...asset.normals].slice(3, 6)).toEqual(
    [...asset.normals].slice(0, 3),
  );
  expect([...asset.normals].slice(6, 9)).toEqual(
    [...asset.normals].slice(0, 3),
  );
  expect([...(asset.uvs ?? [])]).toEqual(UVS.map(Math.fround));
  expect([...child.geometry.attributes.uv.array]).toEqual(UVS.map(Math.fround));
  expect(child.name).toBe("hull");
  expect(child.material.name).toBe("paint");
  expect(mesh.name).toBe("hull");

  // The range keeps the authored object and material names for the bridge.
  expect(asset.ranges).toHaveLength(1);
  expect([
    asset.ranges[0].objectName,
    asset.ranges[0].material,
    asset.ranges[0].vertexCount,
  ]).toEqual(["hull", "paint", 3]);
  expect(asset.materialLibraries).toEqual([]);
});

it("reads r187's own export back through the native loader", async () => {
  const referenceText = new OBJExporter().parse(r187Scene());
  const asset = await loadNative(referenceText);
  const reference = new OBJLoader().parse(referenceText);

  expect(asset.positions.length / 3).toBe(3);
  expect([...asset.positions]).toEqual(WORLD_FLOAT32);
  expect(nativeParts(asset)).toEqual(r187Parts(reference));
  // r187 writes three `vn` records transformed by the world normal matrix, so
  // the reload keeps those world-space directions rather than the local
  // authored ones or a re-derived face normal.
  expectSameNumbers([...asset.normals].slice(0, 3), WORLD_NORMAL, 1e-7);
  expect(
    normaliseZero([
      ...reference.children[0].geometry.attributes.normal.array,
    ]).slice(0, 3),
  ).toEqual([...asset.normals].slice(0, 3));
  expect(normaliseZero([...asset.normals]).slice(0, 3)).not.toEqual(
    NORMALS.slice(0, 3),
  );
  expect([...(asset.uvs ?? [])]).toEqual(UVS.map(Math.fround));
  expect([...asset.positions]).not.toEqual([...asset.normals]);
});

it("round-trips export → load → export without moving a vertex", async () => {
  const { parent } = nativeScene();
  const asset = await loadNative(exportMeshSceneObj(parent, () => "paint"));
  const instance = instantiateObj(asset);
  try {
    const second = exportMeshSceneObj(instance.scene, () => "paint");
    const reloaded = await loadNative(second);
    const reference = new OBJLoader().parse(second);

    expect(reloaded.positions.length / 3).toBe(3);
    expect([...reloaded.positions]).toEqual(WORLD_FLOAT32);
    expectSameNumbers([...reloaded.normals].slice(0, 3), WORLD_NORMAL, 1e-7);
    expect(nativeParts(reloaded)).toEqual(nativeParts(asset));
    expect(nativeParts(reloaded)).toEqual(r187Parts(reference));
  } finally {
    instance.dispose();
  }
});

it("keeps multiple objects, names and materials in write order", async () => {
  const body = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0.5, 0, 0.25, 1, 0),
    }),
    new UnlitMaterial(),
  );
  body.name = "body";
  const lid = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(2, 0.25, 0, 3, 0, 0, 2, 1.5, 0),
    }),
    new UnlitMaterial(),
  );
  lid.name = "lid";
  const root = new Group();
  root.add(body, lid);
  const text = exportMeshSceneObj(root, (material) =>
    material === body.material ? "steel" : "glass",
  );
  const asset = await loadNative(text);
  const reference = new OBJLoader().parse(text);

  expect(nativeParts(asset)).toEqual(r187Parts(reference));
  expect(nativeParts(asset).map((part) => [part.name, part.material])).toEqual([
    ["body", "steel"],
    ["lid", "glass"],
  ]);
  expect(asset.positions.length / 3).toBe(6);
  expect([...asset.positions]).toEqual([
    0, 0, 0, 1, 0.5, 0, 0.25, 1, 0, 2, 0.25, 0, 3, 0, 0, 2, 1.5, 0,
  ]);
  // Global vertex numbers continue across objects, as both readers expect.
  expect(
    asset.ranges.map((range) => [range.firstVertex, range.vertexCount]),
  ).toEqual([
    [0, 3],
    [3, 3],
  ]);
});

it("declares material libraries before the objects that reference them", async () => {
  const { parent } = nativeScene();
  const text = exportMeshSceneObj(parent, () => "paint", ["lib/paint.mtl"]);
  expect(text.split("\n")[0]).toBe("mtllib lib/paint.mtl");

  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const r187Mesh = new T.Mesh(r187Geometry, new T.MeshBasicMaterial());
  r187Mesh.name = "solo";
  r187Mesh.material.name = "paint";
  r187Mesh.updateMatrixWorld(true);
  // Divergence, r187 `OBJExporter.parse`: `output` starts empty and only
  // `parseMesh`/`parseLine`/`parsePoints` append to it, so the exporter has no
  // way to write a `mtllib` record at all.
  expect(records(new OBJExporter().parse(r187Mesh), "mtllib")).toEqual([]);

  const asset = await loadNative(text);
  expect(asset.materialLibraries).toEqual(["lib/paint.mtl"]);
  expect(new OBJLoader().parse(text).materialLibraries).toEqual([
    "lib/paint.mtl",
  ]);
});

// ---------------------------------------------------------------------------
// Recorded divergences. Each is asserted on both engines and quotes the pinned
// `three@0.187.0` add-on, so the row fails if either side changes.
// ---------------------------------------------------------------------------

it("honours draw ranges where r187's OBJExporter writes every element", async () => {
  const corners = [0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5, 6, 5, 5, 5, 6, 5];
  const geometry = new BufferGeometry({
    positions: Float32Array.from(corners),
  });
  geometry.setDrawRange(3, 3);
  const mesh = new Mesh(geometry, new UnlitMaterial());
  mesh.name = "partial";
  const root = new Group();
  root.add(mesh);
  const text = exportMeshSceneObj(root, () => "paint");
  expect(records(text, "f")).toEqual(["f 4 5 6"]);

  // Divergence, r187 `OBJExporter.parseMesh`:
  //
  //     for ( let i = 0, l = vertices.count; i < l; i ++, nbVertex ++ )
  //     for ( let i = 0, l = indices.count; i < l; i += 3 )
  //
  // The exporter never reads `geometry.drawRange`, so the skipped triangle is
  // written too. fourJS writes only the submitted range.
  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(corners.slice(), 3),
  );
  r187Geometry.setDrawRange(3, 3);
  const r187Mesh = new T.Mesh(r187Geometry, new T.MeshBasicMaterial());
  r187Mesh.material.name = "paint";
  r187Mesh.name = "partial";
  r187Mesh.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(r187Mesh);
  expect(records(referenceText, "f")).toEqual(["f 1 2 3", "f 4 5 6"]);

  // Both writers name the same six positions; they disagree on the faces and
  // therefore on the vertex count a reader sees.
  expect(vertexRecords(text)).toEqual(vertexRecords(referenceText));
  expect((await loadNative(text)).positions.length / 3).toBe(3);
  expect((await loadNative(referenceText)).positions.length / 3).toBe(6);
});

it("reverses mirrored faces where r187's OBJExporter keeps the authored winding", async () => {
  const corners = [0, 0, 0, 1.6, 0.2, 0.1, 0.3, 1.4, -0.2];
  const mesh = new Mesh(
    new BufferGeometry({ positions: Float32Array.from(corners) }),
    new UnlitMaterial(),
  );
  mesh.name = "mirror";
  const root = new Group();
  root.scale.set(-1, 1, 1);
  root.add(mesh);
  const text = exportMeshSceneObj(root, () => "paint");
  expect(records(text, "f")).toEqual(["f 1 3 2"]);

  // Divergence, r187 `OBJExporter.parseMesh`: the face record is built from
  // `indices.getX( i + m ) + 1` with no determinant test, so a mirrored mesh
  // keeps a winding whose world-space front face now points inward. fourJS
  // reverses the corner order when the linear transform's determinant is
  // negative, so the transformed front face stays outward.
  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(corners.slice(), 3),
  );
  const r187Mesh = new T.Mesh(r187Geometry, new T.MeshBasicMaterial());
  r187Mesh.material.name = "paint";
  r187Mesh.name = "mirror";
  const parent = new T.Group();
  parent.scale.set(-1, 1, 1);
  parent.add(r187Mesh);
  parent.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(parent);
  expect(records(referenceText, "f")).toEqual(["f 1 2 3"]);

  const [a, b, c] = [
    corners.slice(0, 3),
    corners.slice(3, 6),
    corners.slice(6, 9),
  ].map((corner) =>
    corner.map((value, index) => Math.fround(index === 0 ? -value : value)),
  );
  const asset = await loadNative(text);
  const reference = await loadNative(referenceText);
  // The mirrored winding addresses corners 1, 3, 2; r187's addresses 1, 2, 3.
  expect(normaliseZero([...asset.positions])).toEqual(
    normaliseZero([...a, ...c, ...b]),
  );
  expect(normaliseZero([...reference.positions])).toEqual(
    normaliseZero([...a, ...b, ...c]),
  );
  // Same three corners in a different order, and the derived face normals are
  // opposite because the winding is.
  const sortedMagnitudes = (values) =>
    values.map(Math.abs).sort((left, right) => left - right);
  expect(sortedMagnitudes([...asset.positions])).toEqual(
    sortedMagnitudes([...reference.positions]),
  );
  expectSameNumbers(
    [...asset.normals].slice(0, 3),
    [...reference.normals].slice(0, 3).map((value) => -value),
    1e-7,
  );
  expect(Math.abs([...asset.normals][2])).toBeGreaterThan(0.1);
});

it("writes one point record per point where r187 writes one polyline record", async () => {
  const authored = Float32Array.of(0, 0, 0, 3, 0.5, 0, 0.25, 4, -1);
  const points = new Renderable(
    new BufferGeometry({ mode: "points", positions: authored }),
    new UnlitMaterial(),
  );
  points.name = "dots";
  const root = new Group();
  root.add(points);
  const text = exportMeshSceneObj(root, () => "paint");
  expect(records(text, "p")).toEqual(["p 1", "p 2", "p 3"]);

  // Divergence, r187 `OBJExporter.parsePoints`: every index is appended to one
  // record (`output += ( indexVertex + j ) + ' '` inside the loop, one newline
  // after it), which Wavefront reads as a polyline, not as three points.
  // r187's own `OBJLoader.addPointGeometry` still pushes one point per index,
  // so the decoded geometry agrees even though the record shape does not.
  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(authored.slice(), 3),
  );
  const r187Points = new T.Points(r187Geometry, new T.PointsMaterial());
  r187Points.material.name = "paint";
  r187Points.name = "dots";
  r187Points.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(r187Points);
  expect(records(referenceText, "p")).toEqual(["p 1 2 3 "]);

  const asset = await loadNative(text);
  const reference = new OBJLoader().parse(referenceText);
  expect(normaliseZero([...(asset.points?.positions ?? [])])).toEqual([
    ...authored,
  ]);
  expect(
    normaliseZero([
      ...reference.children[0].geometry.attributes.position.array,
    ]),
  ).toEqual([...authored]);
  expect(reference.children[0].type).toBe("Points");
  // A `p` record is not a line: the native loader writes no line stream here.
  expect(asset.lines).toBeUndefined();
});

it("names an unnamed material where r187 omits the record", async () => {
  const mesh = new Mesh(
    new BufferGeometry({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
    }),
    new UnlitMaterial(),
  );
  mesh.name = "solo";
  const root = new Group();
  root.add(mesh);

  // fourJS's default resolver reports the native material id, so the record
  // exists and the reload keeps a name.
  const defaultText = exportMeshSceneObj(root);
  expect(records(defaultText, "usemtl")).toEqual([
    "usemtl " + mesh.material.id,
  ]);
  expect((await loadNative(defaultText)).ranges[0].material).toBe(
    mesh.material.id,
  );

  // Divergence, r187 `OBJExporter.parseMesh`: `if ( mesh.material &&
  // mesh.material.name )` guards the record, so an unnamed material writes
  // nothing at all and the reload sees an empty name. r187 has no id fallback.
  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  const r187Mesh = new T.Mesh(r187Geometry, new T.MeshBasicMaterial());
  r187Mesh.name = "solo";
  r187Mesh.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(r187Mesh);
  expect(records(referenceText, "usemtl")).toEqual([]);
  expect(new OBJLoader().parse(referenceText).children[0].material.name).toBe(
    "",
  );

  // With an explicit name both writers emit the same record for the same mesh.
  const named = exportMeshSceneObj(root, () => "paint");
  expect(records(named, "usemtl")).toEqual(
    records(new OBJExporter().parse(r187Scene({ name: "solo" })), "usemtl"),
  );
  expect(records(named, "usemtl")).toEqual(["usemtl paint"]);
});

// ---------------------------------------------------------------------------
// Challenger rows: the line-segment and group paths the rows above leave
// unexercised. Each quotes the pinned `three@0.187.0` add-on and asserts the
// behaviour on both engines, so the row fails if either side changes.
// ---------------------------------------------------------------------------

it("exports line segments r187's OBJExporter writes, naming the material where r187 omits it", async () => {
  const corners = [0, 0, 0, 2, 0.5, 0.25, 1, 2, -0.5, 3, 1.5, 1];
  const wires = new Renderable(
    new BufferGeometry({
      mode: "lines",
      positions: Float32Array.from(corners),
    }),
    new UnlitMaterial(),
  );
  wires.name = "wires";
  const root = new Group();
  root.add(wires);
  const text = exportMeshSceneObj(root, () => "paint");

  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(corners.slice(), 3),
  );
  const r187Line = new T.LineSegments(r187Geometry, new T.LineBasicMaterial());
  r187Line.name = "wires";
  r187Line.material.name = "paint";
  r187Line.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(r187Line);

  // Both writers emit the same four world-space `v` records and the same two
  // pair records: r187 `OBJExporter.parseLine` walks `vertices.count` in steps
  // of two without indices (`for ( let j = 1, k = j + 1, l = vertices.count;
  // j < l; j += 2, k = j + 1 )`), the pairing fourJS writes.
  expect(vertexRecords(text)).toEqual(vertexRecords(referenceText));
  expect(vertexRecords(text)).toHaveLength(4);
  expect(records(text, "l")).toEqual(["l 1 2", "l 3 4"]);
  expect(records(referenceText, "l")).toEqual(["l 1 2", "l 3 4"]);

  // Divergence, r187 `OBJExporter.parseLine`: the function appends only `o`,
  // `v` and `l` records and never reads `line.material`, so r187's line export
  // drops `usemtl` where fourJS names it.
  expect(records(referenceText, "usemtl")).toEqual([]);
  expect(records(text, "usemtl")).toEqual(["usemtl paint"]);

  const asset = await loadNative(text);
  expect(
    asset.lines.ranges.map((range) => [
      range.objectName,
      range.material,
      range.firstVertex,
      range.vertexCount,
    ]),
  ).toEqual([["wires", "paint", 0, 4]]);
  expect(normaliseZero([...asset.lines.positions])).toEqual(
    normaliseZero([...corners]),
  );

  const fromNative = new OBJLoader().parse(text);
  expect(fromNative.children[0].type).toBe("LineSegments");
  expect(fromNative.children[0].name).toBe("wires");
  expect(fromNative.children[0].material.name).toBe("paint");
  expect(
    normaliseZero([
      ...fromNative.children[0].geometry.attributes.position.array,
    ]),
  ).toEqual(normaliseZero([...asset.lines.positions]));

  // Reading r187's own text back, the material name is gone because the
  // exporter never wrote the record: r187's loader `_finalize` pushes the
  // fallback `{ name: '' }` material for an object with no `usemtl`.
  const fromReference = new OBJLoader().parse(referenceText);
  expect(fromReference.children[0].material.name).toBe("");
  const referenceAsset = await loadNative(referenceText);
  expect(referenceAsset.lines.ranges[0].material).toBe("");
});

it("honours line draw ranges where r187's OBJExporter writes every element", async () => {
  const corners = [0, 0, 0, 2, 0.5, 0.25, 1, 2, -0.5, 3, 1.5, 1];
  const geometry = new BufferGeometry({
    mode: "lines",
    positions: Float32Array.from(corners),
  });
  geometry.setDrawRange(2, 2);
  const wires = new Renderable(geometry, new UnlitMaterial());
  wires.name = "partial";
  const root = new Group();
  root.add(wires);
  const text = exportMeshSceneObj(root, () => "paint");
  expect(records(text, "l")).toEqual(["l 3 4"]);

  // Divergence, r187 `OBJExporter.parseLine`: like `parseMesh`, the vertex
  // loop runs to `vertices.count` and the unindexed line loop runs to
  // `vertices.count` in steps of two, never reading `geometry.drawRange`, so
  // the skipped segment is written too.
  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(corners.slice(), 3),
  );
  r187Geometry.setDrawRange(2, 2);
  const r187Line = new T.LineSegments(r187Geometry, new T.LineBasicMaterial());
  r187Line.material.name = "paint";
  r187Line.name = "partial";
  r187Line.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(r187Line);
  expect(records(referenceText, "l")).toEqual(["l 1 2", "l 3 4"]);

  // Both writers name the same four positions; they disagree on the segments
  // and therefore on the line vertex count a reader sees.
  expect(vertexRecords(text)).toEqual(vertexRecords(referenceText));
  expect((await loadNative(text)).lines.positions.length / 3).toBe(2);
  expect((await loadNative(referenceText)).lines.positions.length / 3).toBe(4);
});

it("keeps line uv references where r187 drops them on both sides", async () => {
  const corners = [0, 0, 0, 2, 0.5, 0.25, 1, 2, -0.5, 3, 1.5, 1];
  const uvs = [0, 0, 1, 0, 0.5, 1, 1, 1];
  const wires = new Renderable(
    new BufferGeometry({
      mode: "lines",
      positions: Float32Array.from(corners),
      uvs: Float32Array.from(uvs),
    }),
    new UnlitMaterial(),
  );
  wires.name = "textured";
  const root = new Group();
  root.add(wires);
  const text = exportMeshSceneObj(root, () => "paint");

  // fourJS writes the line's texels and references them on the `l` records.
  expect(records(text, "vt")).toEqual([
    "vt 0 0",
    "vt 1 0",
    "vt 0.5 1",
    "vt 1 1",
  ]);
  expect(records(text, "l")).toEqual(["l 1/1 2/2", "l 3/3 4/4"]);
  const asset = await loadNative(text);
  expect([...asset.lines.uvs]).toEqual(uvs.map(Math.fround));

  // Divergence, r187 `OBJExporter.parseLine`: it appends only `v` and `l`
  // records — `output += ( indexVertex + j ) + ' '` with no uv term and no
  // `vt` loop — so r187's own export drops the line's texture coordinates
  // even though the geometry carries a uv attribute.
  const r187Geometry = new T.BufferGeometry();
  r187Geometry.setAttribute(
    "position",
    new T.Float32BufferAttribute(corners.slice(), 3),
  );
  r187Geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs.slice(), 2));
  const r187Line = new T.LineSegments(r187Geometry, new T.LineBasicMaterial());
  r187Line.material.name = "paint";
  r187Line.name = "textured";
  r187Line.updateMatrixWorld(true);
  const referenceText = new OBJExporter().parse(r187Line);
  expect(records(referenceText, "vt")).toEqual([]);
  expect(records(referenceText, "l")).toEqual(["l 1 2", "l 3 4"]);

  // Divergence, r187 `OBJLoader`: `addUVLine` appends to
  // `object.geometry.uvs` but only `addFace` sets `hasUVIndices = true`, and
  // `buildGeometry` attaches the `uv` attribute only when that flag is set,
  // so r187 decodes no line uvs even from fourJS's text.
  const fromNative = new OBJLoader().parse(text);
  expect(fromNative.children[0].geometry.attributes.uv).toBeUndefined();
  const fromReference = new OBJLoader().parse(referenceText);
  expect(fromReference.children[0].geometry.attributes.uv).toBeUndefined();
});

it("keeps the uv stream through instantiateObj and the second export", async () => {
  const { parent } = nativeScene();
  const asset = await loadNative(exportMeshSceneObj(parent, () => "paint"));
  const instance = instantiateObj(asset);
  try {
    const second = exportMeshSceneObj(instance.scene, () => "paint");
    const reloaded = await loadNative(second);
    // The round-trip row above compares only positions and normals on the
    // second reload; the uv stream must survive instantiation and re-export
    // unchanged too, or a dropped uv attribute would pass unnoticed.
    expect([...(reloaded.uvs ?? [])]).toEqual(UVS.map(Math.fround));
    expect(reloaded.ranges[0].material).toBe("paint");
    expect(reloaded.ranges[0].objectName).toBe("hull");
  } finally {
    instance.dispose();
  }
});

it("keeps group records as group metadata where r187's OBJLoader renames the object", async () => {
  // fourJS's exporter order: `g` first, `o` last.
  const grouped = [
    "g frame",
    "o hull",
    "v 0 0 0",
    "v 1.6 0.2 0.1",
    "v 0.3 1.4 -0.2",
    "f 1 2 3",
    "",
  ].join("\n");
  const asset = await loadNative(grouped);
  expect(
    asset.ranges.map((range) => [range.objectName, [...range.groups]]),
  ).toEqual([["hull", ["frame"]]]);

  // r187 `OBJLoader`: `_object_pattern` matches both `o` and `g`, and
  // `startObject` is called for each, but the `g` object holds no vertices
  // when `o hull` restarts and `buildGeometry` skips "o/g line declarations
  // that did not follow with any faces" — so the child keeps the `o` name.
  const reference = new OBJLoader().parse(grouped);
  expect(reference.children[0].name).toBe("hull");

  // In the other order r187 lets the `g` rename the object: `startObject`
  // finalises the empty "hull" and the faces land in a new object named
  // "frame", while fourJS keeps the authored object name and records the
  // group. The exporter's `g` before `o` order is what keeps the two readers
  // in agreement.
  const renamed = [
    "o hull",
    "g frame",
    "v 0 0 0",
    "v 1.6 0.2 0.1",
    "v 0.3 1.4 -0.2",
    "f 1 2 3",
    "",
  ].join("\n");
  const renamedAsset = await loadNative(renamed);
  expect(
    renamedAsset.ranges.map((range) => [range.objectName, [...range.groups]]),
  ).toEqual([["hull", ["frame"]]]);
  const renamedReference = new OBJLoader().parse(renamed);
  expect(renamedReference.children.map((child) => child.name)).toEqual([
    "frame",
  ]);
  expect(renamedReference.children[0].geometry.attributes.position.count).toBe(
    3,
  );
});
