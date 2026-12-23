import * as M from "@fourjs/math";
import { NodeMaterial, NodeMaterialBuilder } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/typed-shader-input-page.json" with { type: "json" };

const recorded = recordedPage(recording);

function values(math) {
  return [
    false,
    true,
    -37,
    41,
    new math.Vector2(11, 31),
    new math.Vector3(13, 17, 43),
    new math.Vector4(19, 23, 29, 59),
    new math.Matrix2().set(43, 47, 53, 59),
    new math.Matrix3().set(2, 3, 5, 7, 11, 13, 17, 19, 23),
    new math.Matrix4().set(
      2,
      3,
      5,
      7,
      11,
      13,
      17,
      19,
      23,
      29,
      31,
      37,
      41,
      43,
      47,
      53,
    ),
  ];
}

function nativeMaterial() {
  const b = new NodeMaterialBuilder();
  const data = values(M);
  const columns = data.map((v, i) =>
    b.constant(v, { type: i === 2 ? "int" : undefined, precision: "high" }),
  );
  const [off, on, integer, scalar, v2, v3, v4, m2, m3, m4] = columns;
  const samples = [
    off.choose(29, 13),
    on.choose(29, 13),
    b.packed("intToFloat", integer).abs(),
    scalar,
    v2.swizzle("y"),
    v3.swizzle("z"),
    v4.swizzle("w"),
    m2.multiply([0, 1]).swizzle("x"),
    m3.multiply([0, 0, 1]).swizzle("x"),
    m4.multiply([0, 0, 0, 1]).swizzle("x"),
  ];
  const at = b.uv().swizzle("x").multiply(samples.length).floor();
  const value = b.switchValue(
    at,
    samples.map((sample, i) => ({ labels: [i], value: sample })),
    0,
  );
  const gain = b.uniform("offset", "float", "medium");
  b.output.color = b.vec4(value.divide(255), value.add(gain).divide(255), 0, 1);
  return new NodeMaterial(JSON.parse(JSON.stringify(b.graph())));
}

window.typedShaderInputs = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const width = 10;
  const target = new RenderTarget({ width, height: 1 });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const material = nativeMaterial();
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(scene);
    for (const phase of [0, 1]) {
      material.setUniform("offset", phase);
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      const actual = new Uint8Array(await renderer.readPixels(target));
      const original = r187("frame");
      frames.push({ actual: [...actual], original });
    }
    return frames;
  } finally {
    for (const resource of [geometry, target, material, renderer])
      resource.dispose();
  }
};
document.body.dataset.typedShaderInputs = "ready";
