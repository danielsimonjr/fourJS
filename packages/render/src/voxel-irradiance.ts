/** A single linear RGBA volume level. X varies fastest, then Y, then Z. */
export interface VoxelMipLevel {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly data: Float32Array;
}

/** Prepared world-space voxel fields for diffuse cone tracing, with cubic base voxels. */
export interface VoxelIrradianceVolume {
  readonly boundsMin: readonly [number, number, number];
  readonly voxelSize: number;
  /** Per-axis opacity in RGB, from the finest level to the coarsest. */
  readonly opacity: readonly VoxelMipLevel[];
  /** Premultiplied linear radiance in RGB, surface weight in alpha. */
  readonly radiance?: readonly VoxelMipLevel[];
  /** Optional coarser radiance, six signed-axis blocks packed along X, starting at half resolution. */
  readonly directionalRadiance?: readonly VoxelMipLevel[];
}
