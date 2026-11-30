import { FourError } from "@fourjs/core";

/** Native VTK draw primitive, using shared point data or expanded cell attributes. */
export interface VtkPrimitive {
  readonly mode: "triangles" | "lines" | "points";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly colors?: Float32Array;
  readonly uvs?: Float32Array;
  readonly indices?: Uint32Array;
}

/** Primary geometry and, for an unstructured grid, all populated primitive streams. */
export interface VtkAsset extends VtkPrimitive {
  readonly primitives?: readonly VtkPrimitive[];
}

/** Raises a format-specific error at the asset boundary. */
export function invalidVtk(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "vtk" },
  });
}

/** Tracks cumulative allocations for decoded geometry, connectivity, and codec scratch. */
export class VtkBudget {
  constructor(private remaining: number) {}
  reserve(bytes: number): void {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > this.remaining)
      invalidVtk("VTK data exceeds maximumDecodedBytes.");
    this.remaining -= bytes;
  }
}

/** Parses a nonnegative integral VTK count. */
export function vtkCount(value: string | undefined): number {
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    invalidVtk("Invalid VTK count.");
  return Number(value);
}

/** Checks one native float attribute component. */
export function vtkFloat(value: number): number {
  if (!Number.isFinite(Math.fround(value)))
    invalidVtk("Invalid VTK float32 attribute.");
  return value;
}

/** Reads indexed polygons or strips from a validated list of exclusive cell end offsets. */
export interface VtkCells {
  readonly strips: boolean;
  readonly connectivity: Uint32Array;
  readonly offsets: Uint32Array;
  readonly firstCell: number;
}

/** Attribute streams and cell runs from one legacy or XML PolyData piece. */
export interface VtkPiece {
  positions: Float32Array;
  normals?: Float32Array;
  colors?: Float32Array;
  uvs?: Float32Array;
  cellColors?: Float32Array;
  cellNormals?: Float32Array;
  cells: VtkCells[];
}

/** Converts all polygons and strips into triangles while preserving point- and cell-bound attributes. */
export function vtkSurface(piece: VtkPiece, budget: VtkBudget): VtkAsset {
  const count = piece.positions.length / 3;
  let corners = 0;
  for (const { connectivity, offsets } of piece.cells) {
    let start = 0;
    for (const end of offsets) {
      if (end < start + 3 || end > connectivity.length)
        invalidVtk("Invalid VTK polygon/strip offset or size.");
      corners += 3 * (end - start - 2);
      start = end;
    }
    if (start !== connectivity.length)
      invalidVtk("Unused VTK cell connectivity.");
    for (const i of connectivity)
      if (i >= count) invalidVtk("VTK point index exceeds point count.");
  }
  return vtkPrimitive(piece, "triangles", corners, budget, (emit) => {
    for (const { strips, connectivity, offsets, firstCell } of piece.cells) {
      let start = 0;
      for (let cell = 0; cell < offsets.length; cell++) {
        const end = offsets[cell];
        for (let j = start; j < end - 2; j++) {
          const flipped = strips && (j - start) % 2 === 1;
          emit(connectivity[strips ? j : start], firstCell + cell);
          emit(connectivity[j + (flipped ? 2 : 1)], firstCell + cell);
          emit(connectivity[j + (flipped ? 1 : 2)], firstCell + cell);
        }
        start = end;
      }
    }
  });
}

/** Copies native streams and resolves each emitted point/cell pair against its source attributes. */
export function vtkPrimitive(
  piece: VtkPiece,
  mode: VtkPrimitive["mode"],
  corners: number,
  budget: VtkBudget,
  draw: (emit: (index: number, cell: number) => void) => void,
): VtkPrimitive {
  const expand = !!(piece.cellColors || piece.cellNormals);
  const hasNormals = !!(piece.normals || piece.cellNormals),
    hasColors = !!(piece.colors || piece.cellColors);
  budget.reserve(
    corners *
      4 *
      (expand
        ? 3 + (hasNormals ? 3 : 0) + (hasColors ? 4 : 0) + (piece.uvs ? 2 : 0)
        : 1),
  );
  const positions = expand ? new Float32Array(3 * corners) : piece.positions;
  const normals =
    expand && hasNormals ? new Float32Array(3 * corners) : piece.normals;
  const colors =
    expand && hasColors ? new Float32Array(4 * corners) : piece.colors;
  const uvs = expand && piece.uvs ? new Float32Array(2 * corners) : piece.uvs;
  const indices = expand ? undefined : new Uint32Array(corners);
  let out = 0;
  function emit(index: number, cell: number): void {
    if (indices) indices[out] = index;
    else {
      for (let c = 0; c < 3; c++) {
        positions[3 * out + c] = piece.positions[3 * index + c];
        if (normals)
          normals[3 * out + c] =
            piece.cellNormals?.[3 * cell + c] ?? piece.normals![3 * index + c];
      }
      if (colors)
        for (let c = 0; c < 4; c++)
          colors[4 * out + c] =
            piece.cellColors?.[4 * cell + c] ?? piece.colors![4 * index + c];
      if (uvs && piece.uvs)
        for (let c = 0; c < 2; c++) uvs[2 * out + c] = piece.uvs[2 * index + c];
    }
    out++;
  }
  draw(emit);
  return { mode, positions, normals, colors, uvs, indices };
}
