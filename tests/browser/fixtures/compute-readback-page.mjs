import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/compute-readback-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const words = (buffer) => Array.from(new Uint32Array(buffer));

window.computeReadbackProbe = async () => {
  const r187 = recorded.inOrder("page");
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const initial = Uint32Array.from(
    { length: 12 },
    (_, i) => 0xfffffff0 + 17 * i,
  );
  const source = native.createComputeBuffer({ data: initial });
  const nativePass = {
    shader: `@group(0) @binding(0) var<storage, read_write> data: array<u32>;
      @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id: vec3u) {
        data[id.x] += id.x * 3u + 1u;
      }`,
    bindings: [source],
    workgroups: [initial.length, 1, 1],
  };
  const nativeTarget = new Uint32Array(6).fill(0xdecafbad).buffer;
  const handle = native.createReadbackBuffer(24);
  const frames = [];
  try {
    for (let frame = 0; frame < 2; frame++) {
      native.compute(nativePass);
      const full = await native.readComputeBuffer(source);
      const suffix = await native.readComputeBuffer(source, { byteOffset: 32 });
      const target = await native.readComputeBuffer(source, {
        byteOffset: 4,
        byteLength: 12,
        target: nativeTarget,
      });
      const offset = frame === 0 ? 8 : 40;
      const length = frame === 0 ? 24 : 8;
      const mapped = await native.readComputeBuffer(source, {
        byteOffset: offset,
        byteLength: length,
        target: handle,
      });
      const [busy] = await Promise.allSettled([
        native.readComputeBuffer(source, { byteLength: 4, target: handle }),
      ]);
      const actual = {
        full: words(full),
        suffix: words(suffix),
        target: words(target),
        targetIdentity: target === nativeTarget,
        mapped: words(mapped),
        mappedIdentity: mapped === handle.buffer,
        busy: busy.status,
      };
      handle.release();
      const expected = r187("frame");
      frames.push({
        actual: {
          ...actual,
          released: handle.buffer === null,
          detached: mapped.byteLength,
        },
        expected,
      });
    }
    return frames;
  } finally {
    handle.dispose();
    source.dispose();
    native.dispose();
  }
};
document.body.dataset.computeReadback = "ready";
