import { Matrix4 } from "@fourjs/math";
import { expect, it, vi } from "vitest";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { GlCubeBackground } from "../src/gl-cube-background.js";
import { GL } from "../src/gl-program.js";

it("uploads the two camera matrices, draws the viewport triangle, and releases the cube/program", () => {
  const { gl } = createRecordingGl();
  const bind = vi.spyOn(gl, "bindTexture"),
    draws = vi.spyOn(gl, "drawArrays"),
    matrix = vi.spyOn(gl, "uniformMatrix4fv"),
    destroy = vi.spyOn(gl, "deleteProgram");
  const shader = new GlCubeBackground(gl),
    texture = {};
  shader.draw(texture, new Matrix4(), new Matrix4());
  expect(matrix).toHaveBeenCalledTimes(2);
  expect(draws).toHaveBeenCalledWith(GL.TRIANGLES, 0, 3);
  expect(bind.mock.calls).toEqual([
    [GL.TEXTURE_CUBE_MAP, texture],
    [GL.TEXTURE_CUBE_MAP, null],
  ]);
  shader.dispose();
  expect(destroy).toHaveBeenCalledOnce();
});
it("cleans up a linked program whose uniforms cannot be resolved", () => {
  const { gl } = createRecordingGl();
  vi.spyOn(gl, "getUniformLocation").mockReturnValue(null);
  const destroy = vi.spyOn(gl, "deleteProgram");
  expect(() => new GlCubeBackground(gl)).toThrow();
  expect(destroy).toHaveBeenCalledOnce();
});
