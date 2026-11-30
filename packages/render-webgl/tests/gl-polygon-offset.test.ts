import { expect, it, vi } from "vitest";
import { GlPolygonOffset } from "../src/gl-polygon-offset.js";
import { GL, type WebglContext } from "../src/gl-program.js";

it("tracks effective forward and reversed bias independently for each GL state mirror", () => {
  const gl = { enable: vi.fn(), disable: vi.fn(), polygonOffset: vi.fn() };
  const context = gl as unknown as WebglContext;
  const state = new GlPolygonOffset();
  state.apply(context);
  const offset = { factor: -0.5, units: -4 };
  state.apply(context, offset);
  state.apply(context, offset);
  state.apply(context, offset, true);
  state.apply(context);
  expect(gl.enable.mock.calls).toEqual([[GL.POLYGON_OFFSET_FILL]]);
  expect(gl.polygonOffset.mock.calls).toEqual([
    [-0.5, -4],
    [0.5, 4],
  ]);
  expect(gl.disable.mock.calls).toEqual([[GL.POLYGON_OFFSET_FILL]]);
});
