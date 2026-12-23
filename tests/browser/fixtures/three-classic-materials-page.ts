import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/three-classic-materials-page.json" with { type: "json" };

const recorded = recordedPage(recording);
const lightNames = [
  "ambient",
  "sun",
  "point",
  "spot",
  "back",
  "double-front",
  "double-back",
  "mirrored-front",
  "mirrored-back",
  "culled",
  "mapped",
  "baked",
  "occluded",
  "normal",
  "normal-back",
  "normal-double",
  "object-normal",
  "tangent-normal",
  "tangent-normal-back",
  "tangent-normal-mirror",
  "tangent-normal-negative",
  "bump",
  "bump-back",
  "fold-smooth",
  "fold-flat",
  "fold-flat-back",
  "fold-flat-mirrored",
  "fold-flat-no-stream",
  "fold-flat-bump",
  "fold-flat-normal",
] as const;
const environments = [
  "multiply",
  "mix",
  "add",
  "refract",
  "panorama",
  "refract-panorama",
] as const;

type Source = { scene: Parameters<typeof parseThreeObject>[0]; camera: string };

async function sample(gpu: boolean) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} lights`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const size = 9,
    target = new RenderTarget({ width: size, height: size });
  const samples: { name: string; native: number[]; reference: number[] }[] = [];
  function sourcePixels(data: Uint8Array) {
    return [2, 4, 6].flatMap((x) =>
      Array.from(data.slice((4 * size + x) * 4, (4 * size + x) * 4 + 4)),
    );
  }
  try {
    for (const materialName of ["lambert", "phong"] as const) {
      for (const lightName of lightNames) {
        const reference: number[] = r187("pixels");
        const authored: Source = r187("source");
        const imported = parseThreeObject(authored.scene);
        try {
          const camera = imported.nodes.get(
            authored.camera,
          ) as OrthographicCamera;
          resolveWorldTransforms(imported.root);
          native.render(
            imported.root,
            [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          samples.push({
            name: materialName + " " + lightName,
            reference,
            native: sourcePixels(
              new Uint8Array(await native.readPixels(target)),
            ),
          });
        } finally {
          imported.dispose();
        }
      }
    }
    return samples;
  } finally {
    target.dispose();
    native.dispose();
  }
}
async function alphaSamples(gpu: boolean) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} alpha`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const size = 48,
    target = new RenderTarget({ width: size, height: size });
  const rows = [];
  try {
    for (const model of ["lambert", "phong", "matcap"] as const) {
      const kinds = [
        "cutoff",
        "hash",
        "both",
        "transparent",
        ...(model === "matcap" ? ["opaque-map", "blend-map"] : []),
      ];
      for (const kind of kinds) {
        const expected: Uint8Array = r187("frame");
        const authored: Source = r187("source");
        const imported = parseThreeObject(authored.scene);
        try {
          resolveWorldTransforms(imported.root);
          native.render(
            imported.root,
            [
              {
                ...createFullscreenViewport(
                  imported.nodes.get(authored.camera) as OrthographicCamera,
                ),
                clearColor: [0, 0, 0, 1],
              },
            ],
            undefined,
            target,
          );
          const actual = new Uint8Array(await native.readPixels(target));
          const counts = (pixels: Uint8Array) =>
            Array.from({ length: 4 }, (_, band) => {
              let n = 0;
              for (let y = 0; y < size; y++)
                for (let x = band * 12; x < (band + 1) * 12; x++)
                  if (pixels[4 * (y * size + x)] > 0) n++;
              return n;
            });
          let maxError = 0;
          for (let i = 0; i < actual.length; i++)
            maxError = Math.max(maxError, Math.abs(actual[i] - expected[i]));
          rows.push({
            kind,
            actual: counts(actual),
            reference: counts(expected),
            maxError,
          });
        } finally {
          imported.dispose();
        }
      }
    }
    return rows;
  } finally {
    target.dispose();
    native.dispose();
  }
}
async function environmentSamples(gpu: boolean) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} environment`);
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const size = 15,
    target = new RenderTarget({ width: size, height: size });
  const rows = [];
  try {
    for (const _model of ["lambert", "phong"]) {
      for (const kind of environments) {
        const picks = (b: Uint8Array) =>
          [4, 7, 10].flatMap((x) =>
            Array.from(b.slice((7 * size + x) * 4, (7 * size + x) * 4 + 3)),
          );
        const reference: number[] = r187("pixels");
        const authored: Source = r187("source");
        const imported = parseThreeObject(authored.scene);
        try {
          resolveWorldTransforms(imported.root);
          native.render(
            imported.root,
            [
              {
                ...createFullscreenViewport(
                  imported.nodes.get(authored.camera) as OrthographicCamera,
                ),
                clearColor: [0, 0, 0, 1],
              },
            ],
            undefined,
            target,
          );
          const actual = new Uint8Array(await native.readPixels(target));
          rows.push({
            kind,
            reference,
            native: picks(actual),
          });
        } finally {
          imported.dispose();
        }
      }
    }
    return rows;
  } finally {
    target.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    classicMaterialSamples: typeof sample;
    classicAlphaSamples: typeof alphaSamples;
    classicEnvironmentSamples: typeof environmentSamples;
  }
}
window.classicMaterialSamples = sample;
window.classicAlphaSamples = alphaSamples;
window.classicEnvironmentSamples = environmentSamples;
document.body.dataset.classicMaterials = "ready";
