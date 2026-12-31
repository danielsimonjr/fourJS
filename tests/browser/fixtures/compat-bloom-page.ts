import { decodeFloat16 } from "@fourjs/render";
import * as F from "fourJS/compat/webgpu";
import { EffectComposer } from "fourJS/compat/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "fourJS/compat/addons/postprocessing/RenderPass.js";
import { BloomPass } from "fourJS/compat/addons/postprocessing/BloomPass.js";
import { UnrealBloomPass } from "fourJS/compat/addons/postprocessing/UnrealBloomPass.js";
import { DotScreenPass } from "fourJS/compat/addons/postprocessing/DotScreenPass.js";
import { FilmPass } from "fourJS/compat/addons/postprocessing/FilmPass.js";

async function draw(gpu: boolean) {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const width = 64,
    height = 8;
  const read = new F.WebGLRenderTarget(width, height, {
    type: F.HalfFloatType,
  });
  const write = new F.WebGLRenderTarget(width, height, {
    type: F.HalfFloatType,
  });
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const scene = new F.Scene();
  const stripe = new F.Mesh(
    new F.PlaneGeometry(0.125, 2),
    new F.MeshBasicMaterial(),
  );
  scene.add(stripe);
  const scenePass = new RenderPass(scene, camera);
  let composer: EffectComposer | undefined;
  const bloom = new BloomPass();
  const glow = new UnrealBloomPass(
    new F.Vector2(width, height),
    0.8,
    0.25,
    0.5,
  );
  for (const tint of glow.bloomTintColors) tint.set(1, 0, 0);
  const film = new FilmPass(0, true);
  const dots = new DotScreenPass(new F.Vector2(0.5, 0.5), 0, Math.PI / 2);
  async function pixels(buffer: F.WebGLRenderTarget) {
    const data = await renderer.readRenderTargetPixelsAsync(
      buffer,
      0,
      0,
      width,
      height,
    );
    return Array.from(data, decodeFloat16);
  }
  const sample = (rgba: number[], x: number) => rgba.slice(x * 4, x * 4 + 4);
  try {
    await renderer.init();
    renderer.setRenderTarget(read);
    renderer.setClearColor(0, 1);
    renderer.render(scene, camera);
    const base = await pixels(read);
    composer = new EffectComposer(renderer, write);
    composer.renderToScreen = false;
    composer.addPass(scenePass);
    composer.addPass(bloom);
    composer.render(0.25);
    const blurred = await pixels(composer.readBuffer);
    composer.removePass(bloom);
    composer.addPass(glow);
    composer.render(0.25);
    const tinted = await pixels(composer.readBuffer);
    glow.threshold = 2;
    composer.render(0.25);
    const cut = await pixels(composer.readBuffer);
    scene.remove(stripe);
    renderer.setClearColor(0xff0000, 0.25);
    renderer.render(scene, camera);
    film.render(renderer, write, read, 0.25);
    const mono = await pixels(write);
    film.uniforms.intensity.value = 0.5;
    film.render(renderer, write, read, 0.25);
    const noisy = await pixels(write);
    renderer.setClearColor(new F.Color().setRGB(0.5, 0.5, 0.5), 0.25);
    renderer.render(scene, camera);
    dots.render(renderer, write, read);
    const halftone = await pixels(write);
    return {
      base: [sample(base, 29), sample(base, 31)],
      blurred: [sample(blurred, 29), sample(blurred, 31)],
      glow: [sample(tinted, 24), sample(tinted, 31)],
      thresholdError: Math.max(...cut.map((v, i) => Math.abs(v - base[i]))),
      luminance: sample(mono, 0),
      grain: Math.max(...noisy.map((v, i) => v - mono[i])),
      dots: [Math.min(...halftone), Math.max(...halftone), halftone[3]],
      retained: renderer.getRenderTarget() === read,
    };
  } finally {
    composer?.dispose();
    for (const resource of [
      scenePass,
      bloom,
      glow,
      film,
      dots,
      stripe.geometry,
      stripe.material,
      stripe,
      camera,
      read,
      write,
      renderer,
    ])
      resource.dispose();
  }
}
declare global {
  interface Window {
    probeCompatBloom: typeof draw;
  }
}
window.probeCompatBloom = draw;
document.body.dataset.compatBloom = "ready";
