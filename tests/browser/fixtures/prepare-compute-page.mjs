import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/prepare-compute-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.prepareComputeProbe = async () => {
  const r187 = recorded.inOrder("page");
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const initial = Uint32Array.of(7, 11, 23, 31);
  const buffer = native.createComputeBuffer({ data: initial });
  const nativePass = (op) => ({
    shader: `@group(0) @binding(0) var<storage,read_write> values:array<u32>;
  @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id:vec3u){values[id.x] ${op};}`,
    bindings: [buffer],
    workgroups: [4, 1, 1],
  });
  const add = nativePass("+= 3u"),
    mul = nativePass("*= 2u");
  const events = [],
    frames = [];
  const read = async () => ({
    native: Array.from(new Uint32Array(await native.readComputeBuffer(buffer))),
    ref: r187("values"),
  });
  try {
    const prepare = async () => {
      await native.prepareCompute([add, mul, add], (done, total) =>
        events.push([done, total]),
      );
    };
    await prepare();
    frames.push(await read());
    native.computeBatch([add, mul, add]);
    frames.push(await read());
    await prepare();
    frames.push(await read());
    native.compute(mul);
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
    return {
      frames,
      events,
      refEvents: r187("events"),
      rejected,
    };
  } finally {
    buffer.dispose();
    native.dispose();
  }
};
document.body.dataset.prepareCompute = "ready";
