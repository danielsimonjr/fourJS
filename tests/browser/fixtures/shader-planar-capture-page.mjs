import { planeGeometry } from "@fourjs/geometry";
import { ShaderGraphBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import { PerspectiveCamera, Scene } from "@fourjs/scene";
import { PlanarSurface } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-planar-capture-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.shaderPlanarCaptureProbe = async function (gpu) {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const geometry = planeGeometry({ width: 2, height: 12 });
  const scene = new Scene();
  const surface = new PlanarSurface(geometry, {
    mode: "reflection",
    depthTexture: true,
  });
  scene.add(surface);
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 2,
    aspect: 1,
    near: 0.5,
    far: 30,
  });
  const materials = [];
  for (const [x, z, red, green] of [
    [-2, 2, 1, 0],
    [1.5, 3, 0, 1],
    [0, -1, 1, 1],
  ]) {
    const mat = new UnlitMaterial({
      color: [red, green, 0, 1],
      side: "double",
    });
    const mesh = new Mesh(geometry, mat);
    mesh.position.set(x, 0, z);
    scene.add(mesh);
    materials.push(mat);
  }
  const b = new ShaderGraphBuilder("screen"),
    color = b.sampler("source"),
    depth = b.sampler("sourceDepth").swizzle("x");
  b.output.color = b.vec4(color.swizzle("xy"), depth.compare("<", 0.999), 1);
  const graph = b.graph(),
    frames = [];
  try {
    for (const [size, eye] of [
      [24, 0],
      [31, 0.65],
    ]) {
      native.resize(size, size);
      surface.resizeCapture(size, size, 0.5);
      camera.position.set(eye, 0, 4);
      if (!surface.capture(native, scene, camera))
        throw new Error("Missing mirror capture");
      const refSize = r187("mirror size");
      const w = surface.target.width,
        h = surface.target.height;
      if (w !== refSize[0] || h !== refSize[1])
        throw new Error("Mirror size mismatch");
      const output = new RenderTarget({ width: w, height: h, depth: false });
      try {
        native.renderEffect({
          kind: "effect",
          source: surface.target.colorTexture,
          target: output,
          effect: { kind: "graph", graph, sourceDepth: true },
        });
        frames.push({
          width: w,
          height: h,
          actual: [...new Uint8Array(await native.readPixels(output))],
          expected: r187("mirror"),
        });
      } finally {
        output.dispose();
      }
    }
    return frames;
  } finally {
    surface.dispose();
    geometry.dispose();
    for (const m of materials) m.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderPlanar = "ready";
