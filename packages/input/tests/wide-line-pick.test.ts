import { BufferGeometry } from "@fourjs/geometry";
import { Group, OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import { createWideLinePickable, pick, pickFromNode } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each(["pixels", "world"] as const)(
  "matches transformed r187 LineSegments2 segment IDs and world contact pairs in %s",
  (units) => {
    const positions = Float32Array.of(
      -0.9,
      0,
      -3,
      0.7,
      0.4,
      -6,
      0.1,
      -0.5,
      -2,
      0.1,
      0.5,
      -2,
      -0.3,
      0.2,
      0.25,
      0.05,
      -0.3,
      -4,
    );
    const geometry = new BufferGeometry({ positions, mode: "lines" }),
      node = new Group();
    node.transform.position.set(0.1, -0.025, -0.1);
    node.transform.scale.set(1.5, 0.75, 1);
    const viewport = { width: 240, height: 160 },
      width = units === "pixels" ? 12 : 0.18,
      threshold = units === "pixels" ? 2 : 0.03;
    const candidate = createWideLinePickable(node, geometry, {
      units,
      width,
      threshold,
      viewport,
      kind: "line-segments",
    });
    const cam = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1.5,
      near: 0.25,
      far: 20,
    });
    let hits = 0,
      misses = 0;
    for (const height of [160, 320]) {
      viewport.height = height;
      viewport.width = height * 1.5;
      // Segment, ray point and line point of each r187 hit, by row and column.
      const rows: {
        segment: number;
        point: number[];
        pointOnLine: number[];
      }[][][] = recording(`${units} at height ${height}`);
      for (let j = -5; j <= 5; j++)
        for (let i = -7; i <= 7; i++) {
          const x = i * 0.065,
            y = j * 0.065;
          const actual = pick(cam, x, y, [candidate]),
            expected = rows[j + 5][i + 7];
          if (actual.length) hits++;
          else misses++;
          expect(actual.map((h) => h.primitive!.index / 2)).toEqual(
            expected.map((h) => h.segment),
          );
          for (let k = 0; k < actual.length; k++) {
            // Native ray distances start at the camera near plane; the common world contact pair agrees beyond it.
            const p = actual[k].primitive!,
              e = expected[k];
            // The camera is at the origin.
            if (Math.hypot(...e.point) > 0.4)
              for (const [c, axis] of (["x", "y", "z"] as const).entries()) {
                expect(p.pointOnRay[axis]).toBeCloseTo(e.point[c], 5);
                expect(p.pointOnPrimitive[axis]).toBeCloseTo(
                  e.pointOnLine[c],
                  5,
                );
              }
          }
        }
    }
    expect(hits).toBeGreaterThan(5);
    expect(misses).toBeGreaterThan(5);
    geometry.dispose();
  },
);
it("uses strict cap boundaries, live viewport scale and all clip-depth ranges", () => {
  const geo = new BufferGeometry({
      positions: Float32Array.of(-0.5, 0, -2, 0.5, 0, -2),
      mode: "lines",
    }),
    node = new Group();
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.5,
    far: 5,
  });
  const viewport = { width: 100, height: 100 },
    p = createWideLinePickable(node, geo, {
      units: "pixels",
      width: 10,
      viewport,
    });
  for (const depth of [
    "negative-one-to-one",
    "zero-to-one",
    "reversed-zero-to-one",
  ] as const) {
    c.updateProjectionMatrix(depth);
    expect(pick(c, 0, 0.09, [p], [], depth)).toHaveLength(1);
    expect(pick(c, 0, 0.11, [p], [], depth)).toHaveLength(0);
    expect(pick(c, 0.55, 0, [p], [], depth)).toHaveLength(1);
  }
  c.updateProjectionMatrix("negative-one-to-one");
  viewport.height = 200;
  expect(pick(c, 0, 0.09, [p])).toHaveLength(0);
  expect(() => pickFromNode(node, [p])).toThrow(/camera/);
  viewport.height = 0;
  expect(() => pick(c, 0, 0, [p])).toThrow(RangeError);
  expect(() =>
    createWideLinePickable(node, geo, { units: "world", width: 0 }),
  ).toThrow(RangeError);
  const w = createWideLinePickable(node, geo, { units: "world", width: 0.5 });
  const ray = new Group();
  ray.transform.position.y = 0.25;
  expect(pickFromNode(ray, [w])).toHaveLength(0);
  ray.transform.position.set(0, 0.24, 0);
  expect(pickFromNode(ray, [w])).toHaveLength(1);
  geo.dispose();
});

it("clips both endpoint orders at the near plane and rejects segments behind or past the frustum", () => {
  const node = new Group(),
    c = new PerspectiveCamera({ near: 1, far: 10 });
  const geo = new BufferGeometry({
    mode: "lines",
    positions: Float32Array.of(
      0,
      0,
      0.5,
      0,
      0,
      -3,
      0,
      0,
      -3,
      0,
      0,
      0.5,
      0,
      0,
      0.25,
      0,
      0,
      -0.5,
      0,
      0,
      -12,
      0,
      0,
      -14,
    ),
  });
  const p = createWideLinePickable(node, geo, {
    units: "pixels",
    width: 4,
    kind: "line-segments",
    viewport: { width: 80, height: 80 },
  });
  expect(
    pick(c, 0, 0, [p])
      .map((h) => h.primitive!.index)
      .sort((a, b) => a - b),
  ).toEqual([0, 2]);
  geo.dispose();
});
