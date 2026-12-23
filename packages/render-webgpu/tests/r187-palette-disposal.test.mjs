import { it, expect } from "vitest";
import { Bone, Skeleton } from "@fourjs/scene";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  clearRegisteredSkinningPipeline,
  registerSkinningPipeline,
  resolveSkinningPipelineFactory,
} from "../src/index.js";

it("releases a bone texture once and clears its binding even after repeated disposal", () => {
  // A r187 Skeleton owns its texture. It dispatches one dispose event and leaves
  // `boneTexture` null, also after a second dispose. The native renderer owns a
  // shared texture on the skinning program pair, so teardown happens there.
  const native = new Skeleton([new Bone()]);
  const gpu = createRecordingGpu({ limits: { maxTextureDimension2D: 4096 } });
  clearRegisteredSkinningPipeline();
  registerSkinningPipeline();
  const programs = resolveSkinningPipelineFactory().create({
    device: () => gpu.device,
  });
  try {
    programs.prepareTexture(gpu.device, 1, 1);
    expect(programs.packTexturePalette(native.jointMatrices)).toBe(0);
    expect(programs.paletteTextureBindGroup()).not.toBeNull();
    for (let i = 0; i < 2; i++) {
      programs.dispose();
      expect(gpu.countOf("texture.destroy")).toBe(1);
      expect(programs.paletteTextureBindGroup()).toBeNull();
    }
  } finally {
    programs.dispose();
    clearRegisteredSkinningPipeline();
  }
});
