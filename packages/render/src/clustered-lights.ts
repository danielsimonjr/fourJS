import { Vector3 } from "@fourjs/math";
import type { Camera, PunctualLight } from "@fourjs/scene";
import { SpotLight } from "@fourjs/scene";

/** A camera-relative Forward+ grid. Rows start at the top of the viewport.
 * Each cell lists source-array indices in far-to-near bounding-center order.
 * Unbounded lights participate in every cell. */
export function assignClusteredLights(
  lights: readonly PunctualLight[],
  camera: Camera,
  columns: number,
  rows: number,
  slices: number,
  capacity = 64,
): number[][] {
  if (
    ![columns, rows, slices, capacity].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    )
  )
    throw new RangeError(
      "Cluster dimensions and capacity must be positive integers.",
    );
  const { near, far } = camera;
  if (!(near > 0 && far > near && Number.isFinite(far)))
    throw new RangeError(
      "Cluster assignment requires finite positive camera depth bounds.",
    );
  const count = columns * rows * slices;
  if (
    count > 1_048_576 ||
    count * Math.min(capacity, lights.length) > 16_777_216
  )
    throw new RangeError("Cluster assignment exceeds grid storage limits.");
  camera.updateViewMatrix();
  const direction = new Vector3();
  const bounds = lights
    .map((light, index) => {
      const center = light.getWorldPosition(new Vector3());
      let radius = light.range;
      if (radius > 0 && light instanceof SpotLight) {
        const angle = Math.min(Math.PI / 2, light.outerConeAngle);
        const wide = angle > Math.PI / 4;
        const offset = wide
          ? radius * Math.cos(angle)
          : radius / (2 * Math.cos(angle));
        center.addScaledVector(light.getWorldDirection(direction), offset);
        radius = wide ? radius * Math.sin(angle) : offset;
      }
      center.applyMatrix4(camera.viewMatrix);
      return { index, center, radius };
    })
    .sort((a, b) => a.center.z - b.center.z);
  const p = camera.projectionMatrix.elements;
  // Transform projected tile edges back into view coordinates at each depth.
  const edge = (ndc: number, depth: number, axis: number) =>
    (ndc * (p[15] - depth * p[11]) + depth * p[8 + axis] - p[12 + axis]) /
    p[5 * axis];
  const cells: number[][] = [];
  for (let z = 0; z < slices; z++) {
    const front = near * (far / near) ** (z / slices);
    const back = near * (far / near) ** ((z + 1) / slices);
    for (let y = 0; y < rows; y++) {
      const top = 1 - (2 * y) / rows,
        bottom = 1 - (2 * (y + 1)) / rows;
      const ys = [
        edge(top, front, 1),
        edge(top, back, 1),
        edge(bottom, front, 1),
        edge(bottom, back, 1),
      ];
      const ymin = Math.min(...ys),
        ymax = Math.max(...ys);
      for (let x = 0; x < columns; x++) {
        const left = (2 * x) / columns - 1,
          right = (2 * (x + 1)) / columns - 1;
        const xs = [
          edge(left, front, 0),
          edge(left, back, 0),
          edge(right, front, 0),
          edge(right, back, 0),
        ];
        const xmin = Math.min(...xs),
          xmax = Math.max(...xs);
        const cell: number[] = [];
        for (const { index, center, radius } of bounds) {
          const dx = Math.max(0, xmin - center.x, center.x - xmax);
          const dy = Math.max(0, ymin - center.y, center.y - ymax);
          const dz = Math.max(0, -back - center.z, center.z + front);
          if (radius <= 0 || dx * dx + dy * dy + dz * dz <= radius * radius) {
            cell.push(index);
            if (cell.length === capacity) break;
          }
        }
        cells.push(cell);
      }
    }
  }
  return cells;
}
