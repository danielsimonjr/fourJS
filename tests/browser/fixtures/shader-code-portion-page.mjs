import { RenderTarget } from "@fourjs/render";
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
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { glsl, glslFn, uniform, uv, wgsl, wgslFn } from "three/tsl";

window.shaderCodePortionProbe = async (gpu, cases) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const input = new RenderTarget({ width: 4, height: 1 }),
    target = new RenderTarget({ width: 4, height: 1 });
  const rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const quad = new T.PlaneGeometry(2, 2),
    material = new T.MeshBasicNodeMaterial();
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  scene.add(new T.Mesh(quad, material));
  const builders = [];
  reference.debug.onNodeBuilderCreated = (builder) => builders.push(builder);
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    native.render(
      new Scene(),
      [createFullscreenViewport(new OrthographicCamera())],
      undefined,
      input,
    );
    const frames = [];
    for (const { graph, helper, entry, limits } of cases) {
      const portion = gpu ? wgsl(helper) : glsl(helper);
      const shade = gpu ? wgslFn(entry, [portion]) : glslFn(entry, [portion]);
      const limit = uniform(0);
      material.fragmentNode = limits ? shade(uv(), limit) : shade(uv());
      material.needsUpdate = true;
      builders.length = 0;
      for (const value of limits ?? [0]) {
        limit.value = value;
        native.renderEffect({
          kind: "effect",
          source: input.colorTexture,
          target,
          effect: {
            kind: "graph",
            graph,
            uniforms: limits ? { limit: value } : undefined,
          },
        });
        reference.setRenderTarget(rt);
        reference.render(scene, camera);
        const actual = Array.from(
          new Uint8Array(await native.readPixels(target)),
        );
        const expected = Array.from(
          (await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1)).slice(
            0,
            16,
          ),
        );
        const emitted = builders.some((builder) =>
          builder.codes.fragment?.some(
            (record) =>
              record instanceof T.NodeCode &&
              record.code === helper &&
              builder.fragmentShader.includes(record.code),
          ),
        );
        frames.push({ actual, expected, emitted });
      }
    }
    return frames;
  } finally {
    for (const resource of [input, target, rt, quad, material, native])
      resource.dispose();
    await reference.dispose();
  }
};
document.body.dataset.shaderCodePortion = "ready";
