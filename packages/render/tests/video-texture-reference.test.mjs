import { expect, it } from "vitest";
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
  const native = new VideoTexture(source, { surface });
  try {
    // Ready state, and the r187 VideoTexture version after polling it.
    let previous = 0;
    for (const [state, version] of [
      [0, 0],
      [1, 0],
      [2, 1],
      [2, 2],
      [3, 3],
      [0, 3],
      [4, 4],
    ]) {
      source.readyState = state;

      expect(native.update()).toBe(version > previous);
      if (state >= 2) expect(native.data[0]).toBe(version);
      previous = version;
    }
  } finally {
    native.dispose();
  }
});
