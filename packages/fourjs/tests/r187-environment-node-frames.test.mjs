import * as T from "three/webgpu";
import { cubeTexture, uniform } from "three/tsl";
import { expect, it, vi } from "vitest";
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
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

function renderer() {
  const r = new T.WebGPURenderer({
    canvas: { width: 32, height: 32, style: {} },
  });
  r.hasInitialized = () => true;
  r.hasFeature = () => false;
  r.hasCompatibility = () => false;
  r.render = vi.fn();
  return r;
}

function colorCube(size, value) {
  return Float32Array.from(
    { length: size * size * 24 },
    (_, i) => [value, 0.5, 0.25, 1][i % 4],
  );
}

// Supply an already filtered radiance map. Three stops at 8x8 while a
// native cube keeps the remaining three mips for the hardware sampler.
function maps(size, value) {
  const ref = new T.CubeTexture();
  ref.isPMREMTexture = true;
  for (let edge = size; edge >= 8; edge /= 2)
    ref.mipmaps.push({ width: edge, height: edge });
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
  return { ref, native, maxLod: cube.maxLod };
}

it("rebinds the shared radiance and diffuse environment to a replacement cube and regenerates the sampled mip controls", () => {
  const first = maps(16, 1),
    second = maps(32, 2),
    scene = new Scene();
  const source = cubeTexture(first.ref),
    env = new T.EnvironmentNode(source);
  const material = new T.MeshStandardNodeMaterial();
  const capture = () => ({
    addAssign(value) {
      this.input = value;
    },
  });
  const context = {
    lightingModel: {},
    radiance: capture(),
    iblIrradiance: capture(),
  };
  const frame = { renderer: renderer(), material, context };
  try {
    withObservedMethods(
      { PMREMNode: "setup updateBefore updateFromTexture" },
      () => {
        env.setup(frame);
        const radiance = context.radiance.input.node.aNode.node;
        const irradiance = context.iblIrradiance.input.node.aNode.aNode.node;
        expect(radiance).toBe(irradiance);
        expect(radiance).toBeInstanceOf(T.PMREMNode);
        const lookup = new T.WGSLNodeBuilder(null, frame.renderer);
        lookup.setShaderStage("fragment");
        lookup.context.getUV = () =>
          uniform(new T.Vector3(1, 0, 0)).setName("direction");
        lookup.context.getTextureLevel = () =>
          uniform(0.5).setName("roughness");
        const flow = lookup.flowStagesNode(radiance, "vec3");
        expect(flow.code).toContain("textureSampleLevel(");
        expect(flow.result).toMatch(/\.xyz$/);
        const [, r] = flow.code.match(
          /let (\w+) = clamp\( object\.roughness, 0\.0, 1\.0 \)/,
        );
        expect(flow.code).toContain("* " + r + " ) * ( 2.0 - " + r + " )");
        for (const map of [first, second, first]) {
          source.value = map.ref;
          env.updateBefore(frame);
          setEnvironmentLight(scene, map.native);
          const binding = getEnvironmentLight(scene);
          expect(binding.texture).toBe(map.native);
          expect(irradiance._texture.value).toBe(map.ref);
          expect(radiance._size.value).toBe(binding.texture.width);
          expect(radiance._maxLod.value).toBe(map.maxLod);
          const builder = new NodeMaterialBuilder();
          const sample = shaderPmremTexture(builder, {
            sampler: "sky",
            direction: builder.uniform("dir", "vec3"),
            roughness: builder.uniform("roughness", "float"),
            maxLod: map.maxLod,
          });
          builder.output.color = builder.vec4(sample, 1);
          const { code } = emitShaderGraphWgsl(builder.graph());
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
            [zero, one, two, limit].map((name) =>
              Number(expressions.get(name)),
            ),
          ).toEqual([0, 1, 2, radiance._maxLod.value]);
        }
        expect(frame.renderer.render).not.toHaveBeenCalled();
      },
    );
  } finally {
    material.dispose();
    env.dispose();
    first.ref.dispose();
    second.ref.dispose();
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
  const source = new T.CubeTexture(
    Array.from({ length: 6 }, () => ({ width: 8, height: 8 })),
  );
  const frame = { renderer: renderer() };
  const first = new T.PMREMNode(source),
    second = new T.PMREMNode(source);
  try {
    first.updateBefore(frame);
    const filtered = first._pmrem;
    const draws = frame.renderer.render.mock.calls.length;
    expect(draws).toBe(6 * (1 + filtered.mipmaps.length));
    expect(decodeFloat16(float16Words(native.data)[0])).toBe(1);
    const stored = cache.acquireResource(native);
    expect(stored).not.toBeNull();
    const uploads = gpu.countOf("queue.writeTexture");
    expect(uploads).toBeGreaterThan(0);
    second.updateBefore(frame);
    expect(second._pmrem).toBe(filtered);
    expect(frame.renderer.render).toHaveBeenCalledTimes(draws);
    expect(cache.acquireResource(native)).toBe(stored);
    expect(gpu.countOf("queue.writeTexture")).toBe(uploads);

    source.needsPMREMUpdate = true;
    second.updateBefore(frame);
    expect(second._pmrem).toBe(filtered);
    expect(frame.renderer.render).toHaveBeenCalledTimes(draws * 2);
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

    const freed = vi.fn();
    first._generator._boxMesh.geometry.addEventListener("dispose", freed);
    first.dispose();
    expect(freed).toHaveBeenCalledOnce();
    expect(filtered.pmremVersion).toBe(source.pmremVersion);
    expect(cache.acquireResource(next)).toBe(updated);
    // r187 evicts on source disposal. Native resources remain valid until
    // the corresponding GPU cache is released, independently of CPU storage.
    source.dispose();
    cache.dispose();
    expect(filtered.pmremVersion).toBe(-1);
    expect(cache.acquireResource(native)).toBeNull();
    expect(gpu.countOf("texture.destroy")).toBe(
      gpu.countOf("device.createTexture"),
    );
    expect(native.disposed).toBe(false);
  } finally {
    second.dispose();
    source.dispose();
    cache.dispose();
    native.dispose();
  }
});
