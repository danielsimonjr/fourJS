import { previewHost } from "./preview-host.mjs";
import { navigatePrebuiltProbe } from "../../tests/browser/fixtures/prebuilt-probe-navigation.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const probeURL =
  "http://localhost:4173/__probes/cascade-transition-page.ts.html";
const probePath = "/__probes/cascade-transition-page.ts.html";
const readySelector = "[data-cascade-transition=ready]";
const interruptedChunk = {
  url: new URL("./render-list.js", probeURL).href,
  type: "script",
  error: "net::ERR_NETWORK_CHANGED",
};

/** Emit the configured request failures for each navigation. */
function probePage(...failedRequestsByNavigation) {
  const page = new EventEmitter();
  const navigations = [];
  const readinessWaits = [];
  page.url = () => probeURL;
  const failRequest = ({ url, type, error }) =>
    page.emit("requestfailed", {
      url: () => url,
      resourceType: () => type,
      failure: () => ({ errorText: error }),
    });
  page.goto = async (path) => {
    const failures = failedRequestsByNavigation[navigations.length] ?? [];
    navigations.push(path);
    for (const request of failures) failRequest(request);
  };
  page.waitForSelector = async (selector, options) => {
    readinessWaits.push([selector, options]);
  };
  return { page, navigations, readinessWaits, failRequest };
}

test("prebuilt probe navigation recovers once from an interrupted local script", async () => {
  const { page, navigations, readinessWaits } = probePage([interruptedChunk]);
  await navigatePrebuiltProbe(page, probePath, readySelector);
  assert.deepEqual(navigations, [probePath, probePath]);
  assert.deepEqual(readinessWaits, [[readySelector, { state: "attached" }]]);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("prebuilt probe reloads when a script fails during the readiness wait", async () => {
  const { page, navigations, readinessWaits, failRequest } = probePage();
  const waitForSelector = page.waitForSelector;
  const abandonedWait = Promise.withResolvers();
  page.waitForSelector = (selector, options) => {
    const ready = waitForSelector(selector, options);
    if (navigations.length === 1) {
      queueMicrotask(() => failRequest(interruptedChunk));
      return abandonedWait.promise;
    }
    abandonedWait.reject(new Error("Navigation replaced the original page"));
    return ready;
  };

  await navigatePrebuiltProbe(page, probePath, readySelector);
  assert.deepEqual(navigations, [probePath, probePath]);
  assert.deepEqual(readinessWaits, [
    [readySelector, { state: "attached" }],
    [readySelector, { state: "attached" }],
  ]);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("prebuilt probe navigation does not retry other request failures", async () => {
  const { page, navigations } = probePage([
    { ...interruptedChunk, type: "image" },
    { ...interruptedChunk, error: "net::ERR_CONNECTION_REFUSED" },
    {
      ...interruptedChunk,
      url: "http://elsewhere.test/__probes/render-list.js",
    },
    { ...interruptedChunk, url: "http://localhost:4173/assets/render-list.js" },
  ]);
  await navigatePrebuiltProbe(page, probePath, readySelector);
  assert.deepEqual(navigations, [probePath]);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("prebuilt probe recovers when a different chunk is interrupted on reload", async () => {
  const { page, navigations, readinessWaits } = probePage(
    [interruptedChunk],
    [{ ...interruptedChunk, url: new URL("./viewport.js", probeURL).href }],
  );
  await navigatePrebuiltProbe(page, probePath, readySelector);
  assert.deepEqual(navigations, [probePath, probePath, probePath]);
  assert.equal(readinessWaits.length, 1);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("prebuilt probe stops after two reloads even for different chunks", async () => {
  const { page, navigations } = probePage(
    ...["scene.js", "render.js", "viewport.js"].map((file) => [
      { ...interruptedChunk, url: new URL(file, probeURL).href },
    ]),
  );
  await assert.rejects(
    navigatePrebuiltProbe(page, probePath, readySelector),
    /net::ERR_NETWORK_CHANGED.*viewport\.js/,
  );
  assert.deepEqual(navigations, [probePath, probePath, probePath]);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("prebuilt probe reports a repeat interruption of the same chunk", async () => {
  const { page, navigations } = probePage(
    [interruptedChunk],
    [interruptedChunk],
  );
  await assert.rejects(
    navigatePrebuiltProbe(page, probePath, readySelector),
    /net::ERR_NETWORK_CHANGED.*render-list\.js/,
  );
  assert.deepEqual(navigations, [probePath, probePath]);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("prebuilt probe propagates a readiness error without reloading", async () => {
  const { page, navigations } = probePage();
  const error = new Error("Readiness selector did not attach");
  page.waitForSelector = () => Promise.reject(error);
  await assert.rejects(navigatePrebuiltProbe(page, probePath, readySelector), {
    message: error.message,
  });
  assert.deepEqual(navigations, [probePath]);
  assert.equal(page.listenerCount("requestfailed"), 0);
});

test("grouped browser shards share discovery and probe builds and retain failures", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "four-browser-lanes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ["browser-shard.mjs", "browser-shards.mjs"])
    copyFileSync(new URL(file, import.meta.url), join(dir, file));
  const files = Array.from({ length: 12 }, (_, i) => "case" + i + ".spec.ts");
  const inventory = {
    config: {
      rootDir: join(dir, "tests/browser"),
      projects: [{ outputDir: join(dir, "results") }],
    },
    suites: files.map((file) => ({ file, specs: [{ tests: [{}] }] })),
  };
  writeFileSync(join(dir, "inventory.json"), JSON.stringify(inventory));
  writeFileSync(
    join(dir, "browser-file-timings.json"),
    JSON.stringify(
      Object.fromEntries(files.map((file) => ["tests/browser/" + file, 1])),
    ),
  );
  writeFileSync(
    join(dir, "build-browser-probes.mjs"),
    'import { appendFileSync } from "node:fs"; export function buildBrowserProbes() { appendFileSync("trace", "{\\"build\\":true}\\n"); }',
  );
  const cli = join(dir, "node_modules/@playwright/test");
  mkdirSync(cli, { recursive: true });
  writeFileSync(
    join(cli, "cli.js"),
    [
      'const { readFileSync, appendFileSync } = require("node:fs");',
      "const args = process.argv.slice(2);",
      'const inventory = args.includes("--reporter=json");',
      'const firstWorker = !readFileSync("trace", "utf8").split("\\n").filter(Boolean).map(line => JSON.parse(line)).some(event => event.inventory === false);',
      'appendFileSync("trace", JSON.stringify({ inventory, args, prebuilt: process.env.FOURJS_BUILT_BROWSER_PROBES }) + "\\n");',
      'if (inventory) process.stdout.write(readFileSync("inventory.json"));',
      "else if (firstWorker && process.env.FAIL_FIRST) process.exitCode = 7;",
    ].join("\n"),
  );
  const run = (shards, options = [], failFirst = false) => {
    writeFileSync(join(dir, "trace"), "");
    const receipts = join(dir, "receipts");
    writeFileSync(receipts, "");
    const env = {
      ...process.env,
      FOURJS_BATCH_BROWSER_PROBES: "1",
      FOURJS_BROWSER_RECEIPTS: receipts,
      FAIL_FIRST: failFirst ? "1" : "",
    };
    delete env.FOURJS_BUILT_BROWSER_PROBES;
    const result = spawnSync(
      process.execPath,
      ["browser-shard.mjs", shards, ...options],
      { cwd: dir, env, encoding: "utf8" },
    );
    assert.ifError(result.error);
    const trace = readFileSync(join(dir, "trace"), "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    return { result, trace, receipts: readFileSync(receipts, "utf8") };
  };
  const grouped = run("3,4", [], true);
  assert.equal(grouped.result.status, 7, grouped.result.stderr);
  assert.equal(grouped.receipts, "lane_4=success\n");
  const complete = run("1,3");
  assert.equal(complete.result.status, 0, complete.result.stderr);
  assert.equal(complete.receipts, "lane_1=success\nlane_3=success\n");
  assert.equal(grouped.trace.filter((event) => event.inventory).length, 1);
  assert.equal(grouped.trace.filter((event) => event.build).length, 1);
  const workers = grouped.trace.filter((event) => event.inventory === false);
  assert.equal(workers.length, 2);
  for (const worker of workers) {
    assert.deepEqual(worker.args.slice(0, 3), ["test", "--workers", "2"]);
    assert.equal(worker.prebuilt, "1");
  }
  const listed = run("4", ["--list"]);
  assert.equal(listed.result.status, 0, listed.result.stderr);
  assert.equal(listed.trace.length, 2);
  assert.equal(listed.receipts, "");
  assert.equal(listed.trace[1].prebuilt, undefined);
  assert.deepEqual(listed.trace[1].args, [
    ...workers[1].args.slice(0, -2),
    "--list",
  ]);
  for (const [i, worker] of workers.entries()) {
    assert.deepEqual(worker.args.slice(-2), [
      "--output",
      join(dir, "results", "shard-" + (i + 3)),
    ]);
  }
  for (const output of [["--output=custom"], ["--output", "custom"]]) {
    const custom = run("3,4", [...output, "--", "filter"]);
    assert.equal(custom.result.status, 0, custom.result.stderr);
    assert.equal(custom.receipts, "");
    const calls = custom.trace.filter((event) => event.inventory === false);
    for (const [i, worker] of calls.entries()) {
      const path = join(dir, "custom", "shard-" + (i + 3));
      const flag =
        output.length === 1 ? ["--output=" + path] : ["--output", path];
      assert.deepEqual(worker.args.slice(-flag.length - 2), [
        ...flag,
        "--",
        "filter",
      ]);
    }
  }
  const filters = workers.flatMap((event) => event.args.slice(3, -2));
  assert.equal(new Set(filters).size, filters.length);
  const duplicate = run("3,3");
  assert.notEqual(duplicate.result.status, 0);
  assert.deepEqual(duplicate.trace, []);
});

test("self-hosted Linux runners isolate preview ports without changing local runs", () => {
  const env = {
    RUNNER_NAME: "evo-a",
    RUNNER_ENVIRONMENT: "self-hosted",
    GITHUB_RUN_ID: "100",
  };
  const target = previewHost(env, "linux");
  assert.match(target, /^127\.\d+\.\d+\.\d+$/);
  assert.equal(previewHost({ ...env }, "linux"), target);
  assert.notEqual(
    previewHost({ ...env, RUNNER_NAME: "evo-b" }, "linux"),
    target,
  );
  assert.notEqual(
    previewHost({ ...env, GITHUB_RUN_ID: "101" }, "linux"),
    target,
  );
  assert.equal(previewHost({}, "linux"), "localhost");
  assert.equal(
    previewHost({ ...env, RUNNER_ENVIRONMENT: "github-hosted" }, "linux"),
    "localhost",
  );
  assert.equal(previewHost(env, "win32"), "localhost");
  assert.throws(
    () => previewHost({ RUNNER_ENVIRONMENT: "self-hosted" }, "linux"),
    /runner name/,
  );
});
