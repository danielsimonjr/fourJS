import { geometryPrimitiveRange, type BufferGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  StandardMaterial,
  UnlitMaterial,
  type MaterialTexture,
  type MaterialTextureWrap,
} from "@fourjs/materials";
import { Box3, srgbToLinear, Vector3 } from "@fourjs/math";
import { BatchedMesh, Renderable } from "@fourjs/render";
import {
  DEFAULT_LAYER_MASK,
  resolveWorldTransform,
  type Node,
} from "@fourjs/scene";

/** Selects visible triangle surfaces contributing to a voxel field. */
export interface VoxelSceneOptions {
  readonly layers?: number;
  readonly exclude?: ReadonlySet<Node>;
  readonly minOpacity?: number;
}

/** World-space triangles before rasterization, with linear material factors. */
export interface VoxelSceneTriangle {
  readonly vertices: readonly [Vector3, Vector3, Vector3];
  readonly albedo: readonly number[];
  readonly emissive: readonly number[];
  readonly side: "front" | "back" | "double";
}

function address(value: number, wrap: MaterialTextureWrap | undefined): number {
  if (wrap === "repeat") return value - Math.floor(value);
  if (wrap === "mirrored-repeat")
    return 1 - Math.abs((((value % 2) + 2) % 2) - 1);
  return Math.max(0, Math.min(1, value));
}

function sample(
  map: MaterialTexture | null,
  geometry: BufferGeometry,
  ids: number[],
  rows: Float32Array | null,
  offset: number,
): number[] {
  const uv = rows?.[offset + 3] ? geometry.uvs1 : geometry.uvs;
  if (
    !map?.data ||
    !uv ||
    map.data.length !== map.width * map.height * 4 ||
    (map.dimension && map.dimension !== "2d")
  )
    return [1, 1, 1, 1];
  let u = 0,
    v = 0;
  for (const id of ids) {
    u += uv[2 * id] / 3;
    v += uv[2 * id + 1] / 3;
  }
  const s = rows
    ? u + rows[offset] * u + rows[offset + 1] * v + rows[offset + 2]
    : u;
  const t = rows
    ? v + rows[offset + 4] * u + rows[offset + 5] * v + rows[offset + 6]
    : v;
  const x = Math.min(
    map.width - 1,
    Math.floor(address(s, map.wrapS) * map.width),
  );
  const y = Math.min(
    map.height - 1,
    Math.floor(address(t, map.wrapT) * map.height),
  );
  const pixel = Array.from(
    map.data.subarray((y * map.width + x) * 4, (y * map.width + x) * 4 + 4),
    (v) => v / 255,
  );
  if (map.colorSpace === "srgb")
    for (let c = 0; c < 3; c++) pixel[c] = srgbToLinear(pixel[c]);
  return pixel;
}

/** Visits supported visible triangle nodes in scene traversal order. */
export function visitVoxelMeshes(
  root: Node,
  options: VoxelSceneOptions,
  callback: (mesh: Renderable) => void,
): void {
  const visit = (node: Node) => {
    if (!node.visible) return;
    if (
      node instanceof Renderable &&
      !(node instanceof BatchedMesh) &&
      node.geometry.mode === "triangles" &&
      node.layers & (options.layers ?? DEFAULT_LAYER_MASK) &&
      !options.exclude?.has(node)
    )
      callback(node as Renderable);
    for (const child of node.children) visit(child);
  };
  visit(root);
}

/** Narrows visible, live materials supported by the voxel surface collector. */
export function voxelMaterial(
  material: unknown,
): material is StandardMaterial | LitMaterial | UnlitMaterial {
  return (
    (material instanceof StandardMaterial ||
      material instanceof LitMaterial ||
      material instanceof UnlitMaterial) &&
    material.visible &&
    !material.disposed
  );
}

/** Collects native unlit, lit and standard surfaces, including geometry draw ranges and material groups.
 * CPU-readable RGBA8 maps modulate triangle colors at their centroid. Unlit surfaces contribute emission.
 */
export function collectVoxelSceneTriangles(
  root: Node,
  options: VoxelSceneOptions = {},
): VoxelSceneTriangle[] {
  const triangles: VoxelSceneTriangle[] = [];
  const minOpacity = options.minOpacity ?? 0.1;
  if (!Number.isFinite(minOpacity) || minOpacity < 0 || minOpacity > 1)
    throw new RangeError("minOpacity must be in [0,1].");
  visitVoxelMeshes(root, options, (node) => {
    const geometry: BufferGeometry = node.geometry;
    const world = resolveWorldTransform(node);
    const groups =
      Array.isArray(node.material) && geometry.groups.length
        ? geometry.groups
        : [undefined];
    for (const group of groups) {
      const material: unknown = Array.isArray(node.material)
        ? node.material[group?.materialIndex ?? 0]
        : node.material;
      if (!voxelMaterial(material)) continue;
      const standard = material instanceof StandardMaterial;
      const color = standard ? material.baseColor : material.color;
      const opacity = material.transparent ? material.opacity * color[3] : 1;
      if (opacity < minOpacity) continue;
      const rows = standard ? material.textureTransformRows : null;
      const span = geometryPrimitiveRange(geometry, group);
      for (let i = span.start; i + 2 < span.start + span.count; i += 3) {
        const ids = [i, i + 1, i + 2].map((j) => geometry.indices?.[j] ?? j);
        const pixel = sample(material.map, geometry, ids, rows, 0);
        if (
          opacity * pixel[3] <
          Math.max(minOpacity, standard ? (material.alphaCutoff ?? 0) : 0)
        )
          continue;
        const position = (id: number) =>
          new Vector3()
            .fromArray(geometry.positions, 3 * id)
            .applyMatrix4(world);
        const vertices: [Vector3, Vector3, Vector3] = [
          position(ids[0]),
          position(ids[1]),
          position(ids[2]),
        ];
        if (
          vertices[0].distanceToSquared(vertices[1]) +
            vertices[0].distanceToSquared(vertices[2]) <
          1e-14
        )
          continue;
        const diffuse = [0, 1, 2].map((c) => color[c] * pixel[c]);
        const glow = standard
          ? sample(material.emissiveMap, geometry, ids, rows, 16)
              .slice(0, 3)
              .map((v, c) => v * material.emissive[c])
          : [0, 0, 0];
        const unlit = material instanceof UnlitMaterial;
        triangles.push({
          vertices,
          albedo: unlit ? [0, 0, 0] : diffuse,
          emissive: unlit ? diffuse : glow,
          side: material.side,
        });
      }
    }
  });
  return triangles;
}

/** Computes tight mesh bounds over collected world-space triangles. */
export function voxelTriangleBounds(
  triangles: readonly VoxelSceneTriangle[],
): Box3 {
  const bounds = new Box3();
  for (const tri of triangles)
    for (const p of tri.vertices) bounds.expandByPoint(p);
  return bounds;
}
