import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Forward only standalone measurement switches, excluding runner options and paths. */
export const measurementFlags = process.execArgv.filter((arg) =>
  ["--expose-gc", "--jitless", "--no-opt"].includes(arg),
);

function hashFiles(root, names) {
  const hash = createHash("sha256");
  for (const name of names.sort()) {
    const path = join(root, name);
    hash.update(name).update("\0");
    if (existsSync(path)) hash.update(readFileSync(path));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** Fingerprint the build, source revision and dependency lock used by this run. */
export function provenance(root) {
  const commit = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  const packages = join(root, "packages");
  const outputs = existsSync(packages)
    ? readdirSync(packages).flatMap((pkg) => {
        const dist = join(pkg, "dist");
        if (!existsSync(join(packages, dist))) return [];
        return readdirSync(join(packages, dist), {
          recursive: true,
          encoding: "utf8",
        })
          .filter((file) => /\.(?:m?js|wasm)$/.test(file))
          .map((file) => join(dist, file));
      })
    : [];
  return {
    commit: commit.status === 0 ? commit.stdout.trim() : null,
    lockHash: hashFiles(root, ["bun.lock"]),
    buildHash: outputs.length ? hashFiles(packages, outputs) : null,
    flags: measurementFlags,
  };
}

/** Hash benchmark source and settings independently of the engine revision. */
export function workloadId(dir, file, config) {
  const sources = [
    file,
    "harness.mjs",
    ...readdirSync(join(dir, "lib"))
      .filter((name) => name.endsWith(".mjs"))
      .map((name) => join("lib", name)),
  ];
  return createHash("sha256")
    .update(hashFiles(dir, sources))
    .update(JSON.stringify(config))
    .digest("hex");
}

/** Reject stale, malformed, incomplete or misattributed measurements. */
export function validate(data, expected, started) {
  if (
    data.benchmark !== expected.record ||
    data.runId !== expected.runId ||
    data.workload !== expected.workload ||
    typeof data.recordedAt !== "string" ||
    !(
      Date.parse(data.recordedAt) >= started &&
      Date.parse(data.recordedAt) <= new Date().getTime()
    )
  )
    throw new Error("Wrong workload or stale stamp");
  let counts = 0,
    metrics = 0;
  function check(obj) {
    for (const [key, value] of Object.entries(obj)) {
      if (
        /^(samples|measured|measured(?:Steps|Iterations|Passes|Picks|Frames|Batches|FramesPerScenario))$/i.test(
          key,
        ) &&
        !Array.isArray(value) &&
        (value === null || typeof value !== "object")
      ) {
        if (!Number.isSafeInteger(value) || value <= 0)
          throw new Error("Invalid sample count " + key);
        counts++;
      }
      if (/medianMs(Per\w+)?$|^uploadCalls$|^bytes$/i.test(key)) {
        if (!Number.isFinite(value)) throw new Error("Invalid metric " + key);
        metrics++;
      }
      if (value && typeof value === "object") check(value);
    }
  }
  check(data);
  if (
    !metrics ||
    (!counts &&
      !["raster-upload", "shader-uniform-block"].includes(data.benchmark))
  )
    throw new Error("Missing benchmark metrics or sample counts");
  if (
    data.benchmark === "raster-upload" &&
    (!Number.isFinite(data.full?.bytes) ||
      !data.rows?.length ||
      data.rows.some((row) => !Number.isFinite(row.regional?.bytes)))
  )
    throw new Error("Missing raster counters");
  if (
    data.benchmark === "shader-uniform-block" &&
    !(
      data.draws > 0 &&
      [data.individual, data.std140].every(
        (row) =>
          Number.isFinite(row?.payloadBytes) &&
          Number.isFinite(row?.uploadCalls),
      )
    )
  )
    throw new Error("Missing shader payload counters");
  if (expected.physics) {
    const { solver, dimension, counts } = expected.physics;
    if (
      data.solverId !== solver ||
      data.dimension !== dimension ||
      JSON.stringify(data.scenarios.map((row) => row.bodies)) !==
        JSON.stringify(counts)
    )
      throw new Error("Wrong solver, dimension or body counts");
    for (const row of data.scenarios)
      if (
        !Number.isFinite(row.piled?.medianMsPerStep) ||
        !Number.isFinite(row.freefall?.medianMsPerStep)
      )
        throw new Error("Missing physics timings");
  }
}

/** Run one child in isolation and publish its result only after validation. */
export async function execute(dir, entry, timeout, publish) {
  const output = mkdtempSync(join(tmpdir(), "fourjs-bench-"));
  const start = new Date().getTime();
  let exitCode = null;
  try {
    const child = spawn(
      process.execPath,
      [...measurementFlags, join(dir, entry.file)],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          FOURJS_BENCH_DIR: output,
          FOURJS_BENCH_RUN: entry.runId,
          FOURJS_BENCH_WORKLOAD: entry.workload,
        },
      },
    );
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      child.kill("SIGKILL");
    }, timeout);
    try {
      exitCode = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
    } finally {
      clearTimeout(timer);
    }
    if (expired) throw new Error("Timed out after " + timeout + " ms");
    if (exitCode !== 0) throw new Error("Child did not exit successfully");
    const name = entry.record + ".json";
    const files = readdirSync(output);
    if (files.length !== 1 || files[0] !== name)
      throw new Error("Expected only " + name);
    const data = JSON.parse(readFileSync(join(output, name), "utf8"));
    validate(data, entry, start);
    publish(entry.record, data);
    return {
      status: "ok",
      exitCode,
      failure: null,
      wrote: { benchmark: data.benchmark, recordedAt: data.recordedAt },
    };
  } catch (error) {
    return { status: "failed", exitCode, failure: String(error), wrote: null };
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}
