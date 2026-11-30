import { Matrix4 } from "@fourjs/math";
import { resolveWorldTransform, type LightProbeGrid } from "@fourjs/scene";

/**
 * Packs transformed probe volumes into vec4 records shared by both fragment shaders.
 * The first record counts grids. Each six-record header contains the inverse world
 * matrix, dimensions/intensity, and resolution/coefficient offset. Nine RGB records
 * follow for every probe, in the scene grid's native order.
 */
export function packLightProbeGrids(
  grids: readonly LightProbeGrid[],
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
  const data = new Float32Array(count * 4);
  data[0] = ordered.length;
  const inverse = new Matrix4();
  for (const [index, grid] of ordered.entries()) {
    const header = (1 + 6 * index) * 4;
    data.set(
      inverse.copy(resolveWorldTransform(grid)).invert().elements,
      header,
    );
    data.set(
      [grid.width, grid.height, grid.depth, grid.intensity],
      header + 16,
    );
    const { x, y, z } = grid.resolution;
    data.set([x, y, z, offset], header + 20);
    const coefficients = grid.coefficients;
    for (let i = 0; i < coefficients.length; i += 3, offset++) {
      data[offset * 4] = coefficients[i];
      data[offset * 4 + 1] = coefficients[i + 1];
      data[offset * 4 + 2] = coefficients[i + 2];
    }
  }
  return data;
}
