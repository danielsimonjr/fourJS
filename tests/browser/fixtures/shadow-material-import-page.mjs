import { numberIds } from "./three-ids.mjs";
import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
import { WebglRenderer, registerShadowPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shadow-material-import-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare an imported shadow catcher and its exported Three material with r187 recordings. */
window.shadowReceiverImportProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerShadowPipeline();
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
  const read = (bytes) =>
    [3, 12].flatMap((x) =>
      Array.from(bytes.slice(4 * (8 * 16 + x), 4 * (8 * 16 + x + 1))),
    );
  try {
    for (const [color, opacity, enabled, cast] of [
      [0, 0.5, true, true],
      [0xff2200, 0.8, true, true],
      [0x4466ff, 1, false, true],
      [0xff0000, 1, true, false],
    ]) {
      const authored = r187("source");
      const asset = parseThreeObject(authored.scene);
      try {
        resolveWorldTransforms(asset.root);
        renderer.render(
          asset.root,
          [
            {
              ...createFullscreenViewport(camera),
              clearColor: [0.25, 0.5, 1, 1],
            },
          ],
          undefined,
          target,
        );
        const native = read(new Uint8Array(await renderer.readPixels(target)));
        const pixels = r187("pixels");
        const exported = writeThreeObject(asset.nodes.get(authored.receiver));
        // r187 loaded one exact document. Its reading stands for the current
        // export only while the two documents are the same.
        const document = JSON.stringify(numberIds(exported));
        const restored = r187("restored");
        if (document !== restored.document)
          throw new Error(
            `The export differs from the one r187 loaded: ${document}`,
          );
        rows.push([
          native,
          pixels,
          restored.type,
          restored.receiveShadow,
          restored.color,
          restored.opacity,
        ]);
      } finally {
        asset.dispose();
      }
    }
    return rows;
  } finally {
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.shadowReceiverImport = "ready";
