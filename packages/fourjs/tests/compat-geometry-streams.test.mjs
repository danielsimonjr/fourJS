import { expect, it } from "vitest";
import {
  BufferGeometry as NativeGeometry,
  BufferAttribute as NativeAttribute,
  setWebglGeometryUsage,
} from "@fourjs/geometry";
import * as F from "../src/compat/three.js";

const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const uv = [0, 0, 1, 0, 0, 1];
const uv1 = [1, 0, 0, 0, 1, 1];
const tangents = [1, 0, 0, 1, 0, 1, 0, -1, 1, 0, 0, -1];
const dynamic = 35048,
  stream = 35040;

it("exposes native secondary UVs and xyzw tangents and keeps them through a rebuild", () => {
  const source = setWebglGeometryUsage(
    new NativeGeometry({
      positions: Float32Array.from(positions),
      uvs1: Float32Array.from(uv1),
      tangents: Float32Array.from(tangents),
    }),
    { uvs: dynamic, tangents: stream },
  );
  // An unrelated custom input with the same name must not replace a fixed stream.
  source.setAttribute("tangent", new NativeAttribute(new Float32Array(3), 1));
  const g = new F.BufferGeometry(source);
  expect(g.getAttribute("uv1").array).toBe(source.uvs1);
  expect(g.getAttribute("uv1").itemSize).toBe(2);
  expect(g.getAttribute("tangent").array).toBe(source.tangents);
  expect(g.getAttribute("tangent").itemSize).toBe(4);
  g.setIndex([0, 1, 2]);
  const rebuilt = g.native;
  expect(source.disposed).toBe(true);
  expect(rebuilt.webglUsage).toMatchObject({ uvs: dynamic, tangents: stream });
  expect(rebuilt.uvs).toBeUndefined();
  expect([...rebuilt.uvs1]).toEqual(uv1);
  expect([...rebuilt.tangents]).toEqual(tangents);
  expect(rebuilt.getAttribute("tangent")).toBeUndefined();
  expect(rebuilt.getAttribute("uv1")).toBeUndefined();
  g.getAttribute("tangent").setW(0, -1);
  g.getAttribute("uv1").setX(0, 0.75);
  expect(g.native).toBe(rebuilt);
  expect(rebuilt.tangents[3]).toBe(-1);
  expect(rebuilt.uvs1[0]).toBe(0.75);
  g.deleteAttribute("uv1");
  expect(g.native.uvs1).toBeUndefined();
  expect(g.native.tangents[3]).toBe(-1);
  g.deleteAttribute("tangent");
  expect(g.native.tangents).toBeUndefined();
  g.dispose();
});

it("keeps legacy named native streams editable and promotes them on rebuild", () => {
  const source = new NativeGeometry({
    positions: Float32Array.from(positions),
  });
  source.setAttribute("uv1", new NativeAttribute(Float32Array.from(uv1), 2));
  source.setAttribute(
    "tangent",
    new NativeAttribute(Float32Array.from(tangents), 4),
  );
  const g = new F.BufferGeometry(source);
  g.attributes.uv1.setX(1, 0.5);
  g.attributes.tangent.setW(1, 1);
  expect(g.native.getAttribute("uv1").getX(1)).toBe(0.5);
  expect(g.native.getAttribute("tangent").getW(1)).toBe(1);
  g.setIndex([0, 1, 2]);
  expect(g.native.uvs1[2]).toBe(0.5);
  expect(g.native.tangents[7]).toBe(1);
  g.dispose();
});

function triangle() {
  return new F.BufferGeometry()
    .setAttribute("position", new F.Float32BufferAttribute(positions, 3))
    .setAttribute(
      "uv",
      new F.Float32BufferAttribute(uv, 2, false, "vertex", dynamic),
    )
    .setIndex([1, 2, 0]);
}

it("round trips packed edits, attributes and separate usage hints through JSON, clones and vertex expansion", () => {
  const g = triangle()
    .setAttribute(
      "uv1",
      new F.Float16BufferAttribute(
        uv1.map(F.DataUtils.toHalfFloat),
        2,
        false,
        "vertex",
        stream,
      ),
    )
    .setAttribute(
      "tangent",
      new F.Int8BufferAttribute(
        tangents.map((x) => 127 * x),
        4,
        true,
        "vertex",
        dynamic,
      ),
    )
    .setAttribute("color", new F.Float32BufferAttribute(9, 3));
  g.attributes.uv1.name = "lightmap";
  const data = g.toJSON();
  expect(data.data.attributes.tangent).toMatchObject({
    itemSize: 4,
    type: "Int8Array",
    normalized: true,
  });
  const parsed = new F.BufferGeometryLoader().parse(
    JSON.parse(JSON.stringify(data)),
  );
  for (const copy of [parsed, g.clone()]) {
    expect(copy.toJSON().data).toEqual(data.data);
    const native = copy.native;
    expect(native.webglUsage).toMatchObject({
      uvs: dynamic,
      tangents: dynamic,
    });
    expect([...native.uvs1]).toEqual(uv1);
    expect([...native.tangents]).toEqual(tangents);
    copy.attributes.uv1.setXY(1, 0.25, 0.5);
    copy.attributes.tangent.setW(1, 1);
    expect(copy.native).toBe(native);
    expect(native.uvs1[2]).toBe(0.25);
    expect(native.tangents[7]).toBe(1);
    expect(g.native.uvs1[2]).toBe(0);
    expect(g.native.tangents[7]).toBe(-1);
    const flat = copy.toNonIndexed();
    expect(flat.index).toBeNull();
    expect(flat.attributes.uv1).toBeInstanceOf(F.Float16BufferAttribute);
    expect(flat.attributes.tangent).toBeInstanceOf(F.Int8BufferAttribute);
    expect([...flat.native.uvs1]).toEqual([0.25, 0.5, 1, 1, 1, 0]);
    expect([...flat.native.tangents.slice(0, 4)]).toEqual([0, 1, 0, 1]);
    flat.dispose();
    copy.dispose();
  }
  g.dispose();
});

it("loads explicit Object JSON with two UV sets and interpolates both on a ray hit", () => {
  const mesh = new F.Mesh(
    triangle()
      .setAttribute(
        "uv1",
        new F.Float32BufferAttribute(uv1, 2, false, "vertex", stream),
      )
      .setAttribute("tangent", new F.Float32BufferAttribute(tangents, 4)),
  );
  const roundTrip = new F.ObjectLoader().parse(
    JSON.parse(JSON.stringify(mesh.toJSON())),
  );
  expect(roundTrip.geometry.attributes.uv1.usage).toBe(stream);
  expect(roundTrip.geometry.attributes.uv.usage).toBe(dynamic);
  expect([...roundTrip.geometry.native.tangents]).toEqual(tangents);
  const [hit] = new F.Raycaster(
    new F.Vector3(0.25, 0.5, 1),
    new F.Vector3(0, 0, -1),
  ).intersectObject(roundTrip);
  expect(hit.uv.toArray()).toEqual([0.25, 0.5]);
  expect(hit.uv1.toArray()).toEqual([0.75, 0.5]);
  for (const object of [roundTrip, mesh]) {
    object.geometry.dispose();
    object.material.dispose();
  }
});

it("validates fixed stream widths, rates and vertex counts for both authoring and JSON", () => {
  const g = triangle(),
    loader = new F.BufferGeometryLoader();
  for (const [name, size] of [
    ["uv1", 2],
    ["tangent", 4],
  ]) {
    const wrongWidth = new F.Float32BufferAttribute(positions, 3);
    const instance = new F.InstancedBufferAttribute(
      new Float32Array(size * 3),
      size,
    );
    for (const attr of [wrongWidth, instance]) {
      expect(() => g.setAttribute(name, attr)).toThrow(/vertex data/);
      const json = g.toJSON();
      json.data.attributes[name] = attr.toJSON();
      expect(() => loader.parse(json)).toThrow(
        /Invalid built-in geometry attribute layout/,
      );
    }
    g.setAttribute(name, new F.Float32BufferAttribute(size * 2, size));
    expect(() => g.native).toThrow();
    expect(() => loader.parse(g.toJSON())).toThrow();
    g.deleteAttribute(name);
  }
  g.dispose();
});
