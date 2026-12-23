import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/compute-atomics-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const workers = 32,
  stride = 15;
const mutations = [
  ["atomicAdd", 5],
  ["atomicSub", 9],
  ["atomicMin", 7],
  ["atomicMax", 3],
  ["atomicAnd", 15],
  ["atomicOr", 16],
  ["atomicXor", 6],
  ["atomicExchange", 11],
];

function expectedWords(signed) {
  const cast = signed ? (v) => v | 0 : (v) => v >>> 0;
  const out = [];
  for (let i = 0; i < workers; i++) {
    const x = i % 8,
      y = Math.floor(i / 8),
      group = Math.floor(x / 4) + 2 * Math.floor(y / 2),
      lane = (x % 4) + 4 * (y % 2);
    let value = cast(3 * i - 41);
    const row = [value];
    for (const change of [
      (v) => v + 5,
      (v) => v - 9,
      (v) => Math.min(v, 7),
      (v) => Math.max(v, 3),
      (v) => v & 15,
      (v) => v | 16,
      (v) => v ^ 6,
      () => 11,
    ]) {
      row.push(value);
      value = cast(change(value));
    }
    row.push(value, group * 100 + (lane ^ 1), 36, i + 19, (i ^ 1) + 19, lane);
    out.push(...row);
  }
  return out;
}

const runProbe = async () => {
  const r187 = recorded.inOrder("page");
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  try {
    const reports = [];
    for (const signed of [false, true]) {
      const Kind = signed ? Int32Array : Uint32Array,
        scalar = signed ? "i32" : "u32";
      const data = native.createComputeBuffer({ size: workers * 4 }),
        output = native.createComputeBuffer({ size: workers * stride * 4 });
      const shader = `@group(0) @binding(0) var<storage,read_write> cells:array<atomic<${scalar}>>;
@group(0) @binding(1) var<storage,read_write> output:array<${scalar}>;
var<workgroup> adjacent:array<u32,8>;
var<workgroup> tally:atomic<u32>;
@compute @workgroup_size(4,2,1) fn computeMain(@builtin(global_invocation_id) gid:vec3u,
 @builtin(local_invocation_index) lane:u32,@builtin(local_invocation_id) lid:vec3u,
 @builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) groups:vec3u){
 let i=gid.x+gid.y*8u; let base=i*${stride}u;
 atomicStore(&cells[i],${scalar}(i*3u-41u));
 output[base]=atomicLoad(&cells[i]);
 ${mutations.map(([name, v], k) => `output[base+${k + 1}u]=${name}(&cells[i],${scalar}(${v}));`).join("\n ")}
 output[base+9u]=atomicLoad(&cells[i]);
 adjacent[lane]=(group.x+group.y*groups.x)*100u+lane;
 atomicAdd(&tally,lane+1u);
 workgroupBarrier();
 output[base+10u]=${scalar}(adjacent[lane^1u]);
 output[base+11u]=${scalar}(atomicLoad(&tally));
 output[base+12u]=${scalar}(i+19u);
 storageBarrier();
 output[base+13u]=output[(i^1u)*${stride}u+12u];
 output[base+14u]=${scalar}(lid.x+lid.y*4u);
}`;
      try {
        native.compute({
          shader,
          workgroups: [2, 2, 1],
          bindings: [data, output],
        });
        const a = new Kind(await native.readComputeBuffer(output)),
          b = new Kind(r187("getArrayBufferAsync")),
          expected = expectedWords(signed);
        const mismatch = Array.from(a).findIndex(
          (v, i) => v !== b[i] || v !== expected[i],
        );
        reports.push({
          signed,
          words: a.length,
          mismatch,
          values:
            mismatch < 0 ? [] : [a[mismatch], b[mismatch], expected[mismatch]],
        });
      } finally {
        output.dispose();
        data.dispose();
      }
    }
    return reports;
  } finally {
    native.dispose();
  }
};
window.computeAtomicsProbe = runProbe;
document.body.dataset.computeAtomics = "ready";
