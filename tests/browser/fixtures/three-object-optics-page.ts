import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  OrthographicCamera,
  PointLight,
  setLightPower,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-object-optics-page.json" with { type: "json" };

const recorded = recordedPage(recording);
const lightNames = [
  "ambient",
  "hemisphere",
  "sun",
  "point",
  "bright",
  "decay 0",
  "decay 0.75",
  "decay 2",
  "decay 3",
  "spot",
  "multiple",
];

async function sample(backend: "webgl" | "webgpu") {
  const r187 = recorded.inOrder(backend);
  registerStandardPipeline();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 4, height: 4 });
  const rows: number[][] = [];
  try {
    for (const _light of lightNames) {
      const ref: number[] = r187("pixel");
      const authored: {
        scene: Parameters<typeof parseThreeObject>[0];
        camera: string;
        light: string;
        power?: number;
      } = r187("source");
      const asset = parseThreeObject(authored.scene);
      try {
        if (authored.power !== undefined) {
          const emitter = asset.nodes.get(authored.light) as PointLight;
          emitter.intensity = 0;
          setLightPower(emitter, authored.power);
        }
        const camera = asset.nodes.get(authored.camera) as OrthographicCamera;
        resolveWorldTransforms(asset.root);
        native.render(
          asset.root,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const pixels = new Uint8Array(await native.readPixels(target));
        rows.push([...ref, ...pixels.subarray(40, 44)]);
      } finally {
        asset.dispose();
      }
    }
    return rows;
  } finally {
    native.dispose();
    target.dispose();
  }
}
declare global {
  interface Window {
    threeObjectOpticsSample: typeof sample;
  }
}
window.threeObjectOpticsSample = sample;
document.body.dataset.threeObjectOptics = "ready";
