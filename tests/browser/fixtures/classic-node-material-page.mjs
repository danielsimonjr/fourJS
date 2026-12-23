import { NodeMaterialBuilder, shaderPhongShininess } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { parseThreeObject } from "fourJS";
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
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/classic-node-material-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Samples native imports of r187 Lambert/Phong node scenes beside their recorded r187 pixels. */
window.classicNodeProbe = async (gpu, inspectShininess = false) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 16, height: 16 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  resolveWorldTransforms(camera);
  const rows = [];
  try {
    if (inspectShininess)
      return await probeShininess({
        gpu,
        renderer,
        target,
        camera,
      });
    for (const phong of [false, true]) {
      for (const variant of [
        "base",
        "custom",
        "transparent",
        "emissive",
        "highlight",
      ]) {
        if (!phong && variant === "highlight") continue;
        const authored = r187("source");
        const asset = parseThreeObject(authored.scene);
        try {
          const loaded = asset.materials.get(authored.material);
          for (const value of [0.25, 0.75]) {
            if (variant !== "base")
              loaded.material.setUniform(
                loaded.nodeUniforms.get(authored.gain),
                value,
              );
            resolveWorldTransforms(asset.root);
            renderer.render(
              asset.root,
              [
                {
                  ...createFullscreenViewport(camera),
                  clearColor: [0, 0, 0, 1],
                },
              ],
              undefined,
              target,
            );
            const reference = r187("pixel");
            const native = new Uint8Array(await renderer.readPixels(target));
            rows.push([
              Array.from(native.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
              reference,
            ]);
          }
        } finally {
          asset.dispose();
        }
      }
    }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
async function probeShininess({ gpu, renderer, target, camera }) {
  const r187 = recorded.inOrder(`${gpu ? "webgpu" : "webgl"} shininess`);
  const b = new NodeMaterialBuilder(),
    term = shaderPhongShininess(b.uniform("exponent", "float"));
  b.output.color = b.vec4(
    term.multiply(4000).min(1),
    term.divide(32).min(1),
    term.divide(128).min(1),
    1,
  );
  const diagnostic = b.build(),
    plane = planeGeometry({ width: 2, height: 2 }),
    nativeScene = new Scene();
  nativeScene.add(new Mesh(plane, diagnostic));
  resolveWorldTransforms(nativeScene);
  const rows = [];
  async function pixels(nativeScene) {
    renderer.render(
      nativeScene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const a = new Uint8Array(await renderer.readPixels(target)),
      expected = r187("pixels");
    return [
      [4, 8, 12].flatMap((x) =>
        Array.from(a.slice(4 * (8 * 16 + x), 4 * (8 * 16 + x) + 4)),
      ),
      expected,
    ];
  }
  try {
    for (const authored of [false, true]) {
      const imported = r187("source");
      const asset = parseThreeObject(imported.scene);
      const loaded = asset.materials.get(imported.material);
      try {
        for (const value of [-4, 0, 0.00005, 0.75, 8, 48]) {
          loaded.material.setUniform(
            authored ? loaded.nodeUniforms.get(imported.gain) : "shininess",
            value,
          );
          diagnostic.setUniform("exponent", value);
          resolveWorldTransforms(asset.root);
          const [lit, litReference] = await pixels(asset.root);
          const [term, termReference] = await pixels(nativeScene);
          rows.push({
            authored,
            value,
            lit,
            litReference,
            term,
            termReference,
          });
        }
      } finally {
        asset.dispose();
      }
    }
    return rows;
  } finally {
    diagnostic.dispose();
    plane.dispose();
  }
}
document.body.dataset.classicNode = "ready";
