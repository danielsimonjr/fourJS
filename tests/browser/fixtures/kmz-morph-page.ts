import { createKmzSceneLoader } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Samples three poses after decoding a native textured KMZ scene through the browser's image codec. */
export async function probeKmzMorph(
  bytes: number[],
  backend: "webgl" | "webgpu",
) {
  const model = await createKmzSceneLoader({
    images: {
      async decode(encoded) {
        const bitmap = await createImageBitmap(new Blob([encoded]));
        try {
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height),
            context = canvas.getContext("2d")!;
          context.drawImage(bitmap, 0, 0);
          return {
            width: canvas.width,
            height: canvas.height,
            data: new Uint8Array(
              context.getImageData(0, 0, canvas.width, canvas.height).data
                .buffer,
            ),
          };
        } finally {
          bitmap.close();
        }
      },
    },
  }).load(new Response(Uint8Array.from(bytes)), "triangle.kmz");
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 3;
  scene.add(model.scene, camera);
  scene.ambientLight.fill(1);
  registerStandardPipeline();
  const renderer =
      backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer(),
    target = new RenderTarget({ width: 64, height: 64 });
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    await renderer.initialize({ canvas });
    renderer.resize(64, 64);
    camera.updateProjectionMatrix();
    resolveWorldTransforms(scene);
    const counts: number[] = [];
    for (const weight of [0, 0.5, 1]) {
      model.morphs[0].setWeights([weight]);
      renderer.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
        undefined,
        target,
      );
      const rgba = new Uint8Array(await renderer.readPixels(target));
      let red = 0;
      for (let i = 0; i < rgba.length; i += 4)
        if (rgba[i] > 150 && rgba[i + 1] < 20 && rgba[i + 2] < 20) red++;
      counts.push(red);
    }
    return counts;
  } finally {
    renderer.dispose();
    target.dispose();
    model.dispose();
  }
}
