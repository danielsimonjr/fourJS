import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, type OutputTransformEffect } from "@fourjs/render";
import { registerEffectPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads the floating scene target before presenting it with each output curve. */
export async function probeHdrOutput(backend: "webgl" | "webgpu") {
  registerEffectPipeline();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 4;
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas });
  const target = new RenderTarget({
    width: 4,
    height: 4,
    format: "rgba16float",
  });
  const output = new RenderTarget({ width: 4, height: 4, colorSpace: "srgb" });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ color: [4, 1, 0.25, 1] });
  try {
    const scene = new Scene();
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
    camera.transform.position.z = 2;
    camera.updateProjectionMatrix();
    scene.add(camera, new Mesh(geometry, material));
    resolveWorldTransforms(scene);
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const stored = Array.from(
      new Float32Array(await renderer.readPixels(target)).slice(0, 4),
    );
    const present = async (effect: OutputTransformEffect) => {
      renderer.renderEffect({
        kind: "effect",
        source: target.colorTexture,
        target: output,
        effect,
      });
      return Array.from(
        new Uint8Array(await renderer.readPixels(output)).slice(0, 4),
      );
    };
    const samples = {
      floating: renderer.capabilities.floatRenderTargets,
      stored,
      reinhard: await present({
        kind: "output-transform",
        toneMapping: "reinhard",
        exposure: 0.5,
      }),
      aces: await present({
        kind: "output-transform",
        toneMapping: "aces",
        exposure: 0.5,
      }),
      cineon: await present({
        kind: "output-transform",
        toneMapping: "cineon",
        exposure: 0.5,
      }),
      neutral: await present({
        kind: "output-transform",
        toneMapping: "neutral",
        exposure: 0.5,
      }),
      neutralDark: await present({
        kind: "output-transform",
        toneMapping: "neutral",
        exposure: 0.0625,
      }),
      linear: await present({ kind: "output-transform", exposure: 0.125 }),
      defaults: await present({ kind: "output-transform" }),
    };
    renderer.render(
      new Scene(),
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0.5] }],
      undefined,
      target,
    );
    const transparent = await present({
      kind: "output-transform",
      toneMapping: "aces",
    });
    return { ...samples, transparent };
  } finally {
    geometry.dispose();
    material.dispose();
    output.dispose();
    target.dispose();
    renderer.dispose();
  }
}
