import { Matrix4 } from "@fourjs/math";
import { resolveWorldTransform, type LightProbeGrid } from "@fourjs/scene";

/**
 * Packs transformed probe volumes into vec4 records shared by both fragment shaders.
 * The first record counts grids. Each six-record header contains the inverse world
 * matrix, dimensions/intensity, and resolution/coefficient offset. Nine RGB records
 * follow for every probe, in the scene grid's native order. Passing the previous
 * records reuses their identity on unchanged frames, including direct array edits.
 */
export function packLightProbeGrids(
  grids: readonly LightProbeGrid[],
  previous?: Float32Array,
): Float32Array {
  const ordered = grids
    .slice()
    .reverse()
    .filter((grid) => resolveWorldTransform(grid).determinantAffine() !== 0)
    .sort((a, b) => b.priority - a.priority);
  let offset = 1 + 6 * ordered.length;
  const count = ordered.reduce(
    (sum, grid) => sum + grid.coefficients.length / 3,
    offset,
  );
  if (count > 0x1000000)
    throw new RangeError(
      "Light probe grid offsets exceed exact float addressing.",
    );
  let data =
    previous?.length === count * 4 ? previous : new Float32Array(count * 4);
  function write(index: number, value: number): void {
    const rounded = Math.fround(value);
    if (data[index] === rounded) return;
    if (data === previous) data = previous.slice();
    data[index] = rounded;
  }
  write(0, ordered.length);
  const inverse = new Matrix4();
  for (const [index, grid] of ordered.entries()) {
    const header = (1 + 6 * index) * 4;
    const matrix = inverse.copy(resolveWorldTransform(grid)).invert().elements;
    for (let i = 0; i < 16; i++) write(header + i, matrix[i]);
    const { x, y, z } = grid.resolution;
    [
      grid.width,
      grid.height,
      grid.depth,
      grid.intensity,
      x,
      y,
      z,
      offset,
    ].forEach((v, i) => write(header + 16 + i, v));
    const coefficients = grid.coefficients;
    for (let i = 0; i < coefficients.length; i += 3, offset++) {
      write(offset * 4, coefficients[i]);
      write(offset * 4 + 1, coefficients[i + 1]);
      write(offset * 4 + 2, coefficients[i + 2]);
    }
  }
  return data;
}
