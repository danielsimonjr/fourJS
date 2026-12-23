import { BufferGeometry } from "@fourjs/geometry";
import { createToonShaderMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  resolveWorldTransforms,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/toon-styles-page.json" with { type: "json" };
const recorded = recordedPage(recording);

async function probe(gpu: boolean) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const width = 43,
    height = 37,
    target = new RenderTarget({ width, height });
  const positions = new Float32Array([
    -1.8, -1.8, 0, 1.8, -1.8, -0.2, 1.8, 1.8, 0, -1.8, 1.8, 0.2,
  ]);
  const normals = new Float32Array([
    -0.9, -0.1, 0.43, 0.8, -0.3, 0.47, 0.75, 0.45, 0.48, -0.7, 0.6, 0.38,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const geometry = new BufferGeometry({ positions, normals, indices });
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1.2,
    near: 0.1,
    far: 20,
  });
  camera.position.set(0.4, 0.1, 3);
  camera.rotation.set(0, Math.sin(0.08), 0, Math.cos(0.08));
  const x = 3,
    y = 2,
    w = 36,
    h = 30,
    view = {
      ...createFullscreenViewport(camera),
      x,
      y,
      width: w,
      height: h,
      normalized: false,
      clearColor: [0, 0, 0, 0] as [number, number, number, number],
    };
  const lineColors = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
  ] as const;
  const frames = [];
  try {
    // Each style and the r187 shader it reproduces.
    for (const [style, shader] of [
      ["rim", "ToonShader1"],
      ["bands", "ToonShader2"],
      ["hatching", "ToonShaderHatching"],
      ["dotted", "ToonShaderDotted"],
    ] as const) {
      const mat = createToonShaderMaterial({
        style,
        baseColor: [0.42, 0.64, 0.8],
        lightDirection: [0.2, -0.4, 0.9],
        ambientColor: [0.01, 0.01, 0.01],
        lineColors,
      });
      const mesh = new Mesh(geometry, mat),
        scene = new Scene();
      mesh.scale.set(1.12, 0.83, 1.4);
      mesh.rotation.set(Math.sin(0.14), 0, 0, Math.cos(0.14));
      scene.add(mesh);
      try {
        for (const light of [0.15, 0.75, 1.5]) {
          mat.setUniform("lightColor", [light, light, light]);
          resolveWorldTransforms(scene);
          renderer.render(scene, [view], undefined, target);
          const native = new Uint8Array(await renderer.readPixels(target)),
            ref: Uint8Array = r187(shader);
          let max = 0,
            compared = 0;
          const colors = new Set<number>();
          for (let j = y + 1; j < y + h - 1; j++)
            for (let i = x + 1; i < x + w - 1; i++) {
              const id = 4 * (j * width + i);
              if (!ref[id + 3]) continue;
              compared++;
              colors.add(ref[id] * 65536 + ref[id + 1] * 256 + ref[id + 2]);
              const diff = Math.max(
                ...ref
                  .slice(id, id + 4)
                  .map((v, c) => Math.abs(v - native[id + c])),
              );
              max = Math.max(max, diff);
            }
          frames.push({
            style,
            light,
            max,
            compared,
            colors: colors.size,
          });
        }
      } finally {
        mat.dispose();
      }
    }
    return frames;
  } finally {
    target.dispose();
    geometry.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    toonStylesProbe: typeof probe;
  }
}
window.toonStylesProbe = probe;
document.body.dataset.toonStyles = "ready";
