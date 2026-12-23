import { ComputePass } from "fourJS";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/indirect-compute-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.indirectComputeProbe = async (batch = false) => {
  const r187 = recorded.inOrder(`${batch}`);
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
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
      if (batch) {
        native.computeBatch([writer, consumer]);
      } else {
        native.compute(writer);
        native.compute(consumer);
      }
      results.push({
        grid,
        native: Array.from(
          new Uint32Array(await native.readComputeBuffer(output)),
        ),
        reference: r187("reference"),
      });
    }
    return results;
  } finally {
    args.dispose();
    shape.dispose();
    output.dispose();
    native.dispose();
  }
};
document.body.dataset.indirectCompute = "ready";
