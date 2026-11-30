import { BufferGeometry } from "@fourjs/geometry";
import { createRenderStatistics, type RenderItem } from "@fourjs/render";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { createComputeBuffer } from "../src/wgpu-compute.js";
import { submitMeshDraw, WgpuGeometryCache } from "../src/wgpu-geometry.js";
import { WebgpuRenderer } from "../src/webgpu-renderer.js";

it("validates the command size, device, usage and lifetime before replacing an existing command", () => {
  const gpu = createRecordingGpu(),
    device = gpu.device!,
    cache = new WgpuGeometryCache(device);
  const g = new BufferGeometry({
    positions: new Float32Array(9),
    indices: Uint16Array.of(0, 1, 2),
  });
  const cmd = createComputeBuffer(device, { size: 24, indirect: true });
  const plain = createComputeBuffer(device, { size: 24 });
  const other = createComputeBuffer(createRecordingGpu().device!, {
    size: 24,
    indirect: true,
  });
  const renderer = new WebgpuRenderer();
  expect(() => renderer.setIndirectDraw(g, cmd)).toThrow();
  cache.setIndirectDraw(g, cmd, 4);
  const record = cache.acquire(g)!;
  for (const offset of [-4, 2, 8, NaN])
    expect(() => cache.setIndirectDraw(g, cmd, offset)).toThrow();
  for (const bad of [plain, other])
    expect(() => cache.setIndirectDraw(g, bad, 0)).toThrow();
  expect(record.indirect?.offset).toBe(4);
  const pass = device
      .createCommandEncoder()
      .beginRenderPass({ colorAttachments: [] }),
    stats = createRenderStatistics();
  submitMeshDraw(pass, record, stats);
  expect(gpu.callsOf("pass.drawIndexedIndirect")[0].args).toEqual([
    cmd.buffer,
    4,
  ]);
  expect([stats.drawCalls, stats.triangles, stats.instances]).toEqual([
    1, 0, 0,
  ]);
  g.indices = undefined;
  const changed = cache.acquire(g)!;
  submitMeshDraw(pass, changed, stats);
  expect(stats.drawCalls).toBe(1);
  cache.setIndirectDraw(g, cmd, 8);
  submitMeshDraw(pass, changed, stats);
  expect(gpu.callsOf("pass.drawIndirect")[0].args).toEqual([cmd.buffer, 8]);
  const items = [{ geometry: g }] as RenderItem[];
  expect(cache.hasIndirectRun(items, 0, 1)).toBe(true);
  expect(cache.hasIndirectRun([], 0, 0)).toBe(false);
  cmd.dispose();
  expect(() => cache.setIndirectDraw(g, cmd, 0)).toThrow();
  submitMeshDraw(pass, changed, stats);
  expect(stats.drawCalls).toBe(2);
  cache.setIndirectDraw(g, null, 0);
  expect(cache.hasIndirectRun(items, 0, 1)).toBe(false);
  submitMeshDraw(pass, changed, stats);
  expect([stats.drawCalls, stats.instances, stats.triangles]).toEqual([
    3, 1, 1,
  ]);
  plain.dispose();
  other.dispose();
  cache.dispose();
  g.dispose();
  renderer.dispose();
});
