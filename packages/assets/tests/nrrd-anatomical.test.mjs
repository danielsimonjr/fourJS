import { expect, it } from "vitest";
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
it("locates the first pixel and display steps in RAS and rejects ambiguous or oblique anatomy", async () => {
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
  for (const directions of [
    [
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [1, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
  ])
    expect(() =>
      sliceNrrdAnatomical({ ...volume, directions }, "axial", 0),
    ).toThrow(/axis-aligned/);
});
