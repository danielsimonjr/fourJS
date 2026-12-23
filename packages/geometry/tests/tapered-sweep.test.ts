import { expect, it } from "vitest";
import { coneGeometry, cylinderGeometry } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

interface Cylinder {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint16Array;
  groups: { start: number; count: number; materialIndex: number }[];
}

it.each([
  { bottom: 0.8, top: 0, start: 0.23, sweep: -Math.PI / 3 },
  { bottom: 2, top: 0.4, start: 1.2, sweep: 0 },
  { bottom: 2, top: 0.4, start: -0.7, sweep: Math.PI * 2.75 },
  { bottom: 2, top: 0.4, start: 0.7, sweep: -Math.PI * 2 },
  { bottom: 0, top: 0.8, start: 0.7, sweep: -Math.PI * 3.25 },
  { bottom: 2, top: 0.4, start: 0.32, sweep: Math.PI * 1.4 },
  { bottom: 0, top: 1.2, start: -1.1, sweep: Math.PI / 3 },
  { bottom: 0.8, top: 0, start: 2.9, sweep: Math.PI / 2 },
  { bottom: 0.3, top: 1, start: 1.2, sweep: 2 * Math.PI },
])(
  "matches r187 tapered sides and cap sectors for %o",
  ({ bottom, top, start, sweep }) => {
    const segments = 7,
      rows = 3,
      height = 4;
    const data = {
      height,
      radialSegments: segments,
      heightSegments: rows,
      thetaStart: start,
      thetaLength: sweep,
    };
    const native =
      top === 0
        ? coneGeometry({ ...data, radius: bottom })
        : cylinderGeometry({ ...data, radiusTop: top, radiusBottom: bottom });
    const {
      position: rp,
      normal: rn,
      uv,
      index,
      groups,
    } = reference<Cylinder>(
      `radii ${bottom} to ${top}, sweep ${sweep} from ${start}`,
    );
    for (let y = 0; y <= rows; y++)
      for (let x = 0; x <= segments; x++) {
        const i = y * (segments + 1) + x,
          j = (rows - y) * (segments + 1) + x;
        // Native longitude starts on +X and r187 starts on +Z. Both use U along the sweep.
        const expected = [
          rp[j * 3 + 2],
          rp[j * 3 + 1],
          rp[j * 3],
          rn[j * 3 + 2],
          rn[j * 3 + 1],
          rn[j * 3],
          uv[j * 2],
          uv[j * 2 + 1],
        ];
        const actual = [
          ...native.positions.slice(i * 3, i * 3 + 3),
          ...native.normals!.slice(i * 3, i * 3 + 3),
          ...native.uvs!.slice(i * 2, i * 2 + 2),
        ];
        for (let k = 0; k < actual.length; k++)
          expect(actual[k]).toBeCloseTo(expected[k], 6);
      }
    expect(native.groups.map((group) => group.materialIndex)).toEqual(
      groups.map((group) => group.materialIndex),
    );
    for (const group of native.groups.filter((g) => g.materialIndex !== 0)) {
      const refGroup = groups.find(
        (g) => g.materialIndex === group.materialIndex,
      )!;
      expect(group.count).toBe(refGroup.count);
      // The two builders use different fan layouts. Match every triangle's three points
      // independently of index ordering so a wrapped final wedge cannot pass.
      for (let i = 0; i < group.count; i += 3) {
        const encode = (x: number, y: number, z: number) =>
          [x, y, z].map((n) => Math.round(n * 1e5)).join(",");
        const actual = [],
          expected = [];
        for (let k = 0; k < 3; k++) {
          const a = native.indices![group.start + i + k] * 3,
            b = index[refGroup.start + i + k] * 3;
          actual.push(
            encode(
              native.positions[a],
              native.positions[a + 1],
              native.positions[a + 2],
            ),
          );
          expected.push(encode(rp[b + 2], rp[b + 1], rp[b]));
        }
        expect(actual.sort()).toEqual(expected.sort());
      }
    }
    native.dispose();
  },
);

it("validates radii and angular bounds and retains the radius shorthand", () => {
  const cylinder = cylinderGeometry({ radius: 2, radiusTop: 0, capped: false });
  const cone = coneGeometry({ radius: 2, capped: false });
  expect(cylinder.positions).toEqual(cone.positions);
  expect(cylinder.indices).toEqual(cone.indices);
  expect(() => cylinderGeometry({ radiusBottom: 0, radiusTop: 0 })).toThrow(
    RangeError,
  );
  expect(() => cylinderGeometry({ radiusTop: -1 })).toThrow(RangeError);
  expect(() => cylinderGeometry({ radiusBottom: NaN })).toThrow(RangeError);
  expect(() => coneGeometry({ thetaStart: Infinity })).toThrow(RangeError);
  expect(() => coneGeometry({ thetaLength: NaN })).toThrow(RangeError);
  expect(() => coneGeometry({ thetaLength: Infinity })).toThrow(RangeError);
});

it.each([
  [0, 1],
  [1, 0],
  [1, 0.4],
])(
  "matches r187 side triangle diagonals and apex UV corners for radii %s/%s",
  (top, bottom) => {
    const count = 9,
      rows = 3;
    const native = cylinderGeometry({
      radiusTop: top,
      radiusBottom: bottom,
      radialSegments: count,
      heightSegments: rows,
    });
    const { index: ref, groups } = reference<
      Pick<Cylinder, "index" | "groups">
    >(`side triangles for radii ${top} and ${bottom}`);
    const actual = native.indices!;
    function key(a: number, b: number, c: number) {
      return [
        Math.min(a, b, c),
        ...(a < b && a < c ? [b, c] : b < c ? [c, a] : [a, b]),
      ].join(",");
    }
    try {
      expect(native.groups[0].count).toBe(groups[0].count);
      const actualFaces = new Set<string>(),
        expectedFaces = new Set<string>();
      const map = (i: number) =>
        (rows - Math.floor(i / (count + 1))) * (count + 1) + (i % (count + 1));
      for (let i = 0; i < native.groups[0].count; i += 3) {
        actualFaces.add(key(actual[i], actual[i + 1], actual[i + 2]));
        // The +X native meridian swaps X/Z, reflecting the r187 frame.
        expectedFaces.add(key(map(ref[i]), map(ref[i + 2]), map(ref[i + 1])));
      }
      expect(actualFaces).toEqual(expectedFaces);
    } finally {
      native.dispose();
    }
  },
);
