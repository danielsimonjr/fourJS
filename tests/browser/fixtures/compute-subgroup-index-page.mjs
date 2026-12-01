import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { StorageBufferAttribute, WebGPURenderer } from "three/webgpu";
import * as t from "three/tsl";

const groupSize = 256;
const groups = 2;
const columns = 5;
const length = groups * groupSize * columns;

window.computeSubgroupIndexProbe = async () => {
  const native = new WebgpuRenderer();
  const reference = new WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    const has = native.supportsSubgroupIndex;
    const refHas =
      reference.hasFeature("subgroups") &&
      navigator.gpu.wgslLanguageFeatures?.has("subgroup_id") === true;
    if (!has || !refHas) return { has, refHas };

    const buffer = native.createComputeBuffer({ size: length * 4 });
    const refBuffer = new StorageBufferAttribute(new Uint32Array(length), 1);
    const storage = t.storage(refBuffer, "uint", length);
    const kernel = t
      .Fn(() => {
        const base = t.instanceIndex.mul(t.uint(columns));
        const values = [
          t.subgroupIndex,
          t.invocationSubgroupIndex,
          t.subgroupSize,
          t.subgroupBroadcastFirst(t.invocationLocalIndex),
          t.select(t.subgroupElect(), t.uint(1), t.uint(0)),
        ];
        values.forEach((value, i) =>
          storage.element(base.add(t.uint(i))).assign(value),
        );
      })()
      .compute([groups, 1, 1], [groupSize]);

    try {
      const shader = `enable subgroups;
@group(0) @binding(0) var<storage,read_write> output:array<u32>;
@compute @workgroup_size(${groupSize}) fn computeMain(
  @builtin(global_invocation_id) id:vec3u, @builtin(local_invocation_index) local:u32,
  @builtin(subgroup_id) ordinal:u32, @builtin(num_subgroups) total:u32,
  @builtin(subgroup_invocation_id) lane:u32, @builtin(subgroup_size) width:u32) {
  let base=id.x*${columns}u;
  output[base]=ordinal;
  output[base+1u]=lane;
  output[base+2u]=width;
  output[base+3u]=subgroupBroadcastFirst(local);
  output[base+4u]=total;
}`;
      const pass = { shader, workgroups: [groups, 1, 1], bindings: [buffer] };
      await native.prepareCompute([pass]);
      native.compute(pass);
      reference.backend.device.pushErrorScope("validation");
      reference.compute(kernel);
      const error = await reference.backend.device.popErrorScope();
      if (error) throw new Error(error.message);
      return {
        has,
        refHas,
        groups,
        groupSize,
        columns,
        native: Array.from(
          new Uint32Array(await native.readComputeBuffer(buffer)),
        ),
        reference: Array.from(
          new Uint32Array(await reference.getArrayBufferAsync(refBuffer)),
        ),
      };
    } finally {
      buffer.dispose();
      kernel.dispose();
    }
  } finally {
    native.dispose();
    reference.dispose();
  }
};
document.body.dataset.computeSubgroupIndex = "ready";
