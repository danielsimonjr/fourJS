import { expect, it } from "vitest";
import { createSurfaceBindGroupLayout } from "../src/wgpu-bindings.js";
import { surfaceBindingWgsl } from "../src/wgpu-standard.js";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";

it("assigns every physical surface texture and sampler a distinct matching layout entry", () => {
  const gpu = createRecordingGpu();
  createSurfaceBindGroupLayout(gpu.device as never);
  const { entries } = gpu.callsOf("device.createBindGroupLayout")[0]
    .args[0] as {
    entries: { binding: number; texture?: unknown; sampler?: unknown }[];
  };
  const source = surfaceBindingWgsl(
    3,
    {
      normal: true,
      occlusion: true,
      emissive: true,
      specularMaps: true,
      clearcoatMaps: true,
      sheenMaps: true,
      transmission: true,
      transmissionMap: true,
    },
    true,
  );
  const seen = new Set<number>();
  for (const match of source.matchAll(
    /@group\(3\) @binding\((\d+)\) var (\w+)\s*:\s*(\w+)/g,
  )) {
    const binding = Number(match[1]),
      kind = match[3] === "sampler" ? "sampler" : "texture";
    expect(seen.has(binding), match[2]).toBe(false);
    expect(
      entries.find((entry) => entry.binding === binding)?.[kind],
      match[2],
    ).toBeDefined();
    seen.add(binding);
  }
  expect(seen.size).toBe(23);
});
