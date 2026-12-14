interface Row {
  name: string;
  near: number;
  far: number;
  stride: number;
  intensity: number;
}
export const rows: Row[];
export function expected(row: Row, x: number, y: number): number[];
