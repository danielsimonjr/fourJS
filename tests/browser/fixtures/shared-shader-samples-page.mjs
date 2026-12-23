import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, shaderNodeUseCounts } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  emitShaderGraphGlsl,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
  emitShaderGraphWgsl,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shared-shader-samples-page.json" with { type: "json" };
const recorded = recordedPage(recording);

const sampleCalls = (code) =>
  (code.match(/\b(?:textureLod|textureLoad|textureSampleLevel)\s*\(/g) ?? [])
    .length;

function nativeGraph(mode) {
  const b = new NodeMaterialBuilder();
  const coord = b.uv();
  const first = b.sampler("image", coord).level(0);
  const second = b
    .sampler("image", b.vec2(coord.swizzle("x").oneMinus(), coord.swizzle("y")))
    .level(0);
  if (mode === "forward" || mode === "mirrored") {
    b.define("mirror", mode === "mirrored");
    const selected = b.select("mirror", second, first);
    b.output.color = b.vec4(selected.swizzle("x"), 0.25, 0, 1);
    return { b, ids: [first.nodeId, second.nodeId] };
  }
  const x = first.swizzle("x"),
    y = (mode === "separate" ? second : first).swizzle("y");
  b.output.color = b.vec4(
    mode === "interpolated" ? b.interpolate(x) : x,
    y,
    0,
    1,
  );
  return { b, ids: [first.nodeId, second.nodeId] };
}

window.sharedShaderSamples = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 4, height: 1 });
  const bytes = new Uint8Array([0, 32, 0, 255, 248, 200, 0, 255]);
  const input = new Texture({
    width: 2,
    height: 1,
    data: bytes,
    filter: "nearest",
  });
  const geo = planeGeometry({ width: 2, height: 2 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const view = createFullscreenViewport(camera);
  const frames = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    // The r187 base class of the custom node that each frame was recorded from.
    for (const base of ["Node", "TempNode"])
      for (const mode of [
        "shared",
        "separate",
        "interpolated",
        "forward",
        "mirrored",
      ]) {
        const { b, ids } = nativeGraph(mode);
        const mat = b.build({ textures: { image: input } });
        const mesh = new Mesh(geo, mat);
        scene.add(mesh);
        try {
          resolveWorldTransforms(scene);
          native.render(scene, [view], undefined, target);
          const { defaultBuildStages, expected, ...record } = r187(
            `${base} ${mode}`,
          );
          const counts = shaderNodeUseCounts(mat.graph);
          let vertex, fragment;
          if (gpu) {
            const code = emitShaderGraphWgsl(mat.graph).code;
            const split = code.indexOf("@fragment");
            vertex = code.slice(0, split);
            fragment = code.slice(split);
          } else ({ vertex, fragment } = emitShaderGraphGlsl(mat.graph));
          const stages = {};
          for (const [stage, shader] of Object.entries({ vertex, fragment }))
            stages[stage] = {
              ...record.stages[stage],
              uses: ids.map((id) => counts[stage][id]),
              samples: sampleCalls(shader),
            };
          const actual = Array.from(
            new Uint8Array(await native.readPixels(target)),
          );
          const build = record.build.map((read, i) => {
            const graphNode = mat.graph.nodes[ids[i]];
            return {
              ...read,
              nativeInput:
                graphNode.kind === "texture" &&
                mat.getTexture(graphNode.name) === input,
            };
          });
          frames.push({
            base,
            mode,
            stages,
            defaultBuildStages,
            build,
            actual,
            expected,
          });
        } finally {
          scene.remove(mesh);
          mat.dispose();
        }
      }
    return frames;
  } finally {
    for (const resource of [target, input, geo, native]) resource.dispose();
  }
};
document.body.dataset.sharedShaderSamples = "ready";
