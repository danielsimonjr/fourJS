import { expect, it, vi } from "vitest";
import { Scene } from "@fourjs/scene";
import { WebglDepthCube, WebglRenderer } from "../src/index.js";
import { GL, type WebglContext } from "../src/gl-program.js";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";

it("restores framebuffer bindings on failure and releases the six depth faces together", async () => {
  const renderer = new WebglRenderer(),
    rec = createRecordingGl(),
    gl = rec.gl as WebglContext,
    root = new Scene();
  expect(() => new WebglDepthCube(renderer, 2)).toThrow(/live/);
  await renderer.initialize({
    canvas: {
      width: 8,
      height: 8,
      getContext: () => gl,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  const query = gl.getParameter.bind(gl),
    priorDraw = {},
    priorRead = {};
  gl.getParameter = (p) =>
    p === 0x851c
      ? 8
      : p === 0x8ca6
        ? priorDraw
        : p === 0x8caa
          ? priorRead
          : query(p);
  for (const size of [0, 9, 1.5])
    expect(() => new WebglDepthCube(renderer, size)).toThrow(/size/);
  vi.spyOn(gl, "createTexture").mockReturnValueOnce(null);
  expect(() => new WebglDepthCube(renderer, 4)).toThrow(/allocation/);
  vi.spyOn(gl, "texImage2D").mockImplementationOnce(() => {
    throw new Error("storage");
  });
  expect(() => new WebglDepthCube(renderer, 4)).toThrow("storage");
  rec.reset();
  const cube = new WebglDepthCube(renderer, 4);
  expect(rec.callsOf("texImage2D").map((c) => c.args[0])).toEqual(
    Array.from({ length: 6 }, (_, i) => GL.TEXTURE_CUBE_MAP_POSITIVE_X + i),
  );
  expect(() => cube.renderFace(6, root, [])).toThrow(/face/);
  cube.renderFace(0, root, []);
  vi.spyOn(gl, "checkFramebufferStatus").mockReturnValueOnce(0);
  expect(() => cube.renderFace(1, root, [])).toThrow(/Incomplete/);
  expect(
    rec
      .callsOf("bindFramebuffer")
      .slice(-2)
      .map((c) => c.args),
  ).toEqual([
    [0x8ca9, priorDraw],
    [0x8ca8, priorRead],
  ]);
  cube.dispose();
  cube.dispose();
  expect(
    rec.callsOf("deleteTexture").filter((c) => c.args[0] === cube.texture),
  ).toHaveLength(1);
  expect(() => cube.renderFace(2, root, [])).toThrow(/unavailable/);
  const last = new WebglDepthCube(renderer, 2);
  last.renderFace(0, root, []);
  renderer.dispose();
  last.dispose();
  expect(
    rec
      .callsOf("deleteTexture")
      .filter((call) => call.args[0] === last.texture),
  ).toHaveLength(1);
});

it("allocates all six reversed-depth cube faces as floating-point depth storage", async () => {
  const renderer = new WebglRenderer(),
    rec = createRecordingGl(),
    gl = rec.gl as WebglContext;
  gl.getExtension = (name) =>
    name === "EXT_clip_control"
      ? {
          LOWER_LEFT_EXT: 1,
          ZERO_TO_ONE_EXT: 2,
          NEGATIVE_ONE_TO_ONE_EXT: 3,
          clipControlEXT: vi.fn(),
        }
      : null;
  await renderer.initialize({
    canvas: {
      width: 8,
      height: 8,
      getContext: () => gl,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as never,
    reversedDepthBuffer: true,
  });
  const query = gl.getParameter.bind(gl);
  gl.getParameter = (p) => (p === 0x851c ? 8 : query(p));
  rec.reset();
  const cube = new WebglDepthCube(renderer, 4);
  expect(
    rec.callsOf("texImage2D").map(({ args }) => [args[0], args[2], args[7]]),
  ).toEqual(
    Array.from({ length: 6 }, (_, i) => [
      GL.TEXTURE_CUBE_MAP_POSITIVE_X + i,
      GL.DEPTH_COMPONENT32F,
      GL.FLOAT,
    ]),
  );
  cube.dispose();
  renderer.dispose();
});
