import { expect, it } from "vitest";
import { Vector3 } from "three";
import { NRRDLoader } from "three/addons/loaders/NRRDLoader.js";
import {
  createNrrdLoader,
  sliceNrrdAnatomical,
  nrrdVoxelCoordinates,
  nrrdWorldPoint,
} from "../src/index.js";
const sizes = [2, 3, 4],
  labels = Uint8Array.from({ length: 24 }, (_, i) => i + 1);
async function read(directions, space = "right-anterior-superior") {
  const head = new TextEncoder().encode(
    [
      "NRRD0005",
      "type: uchar",
      "dimension: 3",
      "sizes: 2 3 4",
      "encoding: raw",
      "space: " + space,
      "space directions: " +
        directions.map((v) => "(" + v.join(",") + ")").join(" "),
      "space origin: (10,20,30)",
      "",
      "",
    ].join("\n"),
  );
  const buffer = new Uint8Array(head.length + labels.length);
  buffer.set(head);
  buffer.set(labels, head.length);
  return {
    volume: await createNrrdLoader().load(new Response(buffer), "test.nrrd"),
    ref: new NRRDLoader().parse(buffer.buffer),
  };
}
it.each([
  [
    [
      [2, 0, 0],
      [0, 3, 0],
      [0, 0, 4],
    ],
    "right-anterior-superior",
  ],
  [
    [
      [0, -2, 0],
      [0, 0, 3],
      [-4, 0, 0],
    ],
    "right-anterior-superior",
  ],
  [
    [
      [2, 0, 0],
      [0, 3, 0],
      [0, 0, 4],
    ],
    "left-posterior-superior",
  ],
])(
  "matches every pixel of every r187 anatomical plane under signed axis permutation",
  async (directions, space) => {
    const { volume, ref } = await read(directions, space);
    for (const [axis, plane] of ["sagittal", "coronal", "axial"].entries()) {
      const input = directions.findIndex((row) => row[axis] !== 0),
        spacing = Math.abs(directions[input][axis]);
      for (let index = 0; index < sizes[input]; index++) {
        const native = sliceNrrdAnatomical(volume, plane, index);
        const oracle = ref.extractPerpendicularPlane(
          ["x", "y", "z"][axis],
          index * spacing,
        );
        expect([native.width, native.height]).toEqual([
          oracle.iLength,
          oracle.jLength,
        ]);
        const values = [];
        for (let y = 0; y < native.height; y++)
          for (let x = 0; x < native.width; x++)
            values.push(ref.data[oracle.sliceAccess(x, y)]);
        expect([...native.data]).toEqual(values);
        for (let y = 0; y < native.height; y++)
          for (let x = 0; x < native.width; x++) {
            const offset = native.data[x + y * native.width] - 1;
            const xyz = nrrdWorldPoint(
              volume,
              ...nrrdVoxelCoordinates(volume, offset),
            );
            const expected = xyz.map((v, i) =>
              space === "left-posterior-superior" && i < 2 ? -v : v,
            );
            expect(
              native.origin.map(
                (v, i) => v + x * native.columnStep[i] + y * native.rowStep[i],
              ),
            ).toEqual(expected);
          }
      }
    }
  },
);
it("locates the first pixel and display steps in RAS and rejects ambiguous anatomy and unsafe allocations", async () => {
  const { volume } = await read(
    [
      [2, 0, 0],
      [0, 3, 0],
      [0, 0, 4],
    ],
    "left-anterior-superior",
  );
  const slice = sliceNrrdAnatomical(volume, "axial", 2);
  expect(slice.origin).toEqual([-12, 26, 38]);
  expect(slice.columnStep).toEqual([2, 0, 0]);
  expect(slice.rowStep).toEqual([0, -3, 0]);
  expect([...slice.data]).toEqual([18, 17, 16, 15, 14, 13]);
  expect(() => sliceNrrdAnatomical(volume, "invalid", 0)).toThrow(/plane/);
  for (const index of [-1, 3.5, 4])
    expect(() => sliceNrrdAnatomical(volume, "axial", index)).toThrow(/index/);
  for (const space of [undefined, "scanner-xyz"])
    expect(() => sliceNrrdAnatomical({ ...volume, space }, "axial", 0)).toThrow(
      /declared/,
    );
  expect(() =>
    sliceNrrdAnatomical(
      {
        ...volume,
        directions: [
          [1, 0, 0],
          [1, 0, 0],
          [0, 0, 1],
        ],
      },
      "axial",
      0,
    ),
  ).toThrow(/independent/);
  expect(() => sliceNrrdAnatomical(volume, "axial", 0, 1)).toThrow(
    /maximumBytes/,
  );
  expect(() => sliceNrrdAnatomical(volume, "axial", 0, NaN)).toThrow(
    /maximumBytes/,
  );
});

it.each([
  [
    [Math.cos(Math.PI / 12), Math.sin(Math.PI / 12), 0],
    [-Math.sin(Math.PI / 12), Math.cos(Math.PI / 12), 0],
    [0, 0, 1],
  ],
  [
    [2, 1, 0],
    [0, 3, 1],
    [0, -1, 4],
  ],
])(
  "resamples cardinal planes of a rotated or sheared file against the r187 physical matrix",
  async (a, b, c) => {
    const { volume, ref } = await read([a, b, c], "right-anterior-superior");
    for (const [axis, plane] of ["sagittal", "coronal", "axial"].entries()) {
      let measurements = 0;
      for (let index = 0; ; index++) {
        let result;
        try {
          result = sliceNrrdAnatomical(volume, plane, index);
        } catch (error) {
          expect(error.message).toMatch(/index/);
          break;
        }
        const { origin, width, height, columnStep, rowStep, data } = result;
        expect(columnStep[axis]).toBe(0);
        expect(rowStep[axis]).toBe(0);
        expect(data).toBeInstanceOf(Uint8Array);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const ijk = new Vector3()
              .fromArray(origin)
              .addScaledVector(new Vector3().fromArray(columnStep), x)
              .addScaledVector(new Vector3().fromArray(rowStep), y)
              .sub(new Vector3().fromArray(volume.origin))
              .applyMatrix4(ref.inverseMatrix)
              .addScalar(1e-12)
              .round();
            const inside = ijk
              .toArray()
              .every((value, d) => value >= 0 && value < volume.sizes[d]);
            expect(
              data[y * width + x],
              plane + " pixel " + [index, x, y].join(","),
            ).toBe(inside ? ref.data[ref.access(ijk.x, ijk.y, ijk.z)] : 0);
            measurements++;
          }
      }
      expect(measurements).toBeGreaterThan(12);
    }
    expect(() => sliceNrrdAnatomical(volume, "axial", 0, 1)).toThrow(
      /maximumBytes/,
    );
  },
);

it("preserves float32 intensities across coordinate conventions and uses zero outside the volume", async () => {
  const { volume } = await read(
    [
      [2, 4, 0],
      [0, 2, 0],
      [0, 0, 1],
    ],
    "right-anterior-superior",
  );
  const floats = {
    ...volume,
    data: Float32Array.from(volume.data, (v) => v / 16),
  };
  const labels = {
    ...floats,
    space: "left-posterior-superior",
    origin: [-10, -20, 30],
    directions: volume.directions.map(([x, y, z]) => [-x, -y, z]),
  };
  const output = sliceNrrdAnatomical(floats, "axial", 1);
  expect(sliceNrrdAnatomical(labels, "axial", 1)).toEqual(output);
  expect(output.data).toBeInstanceOf(Float32Array);
  expect([...output.data]).toContain(0);
  expect([...output.data].some((x) => x > 0 && x < 1)).toBe(true);
});

it("rejects a non-representable resampling grid before pixel allocation", async () => {
  const { volume } = await read(
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    "right-anterior-superior",
  );
  expect(() =>
    sliceNrrdAnatomical(
      {
        ...volume,
        directions: [
          [1, 1, 0],
          [1, 1 + Number.EPSILON, 0],
          [0, 0, 1],
        ],
      },
      "axial",
      0,
    ),
  ).toThrow(/supported coordinate range/);
});
