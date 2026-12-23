import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/custom-blend-page.json" with { type: "json" };
import { parseThreeObject } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import {
  customBlending,
  UnlitMaterial,
  type CustomBlendOptions,
  type BlendFactor,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

const constant = [0.8, 0.2, 0.4, 0.6] as const,
  background = [0.2, 0.4, 0.6, 0.8] as const,
  foreground = [0.75, 0.5, 0.25, 0.5] as const;
const cases: CustomBlendOptions[] = [];
const factorNames: BlendFactor[] = [
  "zero",
  "one",
  "src",
  "one-minus-src",
  "src-alpha",
  "one-minus-src-alpha",
  "dst",
  "one-minus-dst",
  "dst-alpha",
  "one-minus-dst-alpha",
  "src-alpha-saturated",
  "constant-color",
  "one-minus-constant-color",
  "constant-alpha",
  "one-minus-constant-alpha",
];
for (const f of factorNames)
  cases.push(
    { src: f, dst: "zero", constant },
    { src: "zero", dst: f, constant },
  );
for (const equation of [
  "add",
  "subtract",
  "reverse-subtract",
  "min",
  "max",
] as const)
  cases.push({
    equation,
    src: "one",
    dst: "one",
    equationAlpha: "subtract",
    srcAlpha: "one",
    dstAlpha: "zero",
  });
cases.push(
  {
    src: "constant-color",
    dst: "one-minus-constant-color",
    srcAlpha: "zero",
    dstAlpha: "one",
    constant,
  },
  {
    src: "constant-color",
    dst: "one-minus-constant-color",
    srcAlpha: "zero",
    dstAlpha: "one",
    constant: [0.1, 0.3, 0.7, 0.1],
  },
);

async function probe(backend: "webgl" | "webgpu") {
  const r187 = recordedPage(recording).inOrder(backend);
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 2, height: 2 }),
    multi = new RenderTarget({ width: 2, height: 2, samples: 4 }),
    geometry = planeGeometry({ width: 2, height: 2 }),
    mat = new UnlitMaterial({
      color: [...foreground],
      depthTest: false,
      depthWrite: false,
    });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  scene.add(camera, new Mesh(geometry, mat));
  resolveWorldTransforms(scene);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [...background] as [number, number, number, number],
  };
  const draw = async (t: RenderTarget) => {
    renderer.render(scene, [view], undefined, t);
    return Array.from(new Uint8Array(await renderer.readPixels(t)).slice(0, 4));
  };
  try {
    const pixels: number[][] = [];
    for (const c of cases) {
      mat.blendMode = customBlending(c);
      pixels.push(await draw(target));
    }
    const msaa = await draw(multi);
    const gl = backend === "webgl" ? canvas.getContext("webgl2") : null;
    const restored = gl
      ? [
          gl.getParameter(gl.BLEND_EQUATION_RGB),
          gl.getParameter(gl.BLEND_EQUATION_ALPHA),
          ...(gl.getParameter(gl.BLEND_COLOR) as Float32Array),
        ]
      : null;
    mat.blendMode = "normal";
    const opaque = await draw(target);
    return { pixels, oracle: r187("oracle"), msaa, restored, opaque };
  } finally {
    mat.dispose();
    geometry.dispose();
    target.dispose();
    multi.dispose();
    renderer.dispose();
  }
}

async function premultipliedProbe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const r187 = recordedPage(recording).inOrder(
    `premultiplied ${gpu ? "webgpu" : "webgl"}`,
  );
  const target = new RenderTarget({ width: 1, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [...background] as [number, number, number, number],
  };
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    for (const blending of ["multiply", "subtractive"] as const) {
      for (const mode of ["material", "colorNode", "opacityNode"] as const) {
        const document = r187(`${blending} ${mode}`);
        const asset = parseThreeObject(document.scene);
        try {
          const imported = asset.materials.get(document.material);
          if (imported?.material.kind !== "node")
            throw new Error("Expected an imported unlit graph");
          const name = imported.nodeUniforms?.get(document.opacity);
          resolveWorldTransforms(asset.root);
          const frames = [];
          // Reuse one imported graph throughout so stale opacity is visible.
          for (const value of [0.25, 1, 0, 0.625, 0.25]) {
            if (mode === "opacityNode") {
              if (!name) throw new Error("Missing imported opacity uniform");
              imported.material.setUniform(name, value);
            } else {
              imported.material.opacity = value;
            }
            native.render(asset.root, [view], undefined, target);
            frames.push({
              value,
              actual: Array.from(
                new Uint8Array(await native.readPixels(target)),
              ).slice(0, 4),
              expected: r187(`${blending} ${mode} pixel`),
            });
          }
          rows.push({ blending, mode, frames });
        } finally {
          asset.dispose();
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
    fourCustomBlend: typeof probe;
    fourPremultipliedBlend: typeof premultipliedProbe;
  }
}
window.fourCustomBlend = probe;
window.fourPremultipliedBlend = premultipliedProbe;
document.body.dataset["customBlend"] = "ready";
