import { Box3 as NativeBox3, Vector3 as NativeVector3 } from "@fourjs/math";
import type { VoxelIrradianceVolume } from "@fourjs/render";
import {
  createSceneVoxelVolume,
  type SceneVoxelVolumeOptions,
} from "../../../../scene-voxel-volume.js";
import { Box3, Vector3 } from "../../../math.js";
import { Mesh } from "../../../mesh.js";
import type { Object3D } from "../../../object3d.js";
import { float, type TslNode } from "../../../tsl.js";

/** Configuration for a world-space VXGI voxel volume. */
export interface VXGIVolumeOptions {
  readonly resolution?: number;
  readonly bounces?: number;
  readonly directionalRadiance?: boolean;
  readonly maxLights?: number;
  readonly bounds?: Box3;
  readonly minOpacity?: number;
}

/**
 * World-space voxel opacity and radiance mipmap hierarchy backed by native
 * {@link createSceneVoxelVolume}.
 */
export class VXGIVolume {
  resolution: number;
  bounces: number;
  directionalRadiance: boolean;
  maxLights: number;
  bounds: Box3 | null;
  minOpacity: number;
  #volume: VoxelIrradianceVolume | null = null;
  #disposed = false;

  constructor(options: VXGIVolumeOptions = {}) {
    this.resolution = options.resolution ?? 32;
    this.bounces = options.bounces ?? 0;
    this.directionalRadiance = options.directionalRadiance ?? false;
    this.maxLights = options.maxLights ?? 8;
    this.bounds = options.bounds ? options.bounds.clone() : null;
    this.minOpacity = options.minOpacity ?? 0.1;
  }

  /** Latest baked native voxel irradiance volume, if updated. */
  get volume(): VoxelIrradianceVolume | null {
    return this.#volume;
  }

  /** World-space edge length of a finest-level voxel. */
  get voxelSize(): number {
    return this.#volume?.voxelSize ?? 0;
  }

  /** Voxelizes and bakes opacity, direct lighting, and indirect bounces for the scene. */
  update(
    scene: Object3D,
    overrides: Partial<VXGIVolumeOptions> = {},
  ): VoxelIrradianceVolume {
    if (this.#disposed) throw new RangeError("VXGIVolume is disposed.");
    scene.traverse((obj) => {
      if (obj instanceof Mesh) obj.syncResources();
    });
    const bounds = overrides.bounds ?? this.bounds;
    const nativeOptions: SceneVoxelVolumeOptions = {
      resolution: overrides.resolution ?? this.resolution,
      bounces: overrides.bounces ?? this.bounces,
      directionalRadiance:
        overrides.directionalRadiance ?? this.directionalRadiance,
      maxLights: overrides.maxLights ?? this.maxLights,
      minOpacity: overrides.minOpacity ?? this.minOpacity,
      bounds: bounds
        ? new NativeBox3(
            new NativeVector3(bounds.min.x, bounds.min.y, bounds.min.z),
            new NativeVector3(bounds.max.x, bounds.max.y, bounds.max.z),
          )
        : undefined,
    };
    const field = createSceneVoxelVolume(scene.native, nativeOptions);
    this.#volume = field;
    const fine = field.opacity[0];
    const [mx, my, mz] = field.boundsMin;
    this.bounds = new Box3(
      new Vector3(mx, my, mz),
      new Vector3(
        mx + fine.width * field.voxelSize,
        my + fine.height * field.voxelSize,
        mz + fine.depth * field.voxelSize,
      ),
    );
    return field;
  }

  /** Returns a TSL scalar node representing the world-space trace distance across the volume. */
  traceDistanceNode(): TslNode {
    const fine = this.#volume?.opacity[0];
    const span =
      fine && this.#volume
        ? Math.max(fine.width, fine.height, fine.depth) * this.#volume.voxelSize
        : 0;
    return float(span);
  }

  /** Releases cached voxel mip data. */
  dispose(): void {
    this.#volume = null;
    this.#disposed = true;
  }
}
