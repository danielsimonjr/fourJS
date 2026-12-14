// Compare two built worktrees in alternating order. Keep every invocation for
// inspection. Never turn a change in wall time into a process failure.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Alternate the first arm to distribute startup and thermal effects. */ 
export function order(index) {
  return index % 2 ? ["candidate", "baseline"] : ["baseline", "candidate"];
}

function spread(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  const median =
    sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { min: sorted[0], median, max: sorted.at(-1) };
}

/** Summarize matched measurements across processes, omitting incomplete metrics. */
export function pairedReport(pairs) {
  if (pairs.length < 3)
    throw new Error("At least three independent pairs required");
  const runs = pairs.flatMap(({ baseline, candidate }) => [
    baseline,
    candidate,
  ]);
  const first = runs[0];
  for (const run of runs) {
    if (
      !run.identity ||
      first.identity !== run.identity ||
      first.workloads.size !== run.workloads.size ||
      [...first.workloads].some(
        ([key, value]) => run.workloads.get(key) !== value,
      )
    )
      throw new Error(
        "Cannot pair different hosts, runtimes, dependencies or workloads",
      );
  }
  const names = new Set(runs.flatMap((run) => [...run.values.keys()]));
  const omitted = [],
    metrics = [];
  for (const metric of names) {
    if (!runs.every((run) => Number.isFinite(run.values.get(metric)))) {
      omitted.push(metric);
      continue;
    }
    const a = pairs.map((pair) => pair.baseline.values.get(metric));
    const b = pairs.map((pair) => pair.candidate.values.get(metric));
    const differences = b.map((value, i) => value - a[i]);
    metrics.push({
      metric,
      baseline: spread(a),
      candidate: spread(b),
      pairedDelta: spread(differences),
      pairedPercent: a.every((value) => value > 0)
        ? spread(differences.map((value, i) => (100 * value) / a[i]))
        : null,
      direction: differences.every((d) => d > 0)
        ? "consistently higher"
        : differences.every((d) => d < 0)
          ? "consistently lower"
          : "mixed or tied",
    });
  }
  if (!metrics.length) throw new Error("No common measured metrics");
  return { pairs: pairs.length, host: first.host, omitted, metrics };
}

async function main([baseline, candidate, out, count, ...scripts]) {
  const n = Number(count);
  if (!Number.isSafeInteger(n) || n < 3 || !scripts.length)
    throw new Error(
      "Expected BASELINE CANDIDATE NEW_OUTPUT PAIR_COUNT WORKLOAD...",
    );
  const roots = { baseline: resolve(baseline), candidate: resolve(candidate) };
  const { load } = await import("./benchmark-trends.mjs");
  for (const root of Object.values(roots)) {
    if (
      !readFileSync(join(root, "benchmarks/harness.mjs"), "utf8").includes(
        "FOURJS_BENCH_DIR",
      ) ||
      !load
    )
      throw new Error(
        "Both builds must support isolated benchmark output and trend metadata",
      );
  }
  const dir = resolve(out);
  mkdirSync(dir);
  const pairs = [],
    sequence = [];
  for (let i = 0; i < n; i++) {
    const pair = {};
    for (const arm of order(i)) {
      const folder = join(dir, `${i + 1}-${arm}`);
      const result = spawnSync(
        process.execPath,
        ["benchmarks/run-all.mjs", ...scripts],
        {
          cwd: roots[arm],
          stdio: "inherit",
          env: {
            ...process.env,
            FOURJS_BENCH_DIR: folder,
            FOURJS_BENCH_SAMPLES: "1",
          },
        },
      );
      if (result.status !== 0)
        throw result.error ?? new Error("Failed run " + folder);
      const manifest = JSON.parse(
        readFileSync(join(folder, "suite.json"), "utf8"),
      );
      const prior = sequence.find((row) => row.arm === arm);
      if (
        !manifest.buildHash ||
        (prior &&
          (prior.buildHash !== manifest.buildHash ||
            prior.commit !== manifest.commit))
      )
        throw new Error("Missing or changing build for " + arm);
      pair[arm] = load(folder);
      sequence.push({
        pair: i + 1,
        arm,
        runId: manifest.runId,
        commit: manifest.commit,
        buildHash: manifest.buildHash,
        warnings: pair[arm].warnings,
      });
      writeFileSync(
        join(dir, "sequence.json"),
        JSON.stringify(sequence, null, 2) + "\n",
      );
    }
    pairs.push(pair);
  }
  writeFileSync(
    join(dir, "comparison.json"),
    JSON.stringify(pairedReport(pairs), null, 2) + "\n",
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2));
