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
import * as T from "three/webgpu";
import { float, texture, uv, vec2, vec4, vertexStage } from "three/tsl";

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

function referenceGraph(mode, Base, image) {
  // Node.build handles a reused Node; TempNode also tests its builder's per-stage dependency count.
  class Read extends Base {
    #coordinate;
    phases = [];
    usesAtGeneration = new Map();
    recordPhase(builder) {
      const phase = builder.getBuildStage();
      if (this.phases.at(-1) !== phase) this.phases.push(phase);
    }
    constructor(coord) {
      super("vec4");
      this.#coordinate = coord;
    }
    setup(builder) {
      this.recordPhase(builder);
      return texture(image, this.#coordinate).level(float(0));
    }
    analyze(builder, parent) {
      this.recordPhase(builder);
      super.analyze(builder, parent);
    }
    generate(builder, output) {
      this.recordPhase(builder);
      this.usesAtGeneration.set(
        builder.shaderStage,
        builder.getDataFromNode(this).usageCount,
      );
      return super.generate(builder, output);
    }
  }
  const first = new Read(uv()),
    second = new Read(vec2(uv().x.oneMinus(), uv().y));
  if (mode === "forward" || mode === "mirrored") {
    const selected = mode === "mirrored" ? second : first;
    return { color: vec4(selected.x, 0.25, 0, 1), reads: [first, second] };
  }
  const x = first.x,
    y = (mode === "separate" ? second : first).y;
  return {
    color: vec4(mode === "interpolated" ? vertexStage(x) : x, y, 0, 1),
    reads: [first, second],
  };
}

window.sharedShaderSamples = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const target = new RenderTarget({ width: 4, height: 1 }),
    rt = new T.RenderTarget(4, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const bytes = new Uint8Array([0, 32, 0, 255, 248, 200, 0, 255]);
  const input = new Texture({
    width: 2,
    height: 1,
    data: bytes,
    filter: "nearest",
  });
  const tex = new T.DataTexture(bytes, 2, 1);
  tex.magFilter = tex.minFilter = T.NearestFilter;
  tex.needsUpdate = true;
  const geo = planeGeometry({ width: 2, height: 2 }),
    quad = new T.PlaneGeometry(2, 2);
  const scene = new Scene(),
    refScene = new T.Scene();
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = cam.position.z = 2;
  scene.add(camera);
  const view = createFullscreenViewport(camera);
  let compiled;
  reference.debug.onNodeBuilderCreated = (builder) => {
    compiled = builder;
  };
  const frames = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
    for (const Base of [T.Node, T.TempNode])
      for (const mode of [
        "shared",
        "separate",
        "interpolated",
        "forward",
        "mirrored",
      ]) {
        const { b, ids } = nativeGraph(mode);
        const { color, reads } = referenceGraph(mode, Base, tex);
        const mat = b.build({ textures: { image: input } }),
          refMat = new T.MeshBasicNodeMaterial();
        refMat.fragmentNode = color;
        const mesh = new Mesh(geo, mat),
          refMesh = new T.Mesh(quad, refMat);
        scene.add(mesh);
        refScene.add(refMesh);
        try {
          resolveWorldTransforms(scene);
          native.render(scene, [view], undefined, target);
          reference.render(refScene, cam);
          const counts = shaderNodeUseCounts(mat.graph);
          let vertex, fragment;
          if (gpu) {
            const code = emitShaderGraphWgsl(mat.graph).code;
            const split = code.indexOf("@fragment");
            vertex = code.slice(0, split);
            fragment = code.slice(split);
          } else ({ vertex, fragment } = emitShaderGraphGlsl(mat.graph));
          const stages = {};
          for (const stage of T.defaultShaderStages) {
            // Read the actual counters from the material's completed r187 builder.
            const data = reads.map((node) =>
              compiled.getDataFromNode(node, stage),
            );
            const refs = data.map((record) => record.usageCount ?? 0);
            const isVertex = stage === T.NodeShaderStage.VERTEX;
            const shader = isVertex
              ? compiled.vertexShader
              : compiled.fragmentShader;
            const cached = data.map(
              (record) =>
                !!record.propertyName && shader.includes(record.propertyName),
            );
            stages[stage] = {
              uses: ids.map((id) => counts[stage][id]),
              refs,
              cached,
              samples: sampleCalls(isVertex ? vertex : fragment),
              referenceSamples: sampleCalls(shader),
            };
          }
          const actual = Array.from(
            new Uint8Array(await native.readPixels(target)),
          );
          const expected = Array.from(
            (await reference.readRenderTargetPixelsAsync(rt, 0, 0, 4, 1)).slice(
              0,
              16,
            ),
          );
          const build = reads.map((read, i) => {
            const graphNode = mat.graph.nodes[ids[i]];
            const setup = compiled.getNodeProperties(read).outputNode;
            return {
              phases: read.phases,
              generatedUses: [
                read.usesAtGeneration.get("vertex") ?? 0,
                read.usesAtGeneration.get("fragment") ?? 0,
              ],
              referenceInput: setup?.value === tex,
              nativeInput:
                graphNode.kind === "texture" &&
                mat.getTexture(graphNode.name) === input,
            };
          });
          frames.push({
            base: Base.type,
            mode,
            stages,
            defaultBuildStages: T.defaultBuildStages,
            build,
            actual,
            expected,
          });
        } finally {
          scene.remove(mesh);
          refScene.remove(refMesh);
          mat.dispose();
          refMat.dispose();
        }
      }
    return frames;
  } finally {
    for (const resource of [target, rt, input, tex, geo, quad, native])
      resource.dispose();
    await reference.dispose();
  }
};
document.body.dataset.sharedShaderSamples = "ready";
