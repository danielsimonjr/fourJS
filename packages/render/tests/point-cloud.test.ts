import { expect, it, vi } from "vitest";
import { BufferGeometry, BufferAttribute } from "@fourjs/geometry";
import {
  PointMaterial,
  ShaderPointMaterial,
  NodeMaterialBuilder,
} from "@fourjs/materials";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  PointCloud,
  buildRenderList,
  buildViewRenderList,
} from "../src/index.js";

it("preserves ranges, source ownership, per-view buffers and point-stream edits", () => {
  const source = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 1, 0, 0),
    mode: "points",
  });
  const material = new PointMaterial(),
    cloud = new PointCloud(source, material),
    scene = new Scene();
  expect(cloud.source).toBe(source);
  const view = createFullscreenViewport(new OrthographicCamera());
  scene.add(cloud);
  source.setDrawRange(1, 1);
  const items = () =>
    buildViewRenderList(buildRenderList(scene, []), view, [], {
      pixels: { width: 32, height: 16 },
    });
  const first = items()[0];
  expect([first.drawStart, first.drawCount]).toEqual([6, 6]);
  expect(first.geometry.indices?.length).toBe(12);
  const v = first.geometry.version;
  expect(items()[0].geometry.version).toBe(v);
  view.id = "other";
  expect(items()[0].geometry).not.toBe(first.geometry);
  source.positions[0] = 2;
  source.markDirty();
  expect(items()[0].geometry.positions[0]).toBeGreaterThan(1);
  expect(first.geometry.disposed).toBe(true);
  cloud.dispose();
  expect(source.disposed).toBe(false);
  expect(material.disposed).toBe(false);
  material.dispose();
  source.dispose();
});

it("rejects invalid sizes and triangle input", () => {
  const material = new PointMaterial({ size: 0 });
  expect(() => {
    material.size = -1;
  }).toThrow(RangeError);
  const g = new BufferGeometry({ positions: new Float32Array(0) });
  expect(() => new PointCloud(g, material)).toThrow(RangeError);
  g.dispose();
  material.dispose();
});

function projected() {
  const b = new NodeMaterialBuilder();
  b.output.clipPosition = b
    .modelViewProjection()
    .multiply(b.vec4(b.attribute("position"), 1));
  b.output.color = b.vec4(1, 1, 1, 1);
  return new ShaderPointMaterial(b.graph(), { projectCenters: true });
}
it("shares projected centers and named vertex streams across views, including indexed edits and material swaps", () => {
  const source = new BufferGeometry({
    mode: "points",
    positions: Float32Array.of(-1, 0, 0, 1, 0, 0),
    indices: Uint16Array.of(1, 0),
  });
  source.setAttribute(
    "gain",
    new BufferAttribute(Uint8Array.of(128, 255), 1, true),
  );
  const plain = new PointMaterial(),
    shader = projected();
  const points = new PointCloud<PointMaterial | ShaderPointMaterial>(
    source,
    plain,
  );
  const scene = new Scene().add(points);
  const view = createFullscreenViewport(new OrthographicCamera());
  const draw = () =>
    buildViewRenderList(buildRenderList(scene, []), view, [], {
      pixels: { width: 16, height: 16 },
    })[0].geometry;
  const cpu = draw();
  points.material = shader;
  const expanded = draw();
  expect(cpu.disposed).toBe(true);
  expect(expanded.positions).toEqual(
    Float32Array.of(
      -1,
      0,
      0,
      -1,
      0,
      0,
      -1,
      0,
      0,
      -1,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      0,
      1,
      0,
      0,
    ),
  );
  expect(expanded.indices).toEqual(
    Uint16Array.of(4, 5, 6, 4, 6, 7, 0, 1, 2, 0, 2, 3),
  );
  expect(expanded.getAttribute("gain")?.array).toEqual(
    Uint8Array.of(128, 128, 128, 128, 255, 255, 255, 255),
  );
  expect(expanded.getAttribute("gain")?.normalized).toBe(true);
  view.id = "other";
  expect(draw()).toBe(expanded);
  source.positions[0] = -0.5;
  source.markDirty();
  const next = draw();
  expect(next.positions[0]).toBe(-0.5);
  expect(expanded.disposed).toBe(true);
  points.material = plain;
  expect(draw()).not.toBe(next);
  expect(next.disposed).toBe(true);
  points.material = shader;
  const broken = vi
    .spyOn(source.attributes!, "copyTo")
    .mockImplementationOnce(() => {
      throw new Error("read failed");
    });
  expect(draw).toThrow(/read failed/);
  broken.mockRestore();
  const last = draw();
  points.dispose();
  expect(last.disposed).toBe(true);
  expect(source.disposed).toBe(false);
  for (const value of [plain, shader, source]) value.dispose();
});
it("bounds projected vertex and index allocations before expanding quads", () => {
  const source = new BufferGeometry({
    mode: "points",
    positions: new Float32Array(3 * 650000),
  });
  const material = projected(),
    points = new PointCloud(source, material);
  const scene = new Scene().add(points);
  const view = createFullscreenViewport(new OrthographicCamera());
  expect(() =>
    buildViewRenderList(buildRenderList(scene, []), view, []),
  ).toThrow(/64 MiB/);
  points.dispose();
  source.dispose();
  material.dispose();
});

it("replicates per-point color into all corners and widens expanded indices", () => {
  const count = 16385;
  const colors = new Float32Array(4 * count);
  colors.set([0.25, 0.5, 0.75, 1], colors.length - 4);
  const source = new BufferGeometry({
    mode: "points",
    positions: new Float32Array(3 * count),
    colors,
  });
  const material = projected(),
    points = new PointCloud(source, material);
  const scene = new Scene().add(points);
  const view = createFullscreenViewport(new OrthographicCamera());
  const list = buildRenderList(scene, []);
  const result = buildViewRenderList(list, view, [])[0].geometry;
  expect(result.indices).toBeInstanceOf(Uint32Array);
  expect(result.indices?.at(-1)).toBe(count * 4 - 1);
  for (let i = 0; i < 4; i++)
    expect(
      result.colors?.slice(-16 + 4 * i, i < 3 ? -12 + 4 * i : undefined),
    ).toEqual(Float32Array.of(0.25, 0.5, 0.75, 1));
  expect(
    buildViewRenderList(list, view, [], {
      pixels: { width: 8, height: 8, nativePoints: true },
    })[0].geometry,
  ).toBe(source);
  points.dispose();
  source.dispose();
  material.dispose();
});
