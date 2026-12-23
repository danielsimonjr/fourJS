import {
  ShaderComputeBuiltinNode,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/compute-subgroup-index-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const groupSize = 256;
const groups = 2;
const columns = 5;
const length = groups * groupSize * columns;

window.computeSubgroupIndexProbe = async () => {
  const r187 = recorded.inOrder("page");
  const native = new WebgpuRenderer();
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    const has = native.supportsSubgroupIndex;
    // r187 asks its device for the same features and language support.
    const adapter = await navigator.gpu.requestAdapter();
    const refHas =
      adapter.features.has("subgroups") &&
      navigator.gpu.wgslLanguageFeatures?.has("subgroup_id") === true;
    if (!has || !refHas) return { has, refHas };

    const buffer = native.createComputeBuffer({ size: length * 4 });

    try {
      const local = new ShaderComputeBuiltinNode(
        "invocationLocalIndex",
        "uint",
      );
      const ordinal = new ShaderComputeBuiltinNode("subgroupIndex", "uint");
      const lane = new ShaderComputeBuiltinNode(
        "invocationSubgroupIndex",
        "uint",
      );
      const width = new ShaderComputeBuiltinNode("subgroupSize", "uint");
      const shader = `enable subgroups;
@group(0) @binding(0) var<storage,read_write> output:array<u32>;
@compute @workgroup_size(${groupSize}) fn computeMain(
  @builtin(global_invocation_id) id:vec3u, ${local.parameter()},
  ${ordinal.parameter()}, @builtin(num_subgroups) total:u32,
  ${lane.parameter()}, ${width.parameter()}) {
  let base=id.x*${columns}u;
  output[base]=${ordinal.value()};
  output[base+1u]=${lane.value()};
  output[base+2u]=${width.value()};
  output[base+3u]=subgroupBroadcastFirst(${local.value()});
  output[base+4u]=total;
}`;
      const pass = { shader, workgroups: [groups, 1, 1], bindings: [buffer] };
      await native.prepareCompute([pass]);
      native.compute(pass);
      return {
        has,
        refHas,
        groups,
        groupSize,
        columns,
        native: Array.from(
          new Uint32Array(await native.readComputeBuffer(buffer)),
        ),
        reference: r187("words"),
      };
    } finally {
      buffer.dispose();
    }
  } finally {
    native.dispose();
  }
};
document.body.dataset.computeSubgroupIndex = "ready";
