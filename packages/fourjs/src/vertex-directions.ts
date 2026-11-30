import type { DebugColor, DebugDrawBuffer } from "@fourjs/diagnostics";
import type { Material } from "@fourjs/materials";
import { Matrix3, Vector3 } from "@fourjs/math";
import type { Renderable } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";

/** Appends one world-space segment per vertex with the requested direction attribute.
 * Length is measured in scene units, independent of object scale. Tangent handedness
 * applies to bitangents and does not change the tangent direction.
 */
export function collectVertexDirections(
  buffer: DebugDrawBuffer,
  source: Renderable<Material>,
  kind: "normal" | "tangent",
  length = 1,
  color: DebugColor = [1, 0, 0, 1],
): number {
  if (!Number.isFinite(length) || length < 0)
    throw new RangeError("Direction length must be finite and nonnegative.");
  const geometry = source.geometry,
    normals = kind === "normal",
    directions = normals ? geometry.normals : geometry.tangents;
  if (!directions) return 0;
  const world = resolveWorldTransform(source);
  const matrix = normals ? new Matrix3().getNormalMatrix(world) : undefined;
  const origin = new Vector3(),
    direction = new Vector3(),
    count = geometry.positions.length / 3;
  for (let i = 0; i < count; i++) {
    origin.fromArray(geometry.positions, i * 3).applyMatrix4(world);
    direction.fromArray(directions, i * (normals ? 3 : 4));
    if (matrix) direction.applyNormalMatrix(matrix);
    else direction.transformDirection(world).normalize();
    buffer.addLine(origin, direction.scale(length).add(origin), color);
  }
  return count;
}
