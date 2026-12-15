import { expect, it, vi } from "vitest";
import { StaticDrawBundles } from "../src/wgpu-static-bundle.js";

it("invalidates draw commands when geometry, count, pipeline, binding or offset changes", () => {
  const cache = new StaticDrawBundles(),
    key = {},
    pose = {};
  const encoder = {
    setPipeline: vi.fn(),
    setBindGroup: vi.fn(),
    setVertexBuffer: vi.fn(),
    setIndexBuffer: vi.fn(),
    draw: vi.fn(),
    drawIndexed: vi.fn(),
    finish: () => ({}),
  };
  const device = { createRenderBundleEncoder: vi.fn(() => encoder) };
  const pass = { executeBundles: vi.fn() };
  const geometry = { positionBuffer: {}, count: 3 };
  let record = geometry,
    pipeline = {},
    binding = {},
    offset = 0;
  const submit = () =>
    cache.execute(
      device,
      pass,
      key,
      pose,
      record,
      pipeline,
      binding,
      offset,
      "rgba8unorm",
      null,
    );
  for (const change of [
    () => {},
    () => {
      geometry.count = 6;
    },
    () => {
      record = { ...geometry, indexBuffer: {}, indexFormat: "uint16" };
    },
    () => {
      pipeline = {};
    },
    () => {
      binding = {};
    },
    () => {
      offset = 256;
    },
  ]) {
    change();
    expect(submit()).toBe(true);
    expect(submit()).toBe(true);
  }
  expect(encoder.draw.mock.calls).toEqual([[3], [6]]);
  expect(encoder.drawIndexed).toHaveBeenCalledTimes(4);
  expect(encoder.setBindGroup).toHaveBeenLastCalledWith(0, binding, [256]);
  expect(pass.executeBundles).toHaveBeenCalledTimes(12);
  const last = pass.executeBundles.mock.calls.at(-1)[0];
  expect(pass.executeBundles.mock.calls.at(-2)[0]).toBe(last);
  expect(pass.executeBundles.mock.calls.at(-3)[0]).not.toBe(last);
});
