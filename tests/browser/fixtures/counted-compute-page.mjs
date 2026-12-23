import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/counted-compute-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.countedComputeProbe = async () => {
  const r187 = recorded.inOrder("page");
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const results = [];
  try {
    for (const [size, counts] of [
      [
        [4, 2, 2],
        [0, 1, 19, 3, 32, 9],
      ],
      [[1], [65538, 65535, 0]],
    ]) {
      const capacity = Math.max(...counts) + 8;
      const expected = new Uint32Array(capacity);
      const output = native.createComputeBuffer({ size: capacity * 4 });
      let nativeInits = 0;
      const kernel = native.createCountedComputeKernel({
        onInit: () => {
          nativeInits++;
        },
        shader: `@group(0) @binding(0) var<storage,read_write> output:array<u32>;
        fn computeInvocation(index:u32,id:vec3u) {
          output[index] += 1u + id.x + 3u * id.y + 7u * id.z;
        }`,
        bindings: [output],
        workgroupSize: size,
      });
      try {
        if (size.length === 3) {
          await kernel.prepare();
        }
        const beforeFirstDispatch = [nativeInits, r187("initializations")];
        for (const count of counts) {
          kernel.dispatch(count);
          const result = new Uint32Array(
            await native.readComputeBuffer(output),
          );
          const [sx, sy = 1, sz = 1] = size;
          const groups = Math.ceil(count / (sx * sy * sz));
          const cap =
            native.nativeDevice.limits.maxComputeWorkgroupsPerDimension;
          const width = sx * Math.min(groups, cap);
          const height = sy * Math.max(1, Math.ceil(groups / cap));
          for (let i = 0; i < count; i++) {
            const row = Math.floor(i / width);
            expected[i] +=
              1 +
              (i % width) +
              3 * (row % height) +
              7 * Math.floor(row / height);
          }
          // r187 wrote the same expected values when this was recorded.
          const referenceMismatch = r187("mismatch");
          results.push({
            count,
            capacity,
            beforeFirstDispatch,
            initializations: [nativeInits, r187("initializations")],
            nativeMismatch: result.findIndex((v, i) => v !== expected[i]),
            referenceMismatch,
          });
        }
      } finally {
        kernel.dispose();
        output.dispose();
      }
    }
    return results;
  } finally {
    native.dispose();
  }
};
document.body.dataset.countedCompute = "ready";
