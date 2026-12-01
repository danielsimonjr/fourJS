import { Texture } from "@fourjs/render";
import * as T from "three/webgpu";
import { texture3D, uniform, uv, vec3 } from "three/tsl";

/** Samples three depth centers and a subsequent edit through the live r187 Viewer. */
export async function volumeSliceFrames(
  view,
  readPreview,
  three,
  viewer,
  target,
) {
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
      data: bytes.slice(),
    });
    const data = new T.Data3DTexture(bytes, 2, 2, 3);
    data.format = rgba ? T.RGBAFormat : T.RedFormat;
    data.magFilter = data.minFilter = T.LinearFilter;
    data.needsUpdate = true;
    const depth = uniform(0.5 / 3);
    const { quad } = viewer.getCanvasDataByNode(three, {
      id: 200 + i,
      getName: () => format,
      callback: null,
      node: texture3D(data, vec3(uv(), depth)),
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
        depth.value = (z + 0.5) / 3;
        if (step === "back") {
          input.value = String(z);
          input.dispatchEvent(new Event("change"));
          await view.refresh();
        } else if (step === "edited") {
          const change = rgba ? [255, 0, 255, 255] : [64];
          for (let j = 0; j < 4; j++) {
            const offset = (4 * z + j) * change.length;
            volume.data.set(change, offset);
            bytes.set(change, offset);
          }
          volume.markDirty();
          data.needsUpdate = true;
          await view.refresh();
        } else await view.setLayer(z);
        three.setRenderTarget(target);
        quad.render(three);
        frames.push({
          format,
          step,
          actual: readPreview(),
          expected: Array.from(
            await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16),
          ),
        });
      }
    } finally {
      view.remove("Volume");
      volume.dispose();
      data.dispose();
    }
  }
  await view.refresh();
  return frames;
}
