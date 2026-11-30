import { expect, it } from "vitest";
import { applyGlFace } from "../src/gl-material-face.js";
import { GL, type WebglContext } from "../src/gl-program.js";
it("switches winding and culled faces independently and restores the GL baseline", () => {
  const calls: unknown[][] = [];
  const gl = {
    frontFace: (v: number) => calls.push(["winding", v]),
    cullFace: (v: number) => calls.push(["cull", v]),
    enable: (v: number) => calls.push(["enable", v]),
    disable: (v: number) => calls.push(["disable", v]),
  } as unknown as WebglContext;
  let state = 0;
  for (const next of [1, 1, 4, 5, 3, 0]) state = applyGlFace(gl, state, next);
  expect(calls).toEqual([
    ["enable", GL.CULL_FACE],
    ["winding", 0x0900],
    ["cull", 0x0404],
    ["disable", GL.CULL_FACE],
    ["cull", 0x0405],
    ["winding", GL.CCW],
  ]);
});
