import { planeGeometry } from "@fourjs/geometry";
import { MaterialUniformGroup, NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  const geometry = planeGeometry({ width: 0.9, height: 1.5 }),
    target = new RenderTarget({ width: 16, height: 8 });
  const b = new NodeMaterialBuilder();
  b.useUniformBlock();
  b.output.color = b.vec4(b.uniform("tint", "vec3"), 1);
  const a = b.build(),
    c = b.build(),
    g = new MaterialUniformGroup().add("tint", "vec3", [1, 0, 0]);
  g.bind(a);
  const release = g.bind(c);
  const meshes = [a, c].map((m, i) => {
    const node = new Mesh(geometry, m);
    node.position.x = i - 0.5;
    return node;
  });
  scene.add(...meshes, camera);
  resolveWorldTransforms(scene);
  const draw = async () => {
    renderer.render(
      scene,
      [createFullscreenViewport(camera)],
      undefined,
      target,
    );
    const data = new Uint8Array(await renderer.readPixels(target));
    return [4, 12].map((x) =>
      Array.from(data.slice(4 * (4 * 16 + x), 4 * (4 * 16 + x) + 4)),
    );
  };
  try {
    const first = await draw();
    g.set("tint", [0, 1, 0]);
    const second = await draw();
    release();
    g.set("tint", [0, 0, 1]);
    return [first, second, await draw()];
  } finally {
    g.dispose();
    a.dispose();
    c.dispose();
    geometry.dispose();
    target.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    sharedUniformProbe: typeof probe;
  }
}
window.sharedUniformProbe = probe;
document.body.dataset.sharedUniform = "ready";
