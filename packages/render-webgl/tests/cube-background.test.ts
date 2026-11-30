import { Matrix4 } from "@fourjs/math";
import { expect, it, vi } from "vitest";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { GlTextureBackground } from "../src/gl-texture-background.js";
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

it("binds the screen texture, restores its unit after a draw failure, and frees the shader", () => {
  const { gl } = createRecordingGl();
  const bind = vi.spyOn(gl, "bindTexture"),
    destroy = vi.spyOn(gl, "deleteProgram");
  const shader = new GlTextureBackground(gl);
  vi.spyOn(gl, "drawArrays").mockImplementation(() => {
    throw new Error("draw failed");
  });
  expect(() => shader.draw({}, new Matrix4(), 0.5)).toThrow(/draw failed/);
  expect(bind.mock.calls.at(-1)).toEqual([GL.TEXTURE_2D, null]);
  shader.dispose();
  vi.spyOn(gl, "getUniformLocation").mockReturnValue(null);
  expect(() => new GlTextureBackground(gl)).toThrow();
  expect(destroy).toHaveBeenCalledTimes(2);
});
