import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix3, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { resolveWorldTransform } from "@fourjs/scene";

/** Displays one world-space line per authored normal or tangent. Add the guide mesh directly to the scene. */
export function createVertexDirectionGuide(
  target: Mesh,
  direction: "normal" | "tangent",
  size = 1,
  color: readonly [number, number, number, number] = direction === "normal"
    ? [1, 0, 0, 1]
    : [0, 1, 1, 1],
) {
  const material = new UnlitMaterial({ color });
  const geometry = new BufferGeometry({
    positions: new Float32Array(0),
    mode: "lines",
  });
  const mesh = new Mesh(geometry, material, {
    castShadow: false,
    receiveShadow: false,
  });
  const origin = new Vector3(),
    end = new Vector3(),
    normalMatrix = new Matrix3();
  function update(length = size) {
    if (!Number.isFinite(length) || length < 0)
      throw new RangeError("Guide length must be finite and nonnegative.");
    const source = target.geometry;
    const vectors = direction === "normal" ? source.normals : source.tangents;
    if (!vectors)
      throw new RangeError(
        "Geometry must contain the selected direction attribute.",
      );
    const matrix = resolveWorldTransform(target);
    if (direction === "normal") normalMatrix.getNormalMatrix(matrix);
    const count = source.vertexCount;
    const dest =
      geometry.positions.length === 6 * count
        ? geometry.positions
        : new Float32Array(6 * count);
    for (let i = 0; i < count; i++) {
      origin
        .fromArray(source.positions, 3 * i)
        .applyMatrix4(matrix)
        .toArray(dest, 6 * i);
      end.fromArray(vectors, (direction === "normal" ? 3 : 4) * i);
      if (direction === "normal") end.applyNormalMatrix(normalMatrix);
      else end.transformDirection(matrix).normalize();
      end
        .multiplyScalar(length)
        .add(origin)
        .toArray(dest, 6 * i + 3);
    }
    if (dest === geometry.positions) geometry.markDirty();
    else geometry.positions = dest;
  }
  function dispose() {
    mesh.parent?.remove(mesh);
    geometry.dispose();
    material.dispose();
    mesh.dispose();
  }
  try {
    update();
    return { mesh, update, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
