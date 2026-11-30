import { createSceneLights } from "@fourjs/render";
import { LightProbeGrid } from "@fourjs/scene";
import { expect, it, vi } from "vitest";
import { registerGlLightProbeGrids } from "../src/gl-probe-grid.js";
import { glProbeGrid } from "../src/gl-probe-grid-registry.js";
import { HEMISPHERE_LIGHT_GLSL, type WebglContext } from "../src/gl-program.js";

it.each([16, 32])(
  "uploads changed irradiance records on a %i-sampler context",
  (units) => {
    registerGlLightProbeGrids();
    const api = {
      getParameter: (p: number) =>
        p === 0x8872 ? units : p === 0x0d33 ? 4 : p === 0x8a30 ? 256 : 0x84c0,
      createTexture: vi.fn(() => ({})),
      createBuffer: vi.fn(() => ({})),
      deleteBuffer: vi.fn(),
      deleteTexture: vi.fn(),
      texImage2D: vi.fn(),
      activeTexture: vi.fn(),
      bindTexture: vi.fn(),
      texParameteri: vi.fn(),
      bufferData: vi.fn(),
      bindBuffer: vi.fn(),
      bindBufferBase: vi.fn(),
      uniform1i: vi.fn(),
      uniformBlockBinding: vi.fn(),
      getUniformBlockIndex: () => 0,
      getUniformLocation: vi.fn(() => ({})),
    };
    const gl = api as unknown as WebglContext,
      pipeline = glProbeGrid!,
      lights = createSceneLights();
    expect(pipeline.shader(gl, "void main(){}")).toBe("void main(){}");
    expect(pipeline.shader(gl, HEMISPHERE_LIGHT_GLSL)).toContain(
      units === 16 ? "FourProbeGridBlock" : "texelFetch",
    );
    pipeline.resolve(gl, {})();
    if (units === 16) expect(api.uniformBlockBinding).toHaveBeenCalled();
    else expect(api.uniform1i).toHaveBeenCalled();
    pipeline.update(gl, lights);
    pipeline.update(gl, lights);
    const grid = new LightProbeGrid();
    lights.probeGrids.push(grid);
    pipeline.update(gl, lights);
    pipeline.update(gl, lights);
    grid.coefficients[1] = 1;
    pipeline.update(gl, lights);
    expect(
      units === 16 ? api.bufferData : api.texImage2D,
    ).toHaveBeenCalledTimes(3);
    lights.probeGrids.push(grid);
    expect(() => pipeline.update(gl, lights)).toThrow(/exceed/);
    pipeline.release(gl, false);
    expect(
      units === 16 ? api.deleteBuffer : api.deleteTexture,
    ).toHaveBeenCalledTimes(1);
    pipeline.release(gl, true);
  },
);
