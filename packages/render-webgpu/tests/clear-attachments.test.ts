import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { WebgpuRenderer, clearWebgpuTarget } from "../src/index.js";
import { webgpuTargetResources } from "../src/target-resources.js";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
it("clears selected aspects of single-sample and multisample targets with distinct load operations", async () => {
  const rec = createRecordingGpu(),
    r = new WebgpuRenderer(),
    t = new RenderTarget({ width: 2, height: 2, stencil: true, samples: 4 }),
    plain = new RenderTarget({ width: 2, height: 2 });
  clearWebgpuTarget(r, t, {});
  expect(() => clearWebgpuTarget(r, t, { depth: 0 })).toThrow(/unavailable/);
  await withHostGpu(rec.gpu, () => r.initialize({ canvas: rec.canvas }));
  clearWebgpuTarget(r, t, { stencil: 2 });
  clearWebgpuTarget(r, plain, { depth: 0.5 });
  clearWebgpuTarget(r, t, { depth: 0.5 });
  clearWebgpuTarget(r, t, { color: [1, 0, 1, 1] });
  clearWebgpuTarget(r, plain, { color: [1, 0, 1, 1] });
  const descriptors = rec
    .callsOf("encoder.beginRenderPass")
    .map((c) => c.args[0]);
  expect(descriptors[0]).toMatchObject({
    colorAttachments: [],
    depthStencilAttachment: {
      depthLoadOp: "load",
      stencilLoadOp: "clear",
      stencilClearValue: 2,
    },
  });
  expect(descriptors[1]).toMatchObject({
    depthStencilAttachment: { depthLoadOp: "clear", depthClearValue: 0.5 },
  });
  expect(descriptors[2]).toMatchObject({
    depthStencilAttachment: { stencilLoadOp: "load" },
  });
  expect(descriptors[3]).toMatchObject({
    colorAttachments: [{ loadOp: "clear", resolveTarget: expect.anything() }],
  });
  const [, targets] = r[webgpuTargetResources]();
  vi.spyOn(targets!, "acquire").mockReturnValueOnce(null);
  expect(() => clearWebgpuTarget(r, t, { stencil: 0 })).toThrow(/acquire/);
  r.dispose();
  t.dispose();
  plain.dispose();
});
