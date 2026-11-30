import { expect, it, vi } from "vitest";
import { Rectangle2 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, readWebglPixelsAsync } from "../src/index.js";
import {
  createRecordingGl,
  RecordingCanvas,
} from "../../../tests/integration/helpers/recording-gl.js";

async function setup() {
  const { gl } = createRecordingGl();
  const renderer = new WebglRenderer(),
    target = new RenderTarget({ width: 2, height: 2 });
  const canvas = new RecordingCanvas(gl);
  await renderer.initialize({ canvas });
  gl.fenceSync = vi.fn(() => ({}));
  gl.deleteSync = vi.fn();
  gl.getBufferSubData = vi.fn();
  gl.readPixels = vi.fn();
  gl.pixelStorei = vi.fn();
  gl.clientWaitSync = vi
    .fn()
    .mockReturnValueOnce(0x911b)
    .mockReturnValue(0x911c);
  return { gl, renderer, target, canvas };
}
it("enqueues with a byte offset, polls without blocking and releases temporary resources", async () => {
  const { gl, renderer, target } = await setup();
  const done = readWebglPixelsAsync(renderer, target, {
    region: new Rectangle2(1, 0, 1, 2),
  });
  expect(gl.readPixels).toHaveBeenCalledWith(1, 0, 1, 2, 0x1908, 0x1401, 0);
  expect(gl.getBufferSubData).not.toHaveBeenCalled();
  expect(await done).toHaveLength(8);
  expect(gl.clientWaitSync).toHaveBeenNthCalledWith(1, expect.anything(), 1, 0);
  expect(gl.clientWaitSync).toHaveBeenNthCalledWith(2, expect.anything(), 0, 0);
  expect(gl.deleteSync).toHaveBeenCalledOnce();
  renderer.dispose();
  target.dispose();
});
it.each(["aborted", "target", "renderer", "loss"])(
  "releases a pending read after %s",
  async (action) => {
    const { gl, renderer, target } = await setup();
    const signal = { aborted: false, reason: new Error("cancelled") };
    const done = readWebglPixelsAsync(renderer, target, { signal });
    if (action === "aborted") signal.aborted = true;
    if (action === "target") target.dispose();
    if (action === "renderer") renderer.dispose();
    if (action === "loss")
      vi.spyOn(renderer, "contextLost", "get").mockReturnValue(true);
    await expect(done).rejects.toThrow();
    expect(gl.deleteSync).toHaveBeenCalledOnce();
    expect(gl.getBufferSubData).not.toHaveBeenCalled();
    renderer.dispose();
    target.dispose();
  },
);
it("rejects unavailable capabilities, allocation failures and invalid regions", async () => {
  const { gl, renderer, target } = await setup();
  await expect(
    readWebglPixelsAsync(new WebglRenderer(), target),
  ).rejects.toThrow(/initialized/);
  await expect(
    readWebglPixelsAsync(renderer, target, { signal: { aborted: true } }),
  ).rejects.toThrow(/aborted/);
  await expect(
    readWebglPixelsAsync(renderer, target, {
      region: new Rectangle2(0, 1, 2, 2),
    }),
  ).rejects.toThrow(RangeError);
  vi.spyOn(gl, "createBuffer").mockReturnValueOnce(null);
  await expect(readWebglPixelsAsync(renderer, target)).rejects.toThrow(
    /buffer/,
  );
  vi.spyOn(gl, "createFramebuffer").mockReturnValueOnce(null);
  await expect(readWebglPixelsAsync(renderer, target)).rejects.toThrow(
    /target/,
  );
  gl.fenceSync = vi.fn().mockReturnValueOnce(null).mockReturnValue({});
  await expect(readWebglPixelsAsync(renderer, target)).rejects.toThrow(/fence/);
  gl.clientWaitSync = vi.fn(() => 0x911d);
  await expect(readWebglPixelsAsync(renderer, target)).rejects.toThrow(/fence/);
  gl.clientWaitSync = vi.fn(() => 0x911a);
  expect(await readWebglPixelsAsync(renderer, target)).toBeInstanceOf(
    Uint8Array,
  );
  gl.readPixels = undefined;
  await expect(readWebglPixelsAsync(renderer, target)).rejects.toThrow(
    /unavailable/,
  );
  renderer.dispose();
  target.dispose();
});
