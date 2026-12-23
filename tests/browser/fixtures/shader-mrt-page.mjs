import {
  ShaderGraphBuilder,
  shaderColorAttachmentIndex,
} from "@fourjs/materials";
import { RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-mrt-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.namedAttachmentProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const make = () => new RenderTarget({ width: 4, height: 1, depth: false });
  const source = make(),
    primary = make(),
    second = make(),
    third = make();
  const labels = ["output", "tag", "normal"];
  const b = new ShaderGraphBuilder("screen"),
    x = b.uv().swizzle("x"),
    offset = b.uniform("offset", "float");
  b.output.color = b.vec4(x, 0.125, 0.25, 1);
  b.output.attachments = {
    tag: b.vec4(0.5, x.add(offset).mod(1), 0.125, 1),
    normal: b.vec4(0.125, 0.625, x.oneMinus(), 1),
  };
  const graph = b.graph();
  const indexes = [...labels, "absent"].map((name) => [
    shaderColorAttachmentIndex(graph, name),
    r187("texture index"),
  ]);
  const frames = [];
  try {
    for (const mode of ["mrt", "classMrt", "outputStruct", "classOutput"]) {
      for (const delta of [0, 0.25, 0.5]) {
        const pass = {
          kind: "effect",
          source: source.colorTexture,
          target: primary,
          attachments: { normal: third, tag: second },
          effect: { kind: "graph", graph, uniforms: { offset: delta } },
        };
        native.renderEffect(pass);
        for (const [i, target] of [primary, second, third].entries()) {
          const actual = [...new Uint8Array(await native.readPixels(target))];
          const expected = r187("pixels");
          frames.push({ mode, name: labels[i], delta, actual, expected });
        }
      }
    }
    return { indexes, frames };
  } finally {
    for (const obj of [primary, second, third, source, native]) obj.dispose();
  }
};
document.body.dataset.namedAttachments = "ready";
