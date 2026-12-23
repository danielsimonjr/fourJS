import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget, Texture } from "@fourjs/render";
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
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { numberIds } from "./three-ids.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/normal-node-material-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compares imported normal and capture materials with recorded r187 node renderer pixels under camera roll. */
window.normalNodeProbe = async (gpu, matcap = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${matcap ? "matcap" : "normal"}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 16, height: 16 });
  const ortho = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const perspective = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 10,
  });
  ortho.position.z = perspective.position.z = 2;
  const samples = [];
  const pixels = Uint8Array.of(170, 125, 80, 255);
  const nativeCapture = matcap
    ? new Texture({ width: 1, height: 1, data: pixels })
    : null;
  try {
    for (const [x, y, z, flat, roll, opacity, custom] of [
      [0, 0, 1, false, 0, 1],
      [-0.98, 0, 0.199, false, 0, 1],
      [0.6, 0.8, 0, false, 0.75, 1],
      [0.6, 0.8, 0, true, 0.75, 1],
      [0.6, 0.8, 0, false, 0.75, 0.5],
      [0, 0, 1, false, 0.55, 0.6, "both"],
      [0, 0, 1, false, -0.3, 0.35, "normal"],
      [0, 0, 1, true, 0.4, 0.65, "opacity"],
      [0, 0, 1, false, 0, 0.4, "opaque"],
      ...(matcap
        ? [
            [0, 0, 1, false, 0, 1, "moved"],
            [0, 0, 1, false, 0, 1, "visible"],
            [0, 0, 1, false, 0.7, 1, "positiveNormal"],
            [0, 0, 1, true, -0.6, 1, "negativeNormal"],
            [0, 0, 1, false, 0.45, 1, "perspectiveNormal"],
          ]
        : []),
    ]) {
      const isPerspective = custom === "perspectiveNormal";
      const c = isPerspective ? perspective : ortho;
      c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
      resolveWorldTransforms(c);
      const imported = r187("source");
      const asset = parseThreeObject(imported.scene, {
        resolveTexture: (uuid) =>
          uuid === imported.capture ? nativeCapture : undefined,
      });
      try {
        if (custom && custom !== "opaque") {
          const loaded = asset.materials.get(imported.material);
          const value = custom === "visible" ? 0.1 : 0.75;
          loaded.material.setUniform(
            loaded.nodeUniforms.get(imported.gain),
            value,
          );
        }
        resolveWorldTransforms(asset.root);
        renderer.render(
          asset.root,
          [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        const px = isPerspective ? 12 : 8;
        const wanted = r187("pixel");
        let roundtrip;
        if (matcap) {
          const exported = writeThreeObject(asset.root);
          // r187 loaded and drew one exact document. Its pixel stands for the
          // current export only while the two documents are the same.
          const document = JSON.stringify(numberIds(exported));
          const drawn = r187("exported");
          if (document !== drawn.document)
            throw new Error(
              `The export differs from the one r187 drew: ${document}`,
            );
          roundtrip = drawn.pixel;
        }
        const native = new Uint8Array(await renderer.readPixels(target));
        samples.push([
          Array.from(native.slice(4 * (8 * 16 + px), 4 * (8 * 16 + px + 1))),
          wanted,
          ...(roundtrip ? [roundtrip] : []),
        ]);
      } finally {
        asset.dispose();
      }
    }
    return samples;
  } finally {
    nativeCapture?.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.normalNode = "ready";
