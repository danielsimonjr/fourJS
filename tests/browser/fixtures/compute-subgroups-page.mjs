import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { StorageBufferAttribute, WebGPURenderer } from "three/webgpu";
import * as t from "three/tsl";

// Each invocation writes its own results, so the order in which subgroups run
// cannot affect the readback. Ignore undefined neighbours at subgroup edges.
const expressions = [
  ["lane", "lane", (n) => n.lane],
  ["width", "width", (n) => n.width],
  [
    "elect",
    "select(0u,1u,subgroupElect())",
    () => t.select(t.subgroupElect(), t.uint(1), t.uint(0)),
  ],
  ...["x", "y", "z", "w"].map((component) => [
    "ballot." + component,
    `subgroupBallot(v % 2u == 1u).${component}`,
    (n) => t.subgroupBallot(n.v.mod(t.uint(2)).equal(t.uint(1)))[component],
  ]),
  ...Object.entries({
    subgroupAdd: t.subgroupAdd,
    subgroupInclusiveAdd: t.subgroupInclusiveAdd,
    subgroupExclusiveAdd: t.subgroupExclusiveAdd,
    subgroupMul: t.subgroupMul,
    subgroupInclusiveMul: t.subgroupInclusiveMul,
    subgroupExclusiveMul: t.subgroupExclusiveMul,
    subgroupMin: t.subgroupMin,
    subgroupMax: t.subgroupMax,
    subgroupAnd: t.subgroupAnd,
    subgroupOr: t.subgroupOr,
    subgroupXor: t.subgroupXor,
  }).map(([name, operation]) => [name, `${name}(v)`, (n) => operation(n.v)]),
  [
    "all",
    "select(0u,1u,subgroupAll(v > 0u))",
    (n) => t.select(t.subgroupAll(n.v.greaterThan(0)), t.uint(1), t.uint(0)),
  ],
  [
    "any",
    "select(0u,1u,subgroupAny(v == 2u))",
    (n) => t.select(t.subgroupAny(n.v.equal(2)), t.uint(1), t.uint(0)),
  ],
  [
    "broadcastFirst",
    "subgroupBroadcastFirst(v)",
    (n) => t.subgroupBroadcastFirst(n.v),
  ],
  [
    "broadcast",
    "subgroupBroadcast(v,1u)",
    (n) => t.subgroupBroadcast(n.v, t.uint(1)),
  ],
  [
    "shuffle",
    "subgroupShuffle(v,(lane+1u)%width)",
    (n) => t.subgroupShuffle(n.v, n.lane.add(t.uint(1)).mod(n.width)),
  ],
  [
    "shuffleXor",
    "subgroupShuffleXor(v,1u)",
    (n) => t.subgroupShuffleXor(n.v, t.uint(1)),
  ],
  [
    "shuffleUp",
    "select(0u,subgroupShuffleUp(v,1u),lane>0u)",
    (n) =>
      t.subgroupShuffleUp(n.v, t.uint(1)).mul(t.uint(n.lane.greaterThan(0))),
  ],
  [
    "shuffleDown",
    "select(0u,subgroupShuffleDown(v,1u),lane+1u<width)",
    (n) =>
      t
        .subgroupShuffleDown(n.v, t.uint(1))
        .mul(t.uint(n.lane.add(t.uint(1)).lessThan(n.width))),
  ],
  ...Object.entries({
    quadSwapX: t.quadSwapX,
    quadSwapY: t.quadSwapY,
    quadSwapDiagonal: t.quadSwapDiagonal,
  }).map(([name, operation]) => [name, `${name}(v)`, (n) => operation(n.v)]),
  [
    "quadBroadcast",
    "quadBroadcast(v,2u)",
    (n) => t.quadBroadcast(n.v, t.uint(2)),
  ],
];
const words = expressions.length;
const count = 256;
window.computeSubgroupProbe = async () => {
  const native = new WebgpuRenderer();
  const reference = new WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await native.initialize({ canvas: document.createElement("canvas") });
  await reference.init();
  const has = native.hasDeviceFeature("subgroups"),
    refHas = reference.hasFeature("subgroups");
  try {
    if (!has || !refHas) return { has, refHas, rows: [] };
    const output = native.createComputeBuffer({ size: count * words * 4 });
    const refOut = new StorageBufferAttribute(
      new Uint32Array(count * words),
      1,
    );
    const storage = t.storage(refOut, "uint", count * words);
    const refKernel = t
      .Fn(() => {
        const lane = t.invocationSubgroupIndex,
          width = t.subgroupSize;
        const v = lane.mod(t.uint(3)).add(t.uint(1)).toVar();
        const offset = t.instanceIndex.mul(t.uint(words));
        expressions.forEach(([, , expr], i) =>
          storage
            .element(offset.add(t.uint(i)))
            .assign(expr({ lane, width, v })),
        );
      })()
      .compute([2, 1, 1], [128]);
    try {
      reference.backend.device.pushErrorScope("validation");
      reference.compute(refKernel);
      const validation = await reference.backend.device.popErrorScope();
      if (validation) throw new Error(validation.message);
      const shader = `enable subgroups;
@group(0) @binding(0) var<storage,read_write> output:array<u32>;
@compute @workgroup_size(128) fn computeMain(@builtin(global_invocation_id) id:vec3u,
  @builtin(subgroup_invocation_id) lane:u32, @builtin(subgroup_size) width:u32) {
  let v=lane%3u+1u;
  let base=id.x*${words}u;
  ${expressions.map(([, expr], i) => `output[base+${i}u] = ${expr};`).join("\n  ")}
}`;
      native.compute({ shader, workgroups: [2, 1, 1], bindings: [output] });
      const a = new Uint32Array(await native.readComputeBuffer(output));
      const b = new Uint32Array(await reference.getArrayBufferAsync(refOut));
      const failures = [];
      for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
          failures.push([
            Math.floor(i / words),
            expressions[i % words][0],
            a[i],
            b[i],
          ]);
          if (failures.length === 8) break;
        }
      }
      // The CPU oracle checks every lane's vote, reductions, prefix scans,
      // shuffled neighbours, ballots and quad exchanges independently.
      const value = (i) => 1 + (i % 3);
      for (let i = 0; i < count && failures.length < 8; i++) {
        const row = a.subarray(i * words, (i + 1) * words);
        const lane = row[0],
          width = row[1];
        if (width < 4 || lane >= width) {
          failures.push([i, "invalid subgroup", lane, width]);
          break;
        }
        const vals = Array.from({ length: width }, (_, j) => value(j));
        const sum = (arr) => arr.reduce((x, y) => (x + y) >>> 0, 0);
        const mul = (arr) => arr.reduce((x, y) => Math.imul(x, y) >>> 0, 1);
        const ballot = Array.from({ length: 4 }, (_, w) =>
          vals
            .slice(32 * w, 32 * w + 32)
            .reduce(
              (mask, v, j) => (v % 2 ? (mask | (1 << j)) >>> 0 : mask),
              0,
            ),
        );
        const expected = [
          lane,
          width,
          +(lane === 0),
          ...ballot,
          sum(vals),
          sum(vals.slice(0, lane + 1)),
          sum(vals.slice(0, lane)),
          mul(vals),
          mul(vals.slice(0, lane + 1)),
          mul(vals.slice(0, lane)),
          Math.min(...vals),
          Math.max(...vals),
          vals.reduce((x, y) => x & y),
          vals.reduce((x, y) => x | y),
          vals.reduce((x, y) => x ^ y),
          1,
          +vals.includes(2),
          value(0),
          value(1),
          value((lane + 1) % width),
          value(lane ^ 1),
          lane ? value(lane - 1) : 0,
          lane + 1 < width ? value(lane + 1) : 0,
          value(lane ^ 1),
          value(lane ^ 2),
          value(lane ^ 3),
          value((lane & ~3) + 2),
        ];
        expected.forEach((v, j) => {
          if (v !== row[j] && failures.length < 8)
            failures.push([i, expressions[j][0], row[j], v]);
        });
      }
      return { has, refHas, words: a.length, failures };
    } finally {
      refKernel.dispose();
      output.dispose();
    }
  } finally {
    native.dispose();
    reference.dispose();
  }
};
document.body.dataset.computeSubgroups = "ready";
