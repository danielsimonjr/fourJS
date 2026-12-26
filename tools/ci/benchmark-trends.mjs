import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Key scenarios by inputs, never by array position or measured results.
const dimensions = [
  "row",
  "vertices",
  "scenario",
  "operation",
  "instances",
  "interpolation",
  "tracksPerClip",
  "keysPerTrack",
  "implementation",
  "kind",
  "dirty",
  "geometries",
  "nodes",
  "bodies",
  "glyphs",
  "rigs",
  "bones",
  "widgets",
  "views",
  "requestedPercent",
  "particles",
  "backend",
];

function unit(key) {
  if (/(median|p95|p99)Ms(Per\w+)?$/i.test(key) || key === "gcDurationMs")
    return "ms ↓";
  if (key === "bytesPerSecond") return "B/s ↑";
  if (key === "savedBytes") return "B ↑";
  if (/^(bytes|payloadBytes|uploadedBytes)$/.test(key)) return "B ↓";
  if (/Bytes$/.test(key)) return "B ·";
  if (/^drawCalls/.test(key) || key === "uploadCalls") return "calls ↓";
  if (key === "allocationsPerBatch") return "objects/batch ↓";
  if (key === "apiCallsPerGeometry") return "calls/geometry ↓";
  if (key === "eventsPerStep") return "events/step ·";
  if (key === "collisionListenerCalls") return "callbacks ·";
  if (key === "gcCount") return "collections ·";
}

function samplesFor(value, fallback) {
  if (typeof value.completed === "number") return value.completed;
  if (typeof value.samples === "number") return value.samples;
  return (
    value.measuredIterations ??
    value.measuredSteps ??
    value.measuredPasses ??
    value.measuredFramesPerScenario ??
    value.measuredFrames ??
    value.measuredBatches ??
    (typeof value.measured === "number" ? value.measured : fallback)
  );
}

/** Capture measured outcomes only. Ambiguous labels never get a delta. */
export function metrics(record, warnings = []) {
  const values = new Map();
  function visit(value, path, count) {
    if (Array.isArray(value)) {
      for (const row of value) {
        if (!row || typeof row !== "object") continue;
        const label = dimensions
          .filter((key) => Object.hasOwn(row, key))
          .map((key) => key + "=" + String(row[key]))
          .join(", ");
        if (label) visit(row, path + " (" + label + ")", count);
      }
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (/warmup/i.test(key)) continue;
        const name = path + " / " + key;
        const samples =
          key === "pick" && record.measuredPicks
            ? record.measuredPicks
            : samplesFor(value, count);
        if (typeof child === "object") visit(child, name, samples);
        else if (unit(key) && Number.isFinite(child)) {
          if (/p99Ms/i.test(key) && !(samples >= 100)) continue;
          if (/p95Ms/i.test(key) && !(samples >= 20)) continue;
          if (values.has(name)) warnings.push("Ambiguous row omitted: " + name);
          values.set(name, values.has(name) ? null : child);
        }
      }
    }
  }
  const solver = record.solverId
    ? " / solver=" + record.solverId + ", dimension=" + record.dimension
    : "";
  visit(record, record.benchmark + solver);
  return new Map([...values].filter(([, v]) => v !== null));
}

// The runner hashes each producer and its configuration. Keep explicit inputs
// here too, so changed solver or sample sizes cannot silently look comparable.
function workload(entry, data) {
  return JSON.stringify([
    entry.workload,
    data.solverId,
    data.solver,
    data.dimension,
    data.backend,
    data.seed,
    data.bytesPerLoad,
    data.benchmark === "asset-loading"
      ? data.scenarios
          ?.map((row) => [row.scenario, row.payloadBytes, row.timing?.samples])
          .sort()
      : null,
    // Atlas inputs live outside the hashed benchmark scripts. A replacement
    // font can have the same filename and glyph count but different outlines.
    data.benchmark === "text-atlas"
      ? data.rows
          ?.map((row) => [
            row.scenario,
            row.fontHash,
            row.glyphs,
            row.pixelsPerEm,
            row.build?.samples,
          ])
          .sort()
      : null,
    data.timing?.samples,
    data.fixedDeltaTimeSeconds,
    data.measuredSteps,
    data.measuredPasses,
    data.measuredPicks,
    data.measuredIterations,
    data.measuredFrames,
    data.measuredFramesPerScenario,
    data.measuredBatches,
    data.draws,
    data.uniformCount,
    data.operationsPerBatch,
    data.particles,
  ]);
}

/** Read a manifest and validate every record before comparing measurements. */
export function load(directory) {
  const read = (file) =>
    JSON.parse(readFileSync(join(directory, file), "utf8"));
  const suite = read("suite.json");
  if (suite.scriptsRequested !== suite.scripts.length)
    throw new Error("Incomplete benchmark suite");
  const values = new Map(),
    workloads = new Map(),
    warnings = [];
  const host = [
    suite.hostCpuModel,
    suite.hostCpuCount,
    suite.hostPlatform,
    suite.runtime ?? suite.hostNode,
  ].join(" · ");
  const identity =
    suite.runId &&
    suite.runtime &&
    suite.lockHash &&
    Array.isArray(suite.flags) &&
    suite.hostCpuModel &&
    suite.hostCpuCount &&
    suite.hostPlatform
      ? JSON.stringify([host, suite.flags, suite.lockHash])
      : null;
  if (!identity)
    warnings.push(
      "Incomplete runtime or dependency metadata. Absolute results only.",
    );
  for (const entry of suite.scripts) {
    const { record, status, wrote } = entry;
    if (
      status !== "ok" ||
      !wrote ||
      !/^[a-z0-9-]+$/.test(record) ||
      workloads.has(record)
    )
      throw new Error("Missing, failed or duplicate result for " + record);
    const data = read(record + ".json");
    if (
      !wrote.recordedAt ||
      data.recordedAt !== wrote.recordedAt ||
      data.benchmark !== record ||
      wrote.benchmark !== record ||
      (suite.runId &&
        (data.runId !== suite.runId ||
          !entry.workload ||
          data.workload !== entry.workload))
    )
      throw new Error("Stale result for " + record);
    workloads.set(record, workload(entry, data));
    const rows = metrics(data, warnings);
    if (!rows.size) warnings.push("No supported metrics for " + record);
    for (const [key, value] of rows) values.set(key, value);
  }
  if (!values.size) throw new Error("No benchmark metrics in this run");
  return { values, host, identity, workloads, warnings, commit: suite.commit };
}

function incompatibility(a, b) {
  if (!a.identity || !b.identity) return "Missing runtime or workload metadata";
  if (a.identity !== b.identity)
    return "Host, runtime, flags or dependencies changed";
  if (![...a.workloads].some(([key, hash]) => b.workloads.get(key) === hash))
    return "No matching workload definitions";
}

function escapeCell(text) {
  return text.replaceAll("|", "\\|").replaceAll(/\r?\n/g, " ");
}

/** Produce a GitHub Actions summary without imposing a timing threshold. */
export function summary(current, baseline) {
  const lines = [
    "",
    "## Benchmark trends",
    "",
    current.host,
    ...(current.commit ? ["Current commit " + current.commit] : []),
    ...(baseline?.commit ? ["Baseline commit " + baseline.commit] : []),
    "",
    "Shared runners vary. ↓ lower is better, ↑ higher is better, · context only. A zero baseline has no percentage. See the measurements artifact for full records.",
    "",
    ...(baseline?.warnings ?? []).map((w) => "- Baseline: " + escapeCell(w)),
    ...(current.warnings ?? []).map((w) => "- " + escapeCell(w)),
  ];
  const reason = baseline && incompatibility(current, baseline);
  if (!baseline) lines.push("No previous measurements available.", "");
  else if (reason) lines.push(reason + ". Deltas omitted.", "");
  else {
    for (const [name, hash] of current.workloads) {
      if (!baseline.workloads.has(name)) lines.push("- New workload: " + name);
      else if (baseline.workloads.get(name) !== hash)
        lines.push("- Changed workload or inputs: " + name);
    }
    for (const key of baseline.values.keys())
      if (!current.values.has(key))
        lines.push("- Missing from current run: " + escapeCell(key));
  }
  lines.push(
    "",
    "| Benchmark / scenario / metric | Unit | Current | Previous | Change |",
    "|---|---|---:|---:|---:|",
  );
  for (const [name, value] of current.values) {
    const record = name.split(" / ")[0];
    const matches =
      baseline &&
      !reason &&
      current.workloads.get(record) === baseline.workloads.get(record);
    const prev = matches ? baseline.values.get(name) : undefined;
    const change =
      prev > 0
        ? (((value - prev) * 100) / prev).toFixed(2) + "%"
        : matches && prev === undefined
          ? "new row"
          : "—";
    lines.push(
      [
        "",
        escapeCell(name),
        unit(name.split(" / ").at(-1)),
        Number(value.toPrecision(6)),
        prev === undefined ? "—" : Number(prev.toPrecision(6)),
        change,
        "",
      ]
        .join(" | ")
        .trim(),
    );
  }
  return lines.join("\n");
}

/** Search up to five successful pushes, stopping at the newest compatible artifact. */
export function history(
  current,
  temp,
  gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }),
) {
  const notes = [];
  let runs;
  try {
    runs = JSON.parse(
      gh(
        "run",
        "list",
        "--workflow",
        "benchmark-trends.yml",
        "--branch",
        "main",
        "--event",
        "push",
        "--status",
        "success",
        "--limit",
        "5",
        "--json",
        "databaseId",
      ),
    );
  } catch {
    return "Could not list previous runs.\n" + summary(current);
  }
  for (const { databaseId } of runs.slice(0, 5)) {
    if (!Number.isSafeInteger(databaseId)) continue;
    const id = String(databaseId),
      dir = join(temp, "bench-" + id);
    try {
      gh("run", "download", id, "--name", "measurements", "--dir", dir);
      const prior = load(dir);
      const reason = incompatibility(current, prior);
      if (!reason) {
        const url =
          process.env.GITHUB_SERVER_URL +
          "/" +
          process.env.GITHUB_REPOSITORY +
          "/actions/runs/" +
          id;
        return [
          ...notes,
          "Baseline [run " + id + "](" + url + ")",
          summary(current, prior),
        ].join("\n");
      }
      notes.push("- Skipped run " + id + ". " + reason + ".");
    } catch {
      notes.push(
        "- Skipped run " + id + ". Missing, expired or invalid artifact.",
      );
    }
  }
  return [
    ...notes,
    "No compatible baseline among the last five successful main pushes.",
    summary(current),
  ].join("\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [directory, previous] = process.argv.slice(2);
  const current = load(directory);
  console.log(
    previous === "--history"
      ? history(current, process.env.RUNNER_TEMP)
      : summary(current, previous ? load(previous) : undefined),
  );
}
