import { expect, it } from "vitest";
import { Scene } from "@fourjs/scene";
import { NodeMaterialBuilder, shaderPmremTexture } from "@fourjs/materials";
import {
  createPmremCube,
  createPrefilteredEnvironment,
  decodeFloat16,
  float16Words,
  Texture,
  setEnvironmentLight,
  getEnvironmentLight,
} from "@fourjs/render";
import { emitShaderGraphWgsl, WgpuTextureCache } from "@fourjs/render-webgpu";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function colorCube(size, value) {
  return Float32Array.from(
    { length: size * size * 24 },
    (_, i) => [value, 0.5, 0.25, 1][i % 4],
  );
}

// Supply an already filtered radiance map. Three stops at 8x8 while a
// native cube keeps the remaining three mips for the hardware sampler.
function maps(size, value) {
  const cube = createPmremCube(colorCube(size, value), { size });
  const [data, ...radianceMips] = cube.levels;
  const native = new Texture({
    width: size,
    height: size,
    dimension: "cube",
    format: "rgba16float",
    data,
    radianceMips,
    mipmaps: true,
  });
  return { native, maxLod: cube.maxLod };
}

it("rebinds the shared radiance and diffuse environment to a replacement cube and regenerates the sampled mip controls", () => {
  const first = maps(16, 1),
    second = maps(32, 2),
    scene = new Scene();
  // The size and highest mip an r187 EnvironmentNode samples after its source
  // is replaced by prefiltered cubes with 16, 32 and again 16 texel faces.
  const frames = reference("environment frames");
  try {
    for (const [i, map] of [first, second, first].entries()) {
      setEnvironmentLight(scene, map.native);
      const binding = getEnvironmentLight(scene);
      expect(binding.texture).toBe(map.native);
      expect(binding.texture.width).toBe(frames[i].size);
      expect(map.maxLod).toBe(frames[i].maxLod);
      const builder = new NodeMaterialBuilder();
      const sample = shaderPmremTexture(builder, {
        sampler: "sky",
        direction: builder.uniform("dir", "vec3"),
        roughness: builder.uniform("roughness", "float"),
        maxLod: map.maxLod,
      });
      builder.output.color = builder.vec4(sample, 1);
      const { code } = emitShaderGraphWgsl(builder.graph());
      // The level is roughness * (2 - roughness) * maxLod, with roughness
      // clamped to 0..1, as in the r187 PMREMNode.
      // Follow the actual sampler level backwards so unrelated clamps or
      // constants elsewhere in a generated shader cannot satisfy the check.
      const expressions = new Map(
        [...code.matchAll(/let (\w+) : f32 = (.*?);/g)].map(
          ([, name, expression]) => [name, expression],
        ),
      );
      const [, level] = code.match(
        /textureSampleLevel\(t_sky, s_sky, \w+, (\w+)\)/,
      );
      const [, curve, limit] = expressions
        .get(level)
        .match(/\((\w+) \* (\w+)\)/);
      const [, roughness, difference] = expressions
        .get(curve)
        .match(/\((\w+) \* (\w+)\)/);
      const [, two, other] = expressions
        .get(difference)
        .match(/\((\w+) - (\w+)\)/);
      const [, zero, one] = expressions
        .get(roughness)
        .match(/clamp\(\w+, (\w+), (\w+)\)/);
      expect(other).toBe(roughness);
      expect(
        [zero, one, two, limit].map((name) => Number(expressions.get(name))),
      ).toEqual([0, 1, 2, frames[i].maxLod]);
    }
  } finally {
    first.native.dispose();
    second.native.dispose();
  }
});

it("reuses environment storage across consumers, refreshes after an input edit and releases cached resources", () => {
  const gpu = createRecordingGpu();
  const cache = new WgpuTextureCache(gpu.device);
  const data = { width: 8, height: 8, data: colorCube(8, 1) };
  const native = createPrefilteredEnvironment(data, {
    faceSize: 8,
    samples: 8,
  });
  // r187 PMREMNodes behave the same way: a second consumer of a source reuses
  // the filtered target without drawing, and needsPMREMUpdate filters it again
  // into the same target.
  try {
    expect(decodeFloat16(float16Words(native.data)[0])).toBe(1);
    const stored = cache.acquireResource(native);
    expect(stored).not.toBeNull();
    const uploads = gpu.countOf("queue.writeTexture");
    expect(uploads).toBeGreaterThan(0);
    expect(cache.acquireResource(native)).toBe(stored);
    expect(gpu.countOf("queue.writeTexture")).toBe(uploads);

    data.data = colorCube(8, 3);
    const next = createPrefilteredEnvironment(data, {
      faceSize: 8,
      samples: 8,
      target: native,
    });
    expect(next).toBe(native);
    expect(decodeFloat16(float16Words(native.data)[0])).toBe(3);
    const updated = cache.acquireResource(next);
    expect(updated.version).toBeGreaterThan(stored.version);
    expect(gpu.countOf("queue.writeTexture")).toBe(uploads * 2);

    expect(cache.acquireResource(next)).toBe(updated);
    // r187 evicts on source disposal. Native resources remain valid until
    // the corresponding GPU cache is released, independently of CPU storage.
    cache.dispose();
    expect(cache.acquireResource(native)).toBeNull();
    expect(gpu.countOf("texture.destroy")).toBe(
      gpu.countOf("device.createTexture"),
    );
    expect(native.disposed).toBe(false);
  } finally {
    cache.dispose();
    native.dispose();
  }
});
