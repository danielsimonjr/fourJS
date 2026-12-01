import { planeGeometry } from "@fourjs/geometry";
import {
  depthSafeShaderUv,
  ShaderGraphBuilder,
  UnlitMaterial,
} from "@fourjs/materials";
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
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { screenUV, vec2, vec4, viewportSafeUV } from "three/tsl";

window.depthSafeUvProbe = async function (
  gpu,
  reversed = false,
  perspective = false,
) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  const width = 16,
    height = 4;
  const depth = new RenderTarget({ width, height, depthTexture: true });
  const output = new RenderTarget({ width, height, depth: false });
  const targets = [];
  const camera = perspective
    ? new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: 1,
        far: 9,
      })
    : new OrthographicCamera({ near: 1, far: 9 });
  const refCamera = perspective
    ? new T.PerspectiveCamera(90, 1, 1, 9)
    : new T.OrthographicCamera(-1, 1, 1, -1, 1, 9);
  const scene = new Scene(),
    reference = new T.Scene();
  const geometry = planeGeometry({ width: 1, height: 2 }),
    refGeometry = new T.PlaneGeometry(1, 2);
  const opaque = new UnlitMaterial(),
    refOpaque = new T.MeshBasicNodeMaterial();
  const obstacle = new Mesh(geometry, opaque),
    refObstacle = new T.Mesh(refGeometry, refOpaque);
  scene.add(obstacle);
  reference.add(refObstacle);
  const surface = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  const candidate = vec2(screenUV.x.oneMinus(), screenUV.y);
  surface.fragmentNode = vec4(viewportSafeUV(candidate).x, 0.25, 0.75, 1);
  const surfaceGeo = new T.PlaneGeometry(2, 2);
  const refractor = new T.Mesh(surfaceGeo, surface);
  refractor.position.z = -4;
  if (perspective) refractor.scale.set(4, 4, 1);
  refractor.renderOrder = 1;
  reference.add(refractor);
  const b = new ShaderGraphBuilder("screen");
  const uv = b.screenCoordinate().divide(b.screenSize());
  const displaced = b.vec2(
    b.constant(1).subtract(uv.swizzle("x")),
    uv.swizzle("y"),
  );
  // Window depth at z=-4, with near=1 and far=9.
  const surfaceDepth = perspective ? 27 / 32 : 3 / 8;
  const actualUv = depthSafeShaderUv(b, {
    screenUv: uv,
    refractedUv: displaced,
    sampleDepth: (coord) => b.sampler("sourceDepth", coord).swizzle("x"),
    surfaceDepth: native.reversedDepthBuffer ? 1 - surfaceDepth : surfaceDepth,
    reversedDepth: native.reversedDepthBuffer,
  });
  b.output.color = b.vec4(actualUv.swizzle("x"), 0.25, 0.75, 1);
  const graph = b.graph();
  const frames = [];
  try {
    if (native.reversedDepthBuffer !== reversed)
      throw new Error("Requested depth convention unavailable");
    ref.setSize(width, height);
    for (const [x, z] of [
      [-0.5, -2],
      [0.5, -2],
      [0.5, -6],
    ]) {
      const scale = perspective ? -z : 1;
      for (const mesh of [obstacle, refObstacle]) {
        mesh.position.set(x * scale, 0, z);
        mesh.scale.set(scale, scale, 1);
      }
      resolveWorldTransforms(scene);
      native.render(
        scene,
        [createFullscreenViewport(camera)],
        undefined,
        depth,
      );
      native.renderEffect({
        kind: "effect",
        source: depth.colorTexture,
        target: output,
        effect: { kind: "graph", graph, sourceDepth: true },
      });
      // Give each r187 viewport depth copy its own attachment.
      const target = new T.RenderTarget(width, height);
      targets.push(target);
      ref.setRenderTarget(target);
      ref.render(reference, refCamera);
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(output))],
        expected: Array.from(
          await ref.readRenderTargetPixelsAsync(target, 0, 0, width, height),
        ),
      });
    }
    return frames;
  } finally {
    depth.dispose();
    output.dispose();
    geometry.dispose();
    opaque.dispose();
    native.dispose();
    for (const target of targets) target.dispose();
    surfaceGeo.dispose();
    refGeometry.dispose();
    refOpaque.dispose();
    surface.dispose();
    await ref.dispose();
  }
};
document.body.dataset.safeUv = "ready";
