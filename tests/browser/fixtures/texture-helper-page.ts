import { TextureHelper } from "fourJS";
import { RenderTarget, Texture, TextureSliceTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  renderWebglTextureSlice,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  renderWebgpuTextureSlice,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";

async function probe(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 5, height: 5 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.01,
    far: 10,
  });
  camera.position.z = 3;
  const views = [
    {
      ...createFullscreenViewport(camera),
      clearColor: [0, 0, 0, 0] as [number, number, number, number],
    },
  ];
  const samples: number[][] = [];
  try {
    for (const dimension of ["2d", "cube", "array", "3d"] as const) {
      const layers = dimension === "cube" ? 6 : dimension === "2d" ? 1 : 2;
      const data = new Uint8Array(4 * layers);
      for (let i = 0; i < layers; i++)
        data.set(
          i === 0 ? [255, 0, 0, 0] : i === 4 ? [0, 255, 0, 0] : [0, 0, 255, 0],
          4 * i,
        );
      const texture = new Texture({
        width: 1,
        height: 1,
        dimension,
        ...(layers === 2 && { depth: layers }),
        data,
        filter: "nearest",
      });
      const scene = new Scene();
      const helper = new TextureHelper(texture);
      scene.add(helper, camera);
      resolveWorldTransforms(scene);
      const sample = async () => {
        renderer.render(scene, views, undefined, target);
        const pixels = new Uint8Array(await renderer.readPixels(target));
        samples.push(Array.from(pixels.slice(48, 51)));
      };
      await sample();
      if (dimension === "2d") {
        helper.rotation.set(0, 1, 0, 0);
        resolveWorldTransforms(scene);
        await sample();
      }
      if (layers === 2) {
        const slice = new TextureSliceTarget({ texture, layer: 1 });
        const fill = [
          {
            ...views[0],
            clearColor: [0, 1, 0, 1] as [number, number, number, number],
          },
        ];
        if (renderer instanceof WebglRenderer)
          renderWebglTextureSlice(renderer, new Scene(), fill, slice);
        else renderWebgpuTextureSlice(renderer, new Scene(), fill, slice);
        await sample();
        slice.dispose();
      }
      helper.dispose();
      texture.dispose();
    }
    return samples;
  } finally {
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    textureHelperProbe: typeof probe;
  }
}
window.textureHelperProbe = probe;
document.body.dataset["textureHelper"] = "ready";
