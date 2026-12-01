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

const bridge = [
  [0, 0],
  [6, 0],
  [6, 6],
  [0, 6],
  [0, 0],
  [1, 1],
  [1, 2],
  [2, 2],
  [2, 1],
  [1, 1],
];

function filledMesh(positions, indices, x, y) {
  let inside = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const points = Array.from(
      indices.slice(i, i + 3),
      (j) => new Vector2(positions[3 * j], positions[3 * j + 1]),
    );
    if (
      points.every(
        (p, j) =>
          points[(j + 1) % 3].clone().sub(p).cross(new Vector2(x, y).sub(p)) >
          0,
      )
    )
      inside++;
  }
  return inside;
}

it.each([0, 3, 5])(
  "fills a retraced bridge to a hole independently of the starting vertex (%s)",
  (start) => {
    for (const winding of [1, -1]) {
      const shifted = [...bridge.slice(start), ...bridge.slice(0, start)];
      if (winding < 0) shifted.reverse();
      const outline = shifted.map((p) => new Vector2(...p));
      const native = shapeGeometry({ outline }),
        ref = new ShapeGeometry(new Shape(outline));
      try {
        expect(native.drawCount).toBe(ref.index.count);
        for (let ix = -1; ix < 13; ix++)
          for (let iy = -1; iy < 13; iy++) {
            const x = ix / 2 + 0.127,
              y = iy / 2 + 0.213;
            const expected = Number(
              x > 0 &&
                x < 6 &&
                y > 0 &&
                y < 6 &&
                !(x > 1 && x < 2 && y > 1 && y < 2),
            );
            expect(filledMesh(native.positions, native.indices, x, y)).toBe(
              expected,
            );
            expect(
              filledMesh(ref.attributes.position.array, ref.index.array, x, y),
            ).toBe(expected);
          }
      } finally {
        native.dispose();
        ref.dispose();
      }
    }
  },
);

it("retains rejection for a transverse bow tie whose r187 triangles omit a lobe", () => {
  const outline = [
    [0, 0],
    [2, 2],
    [0, 2],
    [2, 0],
  ].map((p) => new Vector2(...p));
  const ref = new ShapeGeometry(new Shape(outline));
  try {
    expect(ref.index.count).toBe(3);
    const p = ref.attributes.position.array;
    expect(
      filledMesh(p, ref.index.array, 1.05, 0.2) +
        filledMesh(p, ref.index.array, 1.05, 1.8),
    ).toBe(1);
    expect(() => shapeGeometry({ outline })).toThrow(RangeError);
  } finally {
    ref.dispose();
  }
});

it.each([false, true])(
  "fills two lobes that share only a corner (reverse %s)",
  (reverse) => {
    const points = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
      [-2, 0],
      [-2, -2],
      [0, -2],
    ].map((p) => new Vector2(...p));
    if (reverse) points.reverse();
    const ref = new ShapeGeometry(new Shape(points)),
      native = shapeGeometry({ outline: points });
    try {
      expect(native.drawCount).toBe(ref.index.count);
      expect(native.groups).toEqual(ref.groups);
      for (let i = -5; i < 5; i++)
        for (let j = -5; j < 5; j++) {
          const x = i / 2 + 0.123,
            y = j / 2 + 0.234;
          const expected = Number(
            Math.abs(x) < 2 && Math.abs(y) < 2 && x * y > 0,
          );
          expect(filledMesh(native.positions, native.indices, x, y)).toBe(
            expected,
          );
          expect(
            filledMesh(ref.attributes.position.array, ref.index.array, x, y),
          ).toBe(expected);
        }
    } finally {
      ref.dispose();
      native.dispose();
    }
  },
);

it("refuses overlapping or oppositely wound lobes and invalid retraced bridges", () => {
  const cases = [
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
      [0, -2],
      [-2, -2],
      [-2, 0],
    ],
    [...bridge.slice(0, 5), ...bridge.slice(5).reverse()],
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [0, 0],
      [4, 2],
      [4, 3],
      [5, 3],
      [5, 2],
      [4, 2],
    ],
  ];
  for (const pairs of cases)
    expect(() =>
      shapeGeometry({ outline: pairs.map((p) => new Vector2(...p)) }),
    ).toThrow(RangeError);
});
