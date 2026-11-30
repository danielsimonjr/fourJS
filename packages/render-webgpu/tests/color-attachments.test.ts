import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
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
    const meshStage = new WebgpuColorAttachmentPass({
      glsl: "",
      wgsl: "",
      meshVertex: { glsl: "", wgsl: "" },
    });
    const indexed = planeGeometry(),
      triangle = new BufferGeometry({
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      });
    try {
      expect(() => meshStage.render(renderer, [a])).toThrow(/require geometry/);
      expect(() => stage.render(renderer, [a], indexed)).toThrow(
        /require geometry/,
      );
      rec.reset();
      meshStage.render(renderer, [a, b], indexed);
      meshStage.render(renderer, [a, b], triangle);
      expect(rec.callsOf("pass.drawIndexed")).toHaveLength(1);
      expect(rec.callsOf("pass.draw")).toHaveLength(1);
      triangle.dispose();
      meshStage.render(renderer, [a, b], triangle);
    } finally {
      indexed.dispose();
      triangle.dispose();
      meshStage.dispose();
    }
    vi.spyOn(
      renderer[webgpuTargetResources]()[1]!,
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
