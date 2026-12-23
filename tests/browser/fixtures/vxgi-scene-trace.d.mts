import type { VoxelIrradianceVolume } from "@fourjs/render";

/** Compares cones over the generated volume with the recorded r187 pixels of the `key` group. */
export function compareSceneCones(
  key: string,
  generated: VoxelIrradianceVolume,
): Promise<{ error: number; highest: number }>;
