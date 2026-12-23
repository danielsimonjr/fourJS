import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderRangeFogFactor,
  shaderDensityFogFactor,
  shaderExponentialHeightFogFactor,
  shaderFog,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  createShaderPropertyUpdates,
  createShaderTransformReader,
  setShaderDrawHooks,
} from "@fourjs/render";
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-height-fog-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.shaderFogFrames = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 3, height: 1 });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      near: 0.1,
      far: 15,
      left: -3,
      right: 3,
      top: 1,
      bottom: -1,
    });
  const view = createFullscreenViewport(camera),
    geo = planeGeometry({ width: 12, height: 12 });
  camera.rotation.set(...r187("toArray"));
  scene.add(camera);
  const frames = [];
  try {
    for (const mode of ["range", "density", "height"]) {
      const b = new NodeMaterialBuilder();
      const vertex = b.vec4(b.attribute("position"), 1);
      const depth = b
        .interpolate(
          b.uniform("modelView", "mat4").multiply(vertex).swizzle("z"),
        )
        .negate();
      const worldY = b.interpolate(
        b.modelMatrix().multiply(vertex).swizzle("y"),
      );
      const tint = [0.9, 0.75, 0.1],
        base = [0.1, 0.25, 0.7, 0.6];
      const factor =
        mode === "range"
          ? shaderRangeFogFactor(b, 1, 5, depth)
          : mode === "density"
            ? shaderDensityFogFactor(b, 0.3, depth)
            : shaderExponentialHeightFogFactor(b, 0.3, 0, worldY, depth);
      b.output.color = shaderFog(b, base, tint, factor);
      const m = b.build(),
        mesh = new Mesh(geo, m);
      setShaderDrawHooks(m, {
        object: createShaderPropertyUpdates({
          uniforms: { modelView: createShaderTransformReader("modelView") },
        }),
      });
      m.side = "double";
      scene.add(mesh);
      try {
        for (const [cameraZ, cameraY, modelZ, modelY] of [
          [2, 0, 0, 0],
          [4, 0, 0, 1],
          [4, 1, 1, 1],
        ]) {
          camera.position.set(0, cameraY, cameraZ);
          mesh.position.set(0, modelY, modelZ);
          resolveWorldTransforms(scene);
          native.render(scene, [view], undefined, target);
          frames.push({
            mode,
            depth: cameraZ - modelZ,
            y: cameraY,
            actual: [...new Uint8Array(await native.readPixels(target))],
            reference: r187("reference"),
          });
        }
      } finally {
        scene.remove(mesh);
        setShaderDrawHooks(m, null);
        m.dispose();
      }
    }
    return frames;
  } finally {
    geo.dispose();
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.heightFog = "ready";
