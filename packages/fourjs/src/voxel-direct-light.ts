import { Vector3 } from "@fourjs/math";
import {
  VoxelConeTracer,
  type VoxelIrradianceVolume,
  type VoxelMipLevel,
  type VoxelShadowVisibility,
} from "@fourjs/render";
import {
  DirectionalLight,
  PointLight,
  SpotLight,
  type Node,
} from "@fourjs/scene";
import type { VoxelSceneTriangle } from "./voxel-scene.js";

type Source = DirectionalLight | PointLight | SpotLight;

interface Emitter {
  source: Source;
  position: Vector3;
  axis: Vector3;
}

/** Snapshots the transforms of the first visible direct lights in traversal order. */
export function voxelEmitters(root: Node, limit: number): Emitter[] {
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new RangeError("Invalid voxel light limit.");
  const emitters: Emitter[] = [];
  function visit(node: Node) {
    if (!node.visible || emitters.length >= limit) return;
    if (
      node instanceof DirectionalLight ||
      node instanceof PointLight ||
      node instanceof SpotLight
    ) {
      emitters.push({
        source: node,
        position:
          node instanceof DirectionalLight
            ? new Vector3()
            : node.getWorldPosition(new Vector3()),
        axis: node.getWorldDirection(new Vector3()),
      });
    }
    for (const child of node.children) visit(child);
  }
  visit(root);
  return emitters;
}

/** Adds diffuse direct radiance at each occupied surface voxel with cone-traced visibility. */
export function injectVoxelLight(
  volume: VoxelIrradianceVolume,
  emission: VoxelMipLevel,
  surfaces: Uint32Array,
  triangles: readonly VoxelSceneTriangle[],
  emitters: readonly Emitter[],
  normals: readonly Vector3[],
  shadowMaps?: VoxelShadowVisibility,
) {
  const tracer = new VoxelConeTracer(volume, { maxSteps: 256 });
  const size = volume.voxelSize,
    { width, height, data } = emission;
  const position = new Vector3(),
    origin = new Vector3(),
    shadowPosition = new Vector3(),
    toward = new Vector3();
  const tanHalfAngle = Math.tan(Math.PI / 36);
  for (let i = 0; i < surfaces.length; i++) {
    if (!surfaces[i]) continue;
    const triangle = triangles[surfaces[i] - 1],
      normal = normals[surfaces[i] - 1];
    if (triangle.albedo.every((v) => v === 0)) continue;
    position.set(
      volume.boundsMin[0] + ((i % width) + 0.5) * size,
      volume.boundsMin[1] + ((Math.floor(i / width) % height) + 0.5) * size,
      volume.boundsMin[2] + (Math.floor(i / (width * height)) + 0.5) * size,
    );
    shadowPosition.copy(position).addScaledVector(normal, size);
    origin.copy(position).addScaledVector(normal, 1.5 * size);
    for (const { source, position: lightPosition, axis } of emitters) {
      let attenuation = 1,
        distance = 1e10;
      if (source instanceof DirectionalLight) toward.copy(axis).negate();
      else {
        toward.copy(lightPosition).sub(position);
        distance = toward.length();
        if (!distance) continue;
        toward.scale(1 / distance);
        attenuation = 1 / Math.max(distance ** (source.decay ?? 2), 0.01);
        if (source.range > 0)
          attenuation *= Math.max(0, 1 - (distance / source.range) ** 4) ** 2;
        if (source instanceof SpotLight) {
          const cosine = -axis.dot(toward),
            outer = Math.cos(source.outerConeAngle),
            inner = Math.cos(source.innerConeAngle);
          const t =
            outer === inner
              ? Number(cosine >= outer)
              : Math.max(0, Math.min(1, (cosine - outer) / (inner - outer)));
          attenuation *= t * t * (3 - 2 * t);
        }
      }
      const dot = normal.dot(toward);
      const cosine =
        triangle.side === "double" ? Math.abs(dot) : Math.max(dot, 0);
      if (!(cosine * attenuation > 0)) continue;
      const visibility =
        shadowMaps?.(source, shadowPosition) ??
        (distance <= size
          ? 1
          : 1 -
            tracer.trace(origin, toward, {
              tanHalfAngle,
              maxDistance: distance - size,
            }).alpha);
      const weight =
        (visibility *
          attenuation *
          cosine *
          source.intensity *
          data[4 * i + 3]) /
        Math.PI;
      for (let channel = 0; channel < 3; channel++)
        data[4 * i + channel] +=
          triangle.albedo[channel] * source.color[channel] * weight;
    }
  }
}
