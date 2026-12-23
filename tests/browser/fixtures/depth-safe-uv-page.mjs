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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/depth-safe-uv-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.depthSafeUvProbe = async function (
  gpu,
  reversed = false,
  perspective = false,
) {
  const r187 = recorded.inOrder(
    `${gpu ? "webgpu" : "webgl"} ${reversed} ${perspective}`,
  );
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: reversed,
  });
  const width = 16,
    height = 4;
  const depth = new RenderTarget({ width, height, depthTexture: true });
  const output = new RenderTarget({ width, height, depth: false });
  const camera = perspective
    ? new PerspectiveCamera({
        fieldOfView: Math.PI / 2,
        aspect: 1,
        near: 1,
        far: 9,
      })
    : new OrthographicCamera({ near: 1, far: 9 });
  const scene = new Scene();
  const geometry = planeGeometry({ width: 1, height: 2 });
  const opaque = new UnlitMaterial();
  const obstacle = new Mesh(geometry, opaque);
  scene.add(obstacle);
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
    for (const [x, z] of [
      [-0.5, -2],
      [0.5, -2],
      [0.5, -6],
    ]) {
      const scale = perspective ? -z : 1;
      obstacle.position.set(x * scale, 0, z);
      obstacle.scale.set(scale, scale, 1);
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
      frames.push({
        actual: [...new Uint8Array(await native.readPixels(output))],
        expected: r187("expected"),
      });
    }
    return frames;
  } finally {
    depth.dispose();
    output.dispose();
    geometry.dispose();
    opaque.dispose();
    native.dispose();
  }
};
document.body.dataset.safeUv = "ready";
