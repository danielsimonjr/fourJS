// Exercise the production workflow definitions, including the shell gate used before Changesets.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { Lexer, Parser, Evaluator, data } from "@actions/expressions";

function workflow(name) {
  return parse(
    readFileSync(
      new URL(`../.github/workflows/${name}.yml`, import.meta.url),
      "utf8",
    ),
  );
}

const ci = workflow("ci");
const work = workflow("ci-work");
const release = workflow("release");
const verifyRelease = workflow("verify-release");
const publish = release.jobs.release;
const guard = publish.steps.find((step) => step.id === "current");
const changesets = publish.steps.find((step) =>
  step.uses?.startsWith("changesets/action@"),
);

test("routes eligible main pushes through full CI once and preserves the standalone PR and dispatch gate", () => {
  assert.deepEqual(release.on.push.branches, ["main"]);
  assert.deepEqual(Object.keys(ci.on).sort(), [
    "pull_request",
    "workflow_call",
    "workflow_dispatch",
  ]);
  assert.deepEqual(ci.on.pull_request.branches, ["main"]);
  assert.ok("workflow_dispatch" in release.on);
  assert.equal(verifyRelease.jobs.ci.uses, "./.github/workflows/ci.yml");
  assert.equal(verifyRelease.jobs.ci.needs, "candidate");
  assert.equal(
    verifyRelease.jobs.ci.if,
    "needs.candidate.outputs.superseded != 'true'",
  );
  assert.deepEqual(verifyRelease.jobs.candidate.permissions, {
    contents: "read",
  });
  assert.equal(
    verifyRelease.jobs.candidate.steps[0].if,
    "github.event_name == 'push'",
  );
  assert.equal(release.jobs.ci.uses, "./.github/workflows/verify-release.yml");
  assert.deepEqual(release.jobs.ci.concurrency, {
    group:
      "release-verify-${{ github.event_name == 'push' && github.run_attempt == 1 && github.ref || github.run_id }}",
    "cancel-in-progress": false,
  });
  assert.deepEqual(verifyRelease.permissions, { contents: "read" });
  assert.equal(
    verifyRelease.on.workflow_call.outputs.verified.value,
    "${{ jobs.ci.outputs.verified }}",
  );
  assert.equal(
    verifyRelease.on.workflow_call.outputs.superseded.value,
    "${{ jobs.candidate.outputs.superseded == 'true' || jobs.ci.outputs.superseded == 'true' }}",
  );
  assert.equal(release.concurrency, undefined);
  assert.equal(ci.jobs.ci.name, "Build, test, and checks");
  assert.equal(ci.jobs.ci.needs, "work");
  assert.equal(ci.concurrency, undefined);
  assert.equal(work.concurrency, undefined);
  assert.equal(ci.jobs.work.uses, "./.github/workflows/ci-work.yml");
  assert.deepEqual(ci.jobs.work.concurrency, {
    group:
      "ci-work-${{ github.workflow }}-${{ github.event.pull_request.number || github.run_id }}",
    "cancel-in-progress": "${{ github.event_name == 'pull_request' }}",
  });
  assert.equal(
    ci.jobs.work.with.release_verification,
    "${{ inputs.release_verification || false }}",
  );
  assert.deepEqual(Object.keys(work.jobs).sort(), [
    "checks",
    "runtime",
    "scope",
  ]);
  const outputs = work.on.workflow_call.outputs;
  assert.equal(outputs.scope.value, "${{ jobs.scope.result }}");
  assert.equal(outputs.prose.value, "${{ jobs.scope.outputs.prose }}");
  assert.equal(
    outputs.results.value,
    "${{ format('{0},{1}', jobs.checks.result, jobs.runtime.result) }}",
  );
  assert.deepEqual(ci.jobs.ci.steps.at(-1).env, {
    WORK: "${{ needs.work.result }}",
    SCOPE: "${{ needs.work.outputs.scope }}",
    PROSE: "${{ needs.work.outputs.prose }}",
    RESULTS: "${{ needs.work.outputs.results }}",
  });
  for (const output of ["verified", "superseded"]) {
    assert.equal(
      ci.on.workflow_call.outputs[output].value,
      "${{ jobs.work.outputs." + output + " }}",
    );
  }
});

test("keeps PR documentation gates independent and coalesces obsolete main documentation", () => {
  const docs = workflow("doc-gates");
  assert.deepEqual(docs.on.push.branches, ["main"]);
  assert.deepEqual(docs.on.pull_request.branches, ["main"]);
  assert.ok("workflow_dispatch" in docs.on);
  assert.deepEqual(docs.permissions, { contents: "read" });
  assert.deepEqual(docs.concurrency, {
    group:
      "doc-gates-${{ github.run_attempt == 1 && (github.event.pull_request.number || (github.event_name == 'push' && github.ref)) || github.run_id }}",
    "cancel-in-progress":
      "${{ github.run_attempt == 1 && (github.event_name == 'pull_request' || github.event_name == 'push') }}",
  });
});

test("serializes privileged main-only work after verification and preserves the npm credential policy", () => {
  assert.equal(publish.needs, "ci");
  assert.equal(
    publish.if,
    "github.ref == 'refs/heads/main' && needs.ci.outputs.verified == 'true' && needs.ci.outputs.superseded != 'true'",
  );
  assert.deepEqual(publish.concurrency, {
    group: "release",
    "cancel-in-progress": false,
    queue: "max",
  });
  assert.equal(
    publish.steps.find((step) => step.uses?.startsWith("actions/checkout@"))
      .with.ref,
    "${{ github.sha }}",
  );
  assert.equal(
    publish.steps.indexOf(guard) + 1,
    publish.steps.indexOf(changesets),
  );
  assert.equal(changesets.if, "steps.current.outputs.verified == 'true'");
  assert.equal(
    changesets.with.publish,
    "${{ steps.npm.outputs.configured == 'true' && 'bun run release:publish' || '' }}",
  );
  assert.equal(changesets.env.NODE_AUTH_TOKEN, "${{ secrets.NPM_TOKEN }}");
});

test("accepts the verified SHA, skips an older SHA and fails closed when main cannot be read", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "four-release-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git("init", "--quiet", "--initial-branch=main");
  git("remote", "add", "origin", dir);
  const commit = () => {
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "--allow-empty",
      "--quiet",
      "-m",
      "test",
    );
    return git("rev-parse", "HEAD");
  };
  const output = join(dir, "output");
  const check = (sha) => {
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-e", "-c", guard.run], {
      cwd: dir,
      env: { ...process.env, GITHUB_SHA: sha, GITHUB_OUTPUT: output },
    });
    return [result.status, readFileSync(output, "utf8").trim()];
  };
  const first = commit();
  assert.deepEqual(check(first), [0, "verified=true"]);
  const next = commit();
  assert.deepEqual(check(first), [0, "verified=false"]);
  assert.deepEqual(check(next), [0, "verified=true"]);
  git("branch", "-m", "other");
  const [status, result] = check(next);
  assert.notEqual(status, 0);
  assert.equal(result, "");
});

test("release consumes all verification results without queuing a status runner", () => {
  const aggregate = ci.jobs.ci;
  assert.ok(
    aggregate.if.startsWith("always() && !inputs.release_verification &&"),
  );
  assert.equal(
    work.jobs.scope.if.includes("!inputs.release_verification"),
    true,
  );
  for (const job of [work.jobs.checks, work.jobs.runtime]) {
    assert.equal(job.needs, "scope");
    assert.equal(
      job.if,
      "always() && !cancelled() && needs.scope.outputs.prose != 'true'",
    );
  }
  assert.deepEqual(ci.permissions, { contents: "read" });
  const tip = work.jobs.checks.steps.at(-1);
  assert.equal(tip.id, "tip");
  assert.equal(tip.if, undefined);
  assert.equal(ci.on.workflow_call.inputs.release_verification.default, false);
  assert.equal(verifyRelease.jobs.ci.with.release_verification, true);
  assert.deepEqual(work.jobs.runtime.steps.at(-1), tip);
  const gates = work.on.workflow_call.outputs.superseded.value;
  const verified = work.on.workflow_call.outputs.verified.value;
  assert.equal(
    work.jobs.checks.outputs.superseded,
    "${{ steps.tip.outputs.superseded }}",
  );
  assert.equal(
    work.jobs.checks.outputs.verified,
    "${{ steps.tip.outputs.verified }}",
  );
  assert.ok(verified.includes("jobs.checks.outputs.verified == 'true'"));
  assert.ok(gates.includes("jobs.checks.outputs.superseded == 'true'"));
  const job = "runtime";
  for (const shard of work.jobs[job].strategy.matrix.shard) {
    const v = "verified_" + shard;
    assert.equal(
      work.jobs[job].outputs[v],
      "${{ steps.tip.outputs." + v + " }}",
    );
    assert.ok(
      verified.includes("jobs." + job + ".outputs." + v + " == 'true'"),
    );
    const key = "superseded_" + shard;
    assert.equal(
      work.jobs[job].outputs[key],
      "${{ steps.tip.outputs." + key + " }}",
    );
    assert.ok(gates.includes("jobs." + job + ".outputs." + key + " == 'true'"));
  }
});

test("skips the privileged queue only after a successful lookup of a different valid SHA", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "four-release-lookup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "output"),
    current = "a".repeat(40),
    next = "b".repeat(40);
  const script = work.jobs.checks.steps.at(-1).run;
  const lookup = (
    tip,
    status,
    shard = "",
    event = "push",
    check = script,
    extraEnv = {},
  ) => {
    writeFileSync(output, "");
    const shell =
      'gh() { [[ "$*" == "api repos/example/four/git/ref/heads/main --jq .object.sha" ]] || return 99; echo "$TEST_TIP"; return "$TEST_STATUS"; }\n';
    const result = spawnSync("bash", ["-e", "-c", shell + check], {
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "example/four",
        GITHUB_REF: "refs/heads/main",
        GITHUB_EVENT_NAME: event,
        GITHUB_SHA: current,
        GITHUB_OUTPUT: output,
        RELEASE_CHECK_SHARD: shard,
        ...extraEnv,
        TEST_TIP: tip,
        TEST_STATUS: String(status),
      },
    });
    assert.equal(result.status, 0);
    return readFileSync(output, "utf8").trim();
  };
  const candidate = verifyRelease.jobs.candidate.steps[0].run;
  const preflight = (tip, status) => lookup(tip, status, "", "push", candidate);
  assert.equal(preflight(next, 0), "superseded=true");
  assert.equal(preflight(current, 0), "");
  assert.equal(preflight(next, 1), "");
  for (const invalid of ["", "null", "incomplete", next + "\n" + current])
    assert.equal(preflight(invalid, 0), "");
  const queued = work.jobs.checks.steps[0];
  for (const job of [work.jobs.checks, work.jobs.runtime]) {
    assert.deepEqual(job.steps[0], queued);
    for (const step of job.steps.slice(1, -1)) {
      assert.ok(
        step.if.includes("steps.queued.outputs.superseded != 'true'"),
        step.name,
      );
    }
  }
  assert.equal(
    queued.if,
    "inputs.release_verification && github.event_name == 'push'",
  );
  assert.equal(queued.env.RELEASE_CHECK_SHARD, "");
  const onStart = (value, status) =>
    lookup(value, status, "", "push", queued.run, { CHECK_ON_START: "true" });
  assert.equal(onStart(current, 0), "");
  assert.equal(onStart(next, 0), "superseded=true");
  assert.equal(onStart(next, 1), "");
  assert.equal(onStart("invalid", 0), "");
  assert.equal(
    lookup(current, 0, "3", "push", script, { ALREADY_SUPERSEDED: "true" }),
    "superseded_3=true",
  );
  assert.equal(
    work.jobs.runtime.strategy["max-parallel"],
    "${{ inputs.release_verification && 2 || 3 }}",
  );
  assert.equal(lookup(next, 0), "verified=true\nsuperseded=true");
  assert.equal(lookup(next, 0, "3"), "verified_3=true\nsuperseded_3=true");
  assert.equal(lookup(current, 0), "verified=true");
  assert.equal(lookup(next, 1), "verified=true");
  assert.equal(lookup(next, 0, "2", "workflow_dispatch"), "verified_2=true");
  for (const invalid of ["", "null", "incomplete", next + "\n" + current])
    assert.equal(lookup(invalid, 0), "verified=true");
});

test("the first two runtime workers run every plain and instrumented partition and one remaining suite", () => {
  const job = work.jobs.runtime;
  const coverage = job.steps.find(
    (step) => step.name === "Unit test coverage thresholds",
  );
  const plain = job.steps.find((step) => step.name === "Plain package tests");
  const remaining = job.steps.find(
    (step) => step.name === "Cross-package deterministic and remaining suites",
  );
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.equal(job.strategy["fail-fast"], false);
  assert.deepEqual(job.strategy.matrix.shard, [1, 2, 3]);
  assert.ok(coverage.if.includes("matrix.shard <= 2"));
  assert.ok(plain.if.includes("matrix.shard <= 2"));
  assert.equal(coverage.run, "bun run coverage --shard=${{ matrix.shard }}/2");
  assert.equal(plain.env.COVERAGE_SHARD, "${{ matrix.shard }}");
  assert.ok(plain.if.includes("!cancelled()"));
  assert.ok(plain.if.includes("steps.build.outcome == 'success'"));
  for (const shard of [1, 2]) {
    const args = execFileSync(
      "bash",
      ["-ec", 'bun() { echo "$@"; }\n' + plain.run],
      {
        env: { ...process.env, COVERAGE_SHARD: String(shard) },
        encoding: "utf8",
      },
    );
    assert.equal(args.trim(), `run test --shard=${3 - shard}/2`);
  }
  assert.ok(remaining.if.includes("matrix.shard == 2"));
  assert.equal(
    remaining.run,
    "bun run test:suites --exclude 'tests/integration/**'",
  );
});

test("every consolidated runtime worker requires affirmative evidence from its assigned steps", () => {
  const job = work.jobs.runtime;
  const browser = job.steps.find((step) => step.id === "browser");
  assert.equal(
    browser.env.BROWSER_SHARDS,
    "${{ matrix.shard == 3 && '3,4' || matrix.shard }}",
  );
  assert.equal(
    browser.run,
    'node tools/ci/browser-shard.mjs "$BROWSER_SHARDS"',
  );
  const confirm = job.steps.find(
    (step) => step.name === "Confirm required runtime checks",
  );
  const states = [
    ["success", "success", "success", "success", "skipped"],
    ["success", "skipped", "success", "success", "success"],
    ["success", "skipped", "skipped", "skipped", "skipped"],
  ];
  const keys = ["BROWSER", "SIZE", "COVERAGE", "PLAIN", "REMAINING"];
  for (const [index, expected] of states.entries()) {
    const env = Object.fromEntries(keys.map((name, i) => [name, expected[i]]));
    const evaluate = (overrides) =>
      spawnSync("bash", ["-ec", confirm.run], {
        env: { ...process.env, ...env, SHARD: String(index + 1), ...overrides },
      }).status;
    assert.equal(evaluate({}), 0);
    for (const key of keys) {
      assert.equal(evaluate({ [key]: "" }), 1);
      assert.equal(evaluate({ [key]: "cancelled" }), 1);
    }
  }
});

test("browser preparation waits for the build and requires the browser install to pass", () => {
  const prepare = work.jobs.runtime.steps.find(
    (step) => step.name === "Build examples and install Playwright Chromium",
  );
  const mocks = [
    'bun() { if [[ "$*" == "run build" ]]; then return "$BUILD"; fi; [[ "$*" == "run examples:build" ]] || return 99; echo examples; return "$EXAMPLES"; }',
    'bunx() { [[ "$*" == "playwright install --with-deps --only-shell chromium" ]] || return 99; return "$INSTALL"; }',
  ].join("\n");
  for (const [build, examples, install, expected] of [
    [0, 0, 0, 0],
    [3, 0, 0, 3],
    [0, 4, 0, 4],
    [0, 0, 5, 5],
    [3, 0, 5, 3],
  ]) {
    const result = spawnSync("bash", ["-e", "-c", mocks + "\n" + prepare.run], {
      encoding: "utf8",
      env: {
        ...process.env,
        BUILD: String(build),
        EXAMPLES: String(examples),
        INSTALL: String(install),
      },
    });
    assert.equal(result.status, expected);
    assert.equal(result.stdout.includes("examples"), build === 0);
  }
});

test("browser routing keeps timing, golden and new suites isolated and assigns every entry once", async () => {
  const { browserShards } = await import("./ci/browser-shards.mjs");
  const paths = [
    "tests/browser/smoothness.spec.ts",
    "tests/browser/one-scene-everything-moves.spec.ts",
    "tests/visual/ui-demo.spec.ts",
    "tests/browser/new.spec.ts",
    "tests/browser/gpu-readback.spec.ts",
  ];
  const files = paths.map((path, i) => ({ path, count: i + 1 }));
  const means = Object.fromEntries(
    paths.filter((p) => !p.endsWith("/new.spec.ts")).map((p) => [p, 25]),
  );
  const lanes = browserShards(files, means);
  assert.equal(lanes.length, 4);
  assert.deepEqual(
    lanes.map((l) => l.workers),
    [1, 1, 2, 2],
  );
  const assigned = lanes.flatMap((lane) => lane.files);
  assert.equal(assigned.length, paths.length);
  assert.deepEqual(new Set(assigned), new Set(paths));
  assert.deepEqual(lanes[2].files, [paths.at(-1)]);
  assert.equal(
    lanes.reduce((s, l) => s + l.tests, 0),
    15,
  );
});

test("shares measured functional files with solo runners while preserving timing isolation", async () => {
  const { browserShards } = await import("./ci/browser-shards.mjs");
  const files = [
    "animation",
    "smoothness",
    "a",
    "b",
    "c",
    "d",
    "e",
    "f",
    "g",
    "h",
    "i",
    "j",
    "k",
    "l",
  ].map((name) => ({ path: `tests/browser/${name}.spec.ts`, count: 1 }));
  const means = Object.fromEntries(files.map((f) => [f.path, 1000]));
  const lanes = browserShards(files, means);
  assert.ok(lanes.slice(0, 2).every((l) => l.files.length > 1));
  assert.ok(
    lanes
      .slice(0, 2)
      .every((l) => l.files.some((p) => /animation|smoothness/.test(p))),
  );
  assert.equal(new Set(lanes.flatMap((l) => l.files)).size, files.length);
  assert.ok(Math.max(...lanes.map((l) => l.duration / l.workers)) <= 3000);
});

test("format verification scans the full tree by content and only trusted main verification saves the shared seed", () => {
  const steps = work.jobs.checks.steps;
  const restore = steps.find((step) => step.id === "format_cache");
  const check = steps.find((step) => step.name === "Check formatting");
  const save = steps.find(
    (step) => step.name === "Save verified formatting entries",
  );
  assert.match(restore.uses, /^actions\/cache\/restore@[0-9a-f]{40}$/);
  assert.match(save.uses, /^actions\/cache\/save@[0-9a-f]{40}$/);
  assert.match(
    check.run,
    /bun run format:check --cache --cache-strategy content/,
  );
  assert.equal(restore.with.path, save.with.path);
  assert.equal(
    save.with.key,
    "${{ steps.format_cache.outputs.cache-primary-key }}",
  );
  assert.equal(
    save.if,
    "github.ref == 'refs/heads/main' && (inputs.release_verification || github.event_name == 'workflow_dispatch') && steps.queued.outputs.superseded != 'true' && steps.format_cache.outputs.cache-hit != 'true'",
  );
  assert.ok(
    steps.indexOf(restore) < steps.indexOf(check) &&
      steps.indexOf(check) < steps.indexOf(save),
  );
});

test("only branches that attempt prose classification can wait for its runner", () => {
  const expression = new Parser(
    new Lexer(work.jobs.scope.if).lex().tokens,
    ["github", "inputs"],
    [],
  ).parse();
  const repository = "owner/fourJS";
  function classifies({
    ref,
    body = "",
    author = "dependabot[bot]",
    headRepository = repository,
    event = "pull_request",
    release = false,
    files = 2,
  }) {
    const context = JSON.parse(
      JSON.stringify({
        github: {
          repository,
          head_ref: ref,
          event_name: event,
          event: {
            pull_request: {
              body,
              user: { login: author },
              head: { repo: { full_name: headRepository } },
              changed_files: files,
            },
          },
        },
        inputs: { release_verification: release },
      }),
      data.reviver,
    );
    return new Evaluator(expression, context).evaluate().value;
  }

  const dependabot = parse(
    readFileSync(new URL("../.github/dependabot.yml", import.meta.url), "utf8"),
  );
  const bun = dependabot.updates.find(
    (update) =>
      update["package-ecosystem"] === "bun" && update.directory === "/",
  );
  for (const group of ["dev-dependencies", "production-dependencies"]) {
    assert.ok(Object.hasOwn(bun.groups, group));
    const ref = "dependabot/bun/" + group + "-82cba3f859";
    const body =
      "Bumps the " + group + " group with 1 update in the / directory";
    assert.equal(classifies({ ref, body }), false);
    for (const override of [
      { author: "dependabot" },
      { author: "developer" },
      { headRepository: "fork/fourJS" },
      { body: "Bumps an individual dependency" },
      { body: body.replace(group, group + "-extra") },
      { body: body.replace(group, "another-configured-group") },
      { ref: ref.replace(group, "unconfigured") },
      { ref: ref.replace("bun/", "bun-updates/") },
      { ref: ref.replace("-82cba3f859", "-ledger") },
    ]) {
      assert.equal(classifies({ ref, body, ...override }), true);
    }
  }
  for (const ref of [
    "ci/example",
    "parity/example",
    "perf/example",
    "dependabot/github_actions/checkout",
  ]) {
    assert.equal(classifies({ ref }), false);
    assert.equal(classifies({ ref: ref + "-ledger" }), true);
  }
  assert.equal(classifies({ ref: "docs/evidence" }), true);
  assert.equal(classifies({ ref: "docs/evidence", files: 9 }), false);
  assert.equal(classifies({ ref: "docs/evidence", release: true }), false);
  for (const event of ["push", "workflow_dispatch", "pull_request_target"]) {
    assert.equal(classifies({ ref: "docs/evidence", event }), false);
  }
});

test("the optional lockfile refresh skips exclusively workflow-file changes", () => {
  const trigger = workflow("dependabot-bun-lock").on.pull_request;
  assert.deepEqual(trigger.branches, ["main"]);
  assert.deepEqual(trigger["paths-ignore"], [".github/workflows/**"]);
});

test("full documentation verification catches broken ledger links from any branch", async (t) => {
  const { checkAllLedgerLinks } = await import("./ci/parity-ledgers.mjs");
  const root = mkdtempSync(join(tmpdir(), "four-ledger-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const docs = join(root, "docs");
  mkdirSync(docs);
  for (const ledger of [
    "EXPORTERS",
    "PARITY-STATUS",
    "POSTPROCESSING",
    "SHADER-ADDONS",
    "TEXTURES",
    "TSL-COMPUTE",
    "TSL-ACCESSORS",
    "TSL-MATH-UTILITIES",
  ])
    writeFileSync(join(docs, "R187-" + ledger + ".md"), "# Evidence\n");
  const file = join(docs, "R187-TEXTURES.md");
  writeFileSync(file, "[Reference](R187-EXPORTERS.md#evidence)");
  assert.doesNotThrow(() => checkAllLedgerLinks(root));
  writeFileSync(file, "[Reference](R187-EXPORTERS.md#missing)");
  assert.throws(() => checkAllLedgerLinks(root), /missing heading/);
});

test("shader inventory prose preserves its runnable program and resolves reference-style evidence", async (t) => {
  const { proseLedgerPaths, checkLedgerLinks } =
    await import("./ci/parity-ledgers.mjs");
  const path = "docs/R187-TSL-MATH-UTILITIES.md";
  const root = mkdtempSync(join(tmpdir(), "four-inventory-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "docs"));
  const program =
    "## Reproduce the denominator\n\nRun the script.\n\n```js\nconsole.log(1);\n```";
  const base =
    "See [GPU], [Gpu][] and [other text][gpu].\n\n[GPU]: fixture.md#evidence\n\n" +
    program;
  writeFileSync(join(root, "docs", "fixture.md"), "# Evidence\n");
  const file = join(root, path);
  const validate = (text) => checkLedgerLinks(file, text, root);
  const route = (after) =>
    proseLedgerPaths(
      ":100644 100644 abc def M\0" + path + "\0",
      (_path, rev) => (rev === "HEAD" ? after : base),
    );
  assert.deepEqual(route(base.replace("See", "Evidence for")), [path]);
  assert.deepEqual(
    route(base + "\nAt [`abc123`](https://example.com/commit/abc123)"),
    [path],
  );
  assert.doesNotThrow(() => validate(base));
  for (const after of [
    base.replace("log(1)", "log(2)"),
    base.replace(program, ""),
    base + "\n```js\nconsole.log(1);\n```",
    base + "\n    new code",
    base + "\n<script>",
    base + "\n[New]: <some path>",
    base + "\n[a [nested] label][gpu]",
    base + "\n\\[escaped]",
  ])
    assert.deepEqual(route(after), []);
  assert.throws(
    () => validate(base.replace("and [other text][gpu]", "and [Missing]")),
    /Missing ledger reference/,
  );
  assert.throws(
    () => validate(base + "\n[gpu]: fixture.md"),
    /Duplicate ledger reference/,
  );
  assert.throws(
    () => validate(base.replace("#evidence", "#missing")),
    /missing heading/,
  );
  assert.throws(
    () => validate(base.replace("fixture.md#evidence", "missing.md")),
    /ENOENT/,
  );
  assert.throws(() => validate(base + "\n[Unused]: missing.md"), /ENOENT/);
  assert.throws(
    () => validate(base.replace("fixture.md#evidence", "../../outside")),
    /Outside repository/,
  );
});

test("accessor evidence preserves the checked-in public-export reproduction and resolves changed links", async (t) => {
  const { checkLedgerLinks, proseLedgerPaths } =
    await import("./ci/parity-ledgers.mjs");
  const file = "docs/R187-TSL-ACCESSORS.md";
  const before = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const after =
    before +
    "\nAdditional comparisons cover `reflectView` and `refractView`.\n";
  const record = ":100644 100644 abc def M\0" + file + "\0";
  const route = (text, diff = record) =>
    proseLedgerPaths(diff, (_file, revision) =>
      revision === "HEAD" ? text : before,
    );

  assert.deepEqual(route(after), [file]);
  const heading = "## Counting and verification";
  for (const changed of [
    after.replace(/^```js$/m, '```js\nconsole.log("a different export");'),
    after.replace(heading, heading + "\n\nDifferent counting rules."),
    after + "\n```js\nconsole.log(0);\n```",
  ]) {
    assert.notEqual(changed, after);
    assert.deepEqual(route(changed), []);
  }
  assert.deepEqual(
    route(
      after,
      record +
        ":100644 100644 abc def M\0tools/docs/three-parity-inventory.mjs\0",
    ),
    [],
  );
  assert.deepEqual(
    route(after, ":000000 100644 000 def A\0" + file + "\0"),
    [],
  );

  const root = mkdtempSync(join(tmpdir(), "four-accessor-ledger-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "docs", "fixture.md"), "# Compared\n");
  const evidence =
    "- `textureLoad`. [Evidence][GPU]\n\n[GPU]: fixture.md#compared\n\n" +
    before.slice(before.indexOf(heading));
  const validate = (text) => checkLedgerLinks(join(root, file), text, root);
  assert.doesNotThrow(() => validate(evidence));
  assert.throws(
    () => validate(evidence.replace("#compared", "#absent")),
    /missing heading/,
  );
  assert.throws(
    () => validate(evidence.replace("[Evidence][GPU]", "[Evidence][Missing]")),
    /Missing ledger reference/,
  );
});

test("only regular edits to existing prose ledgers can skip runtime checks", async () => {
  const { proseLedgerPaths } = await import("./ci/parity-ledgers.mjs");
  const path = "docs/R187-PARITY-STATUS.md";
  const diff = (name, status = "M", mode = "100644") =>
    `:100644 ${mode} abc def ${status}\0${name}\0`;
  assert.deepEqual(
    proseLedgerPaths(diff(path), () => "Evidence table"),
    [path],
  );
  for (const bad of [
    "",
    diff("docs/guides/example.md"),
    diff(path) + diff("src/example.ts"),
    diff(path, "D"),
    diff(path, "M", "120000"),
  ])
    assert.deepEqual(
      proseLedgerPaths(bad, () => "text"),
      [],
    );
  for (const marker of ["```ts", "~~~js", "    import x", "<script>"])
    for (const rev of ["HEAD^1", "HEAD"])
      assert.deepEqual(
        proseLedgerPaths(diff(path), (_file, revision) =>
          revision === rev ? marker : "text",
        ),
        [],
      );
});

test("only affirmative verification can skip the protected rejection job", () => {
  const gate = ci.jobs.ci;
  const always = {
    name: "always",
    minArgs: 0,
    maxArgs: 0,
    call: () => new data.BooleanData(true),
  };
  const expression = new Parser(
    new Lexer(gate.if).lex().tokens,
    ["needs", "inputs", "github"],
    [always],
  ).parse();
  const functions = new Map([["always", always]]);
  const rejects = (
    work,
    scope,
    prose,
    results,
    event = "pull_request",
    release = false,
    verified = "true",
  ) => {
    const context = JSON.parse(
      JSON.stringify({
        needs: {
          work: { result: work, outputs: { scope, prose, results, verified } },
        },
        github: { event_name: event },
        inputs: { release_verification: release },
      }),
      data.reviver,
    );
    return new Evaluator(expression, context, functions).evaluate().value;
  };
  const full = "success,success";
  const skipped = "skipped,skipped";
  assert.equal(rejects("success", "success", "true", skipped), false);
  assert.equal(rejects("success", "success", "", full), false);
  assert.equal(
    rejects("success", "skipped", "", full, "workflow_dispatch"),
    false,
  );
  for (const work of ["failure", "cancelled", "skipped", undefined]) {
    assert.equal(rejects(work, "success", "", full), true);
    assert.equal(rejects(work, "success", "true", skipped), true);
    assert.equal(rejects(work, undefined, undefined, undefined), true);
  }
  for (const bad of ["failure", "cancelled", "skipped", ""]) {
    for (let i = 0; i < 2; i++) {
      const statuses = ["success", "success"];
      statuses[i] = bad;
      assert.equal(rejects("success", "success", "", statuses.join(",")), true);
    }
  }
  for (const args of [
    ["success", undefined, "", full],
    ["success", "failure", "", full],
    ["success", "success", "true", skipped, "workflow_dispatch"],
    ["success", "skipped", "true", skipped],
    ["success", "success", "", skipped],
    ["success", "success", "", undefined],
    ["success", "success", "", full, "pull_request", false, ""],
    ["success", "success", "", full, "pull_request", false, "false"],
  ])
    assert.equal(rejects(...args), true);
  assert.equal(
    rejects("failure", undefined, undefined, undefined, "push", true),
    false,
  );
  // Release consumes the existing verification outputs. Every scheduled PR rejection fails.
  assert.equal(
    spawnSync("bash", ["-e", "-c", gate.steps.at(-1).run]).status,
    1,
  );
});

test("merge readiness rejects drafts, pending duplicates and incomplete documentation", async () => {
  const { mergeableCiCheck } = await import("./ci/verified-pr.mjs");
  const check = (name, workflowName) => ({
    name,
    workflowName,
    status: "COMPLETED",
    conclusion: "SUCCESS",
  });
  const ciCheck = check(ci.jobs.ci.name, "CI");
  const architecture = check("Architecture docs gate", "Doc Gates");
  const docs = check("Code docs gate", "Doc Gates");
  const pr = {
    baseRefName: "main",
    state: "OPEN",
    isDraft: false,
    mergeStateStatus: "CLEAN",
    statusCheckRollup: [architecture, docs, ciCheck],
  };
  assert.equal(mergeableCiCheck(pr), ciCheck);
  assert.throws(() => mergeableCiCheck({ ...pr, isDraft: true }), /not ready/);
  for (const statusCheckRollup of [
    [architecture, docs, ciCheck, { ...ciCheck, status: "QUEUED" }],
    [architecture, ciCheck],
    [architecture, { ...docs, conclusion: "FAILURE" }, ciCheck],
  ])
    assert.throws(() => mergeableCiCheck({ ...pr, statusCheckRollup }));
});

test("the merge monitor accepts only the actual completed producer jobs behind a skipped required check", async () => {
  const { hasWorkerEvidence } = await import("./ci/verified-pr.mjs");
  const run = {
    event: "pull_request",
    path: ".github/workflows/ci.yml",
    head_sha: "abc",
    status: "completed",
    conclusion: "success",
  };
  const gate = {
    id: 9,
    name: ci.jobs.ci.name,
    conclusion: "skipped",
    runner_id: null,
  };
  const scope = {
    name: "work / " + work.jobs.scope.name,
    conclusion: "success",
    steps: [
      {
        name: "Classify the immutable merge and check ledger links",
        conclusion: "success",
      },
      {
        name: "Verify ledger formatting and documentation",
        conclusion: "success",
      },
    ],
  };
  const group = (name, conclusion) => ({ name: "work / " + name, conclusion });
  const full = [gate, scope, group(work.jobs.checks.name, "success")];
  const prose = [gate, scope, group(work.jobs.checks.name, "skipped")];
  const runtime = work.jobs.runtime;
  prose.push(group(runtime.name, "skipped"));
  for (const shard of runtime.strategy.matrix.shard) {
    const job = group(
      runtime.name.replace("${{ matrix.shard }}", String(shard)),
      "success",
    );
    const steps = ["Browser test", "Confirm required runtime checks"];
    if (shard <= 2)
      steps.push("Unit test coverage thresholds", "Plain package tests");
    if (shard === 1) steps.push("Check bundle size");
    if (shard === 2)
      steps.push("Cross-package deterministic and remaining suites");
    job.steps = steps.map((name) => ({ name, conclusion: "success" }));
    full.push(job);
  }
  const proof = (jobs, context = run) =>
    hasWorkerEvidence(context, jobs, "abc", 9);
  const legacy = [
    ...full.slice(0, 3),
    ...[1, 2].map((n) =>
      group("Package tests and coverage (" + n + "/2)", "success"),
    ),
    ...[1, 2, 3, 4].map((n) => group("Browser tests (" + n + "/4)", "success")),
  ];
  assert.equal(proof(legacy), true);
  assert.equal(proof([...legacy, full.at(-1)]), false);
  for (const job of full.slice(3)) {
    for (const step of job.steps) {
      const missing = { ...job, steps: job.steps.filter((s) => s !== step) };
      assert.equal(proof(full.map((j) => (j === job ? missing : j))), false);
    }
  }
  assert.equal(proof(full), true);
  assert.equal(proof(prose), true);
  const expandedProse = [
    ...prose.slice(0, 3),
    ...full.slice(3).map((job) => ({ ...job, conclusion: "skipped" })),
  ];
  assert.equal(proof(expandedProse), true);
  assert.equal(proof(expandedProse.slice(0, -1)), false);
  assert.equal(
    proof([{ ...gate, runner_name: "hosted" }, ...full.slice(1)]),
    false,
  );
  assert.equal(proof(full, { ...run, event: "workflow_dispatch" }), true);
  assert.equal(proof(prose, { ...run, event: "workflow_dispatch" }), false);
  for (const change of [
    { head_sha: "old" },
    { conclusion: "failure" },
    { status: "queued" },
    { event: "push" },
    { path: ".github/workflows/release.yml" },
  ])
    assert.equal(proof(full, { ...run, ...change }), false);
  assert.equal(proof(full.slice(0, -1)), false);
  assert.equal(proof([...full, full.at(-1)]), false);
  for (const conclusion of ["cancelled", "skipped", "failure", undefined])
    assert.equal(
      proof([...full.slice(0, -1), { ...full.at(-1), conclusion }]),
      false,
    );
  assert.equal(proof([{ ...gate, id: 10 }, ...full.slice(1)]), false);
  assert.equal(
    proof([gate, { ...scope, conclusion: "failure" }, ...full.slice(2)]),
    false,
  );
  assert.equal(
    proof([gate, { ...scope, steps: [] }, ...prose.slice(2)]),
    false,
  );
  assert.equal(
    proof([
      ...prose.slice(0, -1),
      { ...prose.at(-1), conclusion: "cancelled" },
    ]),
    false,
  );
});

test("a refreshed, immutable prose merge must descend from the event base", () => {
  const dir = mkdtempSync(join(tmpdir(), "fourjs-prose-base-"));
  const repo = join(dir, "origin"),
    checkout = join(dir, "runner");
  const run = (cwd, ...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const tool = fileURLToPath(
    new URL("./ci/parity-ledgers.mjs", import.meta.url),
  );
  try {
    mkdirSync(repo);
    run(repo, "init", "-b", "main");
    run(repo, "config", "user.name", "Test");
    run(repo, "config", "user.email", "test@example.invalid");
    mkdirSync(join(repo, "docs"));
    const path = "docs/R187-PARITY-STATUS.md";
    writeFileSync(join(repo, path), "Old text");
    run(repo, "add", ".");
    run(repo, "commit", "-m", "base");
    const base = run(repo, "rev-parse", "HEAD");
    run(repo, "switch", "-c", "feature");
    writeFileSync(join(repo, path), "New text");
    run(repo, "commit", "-am", "prose");
    const head = run(repo, "rev-parse", "HEAD");
    run(repo, "switch", "main");
    run(repo, "commit", "--allow-empty", "-m", "newer main");
    const newer = run(repo, "rev-parse", "HEAD");
    run(repo, "merge", "--no-ff", "-m", "synthetic merge", "feature");
    const merge = run(repo, "rev-parse", "HEAD");
    run(dir, "clone", "--depth=2", pathToFileURL(repo).href, checkout);
    const classify = (sha, baseSha, headSha) =>
      execFileSync(process.execPath, [tool], {
        cwd: checkout,
        env: {
          ...process.env,
          GITHUB_SHA: sha,
          BASE_SHA: baseSha,
          HEAD_SHA: headSha,
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
    assert.equal(classify(merge, base, head), path);
    assert.equal(classify(merge, newer, head), path);
    assert.equal(classify(merge, head, head), "");
    assert.equal(classify(merge, base, newer), "");
    assert.equal(classify(head, base, head), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Pages builds mixed main changes and accepts manual publication", () => {
  const pages = workflow("docs");
  assert.deepEqual(pages.on.push.branches, ["main"]);
  assert.ok("workflow_dispatch" in pages.on);
  const ignored = pages.on.push["paths-ignore"];
  // Literal exclusions keep GitHub's 300-file path-filter limit from hiding site inputs.
  assert.ok(ignored.length < 300);
  assert.ok(ignored.every((path) => /^[\w./-]+$/.test(path)));
  const runs = (paths) => paths.some((path) => !ignored.includes(path));
  assert.equal(
    runs([".github/workflows/ci-work.yml", "tools/release-workflows.test.mjs"]),
    false,
  );
  assert.equal(
    runs(["docs/R187-TSL-ACCESSORS.md", "docs/R187-TSL-MATH-UTILITIES.md"]),
    false,
  );
  for (const path of [
    ".github/workflows/docs.yml",
    "docs/SPECIFICATION.md",
    "docs/guides/custom-shaders.md",
    "packages/materials/src/index.ts",
    "website/index.html",
    "examples/first-3d-scene/main.ts",
    "tools/render-guides.mjs",
    "tools/render-spec-pdf.mjs",
    "package.json",
    "bun.lock",
  ])
    assert.equal(runs([".github/workflows/ci.yml", path]), true, path);
});
