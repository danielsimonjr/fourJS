import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

interface WorkerFrame {
  canvas?: OffscreenCanvas;
  backend: "webgl" | "webgpu";
  size: number;
  green: boolean;
  completion?: Int32Array;
}

/** Draws two independently requested frames into a canvas transferred by the page. */
function installWorker() {
  let renderer: WebglRenderer | WebgpuRenderer;
  let output: OffscreenCanvasRenderingContext2D | null = null;
  const scene = new Scene();
  const material = new UnlitMaterial();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 4,
  });
  camera.position.z = 3;
  scene.add(
    camera,
    new Renderable(planeGeometry({ width: 2, height: 2 }), material),
  );
  resolveWorldTransforms(scene);
  self.onmessage = async ({ data }: MessageEvent<WorkerFrame>) => {
    try {
      if (data.canvas) {
        renderer =
          data.backend === "webgpu"
            ? new WebgpuRenderer()
            : new WebglRenderer();
        if (data.backend === "webgpu") {
          output = data.canvas.getContext("2d");
          if (!output) throw new Error("Missing worker presentation surface");
        }
        await renderer.initialize({
          canvas: output
            ? new OffscreenCanvas(data.size, data.size)
            : data.canvas,
        });
      }
      renderer.resize(data.size, data.size);
      camera.updateProjectionMatrix(
        data.backend === "webgpu" ? "zero-to-one" : "negative-one-to-one",
      );
      material.setColor(data.green ? 0 : 1, data.green ? 1 : 0, 0, 1);
      const view = [createFullscreenViewport(camera)];
      if (output) {
        output.canvas.width = output.canvas.height = data.size;
        const target = new RenderTarget({
          width: data.size,
          height: data.size,
        });
        try {
          renderer.render(scene, view, undefined, target);
          const bytes = await renderer.readPixels(target);
          output.putImageData(
            new ImageData(new Uint8ClampedArray(bytes), data.size, data.size),
            0,
            0,
          );
        } finally {
          target.dispose();
        }
      } else renderer.render(scene, view);
      if (data.completion) Atomics.store(data.completion, 0, 1);
      self.postMessage("drawn");
    } catch (error) {
      self.postMessage(String(error));
    }
  };
}
if (typeof document === "undefined") installWorker();
