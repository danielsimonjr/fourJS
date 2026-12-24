import { expect, it } from "vitest";
import { createVtkLoader } from "../src/vtk.js";
import { readVtkXmlInput } from "../src/vtk-xml.js";

const rejected = { code: "UNTRUSTED_INPUT_REJECTED" };
/** Each case is refused or read in well under this; the old code needed far longer. */
const SOON = 180_000;

it(
  "passes over repeated VTK AppendedData openings in one scan",
  () => {
    const bytes = new TextEncoder().encode(
      ("<AppendedData".repeat(600) + ">").repeat(400),
    );
    const read = readVtkXmlInput(bytes, (b) => new TextDecoder().decode(b));
    expect(read.raw).toBeUndefined();
    expect(read.text).toHaveLength(bytes.length);
  },
  SOON,
);

it("still finds raw VTK appended data after an opening that is not raw", () => {
  const bytes = new TextEncoder().encode(
    '<AppendedData encoding="base64">_AAAA</AppendedData><AppendedData encoding="raw">_\u0001\u0002</AppendedData>',
  );
  const read = readVtkXmlInput(bytes, (b) => new TextDecoder().decode(b));
  expect([...read.raw!]).toEqual([1, 2]);
});

it("refuses legacy VTK attributes declared before the points or cells they describe", async () => {
  const head = "# vtk DataFile Version 3.0\nt\nASCII\nDATASET POLYDATA\n";
  const points = "POINTS 3 float\n0 0 0 1 0 0 0 1 0\n";
  const polygons = "POLYGONS 1 4\n3 0 1 2\n";
  const parse = (body: string) =>
    createVtkLoader().parse(new TextEncoder().encode(head + body).buffer);
  for (const body of [
    "POINT_DATA 0\nNORMALS n float\n" + points + polygons,
    "POINT_DATA 0\nCOLOR_SCALARS c 3\n" + points + polygons,
    "POINT_DATA 0\nTEXTURE_COORDINATES t 2 float\n" + points + polygons,
    points + "CELL_DATA 0\nNORMALS n float\n" + polygons,
    points + "CELL_DATA 0\nCOLOR_SCALARS c 3\n" + polygons,
    points +
      polygons +
      "CELL_DATA 1\nCOLOR_SCALARS c 3\n1 0 0\n" +
      "POLYGONS 1 4\n3 0 1 2\n",
  ])
    await expect(parse(body)).rejects.toMatchObject(rejected);
  const grid =
    "# vtk DataFile Version 3.0\nt\nASCII\nDATASET UNSTRUCTURED_GRID\n" +
    points +
    "CELL_DATA 0\nCOLOR_SCALARS c 3\nCELLS 1 4\n3 0 1 2\nCELL_TYPES 1\n5\n";
  await expect(
    createVtkLoader().parse(new TextEncoder().encode(grid).buffer),
  ).rejects.toMatchObject(rejected);
  const valid = await parse(
    points + polygons + "CELL_DATA 1\nCOLOR_SCALARS c 3\n1 0 0\n",
  );
  expect(valid.colors).toHaveLength(12);
});
