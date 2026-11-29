import { expect, it, vi } from "vitest";
import {
  aliasFogContext,
  setGlViewFog,
  useFogProgram,
} from "../src/gl-program.js";
import type { WebglContext } from "../src/gl-program.js";
it("uploads exactly once per program and view through an instancing adapter and clears previous fog", () => {
  const gl = {
    useProgram: vi.fn(),
    getUniformLocation: vi.fn().mockReturnValue({}),
    uniform4fv: vi.fn(),
  };
  const real = gl as unknown as WebglContext;
  const adapter = aliasFogContext({ ...real }, real);
  const color = {},
    unused = {};
  const none = new Float32Array(4),
    fog = new Float32Array([0, 4096, 1, 0]);
  setGlViewFog(real, none);
  useFogProgram(adapter, color);
  expect(gl.getUniformLocation).not.toHaveBeenCalled();
  setGlViewFog(real, fog);
  useFogProgram(adapter, color);
  useFogProgram(adapter, color);
  expect(gl.uniform4fv).toHaveBeenCalledTimes(1);
  setGlViewFog(real, none);
  useFogProgram(real, color);
  expect(gl.uniform4fv).toHaveBeenLastCalledWith(expect.anything(), none);
  gl.getUniformLocation.mockReturnValue(null);
  useFogProgram(real, unused);
  useFogProgram(real, unused);
  expect(gl.getUniformLocation).toHaveBeenCalledTimes(2);
});
