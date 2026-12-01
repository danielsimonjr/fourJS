import { ArrayTexture, Texture } from "@fourjs/render";
import * as T from "three/webgpu";
import { texture, uniform } from "three/tsl";

export async function arrayLayerFrames(
  view,
  readPreview,
  three,
  viewer,
  target,
) {
  const frames = [];
  const input = document.querySelector('#native [aria-label="Array layer"]');
  let id = 100;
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
      data: bytes.slice(),
      colorSpace: "linear",
      filter: "nearest",
    });
    const data = new T.DataArrayTexture(bytes, 2, 1, 3);
    data.format = channels === 1 ? T.RedFormat : T.RGBAFormat;
    data.needsUpdate = true;
    const layer = uniform(0, "int");
    const { quad, canvasAspect } = viewer.getCanvasDataByNode(three, {
      id: id++,
      getName: () => format,
      node: texture(data).depth(layer),
      callback: null,
    });
    canvasAspect.value = 1;
    async function compare(step) {
      three.setRenderTarget(target);
      quad.render(three);
      const expected = Array.from(
        await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16),
      );
      frames.push({ format, step, actual: readPreview(), expected });
    }
    try {
      view.add("Array", native);
      await view.select("Array");
      await compare("initial");
      // Exercise the layer field used by a person inspecting the atlas.
      input.value = "2";
      input.dispatchEvent(new Event("change"));
      layer.value = 2;
      await view.refresh();
      await compare("layer 2");
      layer.value = 1;
      await view.setLayer(1);
      await compare("layer 1");
      const start = 2 * channels;
      const changed =
        channels === 1 ? [255, 0] : [255, 255, 255, 0, 0, 0, 0, 0];
      native.data.set(changed, start);
      native.addLayerUpdate(1);
      bytes.set(changed, start);
      data.addLayerUpdate(1);
      data.needsUpdate = true;
      await view.refresh();
      await compare("edited");
    } finally {
      view.remove("Array");
      native.dispose();
      data.dispose();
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
  const data = new T.DataTexture(red, 2, 1, T.RedFormat);
  data.needsUpdate = true;
  try {
    view.add("Red", single);
    await view.select("Red");
    const { quad } = viewer.getCanvasDataByNode(three, {
      id: id++,
      getName: () => "Red",
      node: texture(data),
      callback: null,
    });
    three.setRenderTarget(target);
    quad.render(three);
    frames.push({
      format: "r8unorm",
      step: "2D",
      actual: readPreview(),
      expected: Array.from(
        await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16),
      ),
    });
  } finally {
    view.remove("Red");
    single.dispose();
    data.dispose();
  }
  await view.refresh();
  return frames;
}
