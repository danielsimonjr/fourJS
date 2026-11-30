import { Matrix4 } from "@fourjs/math";
import { PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import { GL, type WebglContext } from "../src/gl-program.js";
import {
  glProjection,
  glDepthFunc,
  readClipControl,
  setClipControl,
} from "../src/gl-reversed-depth.js";

it("maps all depth comparisons and preserves unavailable or disabled clip control", () => {
  const forward = [
    GL.NEVER,
    GL.LESS,
    GL.EQUAL,
    GL.LEQUAL,
    GL.GREATER,
    GL.NOTEQUAL,
    GL.GEQUAL,
    GL.ALWAYS,
  ];
  expect(forward.map((f) => glDepthFunc(f, false))).toEqual(forward);
  expect(forward.map((f) => glDepthFunc(f, true))).toEqual([
    GL.NEVER,
    GL.GREATER,
    GL.EQUAL,
    GL.GEQUAL,
    GL.LESS,
    GL.NOTEQUAL,
    GL.LEQUAL,
    GL.ALWAYS,
  ]);
  const empty = {} as WebglContext;
  expect(readClipControl(empty, true)).toBeNull();
  expect(readClipControl(empty, false)).toBeNull();
  const calls: number[][] = [];
  const ext = {
    LOWER_LEFT_EXT: 1,
    ZERO_TO_ONE_EXT: 2,
    NEGATIVE_ONE_TO_ONE_EXT: 3,
    clipControlEXT: (o: number, m: number) => {
      calls.push([o, m]);
    },
  };
  expect(
    readClipControl(
      { getExtension: () => ext } as unknown as WebglContext,
      true,
    ),
  ).toBe(ext);
  setClipControl(ext, true);
  setClipControl(ext, false);
  setClipControl(null, true);
  expect(calls).toEqual([
    [1, 2],
    [1, 3],
  ]);
});

it("keeps shared cameras unchanged when two renderers consume different clip conventions", () => {
  const camera = new PerspectiveCamera({ near: 0.01, far: Infinity });
  const scratch = new Matrix4();
  expect(glProjection(camera, scratch, false)).toBe(camera.projectionMatrix);
  const reversed = glProjection(camera, scratch, true).clone();
  camera.updateProjectionMatrix("reversed-zero-to-one");
  expect(glProjection(camera, scratch, true)).toBe(camera.projectionMatrix);
  expect(Array.from(camera.projectionMatrix.elements)).toEqual(
    Array.from(reversed.elements),
  );
  expect(glProjection(camera, scratch, false)).toBe(scratch);
  expect(camera.projectionDepthRange).toBe("reversed-zero-to-one");
});
