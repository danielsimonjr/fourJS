import { Texture } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-volume-slices.json" with { type: "json" };

/** Samples three depth centers and a subsequent edit and compares them with the r187 Viewer. */
export async function volumeSliceFrames(view, readPreview, useGpu) {
  const r187 = recordedPage(recording).inOrder(useGpu ? "webgpu" : "webgl");
  const frames = [];
  for (const [i, format] of ["rgba8unorm", "r8unorm"].entries()) {
    const rgba = i === 0;
    const colors = rgba
      ? [
          [255, 0, 0, 255],
          [0, 255, 0, 255],
          [0, 0, 255, 255],
        ]
      : [[0], [128], [255]];
    const bytes = Uint8Array.from(
      colors.flatMap((pixel) => Array.from({ length: 4 }, () => pixel).flat()),
    );
    const volume = new Texture({
      dimension: "3d",
      width: 2,
      height: 2,
      depth: 3,
      filter: "linear",
      format,
      data: bytes,
    });
    try {
      view.add("Volume", volume);
      await view.select("Volume");
      const input = document.querySelector(
        '#native [aria-label="Volume slice"]',
      );
      for (const [step, z] of [
        ["front", 0],
        ["back", 2],
        ["middle", 1],
        ["edited", 1],
      ]) {
        if (step === "back") {
          input.value = String(z);
          input.dispatchEvent(new Event("change"));
          await view.refresh();
        } else if (step === "edited") {
          const change = rgba ? [255, 0, 255, 255] : [64];
          for (let j = 0; j < 4; j++) {
            const offset = (4 * z + j) * change.length;
            volume.data.set(change, offset);
          }
          volume.markDirty();
          await view.refresh();
        } else await view.setLayer(z);
        const expected = r187(`${format} ${step}`);
        frames.push({
          format,
          step,
          actual: readPreview(),
          expected,
        });
      }
    } finally {
      view.remove("Volume");
      volume.dispose();
    }
  }
  await view.refresh();
  return frames;
}
