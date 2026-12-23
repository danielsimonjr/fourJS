import { createSubsurfaceMaterial } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  Scene,
  PerspectiveCamera,
  OrthographicCamera,
  DirectionalLight,
  PointLight,
  SpotLight,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/subsurface-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await r.initialize({ canvas: document.createElement("canvas") });
  r.resize(32, 32);
  const target = new RenderTarget({ width: 32, height: 32 });
  const scene = new Scene(),
    c = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      near: 0.1,
      far: 20,
      aspect: 1,
    });
  c.position.set(0, 0, 3);
  const px = new Uint8Array([48, 255, 17, 255, 204, 0, 255, 255]);
  const texture = new Texture({
    width: 2,
    height: 1,
    data: px,
    role: "data",
    filter: "nearest",
  });
  const mat = createSubsurfaceMaterial({
    thicknessMap: texture,
    color: [0.22, 0.35, 0.5],
    specular: [0.1, 0.07, 0.02],
    shininess: 12,
    thicknessColor: [1, 0.35, 0.1],
    thicknessAmbient: 0.03,
    thicknessScale: 5,
  });
  const geom = planeGeometry({ width: 2, height: 2 }),
    mesh = new Mesh(geom, mat);
  scene.add(mesh);
  const results = [];
  try {
    const ortho = new OrthographicCamera({
      left: -1.8,
      right: 1.8,
      top: 1.8,
      bottom: -1.8,
      near: 0.1,
      far: 20,
    });
    ortho.position.set(0, 0, 3);
    for (const kind of [
      "back",
      "front",
      "point",
      "spot",
      "dark",
      "transformed",
      "orthographic",
    ] as const) {
      if (kind === "transformed" || kind === "orthographic") {
        mesh.scale.set(1.4, 0.85, 1.8);
        mesh.rotation.set(0, Math.sin(0.13), 0, Math.cos(0.13));
        mesh.position.set(0.1, 0, 0);
      }
      const light =
        kind === "point"
          ? new PointLight({ intensity: 2, range: 3 })
          : kind === "spot"
            ? new SpotLight({
                intensity: 2,
                outerConeAngle: 0.42,
                innerConeAngle: 0.18,
              })
            : new DirectionalLight({ intensity: kind === "dark" ? 0 : 1 });
      light.position.set(0, 0, kind === "front" ? 2 : -2);
      if (kind !== "front") light.rotation.set(0, 1, 0, 0);
      scene.add(light);
      resolveWorldTransforms(scene);
      r.render(
        scene,
        [createFullscreenViewport(kind === "orthographic" ? ortho : c)],
        undefined,
        target,
      );
      const pixels = new Uint8Array(await r.readPixels(target)),
        oracle = r187("pixels");
      const samples = [11, 20].map((x) =>
        Array.from(pixels.slice((16 * 32 + x) * 4, (16 * 32 + x) * 4 + 3)),
      );
      let error = 0;
      for (let y = 10; y <= 21; y++)
        for (let x = 10; x <= 21; x++)
          for (let channel = 0; channel < 3; channel++) {
            const i = (y * 32 + x) * 4 + channel;
            error = Math.max(error, Math.abs(pixels[i] - oracle[i]));
          }
      results.push({ kind, error, samples });
      scene.remove(light);
    }
    return results;
  } finally {
    r.dispose();
    target.dispose();
    geom.dispose();
    mat.dispose();
    texture.dispose();
  }
}
declare global {
  interface Window {
    subsurfaceProbe: typeof probe;
  }
}
window.subsurfaceProbe = probe;
document.body.dataset["subsurface"] = "ready";
