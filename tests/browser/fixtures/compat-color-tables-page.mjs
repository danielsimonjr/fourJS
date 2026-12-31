import * as F from "fourJS/compat/webgpu";
import * as T from "fourJS/compat/tsl";
import { LUTCubeLoader } from "fourJS/compat/addons/loaders/LUTCubeLoader.js";
import { LUTImageLoader } from "fourJS/compat/addons/loaders/LUTImageLoader.js";

window.sampleTables = async (gpu) => {
  const renderer = gpu ? new F.WebGPURenderer() : new F.WebGLRenderer();
  const output = new F.RenderTarget(4, 4);
  const camera = new F.OrthographicCamera(-1, 1, 1, -1, 0.1, 8);
  camera.position.z = 2;
  const scene = new F.Scene(),
    quad = new F.Mesh(new F.PlaneGeometry(2, 2), new F.MeshBasicNodeMaterial());
  scene.add(quad);
  const canvas = document.createElement("canvas");
  const maps = [];
  try {
    await renderer.init();
    const text = "LUT_3D_SIZE 2\n" + Array(4).fill("0 0 0\n0 0 1").join("\n");
    maps.push(new LUTCubeLoader().setType(F.FloatType).parse(text).texture3D);
    for (const horizontal of [true, false]) {
      canvas.width = horizontal ? 4 : 2;
      canvas.height = horizontal ? 2 : 4;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#f00";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#0f0";
      ctx.fillRect(horizontal ? 2 : 0, horizontal ? 0 : 2, 2, 1);
      const source = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (const flip of [false, true]) {
        const loader = new LUTImageLoader();
        loader.flip = flip;
        const direct = loader.parse(source).texture3D;
        const map = (await loader.loadAsync(canvas.toDataURL())).texture3D;
        maps.push(map);
        try {
          if (!map.image.data.every((v, i) => v === direct.image.data[i]))
            throw new Error("Bitmap LUT differs from ImageData.");
        } finally {
          direct.dispose();
        }
      }
    }
    const pixels = [];
    for (const map of maps) {
      quad.material.colorNode = T.texture3D(map, T.vec3(0.75, 0.25, 0.75));
      renderer.setRenderTarget(output);
      renderer.render(scene, camera);
      const pixel = await renderer.readRenderTargetPixelsAsync(
        output,
        0,
        0,
        1,
        1,
      );
      pixels.push(...pixel);
    }
    return pixels;
  } finally {
    for (const map of maps) map.dispose();
    quad.geometry.dispose();
    quad.material.dispose();
    output.dispose();
    renderer.dispose();
  }
};
document.body.dataset.lutSample = "ready";
