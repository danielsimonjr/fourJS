import { createVoxVolumeLoader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { WebglRenderer, readWebglTextureSlice } from "@fourjs/render-webgl";
import { WebgpuRenderer, readWebgpuTextureSlice } from "@fourjs/render-webgpu";
import {
  VOXLoader,
  buildData3DTexture,
} from "three/addons/loaders/VOXLoader.js";
window.voxVolume = async function (base64, gpu) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const { models } = await createVoxVolumeLoader().load(
    new Response(bytes),
    "sample.vox",
  );
  const texture = new Texture(models[0]),
    reference = buildData3DTexture(new VOXLoader().parse(bytes.buffer)[0]);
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
    return { data, reference: Array.from(reference.image.data) };
  } finally {
    renderer.dispose();
    texture.dispose();
    reference.dispose();
  }
};
document.body.dataset.voxVolume = "ready";
