import { createVoxVolumeLoader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { WebglRenderer, readWebglTextureSlice } from "@fourjs/render-webgl";
import { WebgpuRenderer, readWebgpuTextureSlice } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/vox-volume-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.voxVolume = async function (base64, gpu) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const { models } = await createVoxVolumeLoader().load(
    new Response(bytes),
    "sample.vox",
  );
  const texture = new Texture(models[0]);
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    const data = [];
    for (let layer = 0; layer < texture.depth; layer++) {
      const slice = { texture, layer };
      const pixels = new Uint8Array(
        gpu
          ? await readWebgpuTextureSlice(renderer, slice)
          : readWebglTextureSlice(renderer, slice),
      );
      for (let i = 0; i < pixels.length; i += 4) data.push(pixels[i]);
    }
    return {
      data,
      reference: recorded(gpu ? "webgpu" : "webgl"),
    };
  } finally {
    renderer.dispose();
    texture.dispose();
  }
};
document.body.dataset.voxVolume = "ready";
