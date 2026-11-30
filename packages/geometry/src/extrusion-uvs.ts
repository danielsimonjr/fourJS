import type { BufferGeometry } from "./buffer-geometry.js";
import type { Point2D } from "./tessellation.js";
import type { Point3D } from "./primitives-3d.js";

/** Maps three triangle corners to UV coordinates. Cap and wall callbacks can use different projections. */
export type ExtrusionUVMapper = (
  surface: "cap" | "wall",
  a: Point3D,
  b: Point3D,
  c: Point3D,
) => readonly [Point2D, Point2D, Point2D];

/** Returns an independent extrusion with one UV per triangle corner, allowing seams across shared edges. */
export function applyExtrusionUVs(
  source: BufferGeometry,
  mapper: ExtrusionUVMapper,
): BufferGeometry {
  if (
    source.disposed ||
    source.mode !== "triangles" ||
    !source.uvs ||
    !source.groups.length
  )
    throw new RangeError(
      "Expected a live extrusion with cap or wall groups and texture coordinates.",
    );
  const output = source.indices ? source.toNonIndexed() : source.clone();
  const positions = output.positions;
  const point = (i: number) => ({
    x: positions[3 * i],
    y: positions[3 * i + 1],
    z: positions[3 * i + 2],
  });
  try {
    for (const { start, count, materialIndex } of output.groups) {
      if (
        (materialIndex !== 0 && materialIndex !== 1) ||
        start % 3 ||
        count % 3
      )
        throw new RangeError("Expected triangle-aligned cap and wall groups.");
      for (let i = start; i < start + count; i += 3) {
        const coords = mapper(
          materialIndex === 0 ? "cap" : "wall",
          point(i),
          point(i + 1),
          point(i + 2),
        );
        for (let j = 0; j < 3; j++) {
          const { x, y } = coords[j];
          if (
            !Number.isFinite(Math.fround(x)) ||
            !Number.isFinite(Math.fround(y))
          )
            throw new RangeError(
              "Extrusion UV coordinates must fit finite Float32 storage.",
            );
          output.uvs![2 * (i + j)] = x;
          output.uvs![2 * (i + j) + 1] = y;
        }
      }
    }
    return output;
  } catch (error) {
    output.dispose();
    throw error;
  }
}
