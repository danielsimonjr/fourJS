import { expect, it, vi } from "vitest";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { RenderTarget } from "@fourjs/render";
import { PerspectiveCamera } from "@fourjs/scene";
import { UnlitMaterial } from "@fourjs/materials";
import { buildMeshletLODs, planeGeometry } from "@fourjs/geometry";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { WebgpuDepthPyramid } from "../src/webgpu-depth-pyramid.js";
import { WebgpuMeshletDraw } from "../src/webgpu-meshlet-draw.js";
it("captures rectangular mip chains on device, and ignores an unmatched or obsolete capture", async () => {
  const device = createRecordingGpu(),
    r = new WebgpuRenderer();
  await withHostGpu(device.gpu, () => r.initialize({ canvas: device.canvas }));
  const camera = new PerspectiveCamera(),
    other = new WebgpuRenderer(),
    target = new RenderTarget({ width: 65, height: 3, depthTexture: true }),
    p = new WebgpuDepthPyramid(r, target);
  const geometry = planeGeometry(),
    data = buildMeshletLODs(geometry),
    material = new UnlitMaterial(),
    draw = new WebgpuMeshletDraw(r, data, material);
  const dispatch = vi.spyOn(r, "compute");
  expect(p.matches(camera)).toBe(false);
  p.capture(camera);
  expect(p.matches(camera)).toBe(true);
  expect(dispatch.mock.calls).toHaveLength(7);
  expect(dispatch.mock.calls[0][0].workgroups).toEqual([5, 1, 1]);
  draw.update(camera, 32, { occlusion: p });
  expect(dispatch.mock.calls.at(-1)![0].bindings.length).toBe(4);
  camera.position.set(1, 0, 0);
  draw.update(camera, 32, { occlusion: p });
  expect(dispatch.mock.calls.at(-1)![0].bindings.length).toBe(3);
  for (const depthBias of [-1, NaN])
    expect(() =>
      draw.update(camera, 32, { occlusion: p, depthBias }),
    ).toThrow();
  const foreign = vi
    .spyOn(other, "createComputeBuffer")
    .mockImplementation((opts) => r.createComputeBuffer(opts));
  const fake = new WebgpuDepthPyramid(other, target);
  expect(() => draw.update(camera, 32, { occlusion: fake })).toThrow();
  fake.dispose();
  foreign.mockRestore();
  target.resize(1, 1);
  expect(p.matches(camera)).toBe(false);
  expect(() => p.capture(camera)).toThrow();
  const tiny = new WebgpuDepthPyramid(r, target);
  tiny.capture(camera);
  expect(tiny.matches(camera)).toBe(true);
  target.dispose();
  expect(tiny.matches(camera)).toBe(false);
  expect(() => new WebgpuDepthPyramid(r, target)).toThrow();
  tiny.dispose();
  p.dispose();
  expect(p.matches(camera)).toBe(false);
  expect(
    () => new WebgpuDepthPyramid(r, new RenderTarget({ width: 1, height: 1 })),
  ).toThrow();
  draw.dispose();
  geometry.dispose();
  data.geometry.dispose();
  material.dispose();
  r.dispose();
  other.dispose();
});
it("releases its depth storage after a parameters allocation failure", async () => {
  const device = createRecordingGpu(),
    r = new WebgpuRenderer();
  await withHostGpu(device.gpu, () => r.initialize({ canvas: device.canvas }));
  const original = r.createComputeBuffer.bind(r);
  const allocate = vi
    .spyOn(r, "createComputeBuffer")
    .mockImplementationOnce((options) => original(options))
    .mockImplementationOnce(() => {
      throw new Error("allocation");
    });
  expect(
    () =>
      new WebgpuDepthPyramid(
        r,
        new RenderTarget({ width: 1, height: 1, depthTexture: true }),
      ),
  ).toThrow("allocation");
  expect(allocate.mock.results[0].value.disposed).toBe(true);
  r.dispose();
});
