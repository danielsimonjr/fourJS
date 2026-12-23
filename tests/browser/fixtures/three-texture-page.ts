import { parseThreeTextureResources } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-texture-page.json" with { type: "json" };
const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 8, height: 8 });
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const scene = new Scene(),
    geom = planeGeometry({ width: 2, height: 2 });
  const mat = new UnlitMaterial();
  for (let i = 0; i < geom.uvs!.length; i++)
    geom.uvs![i] = geom.uvs![i] * 2 - 0.25;
  scene.add(c, new Mesh(geom, mat));
  resolveWorldTransforms(scene);
  const results = [];
  // The documents that r187 serialized for a raw texture and a flipped sRGB one.
  for (let i = 0; i < 2; i++) {
    const resources = parseThreeTextureResources(r187("resources"));
    mat.map = resources.resolveTexture("texture")!;
    native.render(scene, [createFullscreenViewport(c)], undefined, target);
    const actual = new Uint8Array(await native.readPixels(target)),
      expected: Uint8Array = r187("pixels");
    results.push({
      error: Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
      colors: new Set(
        Array.from({ length: 64 }, (_, i) =>
          actual.slice(i * 4, i * 4 + 3).join(","),
        ),
      ).size,
    });
    resources.dispose();
  }
  geom.dispose();
  mat.dispose();
  target.dispose();
  native.dispose();
  return results;
}
declare global {
  interface Window {
    fourThreeTexture: typeof probe;
  }
}
window.fourThreeTexture = probe;
document.body.dataset["threeTexture"] = "ready";
