import { glIesShader } from "../src/gl-ies-shader.js";
import { createSceneLights, createIesTexture } from "@fourjs/render";
import { expect, it, vi } from "vitest";
import { registerGlIesLights } from "../src/gl-ies.js";
import { glIes } from "../src/gl-ies-registry.js";
import {
  ShadowUniforms,
  GL,
  PUNCTUAL_LIGHT_GLSL,
  type WebglContext,
} from "../src/gl-program.js";
import type { RenderTargetRecord } from "../src/gl-render-target.js";
it("keeps photometry in the shadow texture's separate mip and releases its native handles", () => {
  registerGlIesLights();
  expect(glIesShader!("void main(){}")).toBe("void main(){}");
  expect(glIesShader!(PUNCTUAL_LIGHT_GLSL)).toContain("iesWeight");
  const sampler = "uniform sampler2D shadowMap;";
  for (const source of [
    sampler + PUNCTUAL_LIGHT_GLSL,
    PUNCTUAL_LIGHT_GLSL + sampler,
  ]) {
    const result = glIesShader!(source);
    expect(result.split(sampler)).toHaveLength(2);
    expect(result.indexOf(sampler)).toBeLessThan(
      result.indexOf("float iesValue("),
    );
  }
  const gl = {
    createTexture: vi.fn(() => ({})),
    createFramebuffer: vi.fn(() => ({})),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    texImage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    texParameteri: vi.fn(),
    deleteTexture: vi.fn(),
    deleteFramebuffer: vi.fn(),
    bindFramebuffer: vi.fn(),
    framebufferTexture2D: vi.fn(),
    getParameter: vi.fn(() => true),
    disable: vi.fn(),
    enable: vi.fn(),
    blitFramebuffer: vi.fn(),
  };
  const uniform1i = vi.fn();
  const uniforms = ShadowUniforms.resolve(
    {
      getUniformLocation: () => ({}),
      uniform1i,
    } as unknown as WebglContext,
    {},
    "ies",
  );
  const atlas = glIes!.atlas(gl as unknown as WebglContext);
  const lights = createSceneLights(),
    map = createIesTexture({
      width: 2,
      height: 1,
      data: Float32Array.of(0, 1),
    });
  lights.iesMaps = [map];
  uniforms.uploadView(lights);
  uniforms.uploadView(lights);
  expect(uniform1i).toHaveBeenCalledTimes(1);
  atlas.bind(lights, null, null);
  atlas.bind(lights, null, null);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(1);
  const shadow = {
    width: 128,
    height: 128,
    framebuffer: {},
  } as RenderTargetRecord;
  atlas.bind(lights, shadow, null);
  expect(gl.blitFramebuffer).toHaveBeenCalledWith(
    0,
    0,
    128,
    128,
    0,
    0,
    128,
    128,
    GL.DEPTH_BUFFER_BIT,
    GL.NEAREST,
  );
  expect(gl.enable).toHaveBeenCalledWith(GL.SCISSOR_TEST);
  map.markDirty();
  atlas.bind(lights, shadow, null);
  expect(gl.texSubImage2D).toHaveBeenCalledTimes(3);
  atlas.dispose();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
  gl.createTexture.mockImplementationOnce(() => null as unknown as object);
  expect(() => atlas.bind(lights, null, null)).toThrow(/allocate/);
  gl.createFramebuffer.mockImplementationOnce(() => null as unknown as object);
  expect(() => atlas.bind(lights, null, null)).toThrow(/allocate/);
  gl.getParameter.mockReturnValue(false);
  delete lights.iesMaps;
  atlas.bind(lights, shadow, null);
  expect(gl.enable).toHaveBeenCalledTimes(2);
  const missingUpload = glIes!.atlas({
    ...gl,
    texSubImage2D: undefined,
  } as unknown as WebglContext);
  expect(() => missingUpload.bind(lights, null, null)).toThrow(/texSubImage2D/);
  missingUpload.dispose();
  atlas.dispose();
  map.dispose();
});
