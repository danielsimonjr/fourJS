import { ShaderGraphBuilder, shaderBasicShadowFilter } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import {
  createShadowSampler,
  emitShaderGraphWgsl,
  SHADOW_FACTOR_WGSL,
  WgpuTextureCache,
} from "@fourjs/render-webgpu";
import { texture, uniform } from "three/tsl";
import * as T from "three/webgpu";
import { expect, it, vi } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";

function r187Comparison(userAgent) {
  // r187 switches comparison samplers off on Android.
  vi.stubGlobal("navigator", { userAgent });
  try {
    const backend = new T.WebGPUBackend();
    backend.device = { createSampler: (descriptor) => ({ ...descriptor }) };
    const renderer = {
      backend,
      currentSamples: 1,
      hasFeature: () => false,
      hasCompatibility: (name) => backend.hasCompatibility(name),
      debug: { diagnostics: {} },
    };
    backend.renderer = renderer;
    const depth = new T.DepthTexture(8, 8);
    depth.compareFunction = T.LessEqualCompare;
    const coord = uniform(new T.Vector3()).setName("coord");
    const textureNode = texture(depth, coord.xy).compare(coord.z);
    const binding = { texture: depth, textureNode };
    backend.updateSampler(binding);
    const builder = new T.WGSLNodeBuilder(null, renderer);
    builder.setShaderStage("fragment");
    const { code } = builder.flowStagesNode(textureNode, "float");
    const hardware = backend.hasCompatibility(T.Compatibility.TEXTURE_COMPARE);
    const operation = hardware
      ? builder.generateTextureCompare(depth, "shadowMap", "tap", "receiver")
      : null;
    const sampler = backend.get(binding).sampler;
    backend.destroySampler(binding);
    expect(backend.get(binding).sampler).toBeUndefined();
    depth.dispose();
    return { hardware, sampler, code, operation };
  } finally {
    vi.unstubAllGlobals();
  }
}

function sampling({
  addressModeU,
  addressModeV,
  minFilter,
  magFilter,
  mipmapFilter,
  compare,
}) {
  return {
    addressModeU,
    addressModeV,
    minFilter,
    magFilter,
    mipmapFilter,
    compare,
  };
}

it("matches the r187 hardware depth comparison sampler and shader operation", () => {
  const ref = r187Comparison("Linux");
  const gpu = createRecordingGpu();
  createShadowSampler(gpu.device);
  const descriptor = gpu.callsOf("device.createSampler")[0].args[0];
  expect(ref.hardware).toBe(true);
  expect(sampling(descriptor)).toEqual(sampling(ref.sampler));
  expect(ref.code).toContain("textureSampleCompare(");
  // The native shadow PCF loop uses explicit level zero because its control
  // flow is nonuniform. The sampler, UV and comparison arguments agree.
  expect(SHADOW_FACTOR_WGSL.replaceAll(/\s+/g, "")).toContain(
    ref.operation
      .replaceAll(/\s+/g, "")
      .replace("textureSampleCompare(", "textureSampleCompareLevel(")
      .replace("shadowMap_sampler", "shadowSampler"),
  );
});

it("matches the r187 no-comparison fallback with an explicitly authored nearest depth test", () => {
  const ref = r187Comparison("Android");
  const gpu = createRecordingGpu();
  const textures = new WgpuTextureCache(gpu.device);
  const map = new Texture({
    width: 8,
    height: 8,
    filter: "nearest",
    data: new Uint8Array(8 * 8 * 4),
  });
  try {
    textures.acquireResource(map);
    const descriptor = gpu.callsOf("device.createSampler")[0].args[0];
    expect(ref.hardware).toBe(false);
    expect(sampling(descriptor)).toEqual(sampling(ref.sampler));
    expect(ref.code).toContain("step( object.coord.z, textureLoad(");
    const g = new ShaderGraphBuilder("screen");
    const value = shaderBasicShadowFilter(
      g,
      "depthMap",
      g.uniform("coord", "vec3"),
    );
    g.output.color = g.vec4(value, 0, 0, 1);
    const { code } = emitShaderGraphWgsl(g.graph());
    // step(receiver, storedDepth) is equivalent to storedDepth >= receiver.
    expect(code).toContain("textureSample(t_depthMap,");
    const [, stored] = code.match(/let (\w+) : f32 = \w+\.x;/);
    const [, receiver] = code.match(/let (\w+) : f32 = \w+\.z;/);
    expect(code).toContain(
      "select(0.0, 1.0, " + stored + " >= " + receiver + ")",
    );
  } finally {
    textures.dispose();
    expect(textures.samplerCount).toBe(0);
    map.dispose();
  }
});
