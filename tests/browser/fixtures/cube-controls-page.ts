import {
  RenderTarget,
  Texture,
  setCubeBackground,
  type CubeBackgroundOptions,
} from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/cube-controls-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const colors = [0xff0000, 0x00ff00, 0xff00ff, 0xffff00, 0x00ffff, 0x0000ff];
const angles = { x: 0, y: Math.PI / 2, z: 0 };
const settings: CubeBackgroundOptions[] = [
  {},
  { intensity: 0.5 },
  { rotation: angles },
  { rotation: { x: Math.PI / 2, y: Math.PI / 2, z: 0, order: "YXZ" } },
  { blurriness: 0.5 },
  { blurriness: 1 },
  { intensity: 0 },
  { rotation: { x: Math.PI / 2, y: Math.PI / 2, z: 0, order: "XYZ" } },
];
const edge = 16;

async function native(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const data = new Uint8Array(edge * edge * 6 * 4);
  colors.forEach((c, face) => {
    for (let i = 0; i < edge * edge; i++)
      data.set(
        [c >> 16, (c >> 8) & 255, c & 255, 255],
        (face * edge * edge + i) * 4,
      );
  });
  const cube = new Texture({
    width: edge,
    height: edge,
    dimension: "cube",
    data,
    colorSpace: "linear",
    filter: "nearest",
  });
  const target = new RenderTarget({ width: 9, height: 9 }),
    scene = new Scene(),
    view = createFullscreenViewport(new PerspectiveCamera());
  const out: number[][] = [];
  try {
    for (const option of settings) {
      setCubeBackground(scene, cube, option);
      renderer.render(scene, [view], undefined, target);
      const pixels = new Uint8Array(await renderer.readPixels(target));
      out.push(Array.from(pixels.slice(160, 164)));
    }
    return out;
  } finally {
    cube.dispose();
    target.dispose();
    renderer.dispose();
  }
}

declare global {
  interface Window {
    fourCubeControls?: (
      backend: "webgl" | "webgpu",
    ) => Promise<{ native: number[][]; reference: number[][] }>;
  }
}
window.fourCubeControls = async (backend) => {
  const r187 = recorded.inOrder(backend);
  return {
    native: await native(backend),
    reference: r187<number[][]>("face samples"),
  };
};
document.body.dataset["cubeControls"] = "ready";
