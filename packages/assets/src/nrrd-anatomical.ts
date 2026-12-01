import { nrrdWorldPoint, type NrrdVolume } from "./nrrd.js";

type Axis = 0 | 1 | 2;
/** Three components of an anatomical slice displacement.
 * @inline
 */
type Triple = [x: number, y: number, z: number];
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

/** Extracts a cardinal RAS intensity plane. Index zero starts at the lowest voxel-center bound. Oblique scans use nearest-neighbor resampling with zero outside the volume. The byte limit defaults to the larger of 64 MiB or the source volume. */
export function sliceNrrdAnatomical(
  volume: NrrdVolume,
  plane: NrrdAnatomicalPlane,
  index: number,
  maximumBytes = Math.max(64 * 1024 * 1024, volume.data.byteLength),
) {
  if (!Object.hasOwn(planes, plane))
    throw new RangeError("Unknown anatomical plane.");
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1)
    throw new RangeError(
      "Anatomical slice maximumBytes must be a positive safe integer.",
    );
  const name = volume.space?.toLowerCase() ?? "";
  if (!Object.hasOwn(signs, name))
    throw new RangeError(
      "An anatomical slice needs a declared RAS, LAS or LPS space.",
    );
  const basis = signs[name as keyof typeof signs];
  const axes: DisplayAxis[] = [];
  for (const file of [0, 1, 2] as const) {
    const direction = volume.directions[file];
    const active = ([0, 1, 2] as const).filter((axis) => direction[axis] !== 0);
    if (active.length !== 1 || axes[active[0]])
      return sampleOblique(volume, plane, index, basis, maximumBytes);
    const axis = active[0];
    axes[axis] = { file, step: direction[axis] * basis[axis] };
  }
  const view = planes[plane];
  if (
    volume.sizes[axes[view.column].file] *
      volume.sizes[axes[view.row].file] *
      volume.data.BYTES_PER_ELEMENT >
    maximumBytes
  )
    throw new RangeError("Anatomical slice exceeds maximumBytes.");
  return sampleAxes(volume, plane, index, axes, basis);
}

interface DisplayAxis {
  file: Axis;
  step: number;
}
const fileAxes: readonly DisplayAxis[] = [
  { file: 0, step: 1 },
  { file: 1, step: 1 },
  { file: 2, step: 1 },
];

/** Extracts a display plane using anatomical orientation for intensity volumes or the original file axes for segmentation labels. In RAS, LAS and LPS spaces, output placement uses RAS coordinates. Otherwise segmentation planes retain the file's coordinate system. */
export function sliceNrrdDisplay(
  volume: NrrdVolume,
  plane: NrrdAnatomicalPlane,
  index: number,
) {
  if (!volume.segmentation) return sliceNrrdAnatomical(volume, plane, index);
  const name = volume.space?.toLowerCase() ?? "";
  const basis = Object.hasOwn(signs, name)
    ? signs[name as keyof typeof signs]
    : signs.ras;
  return sampleAxes(volume, plane, index, fileAxes, basis);
}

function sampleAxes(
  volume: NrrdVolume,
  plane: NrrdAnatomicalPlane,
  index: number,
  axes: readonly DisplayAxis[],
  basis: readonly number[],
) {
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
  function step(file: Axis, sign: number): Triple {
    const axis = volume.directions[file];
    return [
      axis[0] * basis[0] * sign || 0,
      axis[1] * basis[1] * sign || 0,
      axis[2] * basis[2] * sign || 0,
    ];
  }
  const columnStep = step(column.file, colSign),
    rowStep = step(row.file, rowSign);
  return { width, height, data, origin, columnStep, rowStep };
}

function cross(a: Triple, b: Triple): Triple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function dot(a: Triple, b: Triple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function nearestVoxel(value: number): number {
  // Fix half-voxel ties to the higher index even after the inverse affine rounds off.
  return Math.floor(
    value + 0.5 + 8 * Number.EPSILON * Math.max(1, Math.abs(value)),
  );
}

/** Samples a cardinal plane of an oblique file grid using the inverse physical affine. */
function sampleOblique(
  volume: NrrdVolume,
  plane: NrrdAnatomicalPlane,
  index: number,
  basis: readonly number[],
  maximumBytes: number,
) {
  const view = planes[plane];
  const directions = volume.directions.map((v): Triple => [
    v[0] * basis[0],
    v[1] * basis[1],
    v[2] * basis[2],
  ]);
  const [a, b, c] = directions;
  const inverse = [cross(b, c), cross(c, a), cross(a, b)];
  const det = dot(a, inverse[0]);
  if (!Number.isFinite(det) || det === 0)
    throw new RangeError(
      "Anatomical slice requires independent finite space directions.",
    );
  const low: Triple = [0, 0, 0],
    high: Triple = [0, 0, 0],
    spacing: Triple = [0, 0, 0],
    sizes: Triple = [0, 0, 0];
  for (const axis of [0, 1, 2] as const) {
    for (const file of [0, 1, 2] as const) {
      inverse[file][axis] /= det;
      const extent = directions[file][axis] * (volume.sizes[file] - 1);
      low[axis] += Math.min(0, extent);
      high[axis] += Math.max(0, extent);
    }
    // A unit step in the file's voxel metric, measured along this RAS axis.
    const nominal =
      1 / Math.hypot(inverse[0][axis], inverse[1][axis], inverse[2][axis]);
    const extent = high[axis] - low[axis];
    const intervals = Math.ceil(extent / nominal);
    sizes[axis] = intervals + 1;
    if (
      !Number.isSafeInteger(sizes[axis]) ||
      !Number.isFinite(nominal) ||
      nominal <= 0
    )
      throw new RangeError(
        "Anatomical slice grid exceeds the supported coordinate range.",
      );
    spacing[axis] = intervals > 0 ? extent / intervals : nominal;
  }
  if (!Number.isSafeInteger(index) || index < 0 || index >= sizes[view.normal])
    throw new RangeError("Anatomical slice index outside volume.");
  const width = sizes[view.column],
    height = sizes[view.row];
  if (width * height * volume.data.BYTES_PER_ELEMENT > maximumBytes)
    throw new RangeError("Anatomical slice exceeds maximumBytes.");
  const first: Triple = [...low];
  first[view.normal] += index * spacing[view.normal];
  if (view.columnSign < 0) first[view.column] = high[view.column];
  if (view.rowSign < 0) first[view.row] = high[view.row];
  const columnStep: Triple = [0, 0, 0],
    rowStep: Triple = [0, 0, 0];
  columnStep[view.column] = spacing[view.column] * view.columnSign;
  rowStep[view.row] = spacing[view.row] * view.rowSign;
  const start = inverse.map((row) => dot(row, first));
  const dx = inverse.map((row) => dot(row, columnStep));
  const dy = inverse.map((row) => dot(row, rowStep));
  const ScalarArray = volume.data.constructor as new (
    length: number,
  ) => NrrdVolume["data"];
  const data = new ScalarArray(width * height);
  const [nx, ny, nz] = volume.sizes;
  for (let y = 0; y < height; y++) {
    const u = start[0] + y * dy[0],
      v = start[1] + y * dy[1],
      w = start[2] + y * dy[2];
    for (let x = 0; x < width; x++) {
      const i = nearestVoxel(u + x * dx[0]),
        j = nearestVoxel(v + x * dx[1]),
        k = nearestVoxel(w + x * dx[2]);
      if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz)
        data[y * width + x] = volume.data[i + nx * (j + ny * k)];
    }
  }
  const origin: Triple = [
    first[0] + basis[0] * volume.origin[0],
    first[1] + basis[1] * volume.origin[1],
    first[2] + basis[2] * volume.origin[2],
  ];
  return { width, height, data, origin, columnStep, rowStep };
}
