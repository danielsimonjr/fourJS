import { ShaderGraphBuilder, shaderBasicShadowFilter } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import {
  createShadowSampler,
  emitShaderGraphWgsl,
  SHADOW_FACTOR_WGSL,
  WgpuTextureCache,
} from "@fourjs/render-webgpu";
import { expect, it } from "vitest";
import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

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
  // The sampler descriptor and WGSL that r187 creates for a LessEqual depth
  // texture on a device with comparison samplers.
  const ref = reference("hardware");
  const gpu = createRecordingGpu();
  createShadowSampler(gpu.device);
  const descriptor = gpu.callsOf("device.createSampler")[0].args[0];
  expect(sampling(descriptor)).toEqual(ref.sampler);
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
  // r187 switches comparison samplers off on Android and compares with
  // `step( object.coord.z, textureLoad( ... ) )` instead.
  const ref = reference("fallback");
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
    expect(sampling(descriptor)).toEqual(ref.sampler);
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
