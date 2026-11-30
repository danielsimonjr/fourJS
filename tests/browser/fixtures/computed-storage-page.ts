import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderStorageBuffer } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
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
  storage,
  instanceIndex,
  float,
  vec4,
  uv,
  uniform,
} from "three/tsl";

async function probe() {
  registerWebgpuNodeMaterialPipeline();
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await reference.init();
  const width = 4,
    rt = new T.RenderTarget(width, 1);
  rt.texture.colorSpace = T.NoColorSpace;
  const a = new T.StorageBufferAttribute(4, 4),
    s = storage(a, "vec4", 4),
    phase = uniform(0);
  const kernel = Fn(() => {
    const x = float(instanceIndex).div(4);
    s.element(instanceIndex).assign(vec4(x, phase, float(1).sub(x), 1));
  })().compute(4);
  const rm = new T.MeshBasicNodeMaterial();
  rm.fragmentNode = storage(a, "vec4", 4)
    .toReadOnly()
    .element(uv().x.mul(4).floor().toUint());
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
  b.output.color = b.storage(
    "colors",
    "vec4",
    4,
    b.uv().swizzle("x").multiply(4),
  );
  const material = b.build(),
    cpu = new ShaderStorageBuffer("vec4", 4);
  cpu.data.fill(1);
  material.setStorage("colors", cpu);
  ns.add(new Mesh(ng, material));
  resolveWorldTransforms(ns);
  const buffer = native.createComputeBuffer({ size: 64 }),
    params = native.createComputeBuffer({ size: 4 });
  const detach = buffer.bindNodeStorage(material, "colors");
  const draw = async () => {
    native.render(ns, [createFullscreenViewport(nc)], undefined, nt);
    return [...new Uint8Array(await native.readPixels(nt))];
  };
  const frames = [];
  try {
    for (const v of [0.25, 0.75]) {
      native.writeComputeBuffer(params, new Float32Array([v]));
      native.compute({
        shader: `@group(0) @binding(0) var<storage, read_write> colors:array<vec4<f32>>;
       @group(0) @binding(1) var<storage, read> phase:array<f32>;
       @compute @workgroup_size(4) fn computeMain(@builtin(global_invocation_id) id:vec3<u32>){let x=f32(id.x)/4.0;colors[id.x]=vec4<f32>(x,phase[0],1.0-x,1.0);}`,
        bindings: [buffer, { buffer: params, access: "read-only" }],
        workgroups: [1, 1, 1],
      });
      phase.value = v;
      await reference.computeAsync(kernel);
      reference.setRenderTarget(rt);
      reference.render(rs, rc);
      const expected = await reference.readRenderTargetPixelsAsync(
        rt,
        0,
        0,
        4,
        1,
      );
      frames.push({
        actual: await draw(),
        expected: Array.from(expected).slice(0, 16),
      });
    }
    detach();
    return { frames, fallback: await draw() };
  } finally {
    detach();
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
declare global {
  interface Window {
    computedStorageProbe: typeof probe;
  }
}
window.computedStorageProbe = probe;
document.body.dataset.computedStorage = "ready";
