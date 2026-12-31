import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";
import { BoxLineGeometry } from "../src/compat/addons/geometries/BoxLineGeometry.js";
import { ConvexGeometry } from "../src/compat/addons/geometries/ConvexGeometry.js";
import { DecalGeometry } from "../src/compat/addons/geometries/DecalGeometry.js";
import { LoftGeometry } from "../src/compat/addons/geometries/LoftGeometry.js";
import { ParametricFunctions } from "../src/compat/addons/geometries/ParametricFunctions.js";
import { ParametricGeometry } from "../src/compat/addons/geometries/ParametricGeometry.js";
import { RoundedBoxGeometry } from "../src/compat/addons/geometries/RoundedBoxGeometry.js";
import { TeapotGeometry } from "../src/compat/addons/geometries/TeapotGeometry.js";
import { TextGeometry } from "../src/compat/addons/geometries/TextGeometry.js";
import { Font, FontLoader } from "../src/compat/addons/loaders/FontLoader.js";

const v = (...args) => new F.Vector3(...args);
const ref = (name) =>
  recorded(
    new URL("../../geometry/tests/" + name + ".test.mjs", import.meta.url).href,
  );
const fontData = JSON.parse(
  readFileSync(
    new URL(
      "../../text/tests/fixtures/helvetiker_regular.typeface.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
function close(actual, expected) {
  expect(actual.length).toBe(expected.length);
  expect(
    actual.reduce((err, n, i) => Math.max(err, Math.abs(n - expected[i])), 0),
  ).toBeLessThan(1e-6);
}

it("evaluates the r187 default and four parameterizations with expected UVs, winding and derivatives", () => {
  const reference = ref("parametric-addon-reference");
  for (const name of ["default", "plane", "klein", "mobius", "mobius3d"]) {
    const surface =
      name === "default"
        ? new ParametricGeometry()
        : new ParametricGeometry(ParametricFunctions[name], 7, 11);
    const expected = reference(name);
    expect(surface.type).toBe("ParametricGeometry");
    expect(Array.from(surface.index.array)).toEqual(expected.indices);
    expect(surface.attributes.uv.array).toEqual(expected.uvs);
    close(surface.attributes.position.array, expected.positions);
    close(surface.attributes.normal.array, expected.normals);
  }
});

it("accepts compatibility Vector3 callback operations and serializes live geometry without executing the callback", () => {
  const sample = vi.fn((u, w, out) =>
    out.set(u, w, 0).applyEuler(new F.Euler(Math.PI / 2, 0, 0)),
  );
  const g = new ParametricGeometry(sample, 2, 3);
  expect(sample).toHaveBeenCalledTimes(36);
  expect(g.parameters.func).toBe(sample);
  close(g.attributes.position.array.slice(-3), [1, 0, 1]);
  g.attributes.position.setX(0, 3);
  const saved = new F.Mesh(g).toJSON();
  expect(saved.geometries[0].type).toBe("BufferGeometry");
  expect(saved.geometries[0].uuid).toBe(g.uuid);
  const restored = new F.ObjectLoader().parse(
    JSON.parse(JSON.stringify(saved)),
  );
  expect(restored.geometry.attributes.position.getX(0)).toBe(3);
  expect(sample).toHaveBeenCalledTimes(36);
  expect(() => new ParametricGeometry(sample, 1e6, 2)).toThrow(/vertex limit/);
  expect(() => new ParametricGeometry(sample, 0, 1)).toThrow();
  expect(sample).toHaveBeenCalledTimes(36);
});

it("emits the same box lines as r187 with shared edges drawn once", () => {
  const lines = new BoxLineGeometry(3, 5, 7, 4, 3, 2);
  expect(lines.native.mode).toBe("lines");
  expect(lines.native.drawCount).toBe(72);
  const keys = (positions) => {
    const result = new Set();
    for (let i = 0; i < positions.length; i += 6) {
      const points = [
        positions.slice(i, i + 3).join(","),
        positions.slice(i + 3, i + 6).join(","),
      ];
      result.add(points.sort((a, b) => a.localeCompare(b)).join("/"));
    }
    return result;
  };
  expect(keys(lines.attributes.position.array)).toEqual(
    keys(ref("parametric-addon-reference")("box lines")),
  );
  const copy = lines.clone();
  expect(copy.parameters).toEqual(lines.parameters);
  expect(copy.native).not.toBe(lines.native);
  expect(new F.LineSegments(copy).geometry).toBe(copy);
});

it("samples all six rounded box material charts and gives edits independent cloned storage", () => {
  const reference = ref("rounded-box-reference");
  for (const [segments, radius] of [
    [2, 0.1],
    [4, 1.7],
  ]) {
    const g = new RoundedBoxGeometry(2, 3, 4, segments, radius);
    const faces = reference(segments + " subdivisions of radius " + radius);
    expect(g).toBeInstanceOf(F.BoxGeometry);
    expect(g.index).toBeNull();
    expect(g.parameters.radius).toBe(Math.min(radius, 1));
    const { positions, normals, uvs } = g.native;
    const key = (values) =>
      Array.from(values, (n) => Math.round(1e5 * n)).join(",");
    let offset = 0;
    for (const { start, count, materialIndex } of g.groups) {
      expect(start).toBe(offset);
      offset += count;
      const actual = new Map(),
        expected = new Map(),
        chart = faces[materialIndex];
      for (let i = start; i < start + count; i++)
        actual.set(
          key([
            ...positions.slice(3 * i, 3 * i + 3),
            ...normals.slice(3 * i, 3 * i + 3),
          ]),
          uvs.slice(2 * i, 2 * i + 2),
        );
      for (let i = 0; i < chart.length; i += 8)
        expected.set(key(chart.slice(i, i + 6)), chart.slice(i + 6, i + 8));
      expect(new Set(actual.keys())).toEqual(new Set(expected.keys()));
      for (const [name, uv] of actual) close(uv, expected.get(name));
    }
    expect(offset).toBe(positions.length / 3);
    const copy = g.clone();
    expect(copy.type).toBe("RoundedBoxGeometry");
    expect(copy.parameters).toEqual(g.parameters);
    expect(copy.attributes.position.array).not.toBe(positions);
    const restored = new F.BufferGeometryLoader().parse(g.toJSON());
    expect(restored.groups).toEqual(g.groups);
    expect(restored.native.uvs).toEqual(uvs);
  }
  expect(
    RoundedBoxGeometry.fromJSON({ width: 3, radius: 0 }).parameters.width,
  ).toBe(3);
  expect(new RoundedBoxGeometry(1, 1, 1, 0).index.count).toBe(36);
  expect(() => new RoundedBoxGeometry(1, 1, 1, 2, -1)).toThrow(/radius/);
  expect(() => new RoundedBoxGeometry(1, 1, 1, 2000)).toThrow(/vertex limit/);
});

it("triangulates only extreme points into outward flat facets", () => {
  const points = [v(), v(1), v(0, 1), v(0, 0, 1), v(0.2, 0.2, 0.2)];
  const g = new ConvexGeometry(points);
  expect(g.index).toBeNull();
  expect(g.attributes.position.count).toBe(12);
  expect(g.attributes.normal.count).toBe(12);
  points[1].x = 10;
  expect(g.clone().native.computeBounds().max.x).toBe(1);
  expect(() => new ConvexGeometry(points.slice(0, 3))).toThrow();
  expect(() => new ConvexGeometry(new Array(16385))).toThrow(/16,384/);
});

it("projects a decal onto a scaled, rotated mesh under an unrefreshed parent without owning source buffers", () => {
  const parent = new F.Group();
  const plane = new F.PlaneGeometry(2, 2);
  const mesh = new F.Mesh(plane, new F.MeshStandardMaterial());
  parent.add(mesh);
  parent.position.set(3, 4, 5);
  mesh.rotation.y = Math.PI / 2;
  mesh.scale.set(1, 3, 2);
  const center = v(3, 4, 5),
    rotation = new F.Euler(0, Math.PI / 2, 0);
  const g = new DecalGeometry(mesh, center, rotation, v(-1, 2, 1));
  const { position, normal, uv } = g.attributes;
  expect(position.count).toBeGreaterThan(2);
  for (let i = 0; i < position.count; i++) {
    expect(position.getX(i)).toBeCloseTo(3, 6);
    expect(normal.getX(i)).toBeCloseTo(1, 6);
    expect(uv.getX(i)).toBeCloseTo(position.getZ(i) - 4.5, 6);
    expect(uv.getY(i)).toBeCloseTo(position.getY(i) / 2 - 1.5, 6);
  }
  expect(g.clone().native.positions).toEqual(g.native.positions);
  expect(JSON.stringify(g.toJSON())).not.toContain("PlaneGeometry");
  g.dispose();
  expect(plane.native.disposed).toBe(false);
  expect(new DecalGeometry(mesh).attributes.position.count).toBe(0);
  const plain = new F.Mesh(
    new F.BufferGeometry().setFromPoints([v(), v(0.1), v(0, 0.1)]),
  );
  const decal = new DecalGeometry(plain);
  expect(decal.attributes.position.count).toBe(3);
  expect(decal.attributes.normal).toBeUndefined();
  expect(() => new DecalGeometry(mesh, center, rotation, v(0, 1, 1))).toThrow();
  expect(
    () => new DecalGeometry(new F.Mesh(new F.PlaneGeometry(1, 1, 200, 200))),
  ).toThrow(/vertex limit/);
});

it("selects the recorded r187 teapot patches and loft walls, caps and seams", () => {
  const reference = ref("teapot-loft-reference");
  for (const args of [
    [3, true, true, true, true, true],
    [7, false, true, false, false, false],
  ]) {
    const g = new TeapotGeometry(1, ...args);
    const expected = reference("teapot with " + args[0] + " segments");
    expect(Array.from(g.index.array)).toEqual(expected.index);
    expect(g.native.uvs).toEqual(expected.uv);
    close(g.native.positions, expected.position);
    close(g.native.normals, expected.normal);
  }
  expect(new TeapotGeometry(1, 1).parameters.segments).toBe(2);
  expect(() => new TeapotGeometry(1, 2000)).toThrow(/vertex limit/);
  const sections = [0, 1, 3].map((z) =>
    [
      [0, 0],
      [2, 0],
      [1, 3],
      [-1, 1],
    ].map(([x, y]) => v(x * (1 + z * 0.1) + z / 4, y, z)),
  );
  for (const options of [
    { closed: false },
    { closed: true },
    { capStart: true, capEnd: true },
  ]) {
    const loft = new LoftGeometry(sections, options);
    const expected = reference("loft " + JSON.stringify(options));
    expect(loft.index.count).toBe(expected.index.length);
    const wall = sections.length * (4 + Number(options.closed !== false));
    close(
      loft.native.positions.slice(0, 3 * wall),
      expected.position.slice(0, 3 * wall),
    );
    close(loft.native.uvs.slice(0, 2 * wall), expected.uv.slice(0, 2 * wall));
    close(
      loft.native.normals.slice(0, 3 * wall),
      expected.normal.slice(0, 3 * wall),
    );
    expect(loft.clone().native.positions).toEqual(loft.native.positions);
  }
  expect(() => new LoftGeometry([new Array(4097)], { capEnd: true })).toThrow(
    /4,096/,
  );
  expect(() => new LoftGeometry([sections[0]])).toThrow(/sections/);
});

it("loads a typeface through managed I/O, preserves editable outlines and matches recorded r187 glyph groups", async () => {
  const manager = new F.LoadingManager(),
    loaded = vi.fn();
  manager.onLoad = loaded;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(fontData))),
  );
  try {
    const font = await new FontLoader(manager).loadAsync("local.json");
    expect(loaded).toHaveBeenCalledOnce();
    expect(font).toBeInstanceOf(Font);
    expect(font.isFont).toBe(true);
    expect(font.data.resolution).toBe(fontData.resolution);
    const [shape] = font.generateShapes("B", 12);
    expect(shape).toBeInstanceOf(F.Shape);
    expect(shape.holes).toHaveLength(2);
    const reference = recorded(
      new URL("../../text/tests/text-geometry.test.mjs", import.meta.url).href,
    );
    const label = new TextGeometry("Bi", { font });
    expect(label.groups).toEqual(reference("default").groups);
    expect(label.native.computeBounds().max.z).toBeCloseTo(50, 5);
    expect(label.clone().native.positions).toEqual(label.native.positions);
    const vertical = new TextGeometry("i\nB", {
      font,
      direction: "tb",
      size: 3,
      depth: 1,
      curveSegments: 3,
    });
    expect(vertical.groups).toEqual(reference("vertical").groups);
    expect(vertical.toJSON().type).toBe("BufferGeometry");
    const cubic = new Font({
      ...fontData,
      glyphs: { C: { ha: 10, o: "m 0 0 b 10 0 1 2 8 2 l 10 -2 l 0 -2" } },
    });
    expect(cubic.generateShapes("C")[0].curves[0].type).toBe(
      "CubicBezierCurve",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("bounds outline parsing, text expansion, subdivisions and missing glyphs", () => {
  const input = {
    ...fontData,
    glyphs: { A: { ha: 1, o: "m 0 0 l 1 0 l 0 1" } },
  };
  const font = new FontLoader().parse(input);
  expect(() => new Font(null)).toThrow(/glyphs/);
  expect(() => new Font({ ...input, glyphs: { A: { ha: 1, o: 4 } } })).toThrow(
    /outline/,
  );
  expect(
    () =>
      new Font({ ...input, glyphs: { A: { ha: 1, o: " ".repeat(65537) } } }),
  ).toThrow(/limit/);
  expect(() => font.generateShapes("X")).toThrow(/glyph/);
  expect(() => font.generateShapes("A".repeat(16385))).toThrow(/length/);
  expect(() => new TextGeometry("A")).toThrow(/font/);
  expect(() => new TextGeometry("A", { font, steps: 0 })).toThrow(
    /subdivisions/,
  );
  expect(
    () =>
      new TextGeometry("A", { font, bevelEnabled: true, bevelSegments: -1 }),
  ).toThrow(/subdivisions/);
  expect(() => new TextGeometry("A", { font, steps: 1e8 })).toThrow(
    /vertex limit/,
  );
  expect(
    () =>
      new TextGeometry("Bi", {
        font: new Font(fontData),
        curveSegments: 20000,
      }),
  ).toThrow(/outline/);
});
