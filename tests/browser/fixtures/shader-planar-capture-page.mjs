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
import * as T from "three/webgpu";
import { reflector, texture, uv, vec4 } from "three/tsl";

window.shaderPlanarCaptureProbe = async function (gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const geometry = planeGeometry({ width: 2, height: 12 }),
    tg = new T.PlaneGeometry(2, 12);
  const scene = new Scene(),
    reference = new T.Scene();
  const surface = new PlanarSurface(geometry, {
    mode: "reflection",
    depthTexture: true,
  });
  scene.add(surface);
  const anchor = new T.Object3D();
  reference.add(anchor);
  const upstream = reflector({
    target: anchor,
    depth: true,
    resolutionScale: 0.5,
    bounces: false,
  });
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 2,
      aspect: 1,
      near: 0.5,
      far: 30,
    }),
    tc = new T.PerspectiveCamera(90, 1, 0.5, 30);
  const materials = [],
    refMaterials = [];
  for (const [x, z, red, green] of [
    [-2, 2, 1, 0],
    [1.5, 3, 0, 1],
    [0, -1, 1, 1],
  ]) {
    const mat = new UnlitMaterial({
      color: [red, green, 0, 1],
      side: "double",
    });
    const tm = new T.MeshBasicNodeMaterial({
      color: new T.Color(red, green, 0),
      side: T.DoubleSide,
    });
    const mesh = new Mesh(geometry, mat),
      tmesh = new T.Mesh(tg, tm);
    mesh.position.set(x, 0, z);
    tmesh.position.set(x, 0, z);
    scene.add(mesh);
    reference.add(tmesh);
    materials.push(mat);
    refMaterials.push(tm);
  }
  const b = new ShaderGraphBuilder("screen"),
    color = b.sampler("source"),
    depth = b.sampler("sourceDepth").swizzle("x");
  b.output.color = b.vec4(color.swizzle("xy"), depth.compare("<", 0.999), 1);
  const graph = b.graph(),
    frames = [];
  const shader = new T.MeshBasicNodeMaterial();
  const quad = new T.QuadMesh(shader);
  try {
    for (const [size, eye] of [
      [24, 0],
      [31, 0.65],
    ]) {
      native.resize(size, size);
      ref.setSize(size, size);
      surface.resizeCapture(size, size, 0.5);
      camera.position.set(eye, 0, 4);
      tc.position.set(eye, 0, 4);
      if (!surface.capture(native, scene, camera))
        throw new Error("Missing mirror capture");
      reference.updateMatrixWorld(true);
      tc.updateMatrixWorld(true);
      tc.coordinateSystem = ref.coordinateSystem;
      tc.updateProjectionMatrix();
      upstream.reflector.updateBefore({
        renderer: ref,
        camera: tc,
        scene: reference,
        material: shader,
      });
      const refTarget = upstream.reflector.getRenderTarget(
        upstream.reflector.getVirtualCamera(tc),
      );
      const w = surface.target.width,
        h = surface.target.height;
      if (w !== refTarget.width || h !== refTarget.height)
        throw new Error("Mirror size mismatch");
      const output = new RenderTarget({ width: w, height: h, depth: false }),
        rt = new T.RenderTarget(w, h);
      try {
        native.renderEffect({
          kind: "effect",
          source: surface.target.colorTexture,
          target: output,
          effect: { kind: "graph", graph, sourceDepth: true },
        });
        shader.fragmentNode = vec4(
          texture(upstream.value, uv()).rg,
          texture(upstream.getDepthNode().value, uv())
            .r.lessThan(0.999)
            .select(1, 0),
          1,
        );
        shader.needsUpdate = true;
        ref.setRenderTarget(rt);
        quad.render(ref);
        frames.push({
          width: w,
          height: h,
          actual: [...new Uint8Array(await native.readPixels(output))],
          expected: Array.from(
            await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h),
          ),
        });
      } finally {
        ref.setRenderTarget(null);
        output.dispose();
        rt.dispose();
      }
    }
    return frames;
  } finally {
    surface.dispose();
    geometry.dispose();
    tg.dispose();
    for (const m of [...materials, ...refMaterials]) m.dispose();
    shader.dispose();
    upstream.reflector.dispose();
    upstream.dispose();
    native.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderPlanar = "ready";
