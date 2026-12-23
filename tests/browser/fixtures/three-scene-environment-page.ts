import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-scene-environment-page.json" with { type: "json" };

async function probe(gpu: boolean) {
  const r187 = recordedPage(recording).inOrder(gpu ? "webgpu" : "webgl");
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 17, height: 17 });
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    near: 0.1,
    far: 10,
    aspect: 1,
  });
  camera.position.z = 2;
  async function sample() {
    const asset = parseThreeObject(r187("scene"));
    const written = JSON.stringify(writeThreeObject(asset.root));
    asset.root.add(camera);
    resolveWorldTransforms(asset.root);
    renderer.render(
      asset.root,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const read = new Uint8Array(await renderer.readPixels(target));
    const reference = r187<Uint8Array>("scene pixels");
    // The document that r187 loaded, and what it drew from it.
    const { loaded, roundTrip } = r187<{
      loaded: string;
      roundTrip: Uint8Array;
    }>("export");
    // The recorded pixels hold only for the document that r187 loaded.
    if (written !== loaded)
      throw new Error(
        "fourJS writes another scene document than r187 loaded. Record it again.",
      );
    const rgb = (pixels: Uint8Array, index: number) =>
      Array.from(pixels.subarray(index * 4, index * 4 + 3));
    const result = {
      sky: rgb(read, 18),
      refSky: rgb(reference, 18),
      metal: rgb(read, 144),
      refMetal: rgb(reference, 144),
      exportedSky: rgb(roundTrip, 18),
      exportedMetal: rgb(roundTrip, 144),
    };
    asset.root.remove(camera);
    asset.dispose();
    return result;
  }
  // The recorded r187 scenes, in this order. A cube sky with three pairs of
  // background and environment rotations about y: 0 and 0, π/2 and -π/2, -π/2
  // and π/2, with environment intensity 1, 0.5 and 0.75.
  const results = [await sample(), await sample(), await sample()];
  // A 2 × 2 screen texture turned by π/2, at intensity 0.5 and without the mesh.
  const flat = await sample();
  // An equirectangular image with the background turned by 0.5 and the
  // environment by -0.5.
  const pano = await sample();
  target.dispose();
  renderer.dispose();
  return { cubes: results, flat, pano };
}
declare global {
  interface Window {
    threeSceneEnvironment: typeof probe;
  }
}
window.threeSceneEnvironment = probe;
document.body.dataset["threeSceneEnvironment"] = "ready";
