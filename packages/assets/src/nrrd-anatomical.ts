import { nrrdWorldPoint, type NrrdVolume } from "./nrrd.js";

type Axis = 0 | 1 | 2;
type Triple = [number, number, number];
const signs = {
  "right-anterior-superior": [1, 1, 1],
  ras: [1, 1, 1],
  "left-anterior-superior": [-1, 1, 1],
  las: [-1, 1, 1],
  "left-posterior-superior": [-1, -1, 1],
  lps: [-1, -1, 1],
} as const;

/** Anatomical slice names and top-to-bottom display orientation follow the r187 volume viewer. */
export type NrrdAnatomicalPlane = "sagittal" | "coronal" | "axial";
const planes = {
  sagittal: { normal: 0, column: 2, row: 1, columnSign: -1, rowSign: -1 },
  coronal: { normal: 1, column: 0, row: 2, columnSign: 1, rowSign: 1 },
  axial: { normal: 2, column: 0, row: 1, columnSign: 1, rowSign: -1 },
} as const;

/** Extracts an axis-aligned anatomical plane in RAS space. Index zero is the lowest physical plane on its normal axis. Origin is the first pixel's center. Permutations, reflections, spacing and translation are preserved. */
export function sliceNrrdAnatomical(
  volume: NrrdVolume,
  plane: NrrdAnatomicalPlane,
  index: number,
) {
  const name = volume.space?.toLowerCase() ?? "";
  if (!Object.hasOwn(signs, name))
    throw new RangeError(
      "An anatomical slice needs a declared RAS, LAS or LPS space.",
    );
  const basis = signs[name as keyof typeof signs];
  const axes: { file: Axis; step: number }[] = [];
  for (const file of [0, 1, 2] as const) {
    const direction = volume.directions[file];
    const active = ([0, 1, 2] as const).filter((axis) => direction[axis] !== 0);
    if (active.length !== 1 || axes[active[0]])
      throw new RangeError(
        "Anatomical slice requires independent axis-aligned directions.",
      );
    const axis = active[0];
    axes[axis] = { file, step: direction[axis] * basis[axis] };
  }
  if (!Object.hasOwn(planes, plane))
    throw new RangeError("Unknown anatomical plane.");
  const view = planes[plane],
    normal = axes[view.normal],
    column = axes[view.column],
    row = axes[view.row];
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= volume.sizes[normal.file]
  )
    throw new RangeError("Anatomical slice index outside volume.");
  const width = volume.sizes[column.file],
    height = volume.sizes[row.file];
  const colSign = Math.sign(column.step) * view.columnSign,
    rowSign = Math.sign(row.step) * view.rowSign;
  const first: Triple = [0, 0, 0],
    stride = [1, volume.sizes[0], volume.sizes[0] * volume.sizes[1]];
  first[normal.file] =
    normal.step > 0 ? index : volume.sizes[normal.file] - 1 - index;
  first[column.file] = colSign > 0 ? 0 : width - 1;
  first[row.file] = rowSign > 0 ? 0 : height - 1;
  const start = first[0] + first[1] * stride[1] + first[2] * stride[2];
  const dx = colSign * stride[column.file],
    dy = rowSign * stride[row.file];
  const data = volume.data.slice(0, width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data[y * width + x] = volume.data[start + y * dy + x * dx];
  const world = nrrdWorldPoint(volume, ...first);
  const origin: Triple = [
    world[0] * basis[0],
    world[1] * basis[1],
    world[2] * basis[2],
  ];
  const columnStep: Triple = [0, 0, 0],
    rowStep: Triple = [0, 0, 0];
  columnStep[view.column] = Math.abs(column.step) * view.columnSign;
  rowStep[view.row] = Math.abs(row.step) * view.rowSign;
  return { width, height, data, origin, columnStep, rowStep };
}
