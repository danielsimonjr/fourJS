import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import { expect, it, vi } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { Texture, RenderTarget } from "@fourjs/render";
import {
  WebgpuScalarVolumePass,
  WebgpuColorAttachmentPass,
  WebgpuRenderer,
} from "../src/index.js";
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

it("updates borrowed volume resources with reusable pipelines and releases its uniform buffer", async () => {
  const rec = createRecordingGpu(),
    renderer = new WebgpuRenderer(),
    pass = new WebgpuScalarVolumePass();
  const target = new RenderTarget({ width: 4, height: 4 }),
    data = new Texture({
      width: 2,
      height: 2,
      depth: 2,
      dimension: "3d",
      format: "r8unorm",
    }),
    colorMap = new Texture({ width: 2, height: 1 });
  const volume = { data, colorMap, mode: "mip" as const },
    camera = new PerspectiveCamera();
  expect(() => pass.render(renderer, target, volume, camera)).toThrow(
    /live WebGPU/,
  );
  await withHostGpu(rec.gpu, () => renderer.initialize({ canvas: rec.canvas }));
  try {
    rec.reset();
    pass.render(renderer, target, volume, camera);
    pass.render(renderer, target, { ...volume, mode: "isosurface" }, camera);
    expect(rec.callsOf("device.createRenderPipeline")).toHaveLength(1);
    expect(rec.callsOf("queue.submit")).toHaveLength(2);
    vi.spyOn(
      renderer[webgpuTargetResources]()[2]!,
      "acquireResource",
    ).mockReturnValueOnce(null);
    expect(() => pass.render(renderer, target, volume, camera)).toThrow(
      /unavailable/,
    );
    const colorOnly = new RenderTarget({ width: 4, height: 4, depth: false });
    try {
      expect(() =>
        pass.render(
          renderer,
          colorOnly,
          { ...volume, depthComposite: true },
          camera,
        ),
      ).toThrow(/depth/i);
      pass.render(
        renderer,
        target,
        { ...volume, depthComposite: true },
        camera,
      );
      expect(rec.callsOf("device.createRenderPipeline")).toHaveLength(2);
    } finally {
      colorOnly.dispose();
    }
    pass.dispose();
    expect(data.disposed || colorMap.disposed).toBe(false);
  } finally {
    pass.dispose();
    renderer.dispose();
    target.dispose();
    data.dispose();
    colorMap.dispose();
  }
});
