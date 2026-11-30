import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { PointMaterial } from "@fourjs/materials";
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
