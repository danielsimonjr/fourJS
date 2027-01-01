// Exercise the production workflow definitions, including the shell gate used before Changesets.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { evaluateExpression } from "./workflow-expressions.mjs";
import { parseYaml } from "./yaml.mjs";

function workflow(name) {
  return parseYaml(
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

test("routes auxiliary checks to the selected runner and keeps fork PRs hosted", () => {
  const repository = "owner/fourJS";
  const configured = { CI_RUNNER: "evo-x2" };
  for (const job of [work.jobs.scope, ci.jobs.ci]) {
    const select = (name, vars = configured) =>
      evaluateExpression(job["runs-on"], {
        github: {
          repository,
          event_name: "pull_request",
          event: {
            pull_request: { head: { repo: { full_name: name, fork: true } } },
          },
        },
        vars,
      });
    assert.equal(select(repository), configured.CI_RUNNER);
    assert.equal(select(repository, {}), "ubuntu-slim");
    assert.equal(select("elsewhere/fourJS"), "ubuntu-slim");
    assert.equal(select(undefined), "ubuntu-slim");
  }
  for (const [job, fallback] of [
    [workflow("benchmark-trends").jobs.measure, "ubuntu-24.04"],
    [verifyRelease.jobs.candidate, "ubuntu-slim"],
  ]) {
    assert.equal(
      evaluateExpression(job["runs-on"], { vars: configured }),
      configured.CI_RUNNER,
    );
    assert.equal(evaluateExpression(job["runs-on"], { vars: {} }), fallback);
  }
  assert.equal(release.jobs.build["runs-on"], "ubuntu-latest");
  assert.equal(publish["runs-on"], "ubuntu-latest");
});

test("checks main pushes for full PR evidence and preserves the standalone PR and dispatch gate", () => {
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
    "needs.candidate.outputs.superseded != 'true' && needs.candidate.outputs.reused != 'true'",
  );
  const readAccess = {
    contents: "read",
    actions: "read",
    "pull-requests": "read",
  };
  assert.deepEqual(verifyRelease.jobs.candidate.permissions, readAccess);
  assert.deepEqual(release.jobs.ci.permissions, readAccess);
  const candidate = verifyRelease.jobs.candidate;
  const byId = Object.fromEntries(
    candidate.steps.map((step) => [step.id, step]),
  );
  assert.equal(byId.controls.with.ref, "${{ github.event.before }}");
  assert.match(
    byId.controls.if,
    /github.event_name == 'push' && github.run_attempt == 1/,
  );
  assert.equal(byId.source.with.ref, "${{ github.sha }}");
  const audits = candidate.steps.filter((step) =>
    step.name.startsWith("Audit dependencies"),
  );
  const originals = work.jobs.checks.steps.filter((step) =>
    step.name.startsWith("Audit dependencies"),
  );
  assert.deepEqual(
    audits.map((s) => s.run),
    originals.map((s) => s.run),
  );
  assert.equal(byId.audit["working-directory"], "candidate");
  assert.equal(byId.latest.if, "steps.audit.outcome == 'success'");
  assert.equal(
    byId.source.if,
    "steps.matched.outcome == 'success' && steps.matched.outputs.matched == 'true'",
  );
  assert.equal(byId.audit.if, "steps.bun.outcome == 'success'");
  assert.equal(
    candidate.outputs.reused,
    "${{ steps.latest.outputs.current == 'true' }}",
  );
  assert.ok(
    candidate.steps
      .slice(1)
      .every((step) => step["continue-on-error"] === true),
  );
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
    "${{ jobs.candidate.outputs.reused == 'true' || jobs.ci.outputs.verified == 'true' }}",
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

test("both documentation tools run independently with the original pins and positive outcomes", (t) => {
  const jobs = workflow("doc-gates").jobs;
  assert.deepEqual(Object.keys(jobs), ["documentation"]);
  const job = jobs.documentation;
  assert.equal(job.name, "Documentation checks");
  const repository = "owner/fourJS";
  for (const [event, runner] of [
    ["pull_request", "ubuntu-24.04-arm"],
    ["push", "ubuntu-slim"],
    ["workflow_dispatch", "ubuntu-slim"],
  ]) {
    const github = {
      repository,
      event_name: event,
      event: { pull_request: { head: { repo: { full_name: repository } } } },
    };
    // Without CI_RUNNER the hosted ARM and slim runners stay in use.
    assert.equal(
      evaluateExpression(job["runs-on"], { github, vars: {} }),
      runner,
    );
    // With CI_RUNNER every event uses the configured runner.
    assert.equal(
      evaluateExpression(job["runs-on"], {
        github,
        vars: { CI_RUNNER: "evo-x2" },
      }),
      "evo-x2",
    );
  }
  // Fork pull requests stay on the hosted ARM runner.
  assert.equal(
    evaluateExpression(job["runs-on"], {
      github: {
        repository,
        event_name: "pull_request",
        event: {
          pull_request: { head: { repo: { full_name: "elsewhere/fourJS" } } },
        },
      },
      vars: { CI_RUNNER: "evo-x2" },
    }),
    "ubuntu-24.04-arm",
  );
  const checkout = job.steps.find((step) => step.name === "Checkout");
  const node = job.steps.find((step) => step.name === "Set up Node.js");
  const architecture = job.steps.find(
    (step) => step.name === "Check the architecture documents",
  );
  const code = job.steps.find(
    (step) => step.name === "Check the code doc comments",
  );
  const confirm = job.steps.find(
    (step) => step.name === "Confirm both documentation checks",
  );
  const dir = mkdtempSync(join(tmpdir(), "four-doc-binaries-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(job.steps.length, 8);
  assert.equal(checkout.id, "checkout");
  assert.equal(node.id, "node");
  assert.equal(node.with["node-version"], "22.22");
  for (const [step, pin, command] of [
    [architecture, "2.18.2", "check . --docs=docs/Architecture"],
    [code, "2.8.0", "docs check ."],
  ]) {
    assert.equal(
      step.if,
      "${{ !cancelled() && steps.checkout.outcome == 'success' && steps.node.outcome == 'success' }}",
    );
    assert.equal(step["timeout-minutes"], 10);
    assert.equal(step.shell, "bash");
    const suffix = step === architecture ? "architecture-docs" : "code-docs";
    assert.equal(step.env.TOOL_PREFIX, "${{ runner.temp }}/" + suffix);
    const prefix = join(dir, suffix);
    mkdirSync(join(prefix, "bin"), { recursive: true });
    writeFileSync(
      join(prefix, "bin", "repo-tools"),
      '#!/bin/sh\n[ "$*" = "$EXPECTED" ] || exit 99\necho checked\nexit "$CHECK"\n',
      { mode: 0o755 },
    );
    assert.equal(
      step.run.trim(),
      step === architecture
        ? `npm install --global --ignore-scripts --prefix "$TOOL_PREFIX" @danielsimonjr/repo-tools@${pin}\nexport REPO_TOOLS_CLI="$TOOL_PREFIX/bin/repo-tools"\nbun run docs:check`
        : `npm install --global --ignore-scripts --prefix "$TOOL_PREFIX" @danielsimonjr/repo-tools@${pin}\n"$TOOL_PREFIX/bin/repo-tools" ${command}`,
    );
    // bash -e stops on a failed install and never executes another globally installed version.
    const script =
      'npm() { [[ "$*" == "install --global --ignore-scripts --prefix $TOOL_PREFIX @danielsimonjr/repo-tools@$PIN" ]] || return 99; return "$INSTALL"; }\nrepo-tools() { return 99; }\n' +
      step.run;
    if (step === architecture) continue;
    for (const [install, check, expected, ran] of [
      [0, 0, 0, true],
      [7, 0, 7, false],
      [0, 9, 9, true],
    ]) {
      const out = spawnSync("bash", ["-eo", "pipefail", "-c", script], {
        env: {
          ...process.env,
          TOOL_PREFIX: prefix,
          PIN: pin,
          EXPECTED: command,
          INSTALL: String(install),
          CHECK: String(check),
        },
        encoding: "utf8",
      });
      assert.equal(out.status, expected);
      assert.equal(out.stdout.includes("checked"), ran);
    }
  }
  assert.equal(confirm.if, "${{ !cancelled() }}");
  assert.deepEqual(confirm.env, {
    ARCHITECTURE: "${{ steps.architecture.outcome }}",
    CODE: "${{ steps.code.outcome }}",
  });
  for (const a of ["success", "", "cancelled", "failure", "skipped"])
    for (const c of ["success", "", "cancelled", "failure", "skipped"]) {
      assert.equal(
        spawnSync("bash", ["-ec", confirm.run], {
          env: { ...process.env, ARCHITECTURE: a, CODE: c },
        }).status === 0,
        a === "success" && c === "success",
      );
    }
});

test("serializes privileged main-only work after verification and preserves the npm credential policy", () => {
  assert.deepEqual(publish.needs, ["ci", "build"]);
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
  assert.equal(changesets.env.NODE_AUTH_TOKEN, "${{ secrets.NPM_TOKEN }}");
});

test("Changesets uses the API without persisting Git credentials", () => {
  const checkout = publish.steps.find((step) =>
    step.uses?.startsWith("actions/checkout@"),
  );
  assert.equal(checkout.with["persist-credentials"], false);
  assert.equal(checkout.with["fetch-depth"], 0);
  assert.equal(changesets.with["github-token"], "${{ github.token }}");
  assert.equal(changesets.with["push-with-git-cli"], false);
  assert.equal(changesets.env.GITHUB_TOKEN, undefined);
});

test("Changesets v2 receives a publish script only when npm credentials are configured", (t) => {
  assert.deepEqual(Object.keys(changesets.with).sort(), [
    "commit-message",
    "github-token",
    "pr-title",
    "publish-script",
    "push-with-git-cli",
    "version-script",
  ]);
  assert.equal(changesets.with["version-script"], "bun run release:version");
  const selected = (configured) =>
    evaluateExpression(changesets.with["publish-script"], {
      steps: { npm: { outputs: { configured } } },
    });
  assert.equal(selected(undefined), "");
  const detect = publish.steps.find((step) => step.id === "npm");
  assert.equal(detect.env.NPM_TOKEN, "${{ secrets.NPM_TOKEN }}");
  const dir = mkdtempSync(join(tmpdir(), "four-npm-gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [token, expected] of [
    ["", ""],
    ["synthetic-test-input", "bun run release:publish"],
  ]) {
    const output = join(dir, token ? "present" : "absent");
    execFileSync("bash", ["-ec", detect.run], {
      env: { GITHUB_OUTPUT: output, NPM_TOKEN: token },
    });
    const result = readFileSync(output, "utf8").trim();
    assert.equal(result, "configured=" + String(Boolean(token)));
    assert.equal(selected(result.split("=")[1]), expected);
  }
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
  assert.deepEqual(work.jobs.runtime.strategy.matrix.shard, [1, 2]);
  assert.equal(lookup(next, 0), "verified=true\nsuperseded=true");
  assert.equal(lookup(next, 0, "3"), "verified_3=true\nsuperseded_3=true");
  assert.equal(lookup(current, 0), "verified=true");
  assert.equal(lookup(next, 1), "verified=true");
  assert.equal(lookup(next, 0, "2", "workflow_dispatch"), "verified_2=true");
  for (const invalid of ["", "null", "incomplete", next + "\n" + current])
    assert.equal(lookup(invalid, 0), "verified=true");
});

test("runtime, Pages and visual jobs use the configured runner only for trusted events", () => {
  const repository = "owner/fourJS";
  const hosted = "ubuntu-latest";
  const configured = { CI_RUNNER: "evo-x2" };
  const docs = workflow("docs").jobs;
  const same = { head: { repo: { full_name: repository, fork: false } } };
  for (const job of [
    work.jobs.runtime,
    docs.build,
    docs.deploy,
    workflow("visual-goldens").jobs.record,
  ]) {
    const select = (event_name, pull_request, vars = configured) =>
      evaluateExpression(job["runs-on"], {
        github: { repository, event_name, event: { pull_request } },
        inputs: {
          release_verification:
            job === work.jobs.runtime && event_name === "push",
        },
        vars,
      });
    assert.equal(select("pull_request", same, {}), hosted, job.name);
    assert.equal(
      select("workflow_dispatch", undefined, { CI_RUNNER: "" }),
      hosted,
      job.name,
    );
    assert.equal(select("workflow_dispatch"), configured.CI_RUNNER, job.name);
    assert.equal(select("push"), configured.CI_RUNNER, job.name);
    assert.equal(select("pull_request", same), configured.CI_RUNNER, job.name);
    // The base repository can itself be a fork. Compare repository identities.
    assert.equal(
      select("pull_request", {
        head: { repo: { full_name: repository, fork: true } },
      }),
      configured.CI_RUNNER,
      job.name,
    );
    const fork = { head: { repo: { full_name: "other/fourJS", fork: true } } };
    assert.equal(select("pull_request", fork), hosted, job.name);
    for (const request of [{ head: { repo: null } }, {}])
      assert.equal(select("pull_request", request), hosted, job.name);
  }
});

test("limit simultaneous software rendering and adjust build time on shared runners", () => {
  const { build, deploy } = workflow("docs").jobs;
  const { runtime } = work.jobs;
  const browser = runtime.steps.find((step) => step.id === "browser");
  for (const [label, head, runtimeMinutes, buildMinutes, parallel] of [
    ["", "owner/fourJS", 30, 15, 2],
    ["evo-x2", "owner/fourJS", 90, 30, 1],
    ["evo-x2", "fork/fourJS", 30, 15, 2],
    ["evo-x2", null, 30, 15, 2],
    ["evo-x2", undefined, 90, 30, 1],
    ["", undefined, 30, 15, 2],
  ]) {
    const context = {
      github: {
        repository: "owner/fourJS",
        event_name: head === undefined ? "push" : "pull_request",
        event: { pull_request: { head: { repo: { full_name: head } } } },
      },
      vars: { CI_RUNNER: label },
    };
    assert.equal(
      evaluateExpression(runtime.strategy["max-parallel"], context),
      parallel,
    );
    assert.equal(
      evaluateExpression(runtime["timeout-minutes"], context),
      runtimeMinutes,
    );
    assert.equal(
      evaluateExpression(build["timeout-minutes"], context),
      buildMinutes,
    );
  }
  assert.equal(deploy["timeout-minutes"], 16);
  for (const [environment, minutes] of [
    ["github-hosted", 20],
    ["self-hosted", 75],
  ]) {
    assert.equal(
      evaluateExpression(browser["timeout-minutes"], {
        runner: { environment },
      }),
      minutes,
    );
  }
});

test("Arm executes both package partitions with affirmative evidence and keeps deterministic rendering on x64", () => {
  const { checks, runtime } = work.jobs;
  const repository = "owner/fourJS";
  const selectChecks = (name, vars) =>
    evaluateExpression(checks["runs-on"], {
      github: {
        repository,
        event_name: "pull_request",
        event: {
          pull_request: { head: { repo: { full_name: name, fork: true } } },
        },
      },
      vars,
    });
  assert.equal(selectChecks(repository, { CI_RUNNER: "evo-x2" }), "evo-x2");
  assert.equal(selectChecks(repository, {}), "ubuntu-24.04-arm");
  assert.equal(
    selectChecks("elsewhere/fourJS", { CI_RUNNER: "evo-x2" }),
    "ubuntu-24.04-arm",
  );
  assert.equal(runtime.strategy["fail-fast"], false);
  assert.deepEqual(runtime.strategy.matrix.shard, [1, 2]);
  const confirm = checks.steps.find(
    (step) => step.name === "Confirm required package checks",
  );
  const states = {};
  for (const [id, cmd] of [
    ["coverage", "coverage"],
    ["plain", "test"],
  ])
    for (const n of [1, 2]) {
      const key = id + "_" + n,
        step = checks.steps.find((s) => s.id === key);
      assert.equal(step.run, `bun run ${cmd} --shard=${n}/2`);
      assert.ok(
        step.if.includes("!cancelled()") &&
          step.if.includes("steps.queued.outputs.superseded != 'true'") &&
          step.if.includes("steps.packages.outcome == 'success'"),
      );
      assert.equal(
        confirm.env[key.toUpperCase()],
        "${{ steps." + key + ".outcome }}",
      );
      states[key.toUpperCase()] = "success";
    }
  const evaluate = (overrides) =>
    spawnSync("bash", ["-ec", confirm.run], {
      env: { ...process.env, ...states, ...overrides },
    }).status;
  assert.equal(evaluate({}), 0);
  for (const key of Object.keys(states))
    for (const bad of ["", "skipped", "failure", "cancelled"])
      assert.equal(evaluate({ [key]: bad }), 1);
  const remaining = runtime.steps.find((step) => step.id === "remaining");
  assert.ok(remaining.if.includes("matrix.shard == 2"));
  assert.equal(
    remaining.run,
    "bun run test:suites --exclude 'tests/integration/**'",
  );
  assert.equal(
    checks.steps.some((step) => step.id === "remaining"),
    false,
  );
});

test("each x64 worker requires positive receipts for both assigned Playwright invocations", () => {
  const job = work.jobs.runtime;
  const browser = job.steps.find((step) => step.id === "browser");
  assert.equal(
    browser.env.BROWSER_SHARDS,
    "${{ matrix.shard == 1 && '1,3' || '2,4' }}",
  );
  assert.equal(browser.env.FOURJS_BATCH_BROWSER_PROBES, "1");
  assert.equal(
    browser.run,
    'FOURJS_BROWSER_RECEIPTS="$GITHUB_OUTPUT" node tools/ci/browser-shard.mjs "$BROWSER_SHARDS"',
  );
  const confirm = job.steps.find(
    (step) => step.name === "Confirm required runtime checks",
  );
  for (const n of [1, 2, 3, 4])
    assert.equal(
      confirm.env["LANE_" + n],
      "${{ steps.browser.outputs.lane_" + n + " }}",
    );
  for (const shard of [1, 2]) {
    const states = {
      SHARD: String(shard),
      BROWSER: "success",
      LANE_1: "",
      LANE_2: "",
      LANE_3: "",
      LANE_4: "",
      SIZE: shard === 1 ? "success" : "skipped",
      REMAINING: shard === 2 ? "success" : "skipped",
    };
    states["LANE_" + shard] = states["LANE_" + (shard + 2)] = "success";
    const evaluate = (overrides) =>
      spawnSync("bash", ["-ec", confirm.run], {
        env: { ...process.env, ...states, ...overrides },
      }).status;
    assert.equal(evaluate({}), 0);
    for (const key of Object.keys(states).filter((key) => key !== "SHARD")) {
      for (const bad of ["", "skipped", "failure", "cancelled", "success"])
        if (bad !== states[key]) assert.equal(evaluate({ [key]: bad }), 1);
    }
  }
});

test("browser preparation waits for the build and requires the browser install to pass", () => {
  const prepare = work.jobs.runtime.steps.find(
    (step) => step.name === "Build examples and install Playwright Chromium",
  );
  for (const environment of [undefined, "github-hosted", "self-hosted"]) {
    const installCommand =
      environment === "self-hosted"
        ? "playwright install --only-shell chromium"
        : "playwright install --with-deps --only-shell chromium";
    const mocks = [
      'bun() { if [[ "$*" == "run build" ]]; then return "$BUILD"; fi; [[ "$*" == "run examples:build" ]] || return 99; echo examples; return "$EXAMPLES"; }',
      'bunx() { [[ "$*" == "$INSTALL_COMMAND" ]] || return 99; return "$INSTALL"; }',
    ].join("\n");
    const env = { ...process.env, INSTALL_COMMAND: installCommand };
    if (environment === undefined) delete env.RUNNER_ENVIRONMENT;
    else env.RUNNER_ENVIRONMENT = environment;
    for (const [build, examples, install, expected] of [
      [0, 0, 0, 0],
      [3, 0, 0, 3],
      [0, 4, 0, 4],
      [0, 0, 5, 5],
      [3, 0, 5, 3],
    ]) {
      const result = spawnSync(
        "bash",
        ["-e", "-c", mocks + "\n" + prepare.run],
        {
          encoding: "utf8",
          env: {
            ...env,
            BUILD: String(build),
            EXAMPLES: String(examples),
            INSTALL: String(install),
          },
        },
      );
      assert.equal(result.status, expected);
      assert.equal(result.stdout.includes("examples"), build === 0);
    }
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
    return evaluateExpression(work.jobs.scope.if, {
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
    });
  }

  const dependabot = parseYaml(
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
    "METHOD-EVIDENCE",
    "PARITY-STATUS",
    "POSTPROCESSING",
    "SHADER-ADDONS",
    "TEXTURES",
    "TSL-COMPUTE",
    "TSL-CORE",
    "TSL-ACCESSORS",
    "TSL-ENTRYPOINT",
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

test("core parity evidence can accompany the status ledger while preserving the reproduction", async () => {
  const { proseLedgerPaths } = await import("./ci/parity-ledgers.mjs");
  const core = "docs/R187-TSL-CORE.md";
  const status = "docs/R187-PARITY-STATUS.md";
  const before = readFileSync(new URL("../" + core, import.meta.url), "utf8");
  const evidence = before.replace(
    "## Reference comparisons",
    "## Reference comparisons\n\nThe linked fixtures cover both renderers.",
  );
  const records = [core, status]
    .map((path) => ":100644 100644 abc def M\0" + path + "\0")
    .join("");
  const route = (after) =>
    proseLedgerPaths(records, (path, revision) => {
      if (path === status) return "# Parity status\n";
      return revision === "HEAD" ? after : before;
    });

  assert.notEqual(evidence, before);
  assert.deepEqual(route(evidence), [core, status]);
  for (const changed of [
    evidence.replace(
      "const owners = new Map()",
      "const owners = new WeakMap()",
    ),
    evidence.replace("## Reproduce the inventory", "## Revised counting rules"),
  ]) {
    assert.notEqual(changed, evidence);
    assert.deepEqual(route(changed), []);
  }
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

test("a changed classifier or workflow cannot opt its own change into prose CI", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "four-policy-change-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  const classifier = "tools/ci/parity-ledgers.mjs",
    workflow = ".github/workflows/ci-work.yml";
  mkdirSync(join(dir, "tools/ci"), { recursive: true });
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  git("init");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  const program =
    'import {writeFileSync} from "node:fs"; writeFileSync("classified","yes"); console.log("docs/R187-TSL-ENTRYPOINT.md");';
  writeFileSync(join(dir, classifier), program);
  writeFileSync(join(dir, workflow), "base");
  git("add", ".");
  git("commit", "-m", "base");
  const base = git("rev-parse", "HEAD").toString().trim();
  const step = work.jobs.scope.steps.find((step) => step.id === "scope");
  for (const file of [classifier, workflow, "prose.md"]) {
    git("checkout", "-q", "--detach", base);
    writeFileSync(
      join(dir, file),
      file === classifier ? program + "\n" : "changed",
    );
    git("add", file);
    git("commit", "-m", "tested change");
    const output = join(dir, "output");
    writeFileSync(output, "");
    const run = spawnSync("bash", ["-e", "-c", step.run], {
      cwd: dir,
      env: { ...process.env, GITHUB_OUTPUT: output },
    });
    assert.equal(run.status, 0);
    assert.equal(existsSync(join(dir, "classified")), file === "prose.md");
    assert.equal(
      readFileSync(output, "utf8").includes("prose=true"),
      file === "prose.md",
    );
  }
});

test("public TSL evidence preserves its complete reproduction and admits only plain evidence", async () => {
  const { proseLedgerPaths } = await import("./ci/parity-ledgers.mjs");
  const file = "docs/R187-TSL-ENTRYPOINT.md";
  const before = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const after = before.replace(
    "## Where to look for evidence",
    "New comparisons cover `mx_add`. [Core](R187-TSL-CORE.md)\n\n## Where to look for evidence",
  );
  assert.notEqual(after, before);
  const record = ":100644 100644 abc def M\0" + file + "\0";
  const route = (base, head, diff = record) =>
    proseLedgerPaths(diff, (_file, rev) => (rev === "HEAD" ? head : base));
  assert.deepEqual(route(before, after), [file]);
  for (const edited of [
    after.replace("bun install --frozen-lockfile", "bun install"),
    after.replace("--json > tsl-audit.json", "--json"),
    after.replace(
      "The fixture scan follows",
      "Different counting rules follow",
    ),
    after.replace("```sh", "```js"),
    after + "\n```js\nexample()\n```",
    after + "\n    example()",
    after + "\n>     example()",
    after + "\n<script></script>",
    after + "\nRun `node example.js`.",
    after.replace("## Reproduce", "## Other instructions"),
  ]) {
    assert.notEqual(after, edited);
    assert.deepEqual(route(before, edited), []);
    assert.deepEqual(route(edited, before), []);
  }
  for (const extra of [
    "tools/ci/parity-ledgers.mjs",
    ".github/workflows/ci.yml",
    "tools/docs/three-tsl-inventory.mjs",
  ])
    assert.deepEqual(
      route(
        before,
        after,
        record + ":100644 100644 abc def M\0" + extra + "\0",
      ),
      [],
    );
});

test("class-method evidence permits prose within the audited command and syntax boundaries", async () => {
  const { proseLedgerPaths } = await import("./ci/parity-ledgers.mjs");
  const file = "docs/R187-METHOD-EVIDENCE.md";
  const base = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const prose = base.replace(
    "## Manually checked examples",
    "Extra comparisons cover `Vector3.dot`.\n\n## Manually checked examples",
  );
  const raw = ":100644 100644 abc def M\0" + file + "\0";
  const route = (head) =>
    proseLedgerPaths(raw, (_path, rev) => (rev === "HEAD" ? head : base));
  assert.notEqual(prose, base);
  assert.deepEqual(route(prose), [file]);
  for (const edited of [
    prose.replace(
      "node tools/docs/three-method-sites",
      "bun tools/docs/three-method-sites",
    ),
    prose.replace("The class catalog comes", "The class catalog may come"),
    prose.replace("In the JSON", "In another source"),
    prose + "\n`new CircleGeometry(123)`",
    prose + "\n~~~sh\nnode sample.mjs\n~~~",
    prose + "\n<!-- markup -->",
  ]) {
    assert.notEqual(edited, prose);
    assert.deepEqual(route(edited), []);
  }
});
test("documentation truth and prose routes guard the machine-readable TSL parity score", () => {
  const prose = work.jobs.scope.steps.find((step) =>
    step.name?.startsWith("Verify ledger formatting"),
  );
  const truth = work.jobs.checks.steps.find(
    (step) => step.name === "Check documentation truth",
  );
  assert.ok(prose?.run?.includes("node tools/check-parity-score.mjs"));
  assert.ok(truth?.run?.includes("node tools/check-parity-score.mjs"));
  assert.ok(truth?.run?.includes("tools/check-parity-score.test.mjs"));
  assert.deepEqual(
    truth?.env?.BASE_SHA,
    "${{ github.event.pull_request.base.sha }}",
  );
  assert.equal(
    prose?.env?.PARITY_SCORE_BASE_SHA,
    "${{ github.event.pull_request.base.sha }}",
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
  const rejects = (
    work,
    scope,
    prose,
    results,
    event = "pull_request",
    release = false,
    verified = "true",
  ) => {
    const contexts = {
      needs: {
        work: { result: work, outputs: { scope, prose, results, verified } },
      },
      github: { event_name: event },
      inputs: { release_verification: release },
    };
    return evaluateExpression(gate.if, contexts, { always: () => true });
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

test("combined documentation accepts only both successful pinned steps on the exact PR", async () => {
  const { hasDocumentationEvidence, mergeableCiCheck } =
    await import("./ci/verified-pr.mjs");
  const run = {
    id: 12,
    head_sha: "abc",
    event: "pull_request",
    path: ".github/workflows/doc-gates.yml",
    status: "completed",
    conclusion: "success",
  };
  const names = [
    "Check the architecture documents",
    "Check the code doc comments",
    "Confirm both documentation checks",
  ];
  const job = {
    id: 99,
    run_id: 12,
    head_sha: "abc",
    name: "Documentation checks",
    status: "completed",
    conclusion: "success",
    steps: names.map((name) => ({
      name,
      status: "completed",
      conclusion: "success",
    })),
  };
  const proof = (j = [job], r = run) =>
    hasDocumentationEvidence(r, j, "abc", 99);
  assert.equal(proof(), true);
  for (const change of [
    { event: "push" },
    { head_sha: "other" },
    { id: 2 },
    { path: ".github/workflows/ci.yml" },
    { status: "in_progress" },
    { conclusion: "cancelled" },
  ])
    assert.equal(proof([job], { ...run, ...change }), false);
  for (const change of [
    { id: 2 },
    { run_id: 2 },
    { head_sha: "other" },
    { name: "Other" },
    { status: "in_progress" },
    { conclusion: "skipped" },
  ])
    assert.equal(proof([{ ...job, ...change }]), false);
  for (const jobs of [[], [job, job]]) assert.equal(proof(jobs), false);
  for (const step of job.steps) {
    assert.equal(
      proof([{ ...job, steps: job.steps.filter((s) => s !== step) }]),
      false,
    );
    assert.equal(proof([{ ...job, steps: [...job.steps, step] }]), false);
    for (const conclusion of [undefined, "failure", "cancelled", "skipped"])
      assert.equal(
        proof([
          {
            ...job,
            steps: job.steps.map((s) =>
              s === step ? { ...s, conclusion } : s,
            ),
          },
        ]),
        false,
      );
  }
  const check = (name, workflowName) => ({
    name,
    workflowName,
    status: "COMPLETED",
    conclusion: "SUCCESS",
  });
  const ci = check("Build, test, and checks", "CI");
  const docs = check("Documentation checks", "Doc Gates");
  const pr = {
    headRefOid: "abc",
    baseRefName: "main",
    state: "OPEN",
    isDraft: false,
    mergeStateStatus: "CLEAN",
    statusCheckRollup: [ci, docs],
  };
  assert.equal(
    mergeableCiCheck(pr, (c) => c === docs && proof()),
    ci,
  );
  assert.throws(() => mergeableCiCheck(pr));
  assert.throws(() => mergeableCiCheck(pr, () => false));
  for (const extra of [
    docs,
    check("Code docs gate", "Doc Gates"),
    check("Architecture docs gate", "Doc Gates"),
  ])
    assert.throws(() =>
      mergeableCiCheck(
        { ...pr, statusCheckRollup: [ci, docs, extra] },
        () => true,
      ),
    );
  for (const change of [
    { status: "IN_PROGRESS" },
    { conclusion: "SKIPPED" },
    { conclusion: "FAILURE" },
    { conclusion: "CANCELLED" },
  ])
    assert.throws(() =>
      mergeableCiCheck(
        { ...pr, statusCheckRollup: [ci, { ...docs, ...change }] },
        () => true,
      ),
    );
});

test("the checked-merge CLI binds documentation evidence to the PR repository and head", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "four-doc-proof-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, value) =>
    writeFileSync(join(dir, name), JSON.stringify(value));
  const docs = {
    name: "Documentation checks",
    workflowName: "Doc Gates",
    status: "COMPLETED",
    conclusion: "SUCCESS",
    detailsUrl: "https://github.com/example/four/actions/runs/7/job/9",
  };
  const ci = {
    name: "Build, test, and checks",
    workflowName: "CI",
    status: "COMPLETED",
    conclusion: "SUCCESS",
  };
  const pr = {
    url: "https://github.com/example/four/pull/42",
    headRefOid: "abc",
    baseRefName: "main",
    state: "OPEN",
    isDraft: false,
    mergeStateStatus: "CLEAN",
    statusCheckRollup: [docs, ci],
  };
  const job = {
    id: 9,
    run_id: 7,
    head_sha: "abc",
    name: docs.name,
    status: "completed",
    conclusion: "success",
    steps: [
      "Check the architecture documents",
      "Check the code doc comments",
      "Confirm both documentation checks",
    ].map((name) => ({ name, status: "completed", conclusion: "success" })),
  };
  file("run", {
    id: 7,
    head_sha: "abc",
    path: ".github/workflows/doc-gates.yml",
    event: "pull_request",
    status: "completed",
    conclusion: "success",
  });
  file("jobs", { total_count: 1, jobs: [job] });
  // Intercept gh before the CLI loads. Windows cannot execute a POSIX PATH shim.
  const stub = join(dir, "github.cjs");
  writeFileSync(
    stub,
    `
    const responses = new Map([
      ["pr view", "pr"],
      ["api repos/example/four/actions/runs/7", "run"],
      ["api repos/example/four/actions/runs/7/jobs?per_page=100", "jobs"],
    ]);
    require("node:child_process").execFileSync = (command, args) => {
      const file = responses.get(args.slice(0, 2).join(" "));
      if (command !== "gh" || !file) throw new Error("Unexpected command");
      return require("node:fs").readFileSync(require("node:path").join(__dirname, file), "utf8");
    };
    require("node:module").syncBuiltinESMExports();
  `,
  );
  const run = () =>
    spawnSync(
      process.execPath,
      [
        "--require",
        stub,
        fileURLToPath(new URL("./ci/verified-pr.mjs", import.meta.url)),
        "42",
        "example/four",
      ],
      {
        encoding: "utf8",
      },
    );
  file("pr", pr);
  const good = run();
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout.trim(), "abc");
  for (const detailsUrl of [
    "https://github.com/other/repo/actions/runs/7/job/9",
    "https://other.example/example/four/actions/runs/7/job/9",
    "https://github.com/example/four/actions/runs/7/job/8",
  ]) {
    file("pr", { ...pr, statusCheckRollup: [ci, { ...docs, detailsUrl }] });
    assert.notEqual(run().status, 0);
  }
  file("pr", pr);
  file("jobs", { total_count: 2, jobs: [job] });
  assert.notEqual(run().status, 0);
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
  const passed = (names) =>
    names.map((name) => ({ name, conclusion: "success" }));
  const packageSteps = ["Unit test coverage thresholds", "Plain package tests"];
  const browserSteps = ["Browser test", "Confirm required runtime checks"];
  full[2].steps = passed([
    "Confirm required package checks",
    ...packageSteps.flatMap((name) =>
      [1, 2].map((n) => name + " (" + n + "/2)"),
    ),
  ]);
  function worker(count, shard, steps) {
    return {
      ...group("Runtime tests (" + shard + "/" + count + ")", "success"),
      steps: passed(steps),
    };
  }
  for (const shard of runtime.strategy.matrix.shard) {
    full.push(
      worker(2, shard, [
        ...browserSteps,
        shard === 1
          ? "Check bundle size"
          : "Cross-package deterministic and remaining suites",
      ]),
    );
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
  const previous = [
    ...full.slice(0, 3),
    worker(3, 1, [...browserSteps, ...packageSteps, "Check bundle size"]),
    worker(3, 2, [
      ...browserSteps,
      ...packageSteps,
      "Cross-package deterministic and remaining suites",
    ]),
    worker(3, 3, browserSteps),
  ];
  previous[2] = { ...previous[2], steps: [] };
  assert.equal(proof(previous), true);
  assert.equal(
    proof([
      ...prose.slice(0, 3),
      group("Runtime tests (${{ matrix.shard }}/3)", "skipped"),
    ]),
    true,
  );
  for (const job of full.slice(2)) {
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
  assert.equal(
    runs(["docs/R187-PARITY-STATUS.md", "docs/R187-TSL-COMPUTE.md"]),
    false,
  );
  assert.equal(
    runs(["docs/R187-PARITY-STATUS.md", "docs/R187-TEXTURES.md"]),
    true,
  );
  for (const path of [
    ".github/workflows/docs.yml",
    "docs/SPECIFICATION.md",
    "docs/guides/custom-shaders.md",
    "packages/materials/src/index.ts",
    "website/index.html",
    "examples/first-3d-scene/main.ts",
    "examples/editor/main.ts",
    "tools/render-guides.mjs",
    "tools/render-spec-pdf.mjs",
    "package.json",
    "bun.lock",
  ])
    assert.equal(runs([".github/workflows/ci.yml", path]), true, path);
});

test("builds demos and the editor under the configured Pages path", () => {
  const { env, steps } = workflow("docs").jobs.build;
  const configure = steps.find((step) => step.id === "pages");
  const build = steps.find((step) => step.name === "Build the example sites");
  const editor = steps.find((step) => step.name === "Build the editor");
  const assemble = steps.find((step) => step.name === "Assemble the site");
  assert.match(configure.uses, /^actions\/configure-pages@/);
  assert.ok(steps.indexOf(configure) < steps.indexOf(build));
  assert.equal(
    build.env.PAGES_BASE_PATH,
    "${{ steps.pages.outputs.base_path }}",
  );
  assert.ok(steps.indexOf(configure) < steps.indexOf(editor));
  assert.ok(steps.indexOf(editor) < steps.indexOf(assemble));
  assert.equal(editor.env.PAGES_BASE_PATH, build.env.PAGES_BASE_PATH);
  assert.match(assemble.run, /cp -R examples\/editor\/dist _site\/editor$/m);
  const demos = env.EXAMPLES.split(/\s+/);
  assert.ok(demos.includes("first-3d-scene"));
  assert.ok(demos.includes("flagship/motor-digital-twin"));
  const cases = [
    ["", "/"],
    ["/", "/"],
    ["/fourJS", "/fourJS/"],
    ["/fourJS/", "/fourJS/"],
  ];
  const output = execFileSync(
    "bash",
    [
      "-euc",
      [
        'bunx() { [[ "$#" == 4 && "$1" == vite && "$2" == build ]]; printf "%s %s\\n" "$3" "$4"; }',
        'for PAGES_BASE_PATH in "$@"; do',
        build.run,
        editor.run,
        "done",
      ].join("\n"),
      "pages-build",
      ...cases.map(([path]) => path),
    ],
    { encoding: "utf8", env: { ...process.env, EXAMPLES: env.EXAMPLES } },
  );
  assert.deepEqual(
    output.trimEnd().split("\n"),
    cases.flatMap(([, prefix]) => [
      ...demos.map(
        (name) => `examples/${name} --base=${prefix}examples/${name}/`,
      ),
      `examples/editor --base=${prefix}editor/`,
    ]),
  );
});

test("uses the default-branch font fallback only after publishing the site and keeps full runtime verification", () => {
  const pages = workflow("docs").jobs.deploy.steps;
  const identify = pages.find((step) => step.id === "font_seed");
  const lookup = pages.find((step) => step.id === "font_cache");
  const download = pages.find((step) => step.id === "font_download");
  const save = pages.at(-1);
  assert.ok(
    pages.indexOf(identify) >
      pages.findIndex((step) => step.id === "deployment"),
  );
  const main = "refs/heads/main";
  for (const [environment, event_name, ref, outcome, expected] of [
    ["github-hosted", "push", main, "success", true],
    ["self-hosted", "push", main, "success", false],
    ["github-hosted", "workflow_dispatch", main, "success", false],
    ["github-hosted", "push", "refs/heads/test", "success", false],
    ["github-hosted", "push", main, "failure", false],
  ]) {
    assert.equal(
      evaluateExpression(identify.if, {
        runner: { environment },
        github: { event_name, ref },
        steps: { deployment: { outcome } },
      }),
      expected,
    );
  }
  assert.equal(lookup.if, "steps.font_seed.outputs.image != ''");
  assert.equal(lookup.with["lookup-only"], true);
  for (const [outcome, primary, hit, expected] of [
    ["success", "font-key", "", true],
    ["success", "font-key", "true", false],
    ["success", "", "false", false],
    ["failure", "font-key", "", false],
    ["skipped", "", "", false],
  ]) {
    const outputs = { "cache-primary-key": primary, "cache-hit": hit };
    const steps = { font_cache: { outcome, outputs } };
    assert.equal(evaluateExpression(download.if, { steps }), expected);
  }
  assert.equal(
    save.if,
    "steps.font_download.outcome == 'success' && steps.font_download.outputs.complete == 'true'",
  );
  assert.equal(
    save.with.key,
    "${{ steps.font_cache.outputs.cache-primary-key }}",
  );
  for (const step of [identify, lookup, download, save]) {
    assert.equal(step["continue-on-error"], true);
    assert.ok(step["timeout-minutes"] <= 2);
  }
  const runtime = work.jobs.runtime.steps;
  const restore = runtime.find((step) => step.id === "apt_cache");
  const image = "${{ runner.arch }}-${{ steps.apt.outputs.image }}";
  const seed = "playwright-fonts-v1-" + image + "-seed";
  assert.equal(
    lookup.with.key.replace("font_seed.outputs", "apt.outputs"),
    seed,
  );
  assert.equal(
    restore.with.key,
    "playwright-apt-v1-" + image + "-${{ hashFiles('bun.lock') }}",
  );
  assert.deepEqual(restore.with["restore-keys"].trim().split("\n"), [
    "playwright-apt-v1-" + image + "-",
    seed,
  ]);
  assert.equal(lookup.with.path, restore.with.path);
  assert.equal(save.with.path, restore.with.path);
  const install = runtime.find((step) => step.id === "build");
  const fullSave = runtime.find(
    (step) => step.name === "Save Playwright package archives",
  );
  assert.equal(
    fullSave.with.key,
    "${{ steps.apt_cache.outputs.cache-primary-key }}",
  );
  assert.ok(runtime.indexOf(fullSave) > runtime.indexOf(install));
});

test("only hosted runtime jobs populate the Apt cache", () => {
  const runtime = work.jobs.runtime.steps;
  const install = runtime.find((step) => step.id === "build");
  const cache = [
    runtime.find((step) => step.id === "apt"),
    runtime.find((step) => step.id === "apt_cache"),
    runtime.find(
      (step) => step.name === "Supply Playwright package archives to Apt",
    ),
  ];
  const save = runtime.find(
    (step) => step.name === "Save Playwright package archives",
  );
  for (const [environment, shard, hit, superseded, useCache, saveCache] of [
    ["github-hosted", 1, "", "", true, true],
    ["github-hosted", 1, "true", "", true, false],
    ["github-hosted", 2, "false", "", true, false],
    ["github-hosted", 1, "", "true", false, false],
    ["self-hosted", 1, "", "", false, false],
    ["self-hosted", 2, "", "", false, false],
    ["self-hosted", 1, "", "true", false, false],
  ]) {
    const enabled = (step) =>
      evaluateExpression(step.if, {
        runner: { environment },
        matrix: { shard },
        steps: {
          queued: { outputs: { superseded } },
          apt_cache: { outputs: { "cache-hit": hit } },
        },
      });
    for (const step of cache) assert.equal(enabled(step), useCache, step.name);
    assert.equal(enabled(save), saveCache, save.name);
    assert.equal(enabled(install), superseded !== "true", install.name);
  }
});

test("runtime and visual jobs install Chromium without changing self-hosted system dependencies", () => {
  const runtime = work.jobs.runtime.steps.find((step) => step.id === "build");
  const visual = workflow("visual-goldens").jobs.record.steps.find(
    (step) => step.name === "Install Playwright Chromium",
  );
  for (const [step, environment, command] of [
    [
      runtime,
      "github-hosted",
      "playwright install --with-deps --only-shell chromium",
    ],
    [runtime, "self-hosted", "playwright install --only-shell chromium"],
    [visual, "github-hosted", "playwright install --with-deps chromium"],
    [visual, "self-hosted", "playwright install chromium"],
  ]) {
    const result = spawnSync(
      "bash",
      [
        "-ec",
        [
          'bun() { [[ "$*" == "run build" || "$*" == "run examples:build" ]]; }',
          'bunx() { echo "$*"; }',
          "sudo() { exit 2; }",
          step.run,
        ].join("\n"),
      ],
      {
        encoding: "utf8",
        env: { ...process.env, RUNNER_ENVIRONMENT: environment },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), command);
  }
});

test("saves all four downloaded fonts together and recollects exact archives after partial restores", () => {
  const download = workflow("docs").jobs.deploy.steps.find(
    (step) => step.id === "font_download",
  );
  const supply = work.jobs.runtime.steps.find(
    (step) => step.name === "Supply Playwright package archives to Apt",
  );
  assert.equal(
    supply.env.EXACT_HIT,
    "${{ steps.apt_cache.outputs.cache-hit }}",
  );
  const fonts = [
    "fonts-ipafont-gothic",
    "fonts-freefont-ttf",
    "fonts-unifont",
    "fonts-wqy-zenhei",
  ];
  const dir = mkdtempSync(join(tmpdir(), "font-seed-"));
  const output = join(dir, "output");
  const cache = join(dir, "playwright-apt");
  const run = (mocks, script, env) =>
    spawnSync("bash", ["-ec", mocks + "\n" + script], {
      encoding: "utf8",
      env: {
        ...process.env,
        RUNNER_TEMP: dir.replaceAll("\\", "/"),
        GITHUB_OUTPUT: output,
        ...env,
      },
    });
  try {
    for (const mode of [
      "ok",
      "update-failed",
      "download-failed",
      "missing",
      "empty",
    ]) {
      rmSync(cache, { recursive: true, force: true });
      writeFileSync(output, "");
      const result = run(
        [
          'sudo() { [[ "$*" == "apt-get -o APT::Update::Error-Mode=any update" && "$MODE" != update-failed ]]; }',
          'apt-get() { [[ "$1" == download ]] || return 2; shift; printf "%s\\n" "$@"; [[ "$MODE" != download-failed ]] || return 1;',
          '  for p in "$@"; do if [[ "$p" == fonts-unifont && "$MODE" == missing ]]; then continue; fi; file="${p}_1_all.deb";',
          '    if [[ "$p" == fonts-unifont && "$MODE" == empty ]]; then : > "$file"; else echo content > "$file"; fi; done; }',
        ].join("\n"),
        download.run,
        { MODE: mode },
      );
      if (mode !== "update-failed")
        assert.deepEqual(result.stdout.trim().split("\n"), fonts);
      assert.equal(result.status === 0, mode === "ok");
      assert.equal(
        readFileSync(output, "utf8"),
        mode === "ok" ? "complete=true\n" : "",
      );
    }
    for (const [shard, hit, restored, recollect] of [
      ["1", "true", true, false],
      ["1", "false", true, true],
      ["1", "", false, true],
      ["2", "false", true, false],
    ]) {
      rmSync(cache, { recursive: true, force: true });
      mkdirSync(cache);
      if (restored) writeFileSync(join(cache, "font_1_all.deb"), "font");
      writeFileSync(output, "");
      const result = run(
        'sudo() { case "$1" in cp) [[ -s "$2" ]] && echo copied;; tee) cat > "$GITHUB_OUTPUT";; *) return 2;; esac; }',
        supply.run,
        { SHARD: shard, EXACT_HIT: hit },
      );
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.includes("copied"), restored);
      assert.equal(
        existsSync(join(cache, "font_1_all.deb")),
        restored && !recollect,
      );
      assert.equal(
        readFileSync(output, "utf8").includes("DPkg::Pre-Install-Pkgs"),
        recollect,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("links full PR verification to the exact immutable squash tree and protected base", async () => {
  const { reusableVerification } = await import("./ci/release-pr-tree.mjs");
  const before = "1".repeat(40),
    after = "2".repeat(40),
    head = "3".repeat(40),
    simulated = "4".repeat(40),
    tree = "5".repeat(40);
  const repository = { id: 19, full_name: "example/four" };
  const push = {
    before,
    after,
    ref: "refs/heads/main",
    forced: false,
    deleted: false,
    repository,
  };
  const pr = {
    number: 23,
    state: "closed",
    merged_at: "2026-11-01T11:01:00Z",
    merge_commit_sha: after,
    author_association: "MEMBER",
    base: { repo: repository, ref: "main" },
    head: { repo: repository, ref: "feature", sha: head },
  };
  const changed = {
    status: "ahead",
    total_commits: 1,
    base_commit: { sha: before },
    merge_base_commit: { sha: before },
    commits: [{ sha: after }],
    files: [{ filename: "packages/render/src/view.ts" }],
  };
  const run = {
    id: 7,
    run_attempt: 1,
    updated_at: "2026-11-01T11:00:00Z",
    head_sha: head,
    event: "pull_request",
    path: ".github/workflows/ci.yml",
    status: "completed",
    conclusion: "success",
    head_repository: repository,
    repository,
    referenced_workflows: [
      {
        path: "example/four/.github/workflows/ci-work.yml@" + simulated,
        ref: "refs/pull/23/merge",
        sha: simulated,
      },
    ],
  };
  const worker = (name, steps) => ({
    name: "work / " + name,
    conclusion: "success",
    steps: steps.map((name) => ({ name, conclusion: "success" })),
  });
  const jobs = [
    { id: 9, name: "Build, test, and checks", conclusion: "skipped" },
    {
      name: "work / Identify prose-only parity updates",
      conclusion: "skipped",
    },
    worker("Build and static checks", [
      "Unit test coverage thresholds (1/2)",
      "Unit test coverage thresholds (2/2)",
      "Plain package tests (1/2)",
      "Plain package tests (2/2)",
      "Confirm required package checks",
    ]),
    worker("Runtime tests (1/2)", [
      "Browser test",
      "Confirm required runtime checks",
      "Check bundle size",
    ]),
    worker("Runtime tests (2/2)", [
      "Browser test",
      "Confirm required runtime checks",
      "Cross-package deterministic and remaining suites",
    ]),
  ].map((j) => ({ ...j, run_id: 7, status: "completed" }));
  const testedCommit = {
    sha: simulated,
    tree: { sha: tree },
    parents: [{ sha: before }, { sha: head }],
  };
  const records = {
    ["git/commits/" + after]: {
      sha: after,
      tree: { sha: tree },
      parents: [{ sha: before }],
    },
    ["git/commits/" + simulated]: testedCommit,
    ["commits/" + after + "/pulls"]: [pr],
    ["compare/" + before + "..." + after]: changed,
    ["actions/workflows/ci.yml/runs?event=pull_request&head_sha=" +
    head +
    "&per_page=2"]: { total_count: 1, workflow_runs: [{ id: 7 }] },
    "git/ref/heads/main": { object: { sha: after } },
    "actions/runs/7": run,
    "actions/runs/7/attempts/1/jobs?per_page=100": { total_count: 5, jobs },
  };
  const get = (overrides) => (path) =>
    structuredClone(overrides[path] ?? records[path]);
  assert.equal(await reusableVerification(push, get({})), 7);
  assert.equal(
    await reusableVerification({ ...push, forced: true }, get({})),
    undefined,
  );
  const cases = [
    ["git/ref/heads/main", { object: { sha: before } }],
    ["git/commits/" + simulated, { ...testedCommit, tree: { sha: after } }],
    [
      "git/commits/" + simulated,
      {
        ...testedCommit,
        parents: [{ sha: after }, { sha: head }],
      },
    ],
    ["commits/" + after + "/pulls", [pr, pr]],
    [
      "commits/" + after + "/pulls",
      [{ ...pr, head: { ...pr.head, repo: { id: 27 } } }],
    ],
    [
      "compare/" + before + "..." + after,
      {
        ...changed,
        files: [
          { filename: "old-control", previous_filename: "tools/ci/check.mjs" },
        ],
      },
    ],
    [
      "compare/" + before + "..." + after,
      { ...changed, files: Array(300).fill(changed.files[0]) },
    ],
    ...[".npmrc", "packages/example/bunfig.toml", ".gitmodules"].map(
      (filename) => [
        "compare/" + before + "..." + after,
        { ...changed, files: [{ filename }] },
      ],
    ),
    ["actions/runs/7", { ...run, run_attempt: 2 }],
    ["actions/runs/7", { ...run, referenced_workflows: [] }],
    [
      "actions/runs/7",
      {
        ...run,
        referenced_workflows: [
          { ...run.referenced_workflows[0], ref: "refs/heads/main" },
        ],
      },
    ],
    [
      "actions/runs/7/attempts/1/jobs?per_page=100",
      {
        total_count: 5,
        jobs: jobs.map((j) =>
          j.name.includes("Build and static")
            ? { ...j, conclusion: "skipped" }
            : j,
        ),
      },
    ],
  ];
  for (const [path, value] of cases)
    assert.equal(
      await reusableVerification(push, get({ [path]: value })),
      undefined,
      path,
    );
});

const workflowNames = [
  "benchmark-trends",
  "ci",
  "ci-gate",
  "ci-work",
  "dependabot-bun-lock",
  "doc-gates",
  "docs",
  "release",
  "verify-release",
  "visual-goldens",
];

/** Every step of every job, with the workflow and job that own it. */
function allSteps() {
  return workflowNames.flatMap((name) =>
    Object.entries(workflow(name).jobs).flatMap(([job, definition]) =>
      (definition.steps ?? []).map((step) => ({ name, job, step })),
    ),
  );
}

test("the hardening checks cover every workflow file", () => {
  const dir = fileURLToPath(new URL("../.github/workflows/", import.meta.url));
  const present = readdirSync(dir)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => file.replace(/\.ya?ml$/, ""))
    .sort();
  assert.deepEqual(present, workflowNames);
});

test("every action is pinned to a full commit and only local workflows are reused", () => {
  for (const { name, step } of allSteps()) {
    if (step.uses === undefined) continue;
    assert.match(
      step.uses,
      /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/,
      `${name}: ${step.uses}`,
    );
  }
  for (const name of workflowNames)
    for (const [job, definition] of Object.entries(workflow(name).jobs))
      if (definition.uses !== undefined)
        assert.match(
          definition.uses,
          /^\.\/\.github\/workflows\/[\w-]+\.yml$/,
          `${name}.${job}`,
        );
});

/** Enumerate every key/value pair in a parsed workflow. */
function workflowEntries(value, entries = []) {
  if (Array.isArray(value)) {
    for (const item of value) workflowEntries(item, entries);
  } else if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      entries.push({ key, child, parent: value });
      workflowEntries(child, entries);
    }
  }
  return entries;
}

/** The only workflow allowed to use workflow_run, and the limits on its privileges. */
function assertTrustedCiGate(definition) {
  const jobs = Object.entries(definition.jobs ?? {});
  assert.ok(jobs.length > 0, "ci-gate has jobs");
  const entries = workflowEntries(definition);

  const checkouts = entries.filter(
    ({ key, child }) =>
      key === "uses" &&
      String(child).toLowerCase().startsWith("actions/checkout@"),
  );
  assert.ok(checkouts.length > 0, "ci-gate checks out its trusted script");
  for (const { parent } of checkouts) {
    assert.equal(
      parent.with?.ref,
      "${{ github.event.repository.default_branch }}",
      "ci-gate checks out only the default branch",
    );
    assert.equal(parent.with?.["persist-credentials"], false);
    assert.equal(parent.with?.repository, undefined);
  }
  for (const { key, child } of entries) {
    if (key !== "with" || child === null || typeof child !== "object") continue;
    for (const field of ["ref", "repository"]) {
      if (child[field] === undefined) continue;
      assert.doesNotMatch(
        String(child[field]),
        /workflow_run|head_sha|head_branch|pull_request|pull\/|refs\/pull|head_ref|github\.sha/i,
        "ci-gate must not check out the triggering workflow head or pull request content",
      );
    }
  }

  assert.doesNotMatch(
    JSON.stringify(definition),
    /artifact/i,
    "ci-gate must not download artifacts",
  );
  for (const file of readdirSync(
    new URL("../.github/scripts/", import.meta.url),
  )) {
    const script = readFileSync(
      new URL("../.github/scripts/" + file, import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(
      script,
      /artifact/i,
      "the ci-gate script must not download artifacts",
    );
  }

  for (const [job, details] of jobs) {
    assert.equal(
      details.uses,
      undefined,
      "ci-gate." + job + " has its own steps",
    );
    for (const step of details.steps ?? []) {
      if (step.uses !== undefined)
        assert.match(
          step.uses,
          /^actions\/checkout@[0-9a-f]{40}$/,
          "ci-gate uses only the trusted checkout action",
        );
    }
  }

  const granted = {
    contents: "read",
    actions: "read",
    "pull-requests": "read",
    statuses: "write",
  };
  assert.deepEqual(definition.permissions, granted);
  const rank = { none: 0, read: 1, write: 2 };
  for (const [job, details] of jobs) {
    if (details.permissions === undefined) continue;
    assert.ok(
      details.permissions !== null &&
        typeof details.permissions === "object" &&
        !Array.isArray(details.permissions),
      "ci-gate." + job + " permissions must be explicit",
    );
    for (const [scope, access] of Object.entries(details.permissions)) {
      assert.ok(Object.hasOwn(rank, access), "ci-gate." + job + "." + scope);
      const allowed = Object.hasOwn(granted, scope) ? rank[granted[scope]] : 0;
      assert.ok(
        rank[access] <= allowed,
        "ci-gate." + job + " escalates " + scope,
      );
    }
  }

  if (Object.hasOwn(definition.on, "workflow_run")) {
    const watched = definition.on.workflow_run?.workflows;
    assert.ok(
      Array.isArray(watched) && watched.length > 0,
      "ci-gate workflow_run needs an explicit workflow list",
    );
    for (const name of watched) {
      assert.equal(typeof name, "string");
      assert.ok(name.trim().length > 0);
      assert.ok(
        !["*", "?", "+", "[", "]", "!", "{", "}"].some((char) =>
          name.includes(char),
        ),
        "ci-gate workflow names must be literal, not patterns",
      );
    }
  }

  for (const match of JSON.stringify(definition).matchAll(
    /\bsecrets\b(\s*\.\s*[\w-]+)?/gi,
  ))
    assert.match(
      match[0],
      /^secrets\s*\.\s*GITHUB_TOKEN$/i,
      "ci-gate may use only the GITHUB_TOKEN secret",
    );

  // runs-on is evaluated by the runner as a label and never reaches a shell, so
  // pull request head data there cannot become script. This exact expression only
  // selects a GitHub-hosted runner for fork pull requests and the self-hosted
  // CI_GATE_RUNNER runner otherwise. Any other runs-on value that carries head data is
  // still rejected.
  const trustedForkRunsOn =
    "${{ (github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name != github.repository) && 'ubuntu-latest' || vars.CI_GATE_RUNNER || 'ubuntu-latest' }}";

  for (const { key, child, parent } of entries) {
    if (typeof child !== "string" || key === "workflow_run") continue;
    if (key === "run") {
      assert.ok(
        !child.includes("${{"),
        "ci-gate run scripts must not expand expressions",
      );
      assert.doesNotMatch(child, /github\s*\.\s*event/i);
    }
    if (
      /head_sha|head_branch|github\s*\.\s*event\s*\.\s*workflow_run|github\s*\.\s*event\s*\.\s*pull_request/i.test(
        child,
      )
    ) {
      const parentIsEnv = entries.some(
        (entry) => entry.key === "env" && entry.child === parent,
      );
      const isConcurrency =
        parent === definition.concurrency ||
        jobs.some(([, details]) => parent === details.concurrency);
      const isTrustedForkRunsOn =
        key === "runs-on" &&
        jobs.some(([, details]) => parent === details) &&
        child.trim() === trustedForkRunsOn;
      assert.ok(
        parentIsEnv || isConcurrency || isTrustedForkRunsOn,
        "ci-gate head data may reach scripts only through env: " + key,
      );
    }
  }
  const runSteps = jobs
    .flatMap(([, details]) => details.steps ?? [])
    .filter((step) => step.run !== undefined);
  assert.ok(runSteps.length > 0);
  for (const step of runSteps)
    assert.equal(
      step.env?.SHA,
      "${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha || github.event.workflow_run.head_sha }}",
    );
}

function assertSafeTriggers(file, definition) {
  const triggers =
    typeof definition.on === "string"
      ? [definition.on]
      : Array.isArray(definition.on)
        ? definition.on
        : Object.keys(definition.on);
  assert.ok(!triggers.includes("pull_request_target"), file);
  assert.ok(!triggers.includes("issue_comment"), file);
  if (file === "ci-gate.yml") {
    assertTrustedCiGate(definition);
  } else {
    assert.ok(!triggers.includes("workflow_run"), file);
  }
}

test("no workflow runs with the privileges of the base repository on pull request content", () => {
  for (const name of workflowNames)
    assertSafeTriggers(name + ".yml", workflow(name));
});

test("ci-gate rejects a runs-on that interpolates other pull request head data", () => {
  const gate = workflow("ci-gate");
  assert.doesNotThrow(() => assertTrustedCiGate(gate));
  const jobName = Object.keys(gate.jobs)[0];
  for (const runsOn of [
    "${{ github.event.pull_request.head.ref }}",
    "${{ github.event.pull_request.head.sha }}",
    "${{ github.event.pull_request.head.repo.full_name }}",
    // The trusted fork expression with extra head data appended is not the exact value.
    gate.jobs[jobName]["runs-on"] +
      "-${{ github.event.pull_request.head.ref }}",
  ]) {
    const definition = structuredClone(gate);
    definition.jobs[jobName]["runs-on"] = runsOn;
    assert.throws(
      () => assertTrustedCiGate(definition),
      {
        name: "AssertionError",
        message:
          "ci-gate head data may reach scripts only through env: runs-on",
      },
      runsOn,
    );
  }
});

test("another workflow using workflow_run is rejected", () => {
  const fixture = [
    "name: Untrusted follow-up",
    "on:",
    "  workflow_run:",
    "    workflows: [CI]",
    "    types: [completed]",
    "permissions:",
    "  contents: read",
    "jobs:",
    "  follow-up:",
    "    runs-on: ubuntu-latest",
    "    steps:",
    "      - run: echo done",
  ].join("\n");
  const definition = parseYaml(fixture);
  assert.throws(
    () => assertSafeTriggers("other-gate.yml", definition),
    assert.AssertionError,
  );
  // A copy of ci-gate under any other file name is rejected as well.
  assert.throws(
    () => assertSafeTriggers("other-gate.yml", workflow("ci-gate")),
    assert.AssertionError,
  );
});

test("shell steps receive event data through the environment, never by expression expansion", () => {
  for (const { name, job, step } of allSteps()) {
    if (step.run === undefined) continue;
    assert.ok(
      !step.run.includes("${{"),
      `${name}.${job}: "${step.name ?? step.run}" expands an expression inside its script`,
    );
  }
});

test("every workflow defaults to read access and only named jobs can write", () => {
  const writers = [];
  for (const name of workflowNames) {
    const definition = workflow(name);
    assert.ok(definition.permissions, `${name} has no default permissions`);
    if (name === "ci-gate") {
      assert.deepEqual(definition.permissions, {
        contents: "read",
        actions: "read",
        "pull-requests": "read",
        statuses: "write",
      });
    } else {
      for (const [scope, access] of Object.entries(definition.permissions))
        assert.equal(access, "read", `${name} default ${scope}`);
    }
    for (const [job, { permissions = {} }] of Object.entries(definition.jobs))
      for (const [scope, access] of Object.entries(permissions))
        if (access !== "read") writers.push(`${name}.${job}.${scope}`);
  }
  assert.deepEqual(writers.sort(), [
    "dependabot-bun-lock.regenerate-lockfile.actions",
    "dependabot-bun-lock.regenerate-lockfile.contents",
    "docs.deploy.id-token",
    "docs.deploy.pages",
    "release.release.contents",
    "release.release.id-token",
    "release.release.pull-requests",
  ]);
});

test("the Pages build cannot publish and the deploy job runs no repository code", () => {
  const { build, deploy } = workflow("docs").jobs;
  assert.deepEqual(build.permissions, { contents: "read", pages: "read" });
  assert.deepEqual(deploy.permissions, {
    pages: "write",
    "id-token": "write",
  });
  assert.equal(deploy.needs, "build");
  assert.ok(
    deploy.steps.every((step) => !step.uses?.startsWith("actions/checkout@")),
  );
});

test("the lockfile refresh resolves dependencies without running any of their code", () => {
  const definition = workflow("dependabot-bun-lock");
  const job = definition.jobs["regenerate-lockfile"];
  assert.equal(
    definition.concurrency.group,
    "dependabot-bun-lock-${{ github.event.pull_request.number }}",
  );
  assert.match(
    job.if,
    /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/,
  );
  const scripts = job.steps.filter((step) => step.run !== undefined);
  assert.deepEqual(
    scripts.map((step) => step.name),
    [
      "Regenerate bun.lock",
      "Commit and push bun.lock if it changed",
      "Approve the CI runs held on the regenerated commit",
    ],
  );
  assert.equal(scripts[0].run, "bun install --lockfile-only --ignore-scripts");
  // The remaining steps use git and the GitHub CLI only.
  for (const step of scripts.slice(1))
    assert.doesNotMatch(
      step.run,
      /(?:^|[\s;&|(])(?:bun|bunx|node|npm|npx)\s/m,
      step.name,
    );
  assert.match(scripts[1].run, /^git add bun\.lock$/m);
  assert.doesNotMatch(scripts[1].run, /git add (?:-A|--all|\.)/);
});

test("the release job installs dependencies without lifecycle scripts", () => {
  const installs = publish.steps.filter((step) =>
    /\bbun install\b/.test(step.run ?? ""),
  );
  assert.deepEqual(
    installs.map((step) => step.run),
    ["bun install --frozen-lockfile --ignore-scripts"],
  );
  assert.match(changesets.uses, /^changesets\/action@[0-9a-f]{40}$/);
});

test("every package names this repository, which npm provenance requires", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const packages = new URL("../packages/", import.meta.url);
  for (const name of readdirSync(packages)) {
    const manifest = JSON.parse(
      readFileSync(new URL(`${name}/package.json`, packages), "utf8"),
    );
    assert.deepEqual(
      manifest.repository,
      {
        type: "git",
        url: "git+https://github.com/danielsimonjr/fourJS.git",
        directory: `packages/${name}`,
      },
      `packages/${name}/package.json`,
    );
  }
});

test("version pull requests refresh Bun workspace versions without lifecycle scripts", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(
    manifest.scripts["release:version"],
    "bunx changeset version && bun install --lockfile-only --ignore-scripts",
  );
});

test("release build and publish use the same pinned toolchain", () => {
  for (const action of [
    "actions/checkout",
    "oven-sh/setup-bun",
    "actions/setup-node",
  ]) {
    const pin = (job) =>
      job.steps.find((step) => step.uses?.startsWith(action + "@"))?.uses;
    assert.match(pin(publish), /@[a-f0-9]{40}$/);
    assert.equal(pin(release.jobs.build), pin(publish));
  }
});

test("release builds without write permissions and restores only the checked archive", () => {
  const build = release.jobs.build;
  assert.equal(build.needs, "ci");
  assert.equal(build.if, publish.if);
  assert.deepEqual(build.permissions, { contents: "read" });
  assert.equal(build.steps[0].with["persist-credentials"], false);
  assert.equal(build.steps[0].with.ref, "${{ github.sha }}");
  assert.doesNotMatch(JSON.stringify(build), /secrets\./);
  assert.ok(build.steps.some((step) => step.run === "bun run build"));
  assert.ok(publish.steps.every((step) => step.run !== "bun run build"));
  const download = publish.steps.find((step) =>
    step.uses?.startsWith("actions/download-artifact@"),
  );
  assert.equal(
    download.with["artifact-ids"],
    "${{ needs.build.outputs.artifact }}",
  );
  const restore = publish.steps.find((step) => step.env?.EXPECTED);
  assert.equal(restore.env.EXPECTED, "${{ needs.build.outputs.digest }}");
  assert.ok(publish.steps.indexOf(restore) < publish.steps.indexOf(guard));

  const dir = mkdtempSync(join(tmpdir(), "release-build-"));
  try {
    const output = join(dir, "output");
    const env = { ...process.env, RUNNER_TEMP: dir, GITHUB_OUTPUT: output };
    const dist = join(dir, "packages", "one", "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(dist, "index.js"), "built");
    writeFileSync(join(dir, "packages", "one", "package.json"), "{}");
    const archive = build.steps.find((step) => step.id === "archive");
    execFileSync("bash", ["-e", "-c", archive.run], { cwd: dir, env });
    const digest = readFileSync(output, "utf8").trim().split("=")[1];
    const target = join(dir, "release-build");
    mkdirSync(target);
    writeFileSync(
      join(target, "dist.tar"),
      readFileSync(join(dir, "dist.tar")),
    );
    const unpack = (EXPECTED) =>
      spawnSync("bash", ["-e", "-c", restore.run], {
        cwd: target,
        env: { ...env, EXPECTED },
      });
    assert.notEqual(unpack("incorrect").status, 0);
    assert.equal(existsSync(join(target, "packages")), false);
    assert.equal(unpack(digest).status, 0);
    assert.equal(
      readFileSync(join(target, "packages/one/dist/index.js"), "utf8"),
      "built",
    );
    assert.equal(existsSync(join(target, "packages/one/package.json")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
