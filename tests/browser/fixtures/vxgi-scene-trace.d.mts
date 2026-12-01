import type { VoxelIrradianceVolume } from "@fourjs/render";
import type { WebGPURenderer } from "three/webgpu";
import type { VXGIVolume } from "three/addons/lighting/vxgi/VXGIVolume.js";

export function compareSceneCones(
  renderer: WebGPURenderer,
  generated: VoxelIrradianceVolume,
  upstream: VXGIVolume,
): Promise<{ error: number; highest: number }>;
