import { decodeFloat16 } from "@fourjs/render";
import * as F from "fourJS/compat/webgpu";
import { EffectComposer } from "fourJS/compat/addons/postprocessing/EffectComposer.js";
import { AfterimagePass } from "fourJS/compat/addons/postprocessing/AfterimagePass.js";
import { ClearPass } from "fourJS/compat/addons/postprocessing/ClearPass.js";
import { SavePass } from "fourJS/compat/addons/postprocessing/SavePass.js";
import { TexturePass } from "fourJS/compat/addons/postprocessing/TexturePass.js";

async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const target = new F.WebGLRenderTarget(8, 4, { type: F.HalfFloatType });
  const marker = new F.WebGLRenderTarget(1, 1);
  const color = new F.Color(1, 0.25, 0.0625);
  const clear = new ClearPass(color, 1);
  const trail = new AfterimagePass(0.5);
  const snapshot = new SavePass();
  const overlay = new TexturePass(snapshot.renderTarget.texture, 0.5);
  const image = new F.DataTexture(Uint8Array.of(0, 255, 0, 255), 1, 1);
  const background = new TexturePass(image);
  const read = async (from: F.WebGLRenderTarget) =>
    Array.from(
      await renderer.readRenderTargetPixelsAsync(from, 0, 0, 1, 1),
      decodeFloat16,
    );
  let composer: EffectComposer | undefined;
  try {
    await renderer.init();
    renderer.setRenderTarget(marker);
    renderer.setClearColor(new F.Color(0.25, 0, 0.5), 0.5);
    composer = new EffectComposer(renderer, target);
    composer.renderToScreen = false;
    composer.addPass(background);
    composer.render(0);
    const initial = await read(composer.readBuffer);
    composer.removePass(background);
    for (const pass of [clear, trail, snapshot, overlay])
      composer.addPass(pass);
    overlay.enabled = false;
    composer.render(0);
    const first = await read(composer.readBuffer);
    snapshot.enabled = false;
    color.setRGB(0, 0, 0);
    clear.clearAlpha = 0;
    const decay = [];
    for (let i = 0; i < 3; i++) {
      composer.render(1 / 60);
      decay.push(await read(composer.readBuffer));
    }
    const saved = await read(snapshot.renderTarget);
    trail.reset();
    composer.render(0);
    const reset = await read(composer.readBuffer);
    trail.enabled = false;
    color.setRGB(0, 0.25, 0.5);
    clear.clearAlpha = 0.75;
    overlay.enabled = true;
    composer.render(0);
    const blend = await read(composer.readBuffer);
    overlay.clear = true;
    composer.render(0);
    const clearedBlend = await read(composer.readBuffer);
    overlay.map = image;
    overlay.opacity = 1;
    composer.render(0);
    const replaced = await read(composer.readBuffer);
    overlay.enabled = false;
    trail.enabled = true;
    composer.render(0);
    composer.setSize(4, 2);
    color.setRGB(0, 0, 0);
    clear.clearAlpha = 0;
    composer.render(0);
    const resized = await read(composer.readBuffer);
    return {
      initial,
      first,
      decay,
      saved,
      reset,
      blend,
      clearedBlend,
      replaced,
      resized,
      restored:
        renderer.getRenderTarget() === marker &&
        renderer.getClearColor(new F.Color()).r === 0.25 &&
        renderer.getClearAlpha() === 0.5,
    };
  } finally {
    composer?.dispose();
    for (const object of [
      clear,
      trail,
      snapshot,
      overlay,
      background,
      image,
      target,
      marker,
      renderer,
    ])
      object.dispose();
  }
}
declare global {
  interface Window {
    compatHistory: typeof draw;
  }
}
window.compatHistory = draw;
document.body.dataset.compatHistory = "ready";
