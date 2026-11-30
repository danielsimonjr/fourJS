import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createVtkLoader, type VtkLoaderOptions } from "../src/index.js";

const load = (data: string | Uint8Array, opts?: VtkLoaderOptions) =>
  createVtkLoader(opts).load(
    new Response(
      typeof data === "string" ? data : Uint8Array.from(data).buffer,
    ),
    "grid",
  );
const fixture = (name: string) =>
  readFileSync(new URL("./fixtures/vtu/" + name, import.meta.url));
it.each([
  "mixed-42-ascii.vtk",
  "mixed-42-binary.vtk",
  "mixed-51-ascii.vtk",
  "mixed-51-binary.vtk",
  "mixed-ascii.vtu",
  "mixed-base64.vtu",
  "mixed-raw.vtu",
])("reads VTK 9.3.1 mixed cells, colors and normals from %s", async (name) => {
  const a = await load(fixture(name)),
    [faces, line, point] = a.primitives!;
  expect(a.mode).toBe("triangles");
  expect(a.positions).toBe(faces.positions);
  expect(faces.positions.length / 9).toBe(6);
  expect(faces.indices).toBeUndefined();
  for (let i = 0; i < faces.positions.length; i += 9) {
    const z = [
      faces.positions[i + 2],
      faces.positions[i + 5],
      faces.positions[i + 8],
    ];
    expect(z.some((v) => v !== 0)).toBe(true);
  }
  expect(faces.normals?.slice(0, 3)).toEqual(Float32Array.of(0, 0, 1));
  expect(faces.colors?.[36 + 1]).toBeCloseTo(0.21586, 4);
  expect(faces.colors?.[36 + 3]).toBeCloseTo(64 / 255, 4);
  expect(line.mode).toBe("lines");
  expect([...line.positions]).toEqual([0, 0, 1, 0, 0, -1]);
  expect(point.mode).toBe("points");
  expect([...point.positions]).toEqual([1, 0, 0]);
});
function legacy(points: number[][], cells: [number, number[]][]): string {
  return (
    "# vtk DataFile Version 4.2\nmesh\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS " +
    points.length +
    " float\n" +
    points.flat().join(" ") +
    "\nCELLS " +
    cells.length +
    " " +
    cells.reduce((s, [, ids]) => s + ids.length + 1, 0) +
    "\n" +
    cells.map(([, ids]) => [ids.length, ...ids].join(" ")).join("\n") +
    "\nCELL_TYPES " +
    cells.length +
    "\n" +
    cells.map(([t]) => t).join(" ") +
    "\n"
  );
}
const p = Array.from({ length: 12 }, (_, i) => [
  Math.cos((i * Math.PI) / 3),
  Math.sin((i * Math.PI) / 3),
  i > 5 ? 1 : 0,
]);
it.each([
  [0, 0, 0],
  [1, 1, 1],
  [2, 5, 5],
  [3, 2, 2],
  [4, 5, 8],
  [5, 3, 3],
  [6, 5, 9],
  [7, 6, 12],
  [8, 4, 6],
  [9, 4, 6],
  [10, 4, 12],
  [11, 8, 36],
  [12, 8, 36],
  [13, 6, 24],
  [14, 5, 18],
  [15, 10, 48],
  [16, 12, 60],
])(
  "retains native draw counts for linear VTK cell type %i",
  async (type, size, count) => {
    const geom = await load(
      legacy(p, [[type, Array.from({ length: size }, (_, i) => i)]]),
    );
    expect(geom.indices).toHaveLength(count);
  },
);
it("clips ears of concave surface cells in their source winding", async () => {
  const xy = [
    [0, 0],
    [3, 0],
    [3, 3],
    [2, 3],
    [2, 1],
    [1, 1],
    [1, 3],
    [0, 3],
  ];
  for (const order of [xy, [...xy].reverse()]) {
    const a = await load(
      legacy(
        order.map(([x, y]) => [x, 0, y]),
        [[7, order.map((_, i) => i)]],
      ),
    );
    let area = 0;
    for (let i = 0; i < a.indices!.length; i += 3) {
      const [u, v, w] = Array.from(
        a.indices!.subarray(i, i + 3),
        (id) => order[id],
      );
      const cross =
        (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
      expect(Math.sign(cross)).toBe(order === xy ? 1 : -1);
      area += Math.abs(cross) / 2;
    }
    expect(area).toBe(7);
  }
});
it("rejects bad topology, offsets, raw framing and allocations", async () => {
  const good = legacy(p, [[10, [0, 1, 2, 3]]]);
  const modern = fixture("mixed-51-ascii.vtk").toString();
  for (const file of [
    legacy(p, [[17, [0, 1, 2]]]),
    legacy(p, [[10, [1, 2]]]),
    legacy(p, [[3, [0, 101]]]),
    legacy(p, [[7, [0, 0, 0]]]),
    legacy(p, [
      [10, [0, 1, 2, 3]],
      [10, [0, 1, 2, 3]],
      [10, [0, 1, 2, 3]],
    ]),
    good.replace("CELL_TYPES 1", "CELL_TYPES 0"),
    good.replace("CELL_TYPES", "BOGUS"),
    good + "CELL_TYPES 1\n5",
    modern.replace("OFFSETS vtktypeint64", "OFFSETS double"),
    modern.replace("0 4 8 10 11", "1 4 8 10 11"),
    good.replace("CELL_TYPES 1", "CELLS 0 0\nCELL_TYPES 1"),
    '<VTKFile><AppendedData encoding="raw">PAYLOAD</AppendedData></VTKFile>',
    '<VTKFile><AppendedData encoding="raw">_data',
  ])
    await expect(load(file)).rejects.toThrow();
  const ascii = fixture("mixed-ascii.vtu").toString();
  for (const bad of [
    ascii.replace('Name="types"', 'Name="bad"'),
    ascii.replace('NumberOfCells="4"', 'NumberOfCells="5"'),
    ascii.replace("<Cells>", "<X>").replace("</Cells>", "</X>"),
  ])
    await expect(load(bad)).rejects.toThrow();
  await expect(load(good, { maximumDecodedBytes: 512 })).rejects.toThrow();
});

it("matches VTK's surface-filter diagonal on a warped can.vtu quadrilateral", async () => {
  const corners = [
    [-0.9561219215393066, -3.445676565170288, -13.675259590148926],
    [-0.9426345825195312, -3.457650899887085, -13.754525184631348],
    [-0.6540069580078125, -3.401824474334717, -13.754502296447754],
    [-0.6425089836120605, -3.3932204246520996, -13.68120002746582],
  ];
  const a = await load(legacy(corners, [[9, [0, 1, 2, 3]]]));
  expect([...a.indices!]).toEqual([1, 2, 3, 1, 3, 0]);
});
