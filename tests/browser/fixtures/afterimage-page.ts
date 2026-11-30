import { AfterimagePass, RenderTarget } from "@fourjs/render";
import {
  registerEffectPipeline,
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";

export async function probeAfterimage(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  renderer.resize(4, 2);
  const source = new RenderTarget({ width: 4, height: 2, depth: false }),
    output = new RenderTarget({ width: 4, height: 2, depth: false });
  const hdr = new RenderTarget({
    width: 2,
    height: 2,
    depth: false,
    format: "rgba16float",
  });
  const scene = new Scene(),
    camera = new OrthographicCamera();
  const v = createFullscreenViewport(camera);
  const zero: [number, number, number, number] = [0, 0, 0, 0];
  const pass = new AfterimagePass(0.5);
  async function frame(
    left: [number, number, number, number],
    right: [number, number, number, number],
  ) {
    renderer.render(
      scene,
      [
        { ...v, id: "left", width: 0.5, clearColor: left },
        { ...v, id: "right", x: 0.5, width: 0.5, clearColor: right },
      ],
      undefined,
      source,
    );
    pass.render(renderer, source, output);
    const bytes = new Uint8Array(await renderer.readPixels(output));
    return [
      Array.from(bytes.slice(0, 4)),
      Array.from(bytes.slice((output.width - 1) * 4, output.width * 4)),
    ];
  }
  try {
    const first = await frame([1, 25 / 255, 26 / 255, 0.8], zero);
    const moved = await frame(zero, [0, 1, 0, 0.25]);
    const faded = await frame(zero, zero);
    pass.reset();
    const reset = await frame(zero, zero);
    await frame([1, 1, 1, 1], zero);
    source.resize(2, 2);
    output.resize(2, 2);
    const resized = await frame(zero, zero);
    renderer.render(
      scene,
      [{ ...v, clearColor: [4, 0.5, 0, 1] }],
      undefined,
      hdr,
    );
    pass.reset();
    pass.render(renderer, hdr, hdr);
    renderer.render(scene, [{ ...v, clearColor: zero }], undefined, hdr);
    pass.render(renderer, hdr, hdr);
    const high = Array.from(
      new Float32Array(await renderer.readPixels(hdr)).slice(0, 4),
    );
    return { first, moved, faded, reset, resized, high };
  } finally {
    pass.dispose();
    source.dispose();
    output.dispose();
    hdr.dispose();
    renderer.dispose();
  }
}
