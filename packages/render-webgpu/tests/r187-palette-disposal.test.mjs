import { it, expect, vi } from "vitest";
import * as T from "three";
import { Bone, Skeleton } from "@fourjs/scene";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  clearRegisteredSkinningPipeline,
  registerSkinningPipeline,
  resolveSkinningPipelineFactory,
} from "../src/index.js";

it("releases a bone texture once and clears its binding even after repeated disposal", () => {
  // r187 owns the texture on its skeleton. The native renderer owns a shared
  // texture on the skinning program pair, so teardown happens there.
  const ref = new T.Skeleton([new T.Bone()]);
  ref.computeBoneTexture();
  const released = vi.fn();
  ref.boneTexture.addEventListener("dispose", released);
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
      ref.dispose();
      programs.dispose();
      expect(released).toHaveBeenCalledOnce();
      expect(gpu.countOf("texture.destroy")).toBe(released.mock.calls.length);
      expect(programs.paletteTextureBindGroup()).toBe(ref.boneTexture);
    }
  } finally {
    programs.dispose();
    ref.dispose();
    clearRegisteredSkinningPipeline();
  }
});
