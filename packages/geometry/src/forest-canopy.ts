import { BufferAttribute } from "./buffer-attribute.js";
import type { BufferGeometry } from "./buffer-geometry.js";
import { icosahedronGeometry } from "./polyhedron.js";
import { mergeVertices } from "./merge-vertices.js";

/** Creates the welded, tapered forest canopy with dome normals and crown-height attribute. */
export function forestCanopyGeometry(
  options: {
    radius?: number;
    height?: number;
    detail?: number;
    distortion?: number;
  } = {},
): BufferGeometry {
  const { radius = 1.3, height = 4, detail = 0, distortion = 0.5 } = options;
  if (
    ![radius, height, distortion].every(Number.isFinite) ||
    !Number.isSafeInteger(detail) ||
    detail < 0 ||
    detail > 64
  )
    throw new RangeError("Invalid forest canopy dimensions or detail.");
  const source = icosahedronGeometry({ detail });
  let geometry: BufferGeometry;
  try {
    source.uvs = undefined;
    source.normals = undefined;
    geometry = mergeVertices(source);
  } finally {
    source.dispose();
  }
  const position = geometry.positions,
    normals = new Float32Array(position.length),
    ao = new Float32Array(geometry.vertexCount);
  for (let i = 0; i < ao.length; i++) {
    const offset = i * 3,
      x = position[offset],
      y = position[offset + 1],
      z = position[offset + 2],
      h = (y + 1) / 2;
    const noise =
      Math.sin(x * 3.1) * Math.sin(y * 2.7 + 1.3) * Math.sin(z * 3.5 + 2.1);
    const r = (1 - 0.62 * h) * (1 + distortion * noise);
    position[offset] = x * r * radius;
    position[offset + 1] = h * height;
    position[offset + 2] = z * r * radius;
    const inv = 1 / Math.hypot(x, 0.55, z);
    normals[offset] = x * inv;
    normals[offset + 1] = 0.55 * inv;
    normals[offset + 2] = z * inv;
    ao[i] = h;
  }
  geometry.normals = normals;
  geometry.setAttribute("ao", new BufferAttribute(ao, 1));
  return geometry;
}
