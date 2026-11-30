import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { WebgpuColorAttachmentPass, WebgpuRenderer } from "../src/index.js";
import { webgpuTargetResources } from "../src/target-resources.js";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
it("uses one draw for multiple targets and reuses pipelines for identical attachment formats", async () => {
  const rec = createRecordingGpu(),
    renderer = new WebgpuRenderer(),
    stage = new WebgpuColorAttachmentPass({ wgsl: "", glsl: "" });
  const a = new RenderTarget({ width: 2, height: 2 }),
    b = new RenderTarget({ width: 2, height: 2, format: "rgba16float" });
  expect(() => stage.render(renderer, [a, b])).toThrow();
  await withHostGpu(rec.gpu, () => renderer.initialize({ canvas: rec.canvas }));
  try {
    rec.reset();
    stage.render(renderer, [a, b]);
    stage.render(renderer, [a, b]);
    stage.render(renderer, [b, a]);
    expect(rec.callsOf("device.createRenderPipeline")).toHaveLength(2);
    expect(rec.callsOf("queue.submit")).toHaveLength(3);
    vi.spyOn(
      renderer[webgpuTargetResources]().targets!,
      "acquire",
    ).mockReturnValueOnce(null);
    expect(() => stage.render(renderer, [a, b])).toThrow(/allocate/);
  } finally {
    stage.dispose();
    renderer.dispose();
    a.dispose();
    b.dispose();
  }
});
