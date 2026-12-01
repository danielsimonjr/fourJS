import { directionalVoxelMips } from "./voxel-directional.js";
import { pcgHash } from "./pcg-hash.js";
import { voxelEmitters, injectVoxelLight } from "./voxel-direct-light.js";
import { voxelSolidInterior } from "./voxel-solid.js";
import { Box3, Vector3 } from "@fourjs/math";
import {
  VoxelConeTracer,
  type VoxelIrradianceVolume,
  type VoxelMipLevel,
  type VoxelShadowVisibility,
} from "@fourjs/render";
import type { Node } from "@fourjs/scene";
import {
  collectVoxelSceneTriangles,
  voxelTriangleBounds,
  type VoxelSceneOptions,
  type VoxelSceneTriangle,
} from "./voxel-scene.js";

/** A bounded CPU bake of surface opacity and emitted radiance. */
export interface SceneVoxelVolumeOptions extends VoxelSceneOptions {
  /** Requested longest-axis resolution, from 8 through 128. Defaults to 32. */
  readonly resolution?: number;
  /** Number of indirect diffuse bounces cached in the radiance field. Defaults to zero. */
  readonly bounces?: number;
  /** Filter radiance separately along six travel directions at coarser levels. Defaults to false. */
  readonly directionalRadiance?: boolean;
  /** Snapshot of a rendered shadow atlas. Unmapped lights use cone visibility. */
  readonly shadowMaps?: VoxelShadowVisibility;
  /** Maximum visible directional, point and spot lights to bake. Defaults to eight; zero bakes emission only. */
  readonly maxLights?: number;
  /** World-space region to voxelize. By default collected surfaces determine the bounds. */
  readonly bounds?: Box3;
}

function level(d: readonly number[]): VoxelMipLevel {
  return {
    width: d[0],
    height: d[1],
    depth: d[2],
    data: new Float32Array(4 * d[0] * d[1] * d[2]),
  };
}

function voxelize(
  triangle: VoxelSceneTriangle,
  min: Vector3,
  voxelSize: number,
  dims: readonly number[],
  write: (index: number, bit: number) => void,
) {
  // The upstream collector uploads Float32 world-space vertices. Round before
  // grid projection so a face rotated exactly onto a cell boundary occupies
  // the same slice as the compute rasterizer.
  const p = triangle.vertices.map((v) =>
    v
      .toArray()
      .map((value, axis) =>
        Math.fround(
          (Math.fround(value) - min.getComponent(axis)) * (2 / voxelSize),
        ),
      ),
  );
  const [a, b, c] = p;
  const u = b.map((v, i) => v - a[i]),
    v = c.map((v, i) => v - a[i]);
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const abs = n.map(Math.abs),
    z = abs[2] >= abs[0] && abs[2] >= abs[1] ? 2 : abs[1] >= abs[0] ? 1 : 0;
  if (!abs[z]) return;
  const x = (z + 1) % 3,
    y = (z + 2) % 3;
  const lo = [0, 1, 2].map((j) => Math.min(a[j], b[j], c[j]));
  const hi = [0, 1, 2].map((j) => Math.max(a[j], b[j], c[j]));
  const edges = p.map((a, i) => {
    const b = p[(i + 1) % 3],
      nx = (a[y] - b[y]) * Math.sign(n[z]),
      ny = (b[x] - a[x]) * Math.sign(n[z]);
    return { a, nx, ny, bias: (Math.abs(nx) + Math.abs(ny)) / 2 };
  });
  const half = (abs[x] + abs[y]) / (2 * abs[z]),
    q = [0, 0, 0];
  for (
    let j = Math.max(0, Math.floor(lo[y]));
    j <= Math.min(dims[y] * 2 - 1, Math.floor(hi[y]));
    j++
  ) {
    for (
      let i = Math.max(0, Math.floor(lo[x]));
      i <= Math.min(dims[x] * 2 - 1, Math.floor(hi[x]));
      i++
    ) {
      const cx = i + 0.5,
        cy = j + 0.5;
      if (
        edges.some(
          (e) => e.nx * (cx - e.a[x]) + e.ny * (cy - e.a[y]) + e.bias < 0,
        )
      )
        continue;
      const depth = a[z] - (n[x] * (cx - a[x]) + n[y] * (cy - a[y])) / n[z];
      const end = Math.min(
        dims[z] * 2 - 1,
        Math.floor(Math.min(hi[z], depth + half)),
      );
      q[x] = i;
      q[y] = j;
      for (
        let k = Math.max(0, Math.floor(Math.max(lo[z], depth - half)));
        k <= end;
        k++
      ) {
        q[z] = k;
        const index =
          (q[0] >> 1) + dims[0] * ((q[1] >> 1) + dims[1] * (q[2] >> 1));
        write(index, 1 << ((q[0] & 1) + 2 * (q[1] & 1) + 4 * (q[2] & 1)));
      }
    }
  }
}

const masks = [
  [3, 12, 48, 192],
  [5, 10, 80, 160],
  [17, 34, 68, 136],
];

function downsample(parent: VoxelMipLevel, opacity: boolean): VoxelMipLevel {
  const next = level([parent.width / 2, parent.height / 2, parent.depth / 2]);
  const strides = [1, parent.width, parent.width * parent.height];
  for (let z = 0; z < next.depth; z++)
    for (let y = 0; y < next.height; y++)
      for (let x = 0; x < next.width; x++) {
        const base = 2 * (x + parent.width * (y + parent.height * z)),
          dest = 4 * (x + next.width * (y + next.height * z));
        for (let child = 0; child < 8; child++) {
          const ci =
            base +
            (child & 1) +
            ((child >> 1) & 1) * strides[1] +
            (child >> 2) * strides[2];
          for (let k = 0; k < 4; k++) {
            const a = parent.data[4 * ci + k];
            if (!opacity || k === 3) next.data[dest + k] += a / 8;
            else if (!(child & (1 << k)))
              next.data[dest + k] +=
                (1 - (1 - a) * (1 - parent.data[4 * (ci + strides[k]) + k])) /
                4;
          }
        }
      }
  return next;
}

/** Builds anisotropic opacity and premultiplied direct and emissive radiance for a voxel cone tracer.
 * Takes a snapshot of the visible scene. Surface intersections resolve in scene traversal order.
 */
export function createSceneVoxelVolume(
  root: Node,
  options: SceneVoxelVolumeOptions = {},
): VoxelIrradianceVolume {
  const resolution = options.resolution ?? 32;
  if (!Number.isInteger(resolution) || resolution < 8 || resolution > 128)
    throw new RangeError("Voxel resolution must be an integer from 8 to 128.");
  const bounces = options.bounces ?? 0;
  if (!Number.isSafeInteger(bounces) || bounces < 0)
    throw new RangeError("Invalid voxel bounce count.");
  const triangles = collectVoxelSceneTriangles(root, options);
  const bounds = options.bounds?.clone() ?? voxelTriangleBounds(triangles);
  if (bounds.isEmpty())
    bounds.set(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  const size = bounds.getSize(new Vector3()).toArray();
  const voxelSize = Math.max(...size) / resolution;
  if (!(voxelSize > 0) || !Number.isFinite(voxelSize))
    throw new RangeError("Voxel bounds must have a finite positive extent.");
  const min = bounds.min
    .clone()
    .sub(new Vector3(voxelSize, voxelSize, voxelSize));
  const levels = Math.max(1, Math.floor(Math.log2(resolution)) - 2),
    multiple = 2 ** (levels - 1);
  const dims = size.map(
    (s) => multiple * Math.ceil((Math.ceil(s / voxelSize) + 2) / multiple),
  );
  const coverage = level(dims),
    emission = level(dims),
    occupancy = new Uint8Array(coverage.data.length / 4);
  const lights = voxelEmitters(root, options.maxLights ?? 8);
  const directional = (options.directionalRadiance ?? false) && levels > 1;
  const surfaces =
    lights.length || bounces || directional
      ? new Uint32Array(occupancy.length)
      : undefined;
  triangles.forEach((triangle, id) => {
    voxelize(triangle, min, voxelSize, dims, (index, bit) => {
      occupancy[index] |= bit;
      emission.data.set(triangle.emissive, 4 * index);
      if (surfaces) surfaces[index] = id + 1;
    });
  });
  const interiors = voxelSolidInterior(root, options, min, voxelSize, dims);
  for (let index = 0; index < occupancy.length; index++) {
    const surface = occupancy[index],
      bits = surface | interiors[index];
    if (!bits) continue;
    const offset = 4 * index;
    for (let axis = 0; axis < 3; axis++)
      for (const m of masks[axis])
        if (bits & m) coverage.data[offset + axis] += 0.25;
    let weight = 0,
      surfaceWeight = 0;
    for (let bit = 1; bit < 256; bit *= 2) {
      if (bits & bit) weight += 0.125;
      if (surface & bit) surfaceWeight += 0.125;
    }
    coverage.data[offset + 3] = weight;
    emission.data[offset + 3] = surfaceWeight;
    for (let axis = 0; axis < 3; axis++)
      emission.data[offset + axis] *= surfaceWeight;
  }
  const opacity = [coverage];
  const boundsMin: [number, number, number] = [min.x, min.y, min.z];
  for (let i = 1; i < levels; i++)
    opacity.push(downsample(opacity[i - 1], true));
  const field = { boundsMin, voxelSize, opacity };
  const normals = surfaces
    ? triangles.map(({ vertices: [a, b, c], side }) => {
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        return side === "back" ? normal.negate() : normal;
      })
    : [];
  if (surfaces && lights.length)
    injectVoxelLight(
      field,
      emission,
      surfaces,
      triangles,
      lights,
      normals,
      options.shadowMaps,
    );
  function mips(fine: VoxelMipLevel) {
    if (directional && surfaces)
      return {
        radiance: [fine],
        directionalRadiance: directionalVoxelMips(
          fine,
          opacity,
          surfaces,
          normals,
        ),
      };
    const chain = [fine];
    for (let i = 1; i < levels; i++)
      chain.push(downsample(chain[i - 1], false));
    return { radiance: chain };
  }
  let lighting = mips(emission);
  const pos = new Vector3(),
    incident = new Vector3();
  for (let bounce = 0; surfaces && bounce < bounces; bounce++) {
    const gather = new VoxelConeTracer({
      ...field,
      ...lighting,
    }).diffuseRadianceSampler(8, Math.tan(Math.PI / 6));
    const next = { ...emission, data: emission.data.slice() };
    for (let i = 0; i < surfaces.length; i++) {
      const id = surfaces[i] - 1;
      if (id < 0 || triangles[id].albedo.every((v) => v === 0)) continue;
      pos.set(
        min.x + ((i % dims[0]) + 0.5) * voxelSize,
        min.y + ((Math.floor(i / dims[0]) % dims[1]) + 0.5) * voxelSize,
        min.z + (Math.floor(i / (dims[0] * dims[1])) + 0.5) * voxelSize,
      );
      gather(pos, normals[id], pcgHash(i), 0.5, incident);
      for (let c = 0; c < 3; c++)
        next.data[4 * i + c] +=
          triangles[id].albedo[c] *
          incident.getComponent(c) *
          next.data[4 * i + 3];
    }
    lighting = mips(next);
  }
  return { ...field, ...lighting };
}
