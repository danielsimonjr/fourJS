import * as F from "fourJS/compat/webgpu";
import { EffectComposer } from "fourJS/compat/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "fourJS/compat/addons/postprocessing/RenderPass.js";
import { OutputPass } from "fourJS/compat/addons/postprocessing/OutputPass.js";
import { FullScreenQuad } from "fourJS/compat/addons/postprocessing/Pass.js";
import { FXAAPass } from "fourJS/compat/addons/postprocessing/FXAAPass.js";

// The TS 6 DOM library has the device and canvas interfaces but omits
// these browser constants and the "webgpu" canvas context overload.
declare const GPUBufferUsage: { MAP_READ: number; COPY_DST: number };
declare const GPUMapMode: { READ: number };

async function composePixels(gpu: boolean) {
  const renderer = gpu
    ? new F.WebGPURenderer({ canvasCapture: true })
    : new F.WebGLRenderer();
  document.body.append(renderer.domElement);
  await renderer.init();
  const device =
    renderer instanceof F.WebGPURenderer
      ? (renderer.native.nativeDevice as unknown as GPUDevice)
      : null;
  renderer.setPixelRatio(2);
  renderer.setSize(16, 16);
  const scene = new F.Scene(),
    camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const material = new F.MeshBasicMaterial({ color: new F.Color(0.25, 0, 0) });
  const mesh = new F.Mesh(new F.PlaneGeometry(4, 4), material);
  scene.add(mesh);
  const composer = new EffectComposer(renderer);
  const render = new RenderPass(scene, camera),
    fxaa = new FXAAPass(),
    output = new OutputPass();
  composer.addPass(render);
  composer.addPass(fxaa);
  composer.addPass(output);
  const target = new F.WebGLRenderTarget(32, 32);
  const green = new F.MeshBasicMaterial({ color: 0x00ff00 });
  const quad = new FullScreenQuad(green);
  const screen = async (draw: () => void) => {
    draw();
    if (device) {
      const context: unknown = renderer.domElement.getContext("webgpu");
      if (!context) throw new Error("Missing WebGPU canvas context.");
      const texture = (context as GPUCanvasContext).getCurrentTexture();
      const bytes = device.createBuffer({
        size: 4,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer(
        { texture, origin: [16, 16] },
        { buffer: bytes },
        [1, 1],
      );
      device.queue.submit([encoder.finish()]);
      try {
        await bytes.mapAsync(GPUMapMode.READ);
        return Array.from(new Uint8Array(bytes.getMappedRange()));
      } finally {
        bytes.destroy();
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d")!;
    context.drawImage(renderer.domElement, 0, 0);
    return [...context.getImageData(16, 16, 1, 1).data];
  };
  const read = async (surface: F.WebGLRenderTarget) =>
    new Uint8Array(
      (await renderer.readRenderTargetPixelsAsync(surface, 0, 0, 32, 32))
        .buffer,
    );
  try {
    console.log("rendering direct");
    const direct = await screen(() => renderer.render(scene, camera));
    console.log("rendering srgb");
    const srgb = await screen(() => composer.render());
    renderer.toneMapping = F.ReinhardToneMapping;
    renderer.toneMappingExposure = 2;
    console.log("rendering reinhard");
    const reinhard = await screen(() => composer.render());
    renderer.outputColorSpace = F.LinearSRGBColorSpace;
    console.log("rendering linear");
    const linear = await screen(() => composer.render());
    renderer.outputColorSpace = F.SRGBColorSpace;
    renderer.setRenderTarget(target);
    composer.reset(target);
    composer.renderToScreen = false;
    composer.render(0.1);
    console.log("rendering offscreen");
    const offscreen = [...(await read(composer.readBuffer)).slice(0, 4)];
    renderer.toneMapping = F.NoToneMapping;
    const override = new F.MeshBasicMaterial({ color: 0x0000ff });
    render.overrideMaterial = override;
    composer.render();
    console.log("rendering blue");
    const blue = [...(await read(composer.readBuffer)).slice(0, 4)];
    override.dispose();
    render.overrideMaterial = null;
    const restored =
      mesh.material === material &&
      mesh.native.material === material.native &&
      renderer.getRenderTarget() === target;
    material.color.set(0xffffff);
    mesh.scale.set(0.3, 0.3, 1);
    mesh.rotation.z = 0.45;
    const edges = async (enabled: boolean) => {
      fxaa.enabled = enabled;
      composer.render();
      const pixels = await read(composer.readBuffer);
      return pixels.filter(
        (value, i) => i % 4 === 0 && value > 0 && value < 255,
      ).length;
    };
    console.log("rendering before");
    const before = await edges(false),
      after = await edges(true);
    quad.render(renderer);
    console.log("rendering full");
    const full = await read(target);
    const covered = full.every((v, i) => v === (i % 2 === 1 ? 255 : 0));
    return {
      direct,
      srgb,
      reinhard,
      linear,
      offscreen,
      blue,
      restored,
      before,
      after,
      covered,
    };
  } finally {
    quad.dispose();
    renderer.domElement.remove();
    green.dispose();
    composer.dispose();
    for (const pass of [render, fxaa, output]) pass.dispose();
    renderer.setRenderTarget(null);
    target.dispose();
    mesh.dispose();
    mesh.geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    composePixels: typeof composePixels;
  }
}
window.composePixels = composePixels;
document.body.dataset.composer = "ready";
