import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterial,
  NodeMaterialBuilder,
  ShaderStorageBuffer,
  type ShaderGraph,
} from "@fourjs/materials";
import { Mesh, RenderTarget, createRenderStatistics } from "@fourjs/render";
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
  Fn,
  Loop,
  If,
  Break,
  Return,
  select,
  int,
  storage,
  attributeArray,
  instanceIndex,
  positionLocal,
  float,
  vec4,
  vec3,
  uv,
  uniform,
} from "three/tsl";

async function probe(
  triples = false,
  prefix = false,
  search = false,
  returnGraph?: ShaderGraph,
  stageFlow = false,
) {
  registerWebgpuNodeMaterialPipeline();
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await reference.init();
  const builders: Partial<
    Record<"vertexShader" | "fragmentShader" | "computeShader", string>
  >[] = [];
  if (stageFlow) {
    reference.setClearColor(0, 1);
    reference.debug.onNodeBuilderCreated = (builder) => {
      builders.push(builder as (typeof builders)[number]);
    };
  }
  const width = 4,
    rt = new T.RenderTarget(width, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const type = triples ? "vec3" : "vec4";
  const widthPerElement = triples ? 3 : 4;
  const initial = Float32Array.from(
    { length: width * widthPerElement },
    (_, i) => (i % widthPerElement === 3 ? 1 : (1 + ((i * 3) % 13)) / 16),
  );
  const s = triples
    ? attributeArray(initial, "vec3")
    : attributeArray(width, "vec4");
  const a = s.value,
    phase = uniform(0);
  if (!triples) a.array.set(initial);
  const kernel = Fn(() => {
    const x = float(instanceIndex).div(4);
    s.element(instanceIndex).assign(
      triples
        ? vec3(x, phase, float(1).sub(x))
        : vec4(x, phase, float(1).sub(x), 1),
    );
    if (returnGraph) {
      If(instanceIndex.equal(0), () => {
        Return();
      });
      If(x.lessThan(phase), () => {
        s.element(instanceIndex).assign(vec4(phase, x, 0, 1));
        Return();
      });
      s.element(instanceIndex).assign(vec4(0, x, phase, 1));
    }
  })().compute(4);
  const rm = new T.MeshBasicNodeMaterial();
  const sampled = (
    triples
      ? new T.StorageBufferNode<"vec3">(a, "vec3", 4)
      : storage(a, "vec4", 4)
  )
    .toReadOnly()
    .element(uv().x.mul(4).floor().toUint());
  rm.fragmentNode = triples ? vec4(sampled.xyz, 1) : sampled;
  if (prefix) {
    const input = storage(a, "vec4", 4).toReadOnly();
    rm.fragmentNode = Fn(() => {
      const sum = vec4(0).toVar();
      const end = int(uv().x.mul(8).sub(1.5).clamp(0, 4));
      Loop(end, ({ i }) => {
        sum.addAssign(input.element(i));
      });
      return vec4(sum.xyz.mul(0.25), 1);
    })();
  }
  if (search) {
    const input = storage(a, "vec4", 4).toReadOnly();
    rm.fragmentNode = Fn(() => {
      const cell = uv().x.mul(4).floor();
      const x = select(cell.equal(0), float(0), cell.add(1).mul(0.25));
      const value = select(
        cell.equal(3),
        vec4(1),
        vec4(x, 0.25, float(1).sub(x), 1),
      );
      const found = float(-1).toVar();
      Loop(4, ({ i }) => {
        If(input.element(i).equal(value).all(), () => {
          found.assign(float(i));
          Break();
        });
      });
      return vec4(found.add(1).mul(0.25), 0, 0, 1);
    })();
  }
  const rg = new T.PlaneGeometry(2, 2),
    rs = new T.Scene(),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  rs.add(new T.Mesh(rg, rm));
  const ng = planeGeometry({ width: 2, height: 2 }),
    ns = new Scene(),
    nc = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  nc.position.z = 2;
  const nt = new RenderTarget({ width, height: 1 }),
    b = new NodeMaterialBuilder();
  const sample = b.storage("colors", type, 4, b.uv().swizzle("x").multiply(4));
  b.output.color = triples ? b.vec4(sample, 1) : sample;
  if (prefix) {
    const end = b.uv().swizzle("x").multiply(8).subtract(1.5);
    const sum = b.sumStorage("colors", "vec4", 4, end);
    b.output.color = b.vec4(sum.swizzle("xyz").multiply(0.25), 1);
  }
  if (search) {
    const cell = b.uv().swizzle("x").multiply(4).floor();
    const x = cell.compare("==", 0).choose(0, cell.add(1).multiply(0.25));
    const value = cell
      .compare("==", 3)
      .choose([1, 1, 1, 1], b.vec4(x, 0.25, b.constant(1).subtract(x), 1));
    const found = b.findStorage("colors", "vec4", 4, value);
    b.output.color = b.vec4(found.add(1).multiply(0.25), 0, 0, 1);
  }
  if (stageFlow) {
    // The bounded native index clamps to element zero on both phases.
    const shift = b
      .storage("colors", "vec4", 4, -2)
      .swizzle("y")
      .subtract(0.5)
      .multiply(2);
    b.output.positionOffset = b.vec3(shift, 0, 0);
    const read = storage(a, "vec4", 4).toReadOnly().element(0);
    rm.positionNode = positionLocal.add(vec3(read.y.sub(0.5).mul(2), 0, 0));
  }
  const material = b.build(),
    cpu = new ShaderStorageBuffer(type, 4);
  cpu.data.fill(1);
  material.setStorage("colors", cpu);
  ns.add(new Mesh(ng, material));
  resolveWorldTransforms(ns);
  const buffer = native.createComputeBuffer({ size: 64 }),
    params = native.createComputeBuffer({ size: 4 });
  const detach = buffer.bindNodeStorage(material, "colors");
  const view = createFullscreenViewport(nc);
  if (stageFlow) view.clearColor = [0, 0, 0, 1];
  const draw = async () => {
    native.render(ns, [view], undefined, nt);
    return [...new Uint8Array(await native.readPixels(nt))];
  };
  const compare = async () => {
    reference.setRenderTarget(rt);
    reference.render(rs, rc);
    const expected = await reference.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      width,
      1,
    );
    return {
      actual: await draw(),
      expected: Array.from(expected).slice(0, 16),
    };
  };
  const compiled =
    returnGraph && new NodeMaterial({ ...returnGraph, domain: "surface" });
  const compiledScene = new Scene();
  if (compiled) {
    compiledScene.add(new Mesh(ng, compiled));
    resolveWorldTransforms(compiledScene);
    compiled.setUniform("iResolution", [4, 1]);
  }
  const frames = [];
  try {
    const padded = new Float32Array(16);
    for (let i = 0; i < width; i++)
      padded.set(
        initial.subarray(i * widthPerElement, (i + 1) * widthPerElement),
        i * 4,
      );
    if (!stageFlow) native.writeComputeBuffer(buffer, padded);
    const initialized =
      !stageFlow && !prefix && !search ? await compare() : undefined;
    for (const v of [0.25, 0.75]) {
      native.writeComputeBuffer(params, new Float32Array([v]));
      native.compute({
        shader: `@group(0) @binding(0) var<storage, read_write> colors:array<${type}<f32>>;
       @group(0) @binding(1) var<storage, read> phase:array<f32>;
       @compute @workgroup_size(4) fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let x=f32(id.x)/4.0;colors[id.x]=${type}<f32>(x,phase[0],1.0-x${triples ? "" : ",1.0"});
       ${returnGraph ? `if(id.x==0u){return;} if(x<phase[0]){colors[id.x]=vec4f(phase[0],x,0.0,1.0);return;} colors[id.x]=vec4f(0.0,x,phase[0],1.0);` : ""}
       }`,
        bindings: [buffer, { buffer: params, access: "read-only" }],
        workgroups: [1, 1, 1],
      });
      phase.value = v;
      await reference.computeAsync(kernel);
      let translated: number[] | undefined;
      if (compiled) {
        compiled.setUniform("phase", v);
        native.render(
          compiledScene,
          [createFullscreenViewport(nc)],
          undefined,
          nt,
        );
        translated = [...new Uint8Array(await native.readPixels(nt))];
      }
      frames.push({ ...(await compare()), translated });
    }
    detach();
    const fallback = await draw();
    if (triples) {
      cpu.data.set([1, 0, 0, 0, 1, 0, 0, 0, 1, 0.25, 0.5, 0.75]);
      cpu.markUpdated();
    }
    return {
      stages: stageFlow
        ? T.shaderStages.filter((stage) =>
            builders.some((builder) => {
              const shader = builder[`${stage}Shader`];
              return (
                shader?.includes("var<storage") && shader.includes("@" + stage)
              );
            }),
          )
        : [],
      initialized,
      frames,
      fallback,
      edited: triples ? await draw() : fallback,
    };
  } finally {
    detach();
    compiled?.dispose();
    for (const resource of [
      buffer,
      params,
      material,
      cpu,
      ng,
      nt,
      native,
      kernel,
      rm,
      rt,
      rg,
    ])
      resource.dispose();
    await reference.dispose();
  }
}
async function webglStageStorage() {
  registerNodeMaterialPipeline();
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const b = new NodeMaterialBuilder();
  b.output.positionOffset = b.storage("offset", "vec3", 1, 0);
  b.output.color = b.vec4(1, 1, 1, 1);
  const buffer = new ShaderStorageBuffer("vec3", 1),
    mat = b.build();
  mat.setStorage("offset", buffer);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    target = new RenderTarget({ width: 2, height: 1 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const scene = new Scene();
  scene.add(camera, new Mesh(geometry, mat));
  const view = createFullscreenViewport(camera);
  view.clearColor = [1, 0, 0, 1];
  const stats = createRenderStatistics();
  renderer.statistics = stats;
  try {
    resolveWorldTransforms(scene);
    renderer.render(scene, [view], undefined, target);
    return {
      draws: stats.drawCalls,
      pixels: [...new Uint8Array(await renderer.readPixels(target))],
    };
  } finally {
    for (const value of [buffer, mat, geometry, target, renderer])
      value.dispose();
  }
}

declare global {
  interface Window {
    computedStorageProbe: typeof probe;
    webglStageStorage: typeof webglStageStorage;
  }
}
window.computedStorageProbe = probe;
window.webglStageStorage = webglStageStorage;
document.body.dataset.computedStorage = "ready";
