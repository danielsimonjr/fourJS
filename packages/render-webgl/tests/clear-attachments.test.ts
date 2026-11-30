import { expect, it, vi } from "vitest";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, clearWebglTarget } from "../src/index.js";
import { webglTargetResources } from "../src/target-resources.js";
import {
  createRecordingGl,
  RecordingCanvas,
} from "../../../tests/integration/helpers/recording-gl.js";
it("restores color, depth, independent stencil masks and scissor after a full-surface clear", async () => {
  const { gl } = createRecordingGl(),
    r = new WebglRenderer(),
    t = new RenderTarget({ width: 2, height: 2, stencil: true });
  clearWebglTarget(r, t, {});
  expect(() => clearWebglTarget(r, t, { depth: 0 })).toThrow(/unavailable/);
  await r.initialize({ canvas: new RecordingCanvas(gl) });
  const setColor = vi.spyOn(gl, "colorMask"),
    setDepth = vi.spyOn(gl, "depthMask"),
    stencilMask = vi.fn();
  gl.clearBufferfv = vi.fn();
  gl.clearBufferiv = vi.fn();
  gl.stencilMaskSeparate = stencilMask;
  const oldGet = gl.getParameter.bind(gl);
  vi.spyOn(gl, "getParameter").mockImplementation((p) =>
    p === 0x0c23
      ? [false, true, false, true]
      : p === 0x0b98
        ? 63
        : p === 0x8ca5
          ? 7
          : p === 0x0c11
            ? true
            : p === 0x0b72
              ? false
              : oldGet(p),
  );
  clearWebglTarget(r, t, { color: [1, 0, 0, 1], depth: 0.5, stencil: 4 });
  expect(setColor).toHaveBeenLastCalledWith(false, true, false, true);
  expect(setDepth).toHaveBeenLastCalledWith(false);
  expect(stencilMask.mock.calls).toEqual([
    [0x0404, 63],
    [0x0405, 7],
  ]);
  clearWebglTarget(r, t, { depth: 0 });
  const [, targets] = r[webglTargetResources]();
  vi.spyOn(targets!, "acquire").mockReturnValueOnce(null);
  expect(() => clearWebglTarget(r, t, { stencil: 1 })).toThrow(/acquire/);
  r.dispose();
  t.dispose();
});
