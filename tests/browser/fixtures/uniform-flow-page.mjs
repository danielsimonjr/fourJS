import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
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
import recording from "./recorded/uniform-flow-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const width = 8;
const height = 2;
const imageSize = 16;

function nativeMaterial(map) {
  const b = new NodeMaterialBuilder();
  const x = b.uv().swizzle("x");
  const condition = x
    .multiply(width)
    .floor()
    .add(b.uniform("phase", "float"))
    .mod(2);
  const minified = b.texture(
    map,
    b.vec2(x.multiply(2).add(0.5 / imageSize), 0.5),
  );
  const magnified = b.texture(map, [1.5 / imageSize, 0.5]);
  const signed = condition.choose(
    b.integer("int", -32),
    b.integer("int", -160),
  );
  const words = condition.choose(
    b.integer("uvec2", [0, 0xffff0011]),
    b.integer("uvec2", [0, 0x80000044]),
  );
  const lowByte = words.swizzle("y").bitAnd(b.integer("uint", 255));
  b.output.color = b.vec4(
    condition.choose(minified, magnified).swizzle("x"),
    b.packed("intToFloat", signed).abs().divide(255),
    b.packed("uintToFloat", lowByte).divide(255),
    1,
  );
  return b.build();
}

window.uniformFlowProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width, height });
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
  // Even columns have red 0 and odd columns have red 192. Every mip past level zero is red 96.
  const data = new Uint8Array(imageSize * imageSize * 4);
  for (let texel = 0; texel < imageSize * imageSize; texel++) {
    data[texel * 4] = (texel % 2) * 192;
    data[texel * 4 + 3] = 255;
  }
  const map = new Texture({
    width: imageSize,
    height: imageSize,
    data,
    filter: "linear",
    wrap: "repeat",
    mipmaps: true,
  });
  const material = nativeMaterial(map);
  const scene = new Scene();
  scene.add(new Mesh(geometry, material));
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(scene);
    for (const offset of [0, 1]) {
      material.setUniform("phase", offset);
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
    for (const resource of [material, geometry, target, map, renderer])
      resource.dispose();
  }
};
document.body.dataset.uniformFlow = "ready";
