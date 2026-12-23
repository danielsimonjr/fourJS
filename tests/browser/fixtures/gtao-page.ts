import { Box3, Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Mesh,
  Texture,
  RenderTarget,
  createGroundTruthAmbientOcclusionPasses,
  createScalableObscurancePasses,
  type GroundTruthAmbientOcclusionOptions,
} from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/gtao-page.json" with { type: "json" };
const recorded = recordedPage(recording);
const width = 48,
  height = 24;
const sample = (pixels: Uint8Array) =>
  [4, 17, 19, 20, 21, 22, 23, 26, 43].map((x) => pixels[4 * (12 * width + x)]);
// Average interior rows so the comparison measures obscurance rather than one random spiral orientation.
function obscuranceProfile(pixels: Uint8Array) {
  return [4, 17, 19, 20, 21, 22, 23, 26, 43].map((x) => {
    let total = 0;
    for (let y = 4; y < height - 4; y++) total += pixels[4 * (y * width + x)];
    return total / (height - 8);
  });
}
const reference = (perspective: boolean): number[][] =>
  recorded(perspective ? "perspective" : "orthographic");
async function native(
  backend: "webgl" | "webgpu",
  reversed: boolean,
  perspective: boolean,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const r = backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await r.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  r.resize(width, height);
  const source = new RenderTarget({ width, height, depthTexture: true }),
    a = new RenderTarget({
      width,
      height,
      format: "rgba16float",
      depth: false,
    }),
    b = new RenderTarget({
      width,
      height,
      format: "rgba16float",
      depth: false,
    }),
    target = new RenderTarget({ width, height });
  const scene = new Scene(),
    camera = perspective
      ? new PerspectiveCamera({
          fieldOfView: 2 * Math.atan(1 / 3),
          aspect: 2,
          near: 0.1,
          far: 12,
        })
      : new OrthographicCamera({
          left: -2,
          right: 2,
          top: 1,
          bottom: -1,
          near: 0.1,
          far: 12,
        }),
    m = new UnlitMaterial({ color: [1, 0.5, 0.25, 1] });
  const geometries = [
    planeGeometry({ width: 3.8, height: 1.8 }),
    planeGeometry({ width: 1.8, height: 1.8 }),
  ];
  for (const [i, g] of geometries.entries()) {
    const mesh = new Mesh(g, m);
    mesh.position.set(i ? 0.9 : 0, 0, i ? -2.6 : -3);
    scene.add(mesh);
  }
  scene.add(camera);
  resolveWorldTransforms(scene);
  r.render(scene, [createFullscreenViewport(camera)], undefined, source);
  const noise = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(72, 0, 0, 255),
    role: "data",
  });
  const draw = async (options: Partial<GroundTruthAmbientOcclusionOptions>) => {
    const passes = createGroundTruthAmbientOcclusionPasses({
      source,
      camera,
      scratch: [a, b],
      target,
      radius: 1,
      denoiseNoise: noise,
      ...options,
    });
    for (const pass of passes) r.renderEffect(pass);
    return new Uint8Array(await r.readPixels(target));
  };
  try {
    const raw = sample(await draw({ output: "raw" })),
      denoised = sample(await draw({ output: "denoised" })),
      thin = sample(await draw({ output: "raw", thickness: 0.1 }));
    const composite = await draw({ output: "composite" }),
      k = 4 * (12 * width + 22);
    const sao: number[][] = [];
    let derived: number[] = [];
    const normals = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(128, 128, 255, 255),
      role: "data",
    });
    try {
      for (const cutoff of [-1, 0.01, 0.5]) {
        const passes = createScalableObscurancePasses({
          source,
          camera,
          target,
          scratch: [a, b],
          normals,
          output: "visibility",
          kernelRadius: 8,
          intensity: 0.17,
          blurRadius: cutoff < 0 ? 0 : 3,
          blurStdDev: 2,
          blurDepthCutoff: Math.max(0, cutoff),
        });
        for (const p of passes) r.renderEffect(p);
        sao.push(obscuranceProfile(new Uint8Array(await r.readPixels(target))));
      }
      for (const pass of createScalableObscurancePasses({
        source,
        camera,
        target,
        output: "visibility",
        kernelRadius: 8,
        intensity: 0.17,
        blurRadius: 0,
      }))
        r.renderEffect(pass);
      derived = obscuranceProfile(new Uint8Array(await r.readPixels(target)));
    } finally {
      normals.dispose();
    }
    return {
      sao,
      derived,
      raw,
      denoised,
      thin,
      clipped: sample(
        await draw({
          output: "raw",
          clipBox: new Box3(new Vector3(5, 5, 5), new Vector3(6, 6, 6)),
        }),
      ),
      rgb: Array.from(composite.subarray(k, k + 4)),
    };
  } finally {
    for (const t of [source, a, b, target]) t.dispose();
    for (const g of geometries) g.dispose();
    m.dispose();
    noise.dispose();
    r.dispose();
  }
}
declare global {
  interface Window {
    gtaoReference: typeof reference;
    gtaoNative: typeof native;
  }
}
window.gtaoReference = reference;
window.gtaoNative = native;
document.body.dataset.gtao = "ready";
