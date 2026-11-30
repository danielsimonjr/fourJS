import {
  invalidVtk,
  vtkPrimitive,
  type VtkAsset,
  type VtkPiece,
  type VtkBudget,
  type VtkPrimitive,
} from "./vtk-data.js";
type Face = { ids: number[]; cell: number };
const tetra = [
  [0, 1, 3],
  [1, 2, 3],
  [2, 0, 3],
  [0, 2, 1],
];
const hex = [
  [0, 4, 7, 3],
  [1, 2, 6, 5],
  [0, 1, 5, 4],
  [3, 7, 6, 2],
  [0, 3, 2, 1],
  [4, 5, 6, 7],
];
const voxel = hex.map((face) => face.map((i) => [0, 1, 3, 2, 4, 5, 7, 6][i]));
const wedge = [
  [0, 1, 2],
  [3, 5, 4],
  [0, 3, 4, 1],
  [1, 4, 5, 2],
  [2, 5, 3, 0],
];
const pyramid = [
  [0, 3, 2, 1],
  [0, 1, 4],
  [1, 2, 4],
  [2, 3, 4],
  [3, 0, 4],
];
function prism(n: number) {
  const base = Array.from({ length: n }, (_, i) => i);
  return [
    [0, ...base.slice(1).reverse()],
    base.map((i) => n + i),
    ...base.map((i) => [i, (i + 1) % n, ((i + 1) % n) + n, i + n]),
  ];
}
const volumes = [tetra, voxel, hex, wedge, pyramid, prism(5), prism(6)];
const fixed = [0, 1, -1, 2, -1, 3, -1, -1, 4, 4, 4, 8, 8, 6, 5, 10, 12];

/** Projects a simple polygon onto its strongest coordinate plane. Convex faces keep their fan. */
function polygon(
  ids: number[],
  cell: number,
  positions: Float32Array,
  out: Face[],
  budget: VtkBudget,
) {
  const component = (i: number, k: number) =>
    positions[ids[i] * 3 + k] - positions[ids[0] * 3 + k];
  const normal = [0, 0, 0];
  for (let i = 1; i + 1 < ids.length; i++)
    for (let k = 0; k < 3; k++) {
      const u = (k + 1) % 3,
        v = (k + 2) % 3;
      normal[k] +=
        component(i, u) * component(i + 1, v) -
        component(i, v) * component(i + 1, u);
    }
  let axis = 0;
  for (let k = 1; k < 3; k++)
    if (Math.abs(normal[k]) > Math.abs(normal[axis])) axis = k;
  if (!normal[axis]) invalidVtk("Degenerate VTK polygon.");
  const x = (axis + 1) % 3,
    y = (axis + 2) % 3,
    sign = Math.sign(normal[axis]);
  const turn = (i: number, j: number, k: number) =>
    sign *
    ((component(j, x) - component(i, x)) * (component(k, y) - component(i, y)) -
      (component(j, y) - component(i, y)) *
        (component(k, x) - component(i, x)));
  if (
    ids.every(
      (_, i) => turn(i, (i + 1) % ids.length, (i + 2) % ids.length) >= 0,
    )
  ) {
    out.push({ ids, cell });
    return;
  }
  if (ids.length > 512)
    invalidVtk(
      "Concave VTK polygon exceeds the 512-vertex triangulation bound.",
    );
  budget.reserve(ids.length * 8 + (ids.length - 2) * 72);
  const ring = ids.map((_, i) => i);
  while (ring.length > 3) {
    let clipped = false;
    for (let j = 0; j < ring.length; j++) {
      const a = ring[(j + ring.length - 1) % ring.length],
        b = ring[j],
        c = ring[(j + 1) % ring.length];
      if (turn(a, b, c) <= 0) continue;
      if (
        ring.some(
          (p) =>
            p !== a &&
            p !== b &&
            p !== c &&
            turn(a, b, p) >= 0 &&
            turn(b, c, p) >= 0 &&
            turn(c, a, p) >= 0,
        )
      )
        continue;
      out.push({ ids: [ids[a], ids[b], ids[c]], cell });
      ring.splice(j, 1);
      clipped = true;
      break;
    }
    if (!clipped) invalidVtk("Invalid concave VTK polygon.");
  }
  out.push({ ids: ring.map((i) => ids[i]), cell });
}
/** VTK's perimeter-squared/projected-area ear criterion selects a diagonal on warped quads. */
function quadStart(ids: number[], positions: Float32Array): number {
  const delta = (from: number, to: number) =>
    [0, 1, 2].map(
      (k) => positions[3 * ids[to] + k] - positions[3 * ids[from] + k],
    );
  const cross = (a: number[], b: number[]) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const normal = cross(delta(0, 2), delta(1, 3));
  let best = Infinity,
    start = 0;
  for (let i = 0; i < 4; i++) {
    const a = delta((i + 3) % 4, i),
      b = delta(i, (i + 1) % 4),
      c = delta((i + 1) % 4, (i + 3) % 4),
      n = cross(a, b);
    const area = n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2];
    if (area <= 0) continue;
    const perimeter = Math.hypot(...a) + Math.hypot(...b) + Math.hypot(...c),
      score = (perimeter * perimeter) / area;
    if (score < best) {
      best = score;
      start = (i + 1) % 2;
    }
  }
  return start;
}
/** Extracts faces incident to one volume cell; independent 2D, 1D and 0D cells retain their topology. */
export function vtkGrid(
  piece: VtkPiece,
  conn: Uint32Array,
  offsets: Uint32Array,
  types: Uint32Array,
  budget: VtkBudget,
): VtkAsset {
  if (types.length !== offsets.length)
    invalidVtk("VTK cell type count mismatch.");
  const boundary = new Map<string, Face | null>();
  const triangles: Face[] = [],
    lines: Face[] = [],
    points: Face[] = [];
  let start = 0;
  for (let cell = 0; cell < types.length; cell++) {
    const end = offsets[cell],
      type = types[cell],
      size = end - start,
      min = type === 2 ? 1 : type === 4 ? 2 : 3;
    if (
      end > conn.length ||
      type >= fixed.length ||
      size < 0 ||
      (fixed[type] === -1 ? size < min : size !== fixed[type])
    )
      invalidVtk("Invalid or unsupported VTK cell type/size.");
    for (let i = start; i < end; i++)
      if (conn[i] >= piece.positions.length / 3)
        invalidVtk("VTK cell references an unknown point.");
    if (type >= 10) {
      for (const face of volumes[type - 10]) {
        budget.reserve(96 + face.length * 24);
        const ids = face.map((i) => conn[start + i]),
          key = ids
            .slice()
            .sort((a, b) => a - b)
            .join("/");
        if (boundary.has(key)) {
          if (boundary.get(key) === null)
            invalidVtk("Nonmanifold VTK volume face.");
          boundary.set(key, null);
        } else boundary.set(key, { ids, cell });
      }
    } else if (type !== 0) {
      budget.reserve(48 + size * 8);
      const ids = Array.from(conn.subarray(start, end));
      if (type <= 2) points.push({ ids, cell });
      else if (type <= 4) lines.push({ ids, cell });
      else if (type === 6) {
        budget.reserve(72 * (size - 2));
        for (let i = 0; i < size - 2; i++)
          triangles.push({
            cell,
            ids:
              i % 2
                ? [ids[i + 1], ids[i], ids[i + 2]]
                : [ids[i], ids[i + 1], ids[i + 2]],
          });
      } else {
        if (type === 8) [ids[2], ids[3]] = [ids[3], ids[2]];
        if (type === 7) polygon(ids, cell, piece.positions, triangles, budget);
        else triangles.push({ ids, cell });
      }
    }
    start = end;
  }
  if (start !== conn.length) invalidVtk("Unused VTK grid connectivity.");
  for (const face of boundary.values()) if (face) triangles.push(face);
  const primitives: VtkPrimitive[] = [];
  if (triangles.length)
    primitives.push(
      vtkPrimitive(
        piece,
        "triangles",
        triangles.reduce((n, f) => n + 3 * (f.ids.length - 2), 0),
        budget,
        (emit) => {
          for (const { ids, cell } of triangles) {
            const s = ids.length === 4 ? quadStart(ids, piece.positions) : 0;
            for (let i = 1; i < ids.length - 1; i++) {
              emit(ids[s], cell);
              emit(ids[(s + i) % ids.length], cell);
              emit(ids[(s + i + 1) % ids.length], cell);
            }
          }
        },
      ),
    );
  if (lines.length)
    primitives.push(
      vtkPrimitive(
        piece,
        "lines",
        lines.reduce((n, f) => n + 2 * (f.ids.length - 1), 0),
        budget,
        (emit) => {
          for (const { ids, cell } of lines)
            for (let i = 1; i < ids.length; i++) {
              emit(ids[i - 1], cell);
              emit(ids[i], cell);
            }
        },
      ),
    );
  if (points.length || !primitives.length)
    primitives.push(
      vtkPrimitive(
        piece,
        "points",
        points.reduce((n, f) => n + f.ids.length, 0),
        budget,
        (emit) => {
          for (const { ids, cell } of points)
            for (const i of ids) emit(i, cell);
        },
      ),
    );
  return { ...primitives[0], primitives };
}
