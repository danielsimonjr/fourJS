import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { StorageBufferAttribute, WebGPURenderer } from "three/webgpu";
import { Fn, instanceIndex, storage, uint } from "three/tsl";
window.prepareComputeProbe = async () => {
  const native = new WebgpuRenderer(),
    ref = new WebGPURenderer({ canvas: document.createElement("canvas") });
  await native.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
  const initial = Uint32Array.of(7, 11, 23, 31);
  const buffer = native.createComputeBuffer({ data: initial }),
    attr = new StorageBufferAttribute(initial.slice(), 1);
  const values = storage(attr, "uint", 4);
  const plus = Fn(() => {
    values.element(instanceIndex).addAssign(uint(3));
  })().compute(4, [1]);
  const times = Fn(() => {
    values.element(instanceIndex).mulAssign(uint(2));
  })().compute(4, [1]);
  const nativePass = (op) => ({
    shader: `@group(0) @binding(0) var<storage,read_write> values:array<u32>;
  @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id:vec3u){values[id.x] ${op};}`,
    bindings: [buffer],
    workgroups: [4, 1, 1],
  });
  const add = nativePass("+= 3u"),
    mul = nativePass("*= 2u");
  const events = [],
    refEvents = [],
    frames = [];
  const read = async () => ({
    native: Array.from(new Uint32Array(await native.readComputeBuffer(buffer))),
    ref: Array.from(new Uint32Array(await ref.getArrayBufferAsync(attr))),
  });
  try {
    const prepare = () =>
      Promise.all([
        native.prepareCompute([add, mul, add], (done, total) =>
          events.push([done, total]),
        ),
        ref.compileComputeAsync([plus, times, plus], (e) =>
          refEvents.push([e.loaded, e.total]),
        ),
      ]);
    await prepare();
    frames.push(await read());
    native.computeBatch([add, mul, add]);
    ref.compute([plus, times, plus]);
    frames.push(await read());
    await prepare();
    frames.push(await read());
    native.compute(mul);
    ref.compute(times);
    frames.push(await read());
    let rejected = false;
    try {
      await native.prepareCompute([
        { ...add, shader: "@compute this is invalid WGSL" },
      ]);
    } catch {
      rejected = true;
    }
    await native.prepareCompute([], () => {
      throw Error("empty batch emitted progress");
    });
    return { frames, events, refEvents, rejected };
  } finally {
    buffer.dispose();
    plus.dispose();
    times.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.prepareCompute = "ready";
