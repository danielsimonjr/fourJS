import { ComputePass } from "fourJS";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  IndirectStorageBufferAttribute,
  StorageBufferAttribute,
  Vector3,
  WebGPURenderer,
} from "three/webgpu";
import { Fn, globalId, storage, uniform, uint } from "three/tsl";

window.indirectComputeProbe = async (batch = false) => {
  const native = new WebgpuRenderer();
  const reference = new WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await native.initialize({ canvas: document.createElement("canvas") });
  await reference.init();
  const args = native.createComputeBuffer({
    data: new Uint32Array([99, 0, 0, 0]),
    indirect: true,
  });
  const output = native.createComputeBuffer({ data: new Uint32Array(16) });
  const shape = native.createComputeBuffer({ size: 12 });
  const writer = new ComputePass({
    shader: `
    @group(0) @binding(0) var<storage, read> dims: array<u32>;
    @group(0) @binding(1) var<storage, read_write> args: array<u32>;
    @compute @workgroup_size(1) fn computeMain() {
      args[1] = dims[0]; args[2] = dims[1]; args[3] = dims[2];
    }`,
    bindings: [{ buffer: shape, access: "read-only" }, args],
    workgroups: [1, 1, 1],
  });
  const consumer = new ComputePass({
    shader: `
    @group(0) @binding(0) var<storage, read_write> total: array<u32>;
    @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id: vec3u) {
      let index = id.x + 4u * id.y + 8u * id.z;
      total[index] += 1u;
    }`,
    bindings: [output],
    workgroups: { buffer: args, byteOffset: 4 },
  });
  const refArgs = new IndirectStorageBufferAttribute(new Uint32Array(3), 1);
  const refOut = new StorageBufferAttribute(new Uint32Array(16), 1);
  const counts = storage(refArgs, "uint", 3),
    total = storage(refOut, "uint", 16);
  const dims = uniform(new Vector3(), "uvec3");
  const produce = Fn(() => {
    counts.element(0).assign(dims.x);
    counts.element(1).assign(dims.y);
    counts.element(2).assign(dims.z);
  })().compute(1, [1]);
  const consume = Fn(() => {
    const index = globalId.x
      .add(globalId.y.mul(uint(4)))
      .add(globalId.z.mul(uint(8)));
    total.element(index).addAssign(uint(1));
  })().compute(refArgs, [1]);
  const results = [];
  try {
    for (const grid of [
      [2, 1, 1],
      [3, 2, 2],
      [0, 2, 2],
      [1, 1, 2],
      [4, 1, 1],
    ]) {
      native.writeComputeBuffer(shape, new Uint32Array(grid));
      dims.value.set(...grid);
      if (batch) {
        native.computeBatch([writer, consumer]);
        reference.compute([produce, consume]);
      } else {
        native.compute(writer);
        native.compute(consumer);
        reference.compute(produce);
        reference.compute(consume);
      }
      results.push({
        grid,
        native: Array.from(
          new Uint32Array(await native.readComputeBuffer(output)),
        ),
        reference: Array.from(
          new Uint32Array(await reference.getArrayBufferAsync(refOut)),
        ),
      });
    }
    return results;
  } finally {
    produce.dispose();
    consume.dispose();
    reference.dispose();
    args.dispose();
    shape.dispose();
    output.dispose();
    native.dispose();
  }
};
document.body.dataset.indirectCompute = "ready";
