import { afterEach, it, expect, vi } from "vitest";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { MorphWeights } from "@fourjs/scene";
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineSegments,
  LineLoop,
  LineDashedMaterial,
  Points,
  PointsMaterial,
  Mesh,
  MeshBasicMaterial,
} from "../src/compat/three.js";
import { OBJExporter } from "../src/compat/addons/exporters/OBJExporter.js";
import { PLYExporter } from "../src/compat/addons/exporters/PLYExporter.js";
import { STLExporter } from "../src/compat/addons/exporters/STLExporter.js";
import { STLLoader } from "../src/compat/addons/loaders/STLLoader.js";
import { PLYLoader } from "../src/compat/addons/loaders/PLYLoader.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(
  new URL("./obj-roundtrip-r187.test.mjs", import.meta.url),
);
const obj = new OBJExporter(),
  ply = new PLYExporter(),
  stl = new STLExporter();
const triangle = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const resources = new Set();
function keep(resource) {
  resources.add(resource);
  return resource;
}
afterEach(() => {
  vi.unstubAllGlobals();
  for (const resource of resources) resource.dispose();
  resources.clear();
});

function geometry(vertices = triangle) {
  return keep(new BufferGeometry()).setAttribute(
    "position",
    new Float32BufferAttribute(vertices, 3),
  );
}
function material(name = "") {
  return keep(new MeshBasicMaterial({ name }));
}
function lines(data, prefix) {
  return data.split("\n").filter((line) => line.startsWith(prefix + " "));
}
function rows(data) {
  return data.split("end_header\n")[1].trim().split("\n");
}

it("matches the r187 OBJ position, normal, UV and name records through a nonuniform parent transform", () => {
  const mesh = new Mesh(
    geometry([0.3, 0.2, 0.1, 1.1, -0.2, 0.4, -0.5, 1.3, 0.25])
      .setAttribute(
        "normal",
        new Float32BufferAttribute([0.6, 0, 0.8, 0.6, 0, 0.8, 0.6, 0, 0.8], 3),
      )
      .setAttribute(
        "uv",
        new Float32BufferAttribute([-0.25, 0.125, 1.25, 0.5, 0.75, -0.5], 2),
      ),
    material("paint"),
  );
  mesh.name = "solo";
  const parent = new Group().add(mesh);
  parent.scale.set(1.5, 0.75, 2);
  parent.position.set(0.4, -1.25, 2.5);
  parent.quaternion.fromArray([
    0.12344321068396248, -0.16459094757861664, 0.2743182459643611,
    0.9393727128473789,
  ]);
  const result = obj.parse(mesh),
    expected = reference("OBJExporter named material");
  for (const key of ["o", "usemtl", "v", "vt", "f"])
    expect(lines(result, key)).toEqual(lines(expected, key));
  const normals = (text) =>
    lines(text, "vn").map((line) =>
      line
        .slice(3)
        .split(" ")
        .map((x) => Math.fround(Number(x))),
    );
  expect(normals(result)).toEqual(normals(expected));
  expect(mesh.parent).toBe(parent);
});

it("writes anonymous meshes, offsets independent OBJ indices and rejects injected labels", () => {
  const a = new Mesh(geometry(), material());
  a.name = "solo";
  expect(obj.parse(a)).toBe(reference("OBJExporter unnamed material"));
  const b = new Mesh(
    geometry().setAttribute(
      "uv",
      new Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2),
    ),
    material("blue"),
  );
  b.name = "other";
  const group = new Group().add(a, b);
  expect(lines(obj.parse(group), "f")).toEqual(["f 1 2 3", "f 4/1 5/2 6/3"]);
  b.name = "second\nv 0 0 0";
  expect(() => obj.parse(group)).toThrow(/OBJ/);
  b.name = "second";
  b.material.name = "bad#name";
  expect(() => obj.parse(group)).toThrow(/OBJ/);
});

it("submits material slots in geometry-group order and clips the result to the draw range", () => {
  const g = geometry([...triangle, 1, 1, 0]).setIndex([0, 1, 2, 1, 3, 2]);
  g.addGroup(0, 3, 1);
  g.addGroup(3, 3, 0);
  const mesh = new Mesh(g, [material("south"), material("north")]);
  expect(lines(obj.parse(mesh), "usemtl")).toEqual([
    "usemtl north",
    "usemtl south",
  ]);
  expect(rows(ply.parse(mesh)).slice(-2)).toEqual(["3 0 1 2 1", "3 1 3 2 0"]);
  expect(stl.parse(mesh, { binary: true }).getUint32(80, true)).toBe(2);
  mesh.material[0] = undefined;
  expect(lines(obj.parse(mesh), "f")).toEqual(["f 1 2 3"]);
  expect(stl.parse(mesh, { binary: true }).getUint32(80, true)).toBe(1);
  g.setDrawRange(3, 3);
  expect(obj.parse(mesh)).toBe("");
  expect(stl.parse(mesh, { binary: true }).byteLength).toBe(84);
  expect(ply.parse(mesh)).toContain("element vertex 0\n");
  mesh.material[0] = {};
  expect(lines(obj.parse(mesh), "f")).toEqual(["f 2 4 3"]);
  expect(rows(ply.parse(mesh)).at(-1)).toBe("3 1 3 2 0");
});

it("exports hidden nested geometry in world space while preserving live wireframe resources", () => {
  const a = new Mesh(geometry(), material());
  a.material.wireframe = true;
  a.syncResources();
  const edges = a.native.geometry;
  expect(edges.mode).toBe("lines");
  const parent = new Group().add(a);
  parent.visible = false;
  parent.scale.x = -2;
  const scene = new Group().add(parent);
  scene.position.set(5, 2, 1);
  a.position.z = 2;
  const data = stl.parse(parent);
  expect(data).toMatch(/^solid exported\n/);
  const parsed = keep(new STLLoader().parse(data));
  expect([...parsed.attributes.position.array]).toEqual([
    5, 2, 3, 5, 3, 3, 3, 2, 3,
  ]);
  expect(parsed.attributes.normal.getZ(2)).toBe(1);
  expect(lines(obj.parse(parent), "f")).toEqual(["f 1 3 2"]);
  expect(rows(ply.parse(parent)).at(-1)).toBe("3 0 2 1");
  a.geometry = geometry([1, 0, 0, 1, 1, 0, 0, 0, 0]);
  a.geometry.attributes.position.setX(0, 3);
  const binary = stl.parse(parent, { binary: true });
  expect(binary).toBeInstanceOf(DataView);
  expect(binary.byteLength).toBe(134);
  expect(binary.getFloat32(96, true)).toBe(-1);
  expect(binary.getFloat32(104, true)).toBe(3);
  expect(rows(ply.parse(parent))[0]).toBe("-1 2 3");
  expect(lines(obj.parse(parent), "v")[0]).toBe("v -1 2 3");
  expect(a.native.geometry).toBe(edges);
  expect(edges.disposed).toBe(false);
});

it("captures native morph weights in STL while OBJ and PLY keep authored vertices", () => {
  const g = keep(
    new BufferGeometry(
      new NativeGeometry({
        positions: Float32Array.from(triangle),
        positions1: Float32Array.from([0, 0, 4, 1, 0, 4, 0, 1, 4]),
      }),
    ),
  );
  const mesh = new Mesh(g, material());
  mesh.native.addComponent(new MorphWeights(1));
  mesh.native.morphTargetWeights[0] = 0.25;
  mesh.material.wireframe = true;
  mesh.syncResources();
  expect(mesh.native.bindGeometry.mode).toBe("lines");
  const data = stl.parse(mesh, { binary: true });
  const parsed = keep(new STLLoader().parse(data.buffer));
  expect(parsed.attributes.position.getZ(1)).toBe(1);
  expect(lines(obj.parse(mesh), "v")[0]).toBe("v 0 0 0");
  expect(rows(ply.parse(mesh))[0]).toBe("0 0 0");
});

it.each([false, true])(
  "writes RGB PLY bytes and indices using littleEndian=%s",
  (littleEndian) => {
    const mesh = new Mesh(
      geometry()
        .setAttribute(
          "color",
          new Float32BufferAttribute([0.5, 0, 1, 0, 1, 0, 1, 1, 1], 3),
        )
        .setIndex([0, 2, 1]),
      material(),
    );
    mesh.position.x = 2.5;
    const data = ply.parse(mesh, null, {
      binary: true,
      ...(littleEndian ? { littleEndian } : {}),
    });
    expect(data).toBeInstanceOf(ArrayBuffer);
    const header = [
      "ply",
      "format binary_" + (littleEndian ? "little" : "big") + "_endian 1.0",
      "element vertex 3",
      "property float x",
      "property float y",
      "property float z",
      "property uchar red",
      "property uchar green",
      "property uchar blue",
      "element face 1",
      "property list uchar int vertex_indices",
      "end_header",
      "",
    ].join("\n");
    expect(new TextDecoder().decode(data.slice(0, header.length))).toBe(header);
    const view = new DataView(data, header.length);
    expect(view.getFloat32(0, littleEndian)).toBe(2.5);
    expect([...new Uint8Array(data, header.length + 12, 3)]).toEqual([
      188, 0, 255,
    ]);
    expect(view.getUint8(45)).toBe(3);
    expect(view.getInt32(50, littleEndian)).toBe(2);
    const parsed = keep(new PLYLoader().parse(data));
    expect([...parsed.index.array]).toEqual([0, 2, 1]);
    expect(parsed.attributes.position.getX(1)).toBe(3.5);
  },
);

it("excludes selected PLY streams and delivers callbacks once with the returned value", async () => {
  const mesh = new Mesh(
    geometry()
      .setAttribute(
        "normal",
        new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3),
      )
      .setAttribute("uv", new Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2))
      .setAttribute("color", new Float32BufferAttribute(9, 3)),
    material(),
  );
  vi.stubGlobal("requestAnimationFrame", undefined);
  const complete = vi.fn();
  const points = ply.parse(mesh, complete, {
    excludeAttributes: ["normal", "color", "index", "uv"],
  });
  expect(points).not.toMatch(/element face|float nx|float s|uchar red/);
  expect(rows(points)).toEqual(["0 0 0", "1 0 0", "0 1 0"]);
  expect(complete).not.toHaveBeenCalled();
  await Promise.resolve();
  expect(complete).toHaveBeenCalledExactlyOnceWith(points);
  const frame = vi.fn();
  vi.stubGlobal("requestAnimationFrame", frame);
  const completed = vi.fn(),
    binary = ply.parse(mesh, completed, { binary: true });
  expect(completed).not.toHaveBeenCalled();
  expect(frame).toHaveBeenCalledOnce();
  frame.mock.calls[0][0]();
  expect(completed.mock.calls[0][0]).toBe(binary);
});

it("honors native point and segment modes and ignores non-surface objects in STL", () => {
  const group = new Group();
  for (const mode of ["points", "lines"]) {
    const g = keep(
      new BufferGeometry(
        new NativeGeometry({
          mode,
          positions: Float32Array.of(1, 0, 0, 2, 0, 0),
        }),
      ),
    );
    group.add(new Mesh(g, material()));
  }
  const result = obj.parse(group);
  expect(lines(result, "p")).toEqual(["p 1", "p 2"]);
  expect(lines(result, "l")).toEqual(["l 3 4"]);
  expect(rows(ply.parse(group))).toEqual(["1 0 0", "2 0 0"]);
  expect(stl.parse(group, { binary: true }).getUint32(80, true)).toBe(0);
});

it("exports point and line topology from shared authored triangles without changing the live draws", () => {
  const source = geometry();
  const lineMat = keep(
    new LineDashedMaterial({ name: "Ink", dashSize: 0.02, gapSize: 0.01 }),
  );
  const pointMat = keep(new PointsMaterial());
  const strip = keep(new Line(source, lineMat));
  const loop = keep(new LineLoop(source, lineMat));
  const segments = keep(new LineSegments(source, lineMat));
  const dots = keep(new Points(source, pointMat));
  const root = new Group().add(strip, loop, segments, dots);
  root.position.x = 3;
  strip.computeLineDistances().syncResources();
  const before = strip.native.geometry;
  expect(lines(obj.parse(strip), "l")).toEqual(["l 1 2", "l 2 3"]);
  expect(lines(obj.parse(loop), "l")).toEqual(["l 1 2", "l 2 3", "l 3 1"]);
  expect(lines(obj.parse(segments), "l")).toEqual(["l 1 2"]);
  expect(lines(obj.parse(dots), "p")).toEqual(["p 1", "p 2", "p 3"]);
  expect(rows(ply.parse(root))).toEqual(["3 0 0", "4 0 0", "3 1 0"]);
  expect(strip.native.geometry).toBe(before);
  expect(before.disposed).toBe(false);
  expect(source.native.mode).toBe("triangles");
  source.setDrawRange(1, 2);
  expect(lines(obj.parse(strip), "l")).toEqual(["l 2 3"]);
  expect(rows(ply.parse(dots))).toEqual(["4 0 0", "3 1 0"]);
  source.native.drawRange.start = -1;
  expect(() => obj.parse(dots)).toThrow(/range/);
});

it("rejects incomplete mesh edits instead of silently exporting points or dropping faces", () => {
  const source = geometry(),
    mesh = new Mesh(source, material());
  source.setIndex([0, 1, 2, 0]);
  for (const exporter of [obj, ply, stl])
    expect(() => exporter.parse(mesh)).toThrow(/complete triangles/);
  expect(() => stl.parse(mesh, { binary: true })).toThrow(/complete triangles/);
  source.setIndex([0, 1, 2]);
  expect(lines(obj.parse(mesh), "f")).toHaveLength(1);
  expect(ply.parse(mesh)).toContain("element face 1");
  expect(stl.parse(mesh)).toContain("facet normal");
});
