import { ArrayTexture, Texture } from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-array-layers.json" with { type: "json" };

export async function arrayLayerFrames(view, readPreview, useGpu) {
  const r187 = recordedPage(recording).inOrder(useGpu ? "webgpu" : "webgl");
  const frames = [];
  const input = document.querySelector('#native [aria-label="Array layer"]');
  const cases = [
    {
      format: "rgba8unorm",
      channels: 4,
      bytes: new Uint8Array([
        255, 0, 0, 17, 0, 255, 0, 0, 0, 0, 255, 0, 255, 255, 0, 91, 0, 255, 255,
        0, 255, 0, 255, 0,
      ]),
    },
    {
      format: "r8unorm",
      channels: 1,
      bytes: new Uint8Array([0, 255, 64, 192, 255, 0]),
    },
  ];
  for (const { format, bytes, channels } of cases) {
    const native = new ArrayTexture({
      width: 2,
      height: 1,
      depth: 3,
      format,
      data: bytes,
      colorSpace: "linear",
      filter: "nearest",
    });
    async function compare(step) {
      const expected = r187(`${format} ${step}`);
      frames.push({ format, step, actual: readPreview(), expected });
    }
    try {
      view.add("Array", native);
      await view.select("Array");
      await compare("initial");
      // Exercise the layer field used by a person inspecting the atlas.
      input.value = "2";
      input.dispatchEvent(new Event("change"));
      await view.refresh();
      await compare("layer 2");
      await view.setLayer(1);
      await compare("layer 1");
      const start = 2 * channels;
      const changed =
        channels === 1 ? [255, 0] : [255, 255, 255, 0, 0, 0, 0, 0];
      native.data.set(changed, start);
      native.addLayerUpdate(1);
      await view.refresh();
      await compare("edited");
    } finally {
      view.remove("Array");
      native.dispose();
    }
  }
  // Single-channel textures use the same grayscale convention outside an array.
  const red = new Uint8Array([64, 192]);
  const single = new Texture({
    width: 2,
    height: 1,
    format: "r8unorm",
    filter: "nearest",
    data: red,
  });
  try {
    view.add("Red", single);
    await view.select("Red");
    const expected = r187("r8unorm 2D");
    frames.push({
      format: "r8unorm",
      step: "2D",
      actual: readPreview(),
      expected,
    });
  } finally {
    view.remove("Red");
    single.dispose();
  }
  await view.refresh();
  return frames;
}
