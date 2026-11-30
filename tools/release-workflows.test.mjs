// Exercise the production workflow definitions, including the shell gate used before Changesets.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";

function workflow(name) {
  return parse(
    readFileSync(
      new URL(`../.github/workflows/${name}.yml`, import.meta.url),
      "utf8",
    ),
  );
}

const ci = workflow("ci");
const release = workflow("release");
const publish = release.jobs.release;
const guard = publish.steps.find((step) => step.id === "current");
const changesets = publish.steps.find((step) =>
  step.uses?.startsWith("changesets/action@"),
);

test("routes each main push through full CI once and preserves the standalone PR and dispatch gate", () => {
  assert.deepEqual(release.on.push.branches, ["main"]);
  assert.deepEqual(Object.keys(ci.on).sort(), [
    "pull_request",
    "workflow_call",
    "workflow_dispatch",
  ]);
  assert.deepEqual(ci.on.pull_request.branches, ["main"]);
  assert.ok("workflow_dispatch" in release.on);
  assert.equal(release.jobs.ci.uses, "./.github/workflows/ci.yml");
  assert.equal(release.jobs.ci.if, undefined);
  assert.equal(release.concurrency, undefined);
  assert.equal(ci.jobs.ci.name, "Build, test, and checks");
  assert.deepEqual(ci.jobs.ci.needs.toSorted(), ["browser", "checks", "unit"]);
});

test("serializes privileged main-only work after verification and preserves the npm credential policy", () => {
  assert.equal(publish.needs, "ci");
  assert.equal(
    publish.if,
    "github.ref == 'refs/heads/main' && needs.ci.outputs.superseded != 'true'",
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

test("preflights only validated main pushes in the existing read-only aggregate and forwards its output", () => {
  const aggregate = ci.jobs.ci;
  const tip = aggregate.steps.at(-1);
  assert.equal(
    aggregate.steps.at(-2).run,
    'test "$RESULTS" = success,success,success',
  );
  assert.equal(tip.id, "tip");
  assert.equal(
    tip.if,
    "inputs.check_release_tip && github.event_name == 'push' && github.ref == 'refs/heads/main'",
  );
  assert.equal(ci.on.workflow_call.inputs.check_release_tip.default, false);
  assert.equal(release.jobs.ci.with.check_release_tip, true);
  assert.deepEqual(aggregate.permissions, { contents: "read" });
  assert.equal(
    aggregate.outputs.superseded,
    "${{ steps.tip.outputs.superseded }}",
  );
  assert.equal(
    ci.on.workflow_call.outputs.superseded.value,
    "${{ jobs.ci.outputs.superseded }}",
  );
});

test("skips the privileged queue only after a successful lookup of a different valid SHA", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "four-release-lookup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "output"),
    current = "a".repeat(40),
    next = "b".repeat(40);
  const script = ci.jobs.ci.steps.at(-1).run;
  const lookup = (tip, status) => {
    writeFileSync(output, "");
    const shell =
      'gh() { [[ "$*" == "api repos/example/four/git/ref/heads/main --jq .object.sha" ]] || return 99; echo "$TEST_TIP"; return "$TEST_STATUS"; }\n';
    const result = spawnSync("bash", ["-e", "-c", shell + script], {
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "example/four",
        GITHUB_SHA: current,
        GITHUB_OUTPUT: output,
        TEST_TIP: tip,
        TEST_STATUS: String(status),
      },
    });
    assert.equal(result.status, 0);
    return readFileSync(output, "utf8").trim();
  };
  assert.equal(lookup(next, 0), "superseded=true");
  assert.equal(lookup(current, 0), "");
  assert.equal(lookup(next, 1), "");
  for (const invalid of ["", "null", "incomplete", next + "\n" + current])
    assert.equal(lookup(invalid, 0), "");
});
