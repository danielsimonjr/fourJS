import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  ReadbackBuffer,
  StorageBufferAttribute,
  WebGPURenderer,
} from "three/webgpu";
import { Fn, computeKernel, globalId, storage, uint } from "three/tsl";

const words = (buffer) => Array.from(new Uint32Array(buffer));

window.computeReadbackProbe = async () => {
  const native = new WebgpuRenderer();
  const reference = new WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await native.initialize({ canvas: document.createElement("canvas") });
  await reference.init();
  const initial = Uint32Array.from(
    { length: 12 },
    (_, i) => 0xfffffff0 + 17 * i,
  );
  const source = native.createComputeBuffer({ data: initial });
  const attribute = new StorageBufferAttribute(initial.slice(), 1);
  const values = storage(attribute, "uint", initial.length);
  const compute = computeKernel(
    Fn(() => {
      const index = globalId.x;
      values.element(index).addAssign(index.mul(uint(3)).add(uint(1)));
    })(),
    [1],
  );
  const nativePass = {
    shader: `@group(0) @binding(0) var<storage, read_write> data: array<u32>;
      @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id: vec3u) {
        data[id.x] += id.x * 3u + 1u;
      }`,
    bindings: [source],
    workgroups: [initial.length, 1, 1],
  };
  const nativeTarget = new Uint32Array(6).fill(0xdecafbad).buffer;
  const refTarget = nativeTarget.slice(0);
  const handle = native.createReadbackBuffer(24);
  const refHandle = new ReadbackBuffer(24);
  const frames = [];
  try {
    for (let frame = 0; frame < 2; frame++) {
      native.compute(nativePass);
      reference.compute(compute, [initial.length, 1, 1]);
      const full = await Promise.all([
        native.readComputeBuffer(source),
        reference.getArrayBufferAsync(attribute),
      ]);
      const suffix = await Promise.all([
        native.readComputeBuffer(source, { byteOffset: 32 }),
        reference.getArrayBufferAsync(attribute, null, 32),
      ]);
      const targets = await Promise.all([
        native.readComputeBuffer(source, {
          byteOffset: 4,
          byteLength: 12,
          target: nativeTarget,
        }),
        reference.getArrayBufferAsync(attribute, refTarget, 4, 12),
      ]);
      const offset = frame === 0 ? 8 : 40;
      const length = frame === 0 ? 24 : 8;
      const mapped = await native.readComputeBuffer(source, {
        byteOffset: offset,
        byteLength: length,
        target: handle,
      });
      const mappedRef = await reference.getArrayBufferAsync(
        attribute,
        refHandle,
        offset,
        length,
      );
      const leases = [mapped, mappedRef.buffer];
      const busy = await Promise.allSettled([
        native.readComputeBuffer(source, { byteLength: 4, target: handle }),
        reference.getArrayBufferAsync(attribute, refHandle, 0, 4),
      ]);
      const result = {
        full: full.map(words),
        suffix: suffix.map(words),
        targets: targets.map(words),
        targetIdentity: [targets[0] === nativeTarget, targets[1] === refTarget],
        mapped: leases.map(words),
        mappedIdentity: [mapped === handle.buffer, mappedRef === refHandle],
        busy: busy.map((r) => r.status),
      };
      handle.release();
      refHandle.release();
      frames.push({
        ...result,
        released: [handle.buffer === null, refHandle.buffer === null],
        detached: leases.map((b) => b.byteLength),
      });
    }
    return frames;
  } finally {
    handle.dispose();
    refHandle.dispose();
    source.dispose();
    compute.dispose();
    native.dispose();
    reference.dispose();
  }
};
document.body.dataset.computeReadback = "ready";
