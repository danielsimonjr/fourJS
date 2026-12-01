import type { Viewport } from "@fourjs/scene";
import type { SceneLights } from "@fourjs/render";
import type {
  GpuBuffer,
  GpuBindGroupEntry,
  GpuBindGroupLayoutEntry,
  GpuDevice,
} from "./webgpu-device.js";
/** Native operations installed by the optional IES renderer extension. */
export interface WgpuIesLighting {
  readonly layout: readonly GpuBindGroupLayoutEntry[];
  shader(source: string): string;
  entries(device: GpuDevice): readonly GpuBindGroupEntry[];
  update(device: GpuDevice, lights: SceneLights): boolean;
  release(device: GpuDevice): void;
}
type PhotometricLighting = WgpuIesLighting & {
  /** Storage for graph materials sampling the same photometric profiles as stock lighting. */
  nodeBuffer(device: GpuDevice): GpuBuffer;
};
/** Installed photometric pipeline, shared by the shaded material families. */
export let wgpuIes: PhotometricLighting | undefined;
/** Registers the photometric light operations before renderer initialization. */
export function setWgpuIes(value: PhotometricLighting): void {
  wgpuIes = value;
}

/** Installs spatial probe grid sampling for the shaded program families. */
export function setWgpuProbeGrid(value: WgpuIesLighting): void {
  wgpuProbeGrid = value;
}
/** Installed spatial lighting operations. */
export let wgpuProbeGrid: WgpuIesLighting | undefined;

type ClusterPipeline = Omit<WgpuIesLighting, "update"> & {
  update(
    device: GpuDevice,
    lights: SceneLights,
    views: readonly Viewport[],
  ): boolean;
};
/** Optional Standard material cluster storage and shader functions. */
export let wgpuClusters: ClusterPipeline | undefined;
/** Installs clustered Standard rendering before renderer initialization. */
export function setWgpuClusters(value: ClusterPipeline): void {
  wgpuClusters = value;
}
