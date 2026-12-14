type Row =
  | { kind: "water"; time: number; color?: number[] }
  | { kind: "mip"; density: number; high?: number }
  | { kind: "isosurface"; threshold: number };
export const rows: readonly Row[];
export function expected(row: Row, bx: number, by: number): number[];
