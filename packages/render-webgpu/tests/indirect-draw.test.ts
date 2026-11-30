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
it("submits each packed command and validates the entire range for both draw layouts", () => {
  const gpu = createRecordingGpu(),
    device = gpu.device!,
    cache = new WgpuGeometryCache(device);
  const cmd = createComputeBuffer(device, { size: 64, indirect: true });
  const pass = device
      .createCommandEncoder()
      .beginRenderPass({ colorAttachments: [] }),
    stats = createRenderStatistics();
  for (const indexed of [true, false]) {
    const geometry = new BufferGeometry({
      positions: new Float32Array(9),
      indices: indexed ? Uint16Array.of(0, 1, 2) : undefined,
    });
    for (const count of [0, -1, 0.5, Infinity, 4])
      expect(() => cache.setIndirectDraw(geometry, cmd, 4, count)).toThrow();
    cache.setIndirectDraw(geometry, cmd, 4, 3);
    submitMeshDraw(pass, cache.acquire(geometry)!, stats);
    expect(
      gpu
        .callsOf(indexed ? "pass.drawIndexedIndirect" : "pass.drawIndirect")
        .map((c) => c.args[1]),
    ).toEqual(indexed ? [4, 24, 44] : [4, 20, 36]);
    geometry.dispose();
  }
  expect(stats.drawCalls).toBe(6);
  cmd.dispose();
  cache.dispose();
});

it("uses element offsets and counts partial indexed and nonindexed draws", () => {
  const gpu = createRecordingGpu(),
    device = gpu.device!,
    cache = new WgpuGeometryCache(device);
  const g = new BufferGeometry({
    positions: new Float32Array(18),
    indices: Uint32Array.of(5, 4, 3, 2, 1, 0),
  });
  const pass = device
      .createCommandEncoder()
      .beginRenderPass({ colorAttachments: [] }),
    stats = createRenderStatistics();
  submitMeshDraw(pass, cache.acquire(g)!, stats, undefined, {
    drawStart: 3,
    drawCount: 3,
  });
  expect(gpu.callsOf("pass.drawIndexed")[0].args).toEqual([3, 1, 3]);
  g.indices = undefined;
  submitMeshDraw(pass, cache.acquire(g)!, stats, 2, {
    drawStart: 1,
    drawCount: 3,
  });
  expect(gpu.callsOf("pass.draw")[0].args.slice(0, 3)).toEqual([3, 2, 1]);
  expect([stats.drawCalls, stats.triangles, stats.instances]).toEqual([
    2, 3, 3,
  ]);
  cache.dispose();
  g.dispose();
});
