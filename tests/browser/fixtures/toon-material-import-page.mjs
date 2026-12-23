import { numberIds } from "./three-ids.mjs";
import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/toon-material-import-page.json" with { type: "json" };

const recorded = recordedPage(recording);

/** Compare toon bands, gradient texture channels and indirect emission with r187 recordings. */
window.toonImportProbe = async (gpu, node = false) => {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${node ? "node" : "classic"}`,
  );
  registerStandardPipeline();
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
  const pixelRows = [
    Uint8Array.of(
      20,
      255,
      0,
      255,
      70,
      0,
      255,
      255,
      180,
      255,
      0,
      255,
      245,
      0,
      255,
      255,
    ),
    Uint8Array.of(255, 130, 180, 255),
  ];
  const textures = pixelRows.map(
    (data, i) =>
      new Texture({
        width: data.length / 4,
        height: 1,
        data,
        filter: i ? "linear" : "nearest",
      }),
  );
  const stripes = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++)
    stripes.set([i % 2 ? 255 : 0, 0, 0, 255], i * 4);
  textures.push(
    new Texture({
      width: 256,
      height: 1,
      data: stripes,
      filter: "nearest",
      mipmaps: true,
      minFilter: "nearest-mipmap-nearest",
    }),
  );
  const rows = [];
  try {
    for (const variant of [
      "default",
      "ramp",
      "paint",
      "emissive",
      ...(node
        ? [
            "constant",
            "transparent",
            "live",
            "live-ramp",
            "live-base",
            "live-normal",
            "live-missed",
            "live-visible",
          ]
        : []),
      "minified",
    ]) {
      const live = variant.startsWith("live");
      const customNormal = variant === "live-normal",
        customPosition =
          variant === "live-visible" || variant === "live-missed";
      const c = customNormal ? perspective : ortho;
      const roll = customNormal ? 0.7 : 0;
      c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
      resolveWorldTransforms(c);
      for (const z of [-0.72, 0.2, 0.42, 0.83]) {
        const authored = r187("source");
        const asset = parseThreeObject(authored.scene, {
          resolveTexture: (uuid) => textures[authored.textures.indexOf(uuid)],
        });
        try {
          if (live) {
            const imported = asset.materials.get(authored.material);
            const value = variant === "live-visible" ? 0.25 : 0.8;
            imported.material.setUniform(
              imported.nodeUniforms.get(authored.gain),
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
          const sample = r187("pixel");
          const native = new Uint8Array(await renderer.readPixels(target));
          rows.push([
            Array.from(native.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
            sample,
          ]);
          if (node || variant === "default") {
            const exported = writeThreeObject(asset.nodes.get(authored.mesh));
            if (
              node &&
              ((customPosition &&
                exported.materials[0].inputNodes.positionNode !==
                  authored.position) ||
                (customNormal &&
                  exported.materials[0].inputNodes.normalNode !==
                    authored.normal))
            )
              throw new Error("Lost toon input identity");
            // r187 loaded and drew one exact document. Its reading stands for the
            // current export only while the two documents are the same.
            const document = JSON.stringify(numberIds(exported));
            const restored = r187("restored");
            if (document !== restored.document)
              throw new Error(
                `The export differs from the one r187 loaded: ${document}`,
              );
            if (
              node &&
              sample.some((v, i) => Math.abs(v - restored.pixel[i]) > 2)
            )
              throw new Error(
                "Restored toon appearance differs: " +
                  JSON.stringify([variant, sample, restored.pixel]),
              );
          }
        } finally {
          asset.dispose();
        }
      }
    }
    return rows;
  } finally {
    for (const t of textures) t.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.toonImport = "ready";
