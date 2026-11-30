import { sphereGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, type Texture } from "@fourjs/render";

/** Builds an inward-facing panorama with a flat floor below the capture point.
 * Set the mesh's Y position to the capture height to place the floor at world Y=0.
 * The caller owns the new geometry and material and retains ownership of the texture.
 */
export function createGroundedSkybox(
  map: Texture,
  height: number,
  radius: number,
  resolution = 128,
): Mesh<UnlitMaterial> {
  if (map.dimension !== "2d")
    throw new RangeError("A grounded skybox requires a 2D panorama.");
  if (!Number.isFinite(height) || height <= 0)
    throw new RangeError(
      "Panorama capture height must be positive and finite.",
    );
  if (!Number.isFinite(resolution) || resolution <= 0)
    throw new RangeError("Skybox resolution must be positive and finite.");
  const columns = Math.max(3, Math.floor(2 * resolution));
  const rings = Math.max(2, Math.floor(resolution));
  const geometry = sphereGeometry({
    radius,
    widthSegments: columns,
    heightSegments: rings,
  });
  const positions = geometry.positions;
  const transition = -1.5 * height;
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1];
    // Continue the lower cap onto a horizontal plane with a smooth transition at its edge.
    const scale =
      y >= 0 ? 1 : y < transition ? -height / y : 1 - (y / transition) ** 2 / 3;
    positions[i] *= -scale;
    positions[i + 1] *= scale;
    positions[i + 2] *= -scale;
  }
  const indices = geometry.indices!;
  for (let i = 0; i < indices.length; i += 3) {
    const tmp = indices[i];
    indices[i] = indices[i + 2];
    indices[i + 2] = tmp;
  }
  // At each pole, sample the middle of each incident triangle's longitude interval.
  const uv = geometry.uvs!;
  const lastRow = rings * (columns + 1);
  for (let x = 0; x <= columns; x++) {
    uv[x * 2] -= 0.5 / columns;
    uv[(lastRow + x) * 2] += 0.5 / columns;
  }
  geometry.computeVertexNormals();
  return new Mesh(geometry, new UnlitMaterial({ map, depthWrite: false }), {
    castShadow: false,
    receiveShadow: false,
  });
}
