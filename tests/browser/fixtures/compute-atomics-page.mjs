import { observe } from "./observe-renderer.mjs";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { StorageBufferAttribute, WebGPURenderer } from "three/webgpu";
import {
  atomicAdd,
  atomicAnd,
  atomicFunc,
  atomicLoad,
  atomicMax,
  atomicMin,
  atomicOr,
  atomicStore,
  atomicSub,
  atomicXor,
  Fn,
  globalId,
  instanceIndex,
  int,
  invocationLocalIndex,
  localId,
  numWorkgroups,
  storage,
  storageBarrier,
  uint,
  workgroupArray,
  workgroupBarrier,
  workgroupId,
} from "three/tsl";

const workers = 32,
  stride = 15;
const mutations = [
  ["atomicAdd", 5, atomicAdd],
  ["atomicSub", 9, atomicSub],
  ["atomicMin", 7, atomicMin],
  ["atomicMax", 3, atomicMax],
  ["atomicAnd", 15, atomicAnd],
  ["atomicOr", 16, atomicOr],
  ["atomicXor", 6, atomicXor],
  ["atomicExchange", 11, (p, v) => atomicFunc("atomicExchange", p, v)],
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
  const native = new WebgpuRenderer(),
    ref = new WebGPURenderer({ canvas: document.createElement("canvas") });
  await native.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
  try {
    const reports = [];
    for (const signed of [false, true]) {
      const Kind = signed ? Int32Array : Uint32Array,
        scalar = signed ? "i32" : "u32",
        type = signed ? "int" : "uint",
        cast = signed ? int : uint;
      const data = native.createComputeBuffer({ size: workers * 4 }),
        output = native.createComputeBuffer({ size: workers * stride * 4 });
      const attr = new StorageBufferAttribute(new Kind(workers), 1),
        dest = new StorageBufferAttribute(new Kind(workers * stride), 1);
      const cells = storage(attr, type, workers).toAtomic(),
        results = storage(dest, type, workers * stride);
      const values = workgroupArray("uint", 8),
        tally = workgroupArray("uint", 1).toAtomic();
      const kernel = Fn(() => {
        const i = instanceIndex,
          base = i.mul(uint(stride)),
          p = cells.element(i),
          lane = invocationLocalIndex;
        const g = workgroupId.x.add(workgroupId.y.mul(numWorkgroups.x));
        const put = (slot, v) =>
          results.element(base.add(uint(slot))).assign(cast(v));
        atomicStore(p, cast(i.mul(uint(3)).sub(uint(41))));
        put(0, atomicLoad(p));
        mutations.forEach(([, v, operation], k) =>
          put(k + 1, operation(p, cast(v))),
        );
        put(9, atomicLoad(p));
        values.element(lane).assign(g.mul(uint(100)).add(lane));
        atomicAdd(tally.element(uint(0)), lane.add(uint(1)));
        workgroupBarrier();
        put(10, values.element(lane.bitXor(uint(1))));
        put(11, atomicLoad(tally.element(uint(0))));
        put(12, globalId.x.add(globalId.y.mul(uint(8))).add(uint(19)));
        storageBarrier();
        put(
          13,
          results.element(i.bitXor(uint(1)).mul(uint(stride)).add(uint(12))),
        );
        put(14, localId.x.add(localId.y.mul(uint(4))));
      })().compute([2, 2, 1], [4, 2, 1]);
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
        ref.backend.device.pushErrorScope("validation");
        ref.compute(kernel);
        const validation = await ref.backend.device.popErrorScope();
        if (validation) throw Error(validation.message);
        native.compute({
          shader,
          workgroups: [2, 2, 1],
          bindings: [data, output],
        });
        const a = new Kind(await native.readComputeBuffer(output)),
          b = new Kind(await ref.getArrayBufferAsync(dest)),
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
        kernel.dispose();
        output.dispose();
        data.dispose();
      }
    }
    return reports;
  } finally {
    native.dispose();
    ref.dispose();
  }
};
window.computeAtomicsProbe = () =>
  observe({ WGSLNodeBuilder: "getScopedArray" }, () => runProbe());
document.body.dataset.computeAtomics = "ready";
