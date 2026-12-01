import { planeGeometry } from "@fourjs/geometry";
import { ShaderGraphBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, sampleDepthCompare } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  float,
  texture,
  uv,
  uniform,
  vec2,
  vec4,
  wgslFn,
  samplerComparison,
} from "three/tsl";

async function probe(gpu: boolean, linear: boolean, greater: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const geometry = planeGeometry({ width: 1, height: 2 });
  const material = new UnlitMaterial();
  const mesh = new Mesh(geometry, material);
  mesh.position.x = -0.5;
  const scene = new Scene();
  scene.add(mesh);
  resolveWorldTransforms(scene);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 1,
    far: 5,
  });
  camera.position.z = 2;
  const source = new RenderTarget({ width: 4, height: 2, depthTexture: true }),
    output = new RenderTarget({ width: 4, height: 2 });
  const b = new ShaderGraphBuilder("screen");
  const result = sampleDepthCompare(b, b.uniform("refDepth", "float"), {
    uv: b.uv().add([0.125, 0]),
    comparison: greater ? ">" : "<=",
    filter: linear ? "linear" : "nearest",
  });
  b.output.color = b.vec4(result, result, result, 1);
  const graph = b.graph();
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 1, 5);
  rc.position.z = 2;
  const rs = new T.Scene(),
    rg = new T.PlaneGeometry(1, 2),
    rm = new T.MeshBasicMaterial(),
    front = new T.Mesh(rg, rm);
  front.position.x = -0.5;
  rs.add(front);
  const rt = new T.RenderTarget(4, 2),
    ro = new T.RenderTarget(4, 2);
  const depth = new T.DepthTexture(4, 2, T.UnsignedIntType);
  depth.compareFunction = greater ? T.GreaterCompare : T.LessEqualCompare;
  depth.magFilter = depth.minFilter = linear ? T.LinearFilter : T.NearestFilter;
  rt.depthTexture = depth;
  ro.texture.colorSpace = T.NoColorSpace;
  const quad = new T.PlaneGeometry(2, 2),
    mat = new T.MeshBasicNodeMaterial(),
    pass = new T.Scene(),
    refDepth = uniform(0);
  const coord = uv().add(vec2(0.125, 0));
  const test = gpu
    ? wgslFn(`fn compareDepth(image: texture_depth_2d, state: sampler_comparison, coord: vec2f, referenceDepth: f32) -> f32 {
        return textureSampleCompareLevel(image, state, coord, referenceDepth);
      }`)({
        image: texture(depth),
        state: samplerComparison(depth),
        coord,
        referenceDepth: refDepth,
      })
    : texture(depth, coord).compare(refDepth).x;
  const visibility = test as ReturnType<typeof float>;
  mat.fragmentNode = vec4(visibility, visibility, visibility, 1);
  pass.add(new T.Mesh(quad, mat));
  try {
    native.render(scene, [createFullscreenViewport(camera)], undefined, source);
    ref.setRenderTarget(rt);
    ref.render(rs, rc);
    const frames = [];
    for (const value of [0, 0.5, 1]) {
      native.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target: output,
        effect: {
          kind: "graph",
          graph,
          sourceDepth: true,
          uniforms: { refDepth: value },
        },
      });
      refDepth.value = value;
      ref.setRenderTarget(ro);
      ref.render(pass, rc);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(output))],
        expected: Array.from(
          await ref.readRenderTargetPixelsAsync(ro, 0, 0, 4, 2),
        ),
      });
    }
    return frames;
  } finally {
    for (const resource of [
      source,
      output,
      material,
      geometry,
      native,
      rg,
      rm,
      quad,
      mat,
      rt,
      ro,
      depth,
    ])
      resource.dispose();
    await ref.dispose();
  }
}
declare global {
  interface Window {
    depthCompareProbe: typeof probe;
  }
}
window.depthCompareProbe = probe;
document.body.dataset.depthCompare = "ready";
