import { expect, it, vi } from "vitest";
import { AssetManager } from "@fourjs/assets";
import { createAudioBufferLoader } from "../src/scene-audio.js";

it("preserves fetched bytes when a decoder takes ownership and retries decode failures", async () => {
  const bytes = Uint8Array.of(1, 2, 3).buffer;
  const fetch = vi.fn(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(""),
      json: () => Promise.resolve(null),
      arrayBuffer: () => Promise.resolve(bytes),
    }),
  );
  const manager = new AssetManager({ fetch });
  let fail = true;
  const loader = createAudioBufferLoader({
    decodeAudioData(input) {
      expect(input).not.toBe(bytes);
      expect([...new Uint8Array(input)]).toEqual([1, 2, 3]);
      if (fail) {
        fail = false;
        return Promise.reject(new Error("Invalid audio"));
      }
      return Promise.resolve({ duration: 1 });
    },
  });
  await expect(manager.load("/tone.wav", loader)).rejects.toThrow();
  const buffer = await manager.load("/tone.wav", loader);
  expect(buffer.duration).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});
