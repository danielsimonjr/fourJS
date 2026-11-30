import { expect, it, vi } from "vitest";
import {
  buildMeshletLODs,
  BufferGeometry,
  icosahedronGeometry,
} from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { PerspectiveCamera } from "@fourjs/scene";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { WebgpuMeshletDraw } from "../src/webgpu-meshlet-draw.js";
it("uploads static bounds once and reuses indirect storage across view updates", async () => {
  const gpu = createRecordingGpu(),
    r = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, () => r.initialize({ canvas: gpu.canvas }));
  const data = buildMeshletLODs(icosahedronGeometry({ detail: 1 }), {
      ratios: [1, 0.5],
      maxTriangles: 8,
    }),
    material = new UnlitMaterial();
  const upload = vi.spyOn(r, "createComputeBuffer"),
    bind = vi.spyOn(r, "setIndirectDraw"),
    compute = vi.spyOn(r, "compute");
  const draw = new WebgpuMeshletDraw(r, data, material);
  expect(upload).toHaveBeenCalledTimes(3);
  const total = data.levels.reduce((n, l) => n + l.clusters.length, 0);
  expect(bind.mock.calls[0].slice(2)).toEqual([0, total]);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 5);
  camera.updateProjectionMatrix();
  const depthProjection = Array.from(camera.projectionMatrix.elements);
  draw.update(camera, 100);
  draw.update(camera, 100, { maxPixelError: 0, cullBackfaces: true });
  expect([...camera.projectionMatrix.elements]).toEqual(depthProjection);
  expect(compute).toHaveBeenCalledTimes(2);
  expect(compute.mock.calls[0][0].workgroups).toEqual([
    Math.ceil(total / 64),
    1,
    1,
  ]);
  expect(upload).toHaveBeenCalledTimes(3);
  draw.dispose();
  draw.dispose();
  expect(upload.mock.results.every((result) => result.value.disposed)).toBe(
    true,
  );
  expect(() => draw.update(camera, 100)).toThrow();
  expect(data.geometry.disposed).toBe(false);
  const empty = buildMeshletLODs(
    new BufferGeometry({ positions: new Float32Array() }),
  );
  const noDraw = new WebgpuMeshletDraw(r, empty, material);
  noDraw.update(camera, 100);
  noDraw.dispose();
  expect(compute).toHaveBeenCalledTimes(2);
  const fail = vi.spyOn(r, "setIndirectDraw").mockImplementationOnce(() => {
    throw new Error("injected bind failure");
  });
  expect(() => new WebgpuMeshletDraw(r, data, material)).toThrow(
    "injected bind failure",
  );
  expect(upload.mock.results.every((result) => result.value.disposed)).toBe(
    true,
  );
  fail.mockRestore();
  const orphan = new WebgpuMeshletDraw(r, data, material);
  r.dispose();
  orphan.dispose();
  expect(upload.mock.results.every((result) => result.value.disposed)).toBe(
    true,
  );
});
