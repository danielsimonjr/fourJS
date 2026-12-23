import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/compute-subgroups-page.json" with { type: "json" };

const recorded = recordedPage(recording);

// Each invocation writes its own results, so the order in which subgroups run
// cannot affect the readback. Ignore undefined neighbours at subgroup edges.
const expressions = [
  ["lane", "lane"],
  ["width", "width"],
  ["elect", "select(0u,1u,subgroupElect())"],
  ...["x", "y", "z", "w"].map((component) => [
    "ballot." + component,
    `subgroupBallot(v % 2u == 1u).${component}`,
  ]),
  ...[
    "subgroupAdd",
    "subgroupInclusiveAdd",
    "subgroupExclusiveAdd",
    "subgroupMul",
    "subgroupInclusiveMul",
    "subgroupExclusiveMul",
    "subgroupMin",
    "subgroupMax",
    "subgroupAnd",
    "subgroupOr",
    "subgroupXor",
  ].map((name) => [name, `${name}(v)`]),
  ["all", "select(0u,1u,subgroupAll(v > 0u))"],
  ["any", "select(0u,1u,subgroupAny(v == 2u))"],
  ["broadcastFirst", "subgroupBroadcastFirst(v)"],
  ["broadcast", "subgroupBroadcast(v,1u)"],
  ["shuffle", "subgroupShuffle(v,(lane+1u)%width)"],
  ["shuffleXor", "subgroupShuffleXor(v,1u)"],
  ["shuffleUp", "select(0u,subgroupShuffleUp(v,1u),lane>0u)"],
  ["shuffleDown", "select(0u,subgroupShuffleDown(v,1u),lane+1u<width)"],
  ...["quadSwapX", "quadSwapY", "quadSwapDiagonal"].map((name) => [
    name,
    `${name}(v)`,
  ]),
  ["quadBroadcast", "quadBroadcast(v,2u)"],
];
const words = expressions.length;
const count = 256;
window.computeSubgroupProbe = async () => {
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const has = native.hasDeviceFeature("subgroups"),
    // r187 reads the same adapter feature.
    refHas = (await navigator.gpu.requestAdapter()).features.has("subgroups");
  try {
    if (!has || !refHas) return { has, refHas, rows: [] };
    const output = native.createComputeBuffer({ size: count * words * 4 });
    try {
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
      const b = recorded("words");
      const failures = [];
      // The adapter chooses the subgroup width. The recording holds one width.
      // The CPU oracle below checks every width.
      const sameWidth = a[1] === b[1];
      for (let i = 0; sameWidth && i < a.length; i++) {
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
      return { has, refHas, words: a.length, sameWidth, failures };
    } finally {
      output.dispose();
    }
  } finally {
    native.dispose();
  }
};
document.body.dataset.computeSubgroups = "ready";
