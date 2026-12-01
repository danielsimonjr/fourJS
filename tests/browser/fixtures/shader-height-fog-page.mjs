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
import * as T from "three/webgpu";
import {
  fog,
  rangeFogFactor,
  densityFogFactor,
  exponentialHeightFogFactor,
  vec3,
  float,
} from "three/tsl";

window.shaderFogFrames = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const target = new RenderTarget({ width: 3, height: 1 }),
    rt = new T.RenderTarget(3, 1);
  ref.setSize(3, 1);
  ref.setRenderTarget(rt);
  const scene = new Scene(),
    rs = new T.Scene(),
    camera = new OrthographicCamera({
      near: 0.1,
      far: 15,
      left: -3,
      right: 3,
      top: 1,
      bottom: -1,
    }),
    rc = new T.OrthographicCamera(-3, 3, 1, -1, 0.1, 15);
  const view = createFullscreenViewport(camera),
    geo = planeGeometry({ width: 12, height: 12 }),
    rg = new T.PlaneGeometry(12, 12);
  rc.rotation.z = Math.PI / 2;
  camera.rotation.set(...rc.quaternion.toArray());
  scene.add(camera);
  rs.add(rc);
  const frames = [];
  try {
    for (const mode of ["range", "density", "height"]) {
      const b = new NodeMaterialBuilder(),
        rm = new T.MeshBasicNodeMaterial();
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
        mesh = new Mesh(geo, m),
        tm = new T.Mesh(rg, rm);
      setShaderDrawHooks(m, {
        object: createShaderPropertyUpdates({
          uniforms: { modelView: createShaderTransformReader("modelView") },
        }),
      });
      rm.colorNode = vec3(...base.slice(0, 3));
      rm.opacityNode = float(base[3]);
      rm.transparent = true;
      rm.blending = T.NoBlending;
      rm.side = T.DoubleSide;
      m.side = "double";
      rs.fogNode = fog(
        vec3(...tint),
        mode === "range"
          ? rangeFogFactor(1, 5)
          : mode === "density"
            ? densityFogFactor(0.3)
            : exponentialHeightFogFactor(0.3, 0),
      );
      scene.add(mesh);
      rs.add(tm);
      try {
        for (const [cameraZ, cameraY, modelZ, modelY] of [
          [2, 0, 0, 0],
          [4, 0, 0, 1],
          [4, 1, 1, 1],
        ]) {
          camera.position.set(0, cameraY, cameraZ);
          rc.position.set(0, cameraY, cameraZ);
          mesh.position.set(0, modelY, modelZ);
          tm.position.set(0, modelY, modelZ);
          resolveWorldTransforms(scene);
          native.render(scene, [view], undefined, target);
          ref.render(rs, rc);
          frames.push({
            mode,
            depth: cameraZ - modelZ,
            y: cameraY,
            actual: [...new Uint8Array(await native.readPixels(target))],
            reference: [
              ...(await ref.readRenderTargetPixelsAsync(rt, 0, 0, 3, 1)),
            ],
          });
        }
      } finally {
        scene.remove(mesh);
        rs.remove(tm);
        setShaderDrawHooks(m, null);
        m.dispose();
        rm.dispose();
      }
    }
    return frames;
  } finally {
    geo.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
};
document.body.dataset.heightFog = "ready";
