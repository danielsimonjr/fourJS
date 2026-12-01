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
import * as T from "three/webgpu";
import {
  float,
  int,
  select,
  texture,
  uint,
  uniform,
  uniformFlow,
  uv,
  uvec2,
  vec2,
  vec4,
} from "three/tsl";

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

function referenceMaterial(map, phase) {
  const x = uv().x;
  const condition = x.mul(width).floor().add(phase).mod(2).notEqual(0);
  const minified = texture(map, vec2(x.mul(2).add(0.5 / imageSize), 0.5));
  const magnified = texture(map, vec2(1.5 / imageSize, 0.5));
  // Store selected vectors before swizzling. The r187 GLSL builder emits a bare ternary.
  const sampled = uniformFlow(select(condition, minified, magnified)).toVar();
  const signed = uniformFlow(select(condition, int(-32), int(-160)));
  const words = uniformFlow(
    select(condition, uvec2(0, 0xffff0011), uvec2(0, 0x80000044)),
  ).toVar();
  const material = new T.MeshBasicNodeMaterial();
  material.fragmentNode = vec4(
    sampled.r,
    float(signed).abs().div(255),
    float(words.y.bitAnd(uint(255))).div(255),
    1,
  );
  return material;
}

window.uniformFlowProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const target = new RenderTarget({ width, height });
  const refTarget = new T.RenderTarget(width, height);
  const geometry = planeGeometry({ width: 2, height: 2 });
  const refGeometry = new T.PlaneGeometry(2, 2);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const refCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = refCamera.position.z = 2;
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
  const refMap = new T.DataTexture(data, imageSize, imageSize);
  refMap.wrapS = refMap.wrapT = T.RepeatWrapping;
  refMap.magFilter = T.LinearFilter;
  refMap.minFilter = T.LinearMipmapLinearFilter;
  refMap.generateMipmaps = true;
  refMap.needsUpdate = true;
  const material = nativeMaterial(map);
  const phase = uniform(0);
  const refMaterial = referenceMaterial(refMap, phase);
  const scene = new Scene();
  const refScene = new T.Scene();
  scene.add(new Mesh(geometry, material));
  refScene.add(new T.Mesh(refGeometry, refMaterial));
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(refTarget);
    resolveWorldTransforms(scene);
    for (const offset of [0, 1]) {
      material.setUniform("phase", offset);
      phase.value = offset;
      renderer.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        target,
      );
      reference.render(refScene, refCamera);
      const actual = new Uint8Array(await renderer.readPixels(target));
      const original = await reference.readRenderTargetPixelsAsync(
        refTarget,
        0,
        0,
        width,
        height,
      );
      frames.push({ actual: [...actual], original: [...original] });
    }
    return frames;
  } finally {
    for (const resource of [
      material,
      refMaterial,
      geometry,
      refGeometry,
      target,
      refTarget,
      map,
      refMap,
      renderer,
    ])
      resource.dispose();
    await reference.dispose();
  }
};
document.body.dataset.uniformFlow = "ready";
