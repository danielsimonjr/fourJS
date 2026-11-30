import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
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
import { textureLoad, uniform, uv, ivec2, int } from "three/tsl";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await reference.init();
  const geometry = planeGeometry({ width: 2, height: 2 });
  const data = Uint8Array.from({ length: 4 * 4 * 4 }, (_, i) => {
    const pixel = Math.floor(i / 4);
    return [pixel * 8, Math.floor(pixel / 4) * 64, 240 - pixel * 8, 255][i % 4];
  });
  const map = new Texture({
    width: 4,
    height: 4,
    data,
    filter: "linear",
    mipmaps: true,
  });
  const graph = new NodeMaterialBuilder();
  const level = graph.uniform("mip", "float");
  const x = graph
    .uv()
    .swizzle("x")
    .multiply(4)
    .floor()
    .divide(graph.constant(2).pow(level));
  graph.output.color = graph.loadTexel(
    "map",
    graph.vec2(x, level.compare("==", 0).choose(2, 0)),
    level,
  );
  const a = graph.build({ textures: { map } });
  const scene = new Scene();
  scene.add(new Mesh(geometry, a));
  resolveWorldTransforms(scene);
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.z = 2;
  const target = new RenderTarget({ width: 4, height: 1 });
  const view = createFullscreenViewport(c);
  const rg = new T.PlaneGeometry(2, 2),
    ra = new T.MeshBasicNodeMaterial();
  const mip = uniform(0);
  const rm = new T.DataTexture(data, 4, 4);
  rm.generateMipmaps = true;
  rm.magFilter = T.LinearFilter;
  rm.minFilter = T.LinearMipmapLinearFilter;
  rm.needsUpdate = true;
  ra.fragmentNode = textureLoad(
    rm,
    ivec2(
      int(uv().x.mul(4).floor().div(mip.exp2())),
      int(mip.equal(0).select(2, 0)),
    ),
    int(mip),
  );
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  rs.add(new T.Mesh(rg, ra));
  const rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const frames = [];
  try {
    for (const value of [0, 1, 2]) {
      mip.value = value;
      a.setUniform("mip", value);
      native.render(scene, [view], undefined, target);
      reference.setRenderTarget(rt);
      reference.render(rs, rc);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(target))],
        expected: Array.from(
          await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1),
        ),
      });
    }
    return frames;
  } finally {
    a.dispose();
    map.dispose();
    geometry.dispose();
    target.dispose();
    native.dispose();
    ra.dispose();
    rm.dispose();
    rg.dispose();
    rt.dispose();
    await reference.dispose();
  }
}
declare global {
  interface Window {
    texelLoadProbe: typeof probe;
  }
}
window.texelLoadProbe = probe;
document.body.dataset.texelLoad = "ready";
