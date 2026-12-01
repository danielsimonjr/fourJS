import { expect, it, vi } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { Bone, Skeleton } from "@fourjs/scene";
import { Mesh } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { WebgpuSkinningCompute } from "../src/skinning-compute.js";
import {
  type ComputeBufferOptions,
  WgpuComputeBuffer,
} from "../src/wgpu-compute.js";

function fixture() {
  const renderer = {
    compute: vi.fn(),
    writeComputeBuffer: vi.fn(),
    createComputeBuffer: vi.fn(
      ({ size }: ComputeBufferOptions) =>
        new WgpuComputeBuffer({ destroy: vi.fn() }, size!),
    ),
  };
  const geo = planeGeometry(),
    material = new UnlitMaterial(),
    mesh = new Mesh(geo, material);
  geo.joints = new Uint16Array(geo.vertexCount * 4);
  geo.weights = new Float32Array(geo.vertexCount * 4);
  mesh.skeleton = new Skeleton([new Bone()]);
  return { renderer, mesh, geo, material };
}
it("uploads changed source streams and joint palettes, and preserves caller-owned outputs", () => {
  const { renderer, mesh, geo, material } = fixture(),
    out = renderer.createComputeBuffer({ size: geo.vertexCount * 16 });
  const job = new WebgpuSkinningCompute(renderer, mesh, out);
  try {
    expect(job.compute()).toBe(out);
    expect(renderer.writeComputeBuffer).toHaveBeenCalledTimes(4);
    job.compute();
    expect(renderer.writeComputeBuffer).toHaveBeenCalledTimes(5);
    expect(renderer.compute.mock.calls[0][0].bindings.at(-1)).toBe(out);
    geo.markDirty();
    job.compute();
    expect(renderer.writeComputeBuffer).toHaveBeenCalledTimes(9);
    mesh.skeleton = new Skeleton([new Bone(), new Bone()]);
    job.compute();
    expect(
      renderer.createComputeBuffer.mock.results.at(-2)?.value.disposed,
    ).toBe(true);
    geo.joints![0] = 2;
    geo.markDirty();
    expect(() => job.compute()).toThrow(/influence/);
    geo.joints![0] = 0;
    geo.weights![0] = NaN;
    geo.markDirty();
    expect(() => job.compute()).toThrow(/influence/);
    mesh.skeleton = null;
    expect(() => job.compute()).toThrow(/valid/);
    job.dispose();
    job.dispose();
    expect(out.disposed).toBe(false);
    expect(() => job.compute()).toThrow(/valid/);
  } finally {
    job.dispose();
    out.dispose();
    geo.dispose();
    material.dispose();
  }
});
it("releases resources after allocation failures and rejects empty or undersized bindings", () => {
  const { renderer, mesh, geo, material } = fixture();
  const first = renderer.createComputeBuffer({ size: 4 });
  expect(() => new WebgpuSkinningCompute(renderer, mesh, first)).toThrow(
    /16 bytes/,
  );
  renderer.createComputeBuffer
    .mockReturnValueOnce(first)
    .mockImplementationOnce(() => {
      throw new Error("allocation");
    });
  expect(() => new WebgpuSkinningCompute(renderer, mesh)).toThrow(/allocation/);
  expect(first.disposed).toBe(true);
  const job = new WebgpuSkinningCompute(renderer, mesh);
  job.dispose();
  expect(job.output.disposed).toBe(true);
  mesh.skeleton = null;
  expect(() => new WebgpuSkinningCompute(renderer, mesh)).toThrow(/skeleton/);
  geo.dispose();
  material.dispose();
});
