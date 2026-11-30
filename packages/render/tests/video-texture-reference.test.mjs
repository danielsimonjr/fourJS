import { expect, it } from "vitest";
import { VideoTexture as Reference } from "three";
import { VideoTexture } from "../src/host-texture.ts";
it("matches r187 ready-frame polling when successive frames share a playback timestamp", () => {
  const source = {
    videoWidth: 1,
    videoHeight: 1,
    currentTime: 0,
    readyState: 0,
    HAVE_CURRENT_DATA: 2,
  };
  let value = 0;
  const surface = {
    width: 1,
    height: 1,
    getContext: () => ({
      drawImage() {},
      clearRect() {},
      getImageData: () => ({ data: Uint8Array.of(++value, 0, 0, 255) }),
    }),
  };
  const native = new VideoTexture(source, { surface }),
    upstream = new Reference(source);
  try {
    for (const state of [0, 1, 2, 2, 3, 0, 4]) {
      source.readyState = state;
      const before = upstream.version;
      upstream.update();
      expect(native.update()).toBe(upstream.version > before);
      if (state >= 2) expect(native.data[0]).toBe(upstream.version);
    }
  } finally {
    native.dispose();
    upstream.dispose();
  }
});
