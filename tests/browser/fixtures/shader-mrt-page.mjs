import * as T from "three/webgpu";
import {
  getTextureIndex,
  mrt,
  output,
  outputStruct,
  uniform,
  uv,
  vec4,
} from "three/tsl";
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

window.namedAttachmentProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  await native.initialize({ canvas: document.createElement("canvas") });
  await reference.init();
  const make = () => new RenderTarget({ width: 4, height: 1, depth: false });
  const source = make(),
    primary = make(),
    second = make(),
    third = make();
  const rt = new T.RenderTarget(4, 1, { count: 3 });
  const labels = ["output", "tag", "normal"];
  rt.textures.forEach((texture, i) => {
    texture.name = labels[i];
    texture.colorSpace = T.NoColorSpace;
  });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const geo = new T.PlaneGeometry(2, 2),
    rm = new T.MeshBasicNodeMaterial();
  scene.add(new T.Mesh(geo, rm));
  const b = new ShaderGraphBuilder("screen"),
    x = b.uv().swizzle("x"),
    offset = b.uniform("offset", "float");
  b.output.color = b.vec4(x, 0.125, 0.25, 1);
  b.output.attachments = {
    tag: b.vec4(0.5, x.add(offset).mod(1), 0.125, 1),
    normal: b.vec4(0.125, 0.625, x.oneMinus(), 1),
  };
  const graph = b.graph(),
    u = uniform(0),
    otherX = uv().x;
  const rgba = [
    vec4(otherX, 0.125, 0.25, 1),
    vec4(0.5, otherX.add(u).mod(1), 0.125, 1),
    vec4(0.125, 0.625, otherX.oneMinus(), 1),
  ];
  const indexes = [...labels, "absent"].map((name) => [
    shaderColorAttachmentIndex(graph, name),
    getTextureIndex(rt.textures, name),
  ]);
  const frames = [];
  try {
    for (const mode of ["mrt", "classMrt", "outputStruct", "classOutput"]) {
      const named = mode === "mrt" || mode === "classMrt";
      const nodes = { normal: rgba[2], output, tag: rgba[1] };
      rm.fragmentNode = named
        ? null
        : mode === "classOutput"
          ? new T.OutputStructNode(...rgba)
          : outputStruct(...rgba);
      rm.outputNode = named ? rgba[0] : null;
      rm.needsUpdate = true;
      reference.setMRT(
        named ? (mode === "mrt" ? mrt(nodes) : new T.MRTNode(nodes)) : null,
      );
      for (const delta of [0, 0.25, 0.5]) {
        const pass = {
          kind: "effect",
          source: source.colorTexture,
          target: primary,
          attachments: { normal: third, tag: second },
          effect: { kind: "graph", graph, uniforms: { offset: delta } },
        };
        native.renderEffect(pass);
        u.value = delta;
        reference.setRenderTarget(rt);
        reference.render(scene, camera);
        for (const [i, target] of [primary, second, third].entries()) {
          const actual = [...new Uint8Array(await native.readPixels(target))];
          const expected = [
            ...(await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1, i)),
          ].slice(0, 16);
          frames.push({ mode, name: labels[i], delta, actual, expected });
        }
      }
    }
    return { indexes, frames };
  } finally {
    reference.setMRT(null);
    for (const obj of [geo, rm, rt, primary, second, third, source, native])
      obj.dispose();
    await reference.dispose();
  }
};
document.body.dataset.namedAttachments = "ready";
