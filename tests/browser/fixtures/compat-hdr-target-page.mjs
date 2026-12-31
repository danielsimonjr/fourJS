import * as F from "fourJS/compat/webgpu";
import { EXRLoader } from "fourJS/compat/addons/loaders/EXRLoader.js";
import { EXRExporter } from "fourJS/compat/addons/exporters/EXRExporter.js";
import { KTX2Exporter } from "fourJS/compat/addons/exporters/KTX2Exporter.js";
import { parseKtx2 } from "@fourjs/assets";

window.roundTripHdr = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const hdr = new F.RenderTarget(4, 4, { type: F.HalfFloatType });
  const output = new F.RenderTarget(4, 4);
  const camera = new F.PerspectiveCamera();
  const scene = new F.Scene();
  let map;
  try {
    await renderer.init();
    scene.background = new F.Color(2, 0.5, 0.25);
    renderer.setRenderTarget(hdr);
    renderer.render(scene, camera);
    const exr = await new EXRExporter().parse(renderer, hdr);
    const ktx2 = await new KTX2Exporter().parse(renderer, hdr);
    const decoded = await new EXRLoader()
      .setDataType(F.FloatType)
      .parse(exr.buffer);
    const half = await new EXRLoader().parse(exr.buffer);
    map = new F.DataTexture(
      half.data,
      half.width,
      half.height,
      half.format,
      half.type,
    );
    scene.background = map;
    renderer.setRenderTarget(output);
    renderer.render(scene, camera);
    const pixel = await renderer.readRenderTargetPixelsAsync(
      output,
      2,
      2,
      1,
      1,
    );
    return [
      parseKtx2(ktx2.buffer).vkFormat,
      ...decoded.data.slice(0, 4),
      ...pixel,
    ];
  } finally {
    renderer.setRenderTarget(null);
    map?.dispose();
    output.dispose();
    hdr.dispose();
    renderer.dispose();
  }
};
document.body.dataset.hdrExport = "ready";
