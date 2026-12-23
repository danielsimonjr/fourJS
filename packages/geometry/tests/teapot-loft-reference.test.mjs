import { expect, it } from "vitest";
import { Vector3 } from "@fourjs/math";
import { teapotGeometry, loftGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

it.each([
  [3, true, true, true, true, true],
  [7, false, true, false, false, false],
  [4, true, false, false, true, false],
  [6, false, false, true, true, true],
])(
  "matches teapot components and proportions at %i subdivisions",
  (segments, bottom, lid, body, fitLid, blinn) => {
    const g = teapotGeometry({
      size: 1,
      segments,
      bottom,
      lid,
      body,
      fitLid,
      blinn,
    });
    const ref = reference(`teapot with ${segments} segments`);
    expect(Array.from(g.indices)).toEqual(ref.index);
    expect(g.uvs).toEqual(ref.uv);
    for (const [values, key] of [
      [g.positions, "position"],
      [g.normals, "normal"],
    ]) {
      const expected = ref[key];
      expect(values.length).toBe(expected.length);
      expect(
        values.reduce(
          (max, v, i) => Math.max(max, Math.abs(v - expected[i])),
          0,
        ),
      ).toBeLessThan(1e-6);
    }
  },
);

it.each([
  { closed: false },
  { closed: true },
  { capStart: true, capEnd: true },
])("matches loft wall and cap shading on uneven sections (%j)", (options) => {
  const sections = [0, 1, 3].map((z) =>
    [
      [0, 0],
      [2, 0],
      [1, 3],
      [-1, 1],
    ].map(([x, y]) => new Vector3(x * (1 + z * 0.1) + z / 4, y, z)),
  );
  const native = loftGeometry(sections, options);
  const ref = reference(`loft ${JSON.stringify(options)}`);
  const wall =
    sections.length * (sections[0].length + Number(options.closed !== false));
  const tuples = (p, n, uv) =>
    Array.from({ length: p.length / 3 }, (_, i) =>
      [
        ...p.slice(i * 3, i * 3 + 3),
        ...n.slice(i * 3, i * 3 + 3),
        ...uv.slice(i * 2, i * 2 + 2),
      ].join(","),
    );
  const actual = tuples(native.positions, native.normals, native.uvs),
    expected = tuples(ref.position, ref.normal, ref.uv);
  expect(actual.slice(0, wall)).toEqual(expected.slice(0, wall));
  expect(new Set(actual.slice(wall))).toEqual(new Set(expected.slice(wall)));
  expect(native.indices.length).toBe(ref.index.length);
});
