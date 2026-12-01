import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { StorageBufferAttribute, WebGPURenderer } from "three/webgpu";
import { Fn, globalId, instanceIndex, storage, uint } from "three/tsl";

window.countedComputeProbe = async () => {
  const native = new WebgpuRenderer();
  const three = new WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await native.initialize({ canvas: document.createElement("canvas") });
  await three.init();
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
      let nativeInits = 0,
        referenceInits = 0;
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
      const refOutput = new StorageBufferAttribute(
        new Uint32Array(capacity),
        1,
      );
      const values = storage(refOutput, "uint", capacity);
      const refKernel = Fn(() => {
        values.element(instanceIndex).addAssign(
          uint(1)
            .add(globalId.x)
            .add(globalId.y.mul(uint(3)))
            .add(globalId.z.mul(uint(7))),
        );
      })()
        .compute(counts[0], [...size])
        .onInit(() => {
          referenceInits++;
        });
      try {
        if (size.length === 3) {
          await Promise.all([
            kernel.prepare(),
            three.compileComputeAsync(refKernel),
          ]);
        }
        const beforeFirstDispatch = [nativeInits, referenceInits];
        for (const count of counts) {
          kernel.dispatch(count);
          refKernel.count = count;
          three.compute(refKernel);
          const result = new Uint32Array(
            await native.readComputeBuffer(output),
          );
          const reference = new Uint32Array(
            await three.getArrayBufferAsync(refOutput),
          );
          const [sx, sy = 1, sz = 1] = size;
          const groups = Math.ceil(count / (sx * sy * sz));
          const cap =
            three.backend.device.limits.maxComputeWorkgroupsPerDimension;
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
          results.push({
            count,
            capacity,
            beforeFirstDispatch,
            initializations: [nativeInits, referenceInits],
            nativeMismatch: result.findIndex((v, i) => v !== expected[i]),
            referenceMismatch: reference.findIndex((v, i) => v !== expected[i]),
          });
        }
      } finally {
        kernel.dispose();
        output.dispose();
        refKernel.dispose();
      }
    }
    return results;
  } finally {
    native.dispose();
    three.dispose();
  }
};
document.body.dataset.countedCompute = "ready";
