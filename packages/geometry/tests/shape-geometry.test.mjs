import { expect, it } from "vitest";
import { Shape, Path, ShapeGeometry, Vector2 } from "three";
import { shapeGeometry } from "../src/index.js";

it("matches r187 surface area, planar UVs, normals and per-shape draw ranges", () => {
  const rect = (x, y, w, h) =>
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ].map(([x, y]) => new Vector2(x, y));
  const inputs = [
    { outline: rect(-3, -2, 5, 4), holes: [rect(-1, -1, 1, 1)] },
    { outline: rect(4, 2, 3, 3) },
  ];
  const refs = inputs.map(({ outline, holes }) => {
    const s = new Shape(outline);
    s.holes = (holes ?? []).map((r) => new Path(r));
    return s;
  });
  for (const grouped of [false, true]) {
    const mesh = shapeGeometry(grouped ? inputs : inputs[0]),
      ref = new ShapeGeometry(grouped ? refs : refs[0]);
    expect(mesh.groups).toEqual(ref.groups);
    const streams = (pos, uv, n) =>
      Array.from({ length: pos.length / 3 }, (_, i) =>
        [
          ...pos.slice(3 * i, 3 * i + 3),
          ...uv.slice(2 * i, 2 * i + 2),
          ...n.slice(3 * i, 3 * i + 3),
        ].join(","),
      ).sort();
    expect(streams(mesh.positions, mesh.uvs, mesh.normals)).toEqual(
      streams(
        ref.attributes.position.array,
        ref.attributes.uv.array,
        ref.attributes.normal.array,
      ),
    );
    const area = (pos, indices) => {
      let sum = 0;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3).map((j) => j * 3);
        sum +=
          ((pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) -
            (pos[b + 1] - pos[a + 1]) * (pos[c] - pos[a])) /
          2;
      }
      return sum;
    };
    expect(area(mesh.positions, mesh.indices)).toBe(
      area(ref.attributes.position.array, ref.index.array),
    );
    mesh.dispose();
    ref.dispose();
  }
  expect(shapeGeometry([]).drawCount).toBe(0);
});

it("builds the r187 default triangle when called without an outline", () => {
  const native = shapeGeometry();
  const reference = new ShapeGeometry();
  const corners = (positions, indices) =>
    Array.from(indices, (i) =>
      Array.from(positions.slice(3 * i, 3 * i + 3)).join(","),
    ).sort();
  expect(corners(native.positions, native.indices)).toEqual(
    corners(reference.attributes.position.array, reference.index.array),
  );
  expect(native.groups).toEqual(reference.groups);
  native.dispose();
  reference.dispose();
});

it("removes a closing endpoint from each authored ring before indexing the combined surface", () => {
  const rect = (x, y, w, h) =>
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
      [x, y],
    ].map(([a, b]) => new Vector2(a, b));
  const outline = rect(2, 4, 8, 9),
    hole = rect(3, 5, 2, 3);
  const second = rect(20, 30, 2, 2);
  const author = new Shape(outline);
  author.holes.push(new Path(hole));
  const reference = new ShapeGeometry([author, new Shape(second)]);
  const native = shapeGeometry([
    { outline, holes: [hole] },
    { outline: second },
  ]);
  try {
    expect(native.groups).toEqual(reference.groups);
    expect(native.positions.length).toBe(
      reference.attributes.position.array.length,
    );
    const corners = (positions, indices, group) =>
      new Set(
        Array.from(indices.slice(group.start, group.start + group.count), (i) =>
          Array.from(positions.slice(3 * i, 3 * i + 3)).join(","),
        ),
      );
    for (const group of native.groups) {
      expect(corners(native.positions, native.indices, group)).toEqual(
        corners(
          reference.attributes.position.array,
          reference.index.array,
          group,
        ),
      );
    }
    expect(new Set(native.indices).size).toBe(native.vertexCount);
    expect(outline).toHaveLength(5);
    expect(hole).toHaveLength(5);
  } finally {
    native.dispose();
    reference.dispose();
  }
});
