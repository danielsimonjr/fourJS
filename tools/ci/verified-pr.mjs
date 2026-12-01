// Print the current PR head only when it is ready for a checked merge into main.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const scopeName = "work / Identify prose-only parity updates";
const staticName = "work / Build and static checks";
const gateName = "Build, test, and checks";
const documentationName = "Documentation checks";
const legacyGroups = [
  ["work / Package tests and coverage", 2],
  ["work / Browser tests", 4],
];

const runtimeGroup = "work / Runtime tests";

const portableChecks = [
  "Unit test coverage thresholds (1/2)",
  "Unit test coverage thresholds (2/2)",
  "Plain package tests (1/2)",
  "Plain package tests (2/2)",
  "Confirm required package checks",
];

function passedSteps(job, names) {
  return names.every((name) =>
    job.steps?.some(
      (step) => step.name === name && step.conclusion === "success",
    ),
  );
}

function hasRuntimeSteps(job, shard, count) {
  if (count === 2) {
    const steps = ["Browser test", "Confirm required runtime checks"];
    steps.push(
      shard === 1
        ? "Check bundle size"
        : "Cross-package deterministic and remaining suites",
    );
    return passedSteps(job, steps);
  }
  const required = ["Browser test", "Confirm required runtime checks"];
  if (shard <= 2)
    required.push("Unit test coverage thresholds", "Plain package tests");
  if (shard === 1) required.push("Check bundle size");
  if (shard === 2)
    required.push("Cross-package deterministic and remaining suites");
  return passedSteps(job, required);
}

/** Verifies the actual jobs behind a server-resolved required check on the specified revision. */
export function hasWorkerEvidence(run, jobs, head, gateId) {
  if (
    run.head_sha !== head ||
    run.path !== ".github/workflows/ci.yml" ||
    !["pull_request", "workflow_dispatch"].includes(run.event) ||
    run.status !== "completed" ||
    run.conclusion !== "success"
  )
    return false;
  const byName = new Map(jobs.map((job) => [job.name, job]));
  const gate = byName.get(gateName);
  const scope = byName.get(scopeName);
  if (
    byName.size !== jobs.length ||
    !gate ||
    gate.id !== gateId ||
    gate.conclusion !== "skipped" ||
    gate.runner_id ||
    gate.runner_name ||
    !scope ||
    !["success", "skipped"].includes(scope.conclusion)
  )
    return false;
  const conclusion = (name) => byName.get(name)?.conclusion;
  // Previously verified heads retain the worker layout they actually ran.
  const consolidated = jobs.some((job) =>
    job.name.startsWith(runtimeGroup + " ("),
  );
  const count = jobs.some(
    (job) =>
      job.name.startsWith(runtimeGroup + " (") && job.name.endsWith("/2)"),
  )
    ? 2
    : 3;
  const groups = consolidated ? [[runtimeGroup, count]] : legacyGroups;
  const fullWorkers = groups.flatMap(([group, count]) =>
    Array.from(
      { length: count },
      (_, i) => group + " (" + (i + 1) + "/" + count + ")",
    ),
  );
  if (conclusion(staticName) === "success")
    return (
      byName.size === fullWorkers.length + 3 &&
      (!consolidated ||
        count !== 2 ||
        passedSteps(byName.get(staticName), portableChecks)) &&
      fullWorkers.every(
        (name, index) =>
          conclusion(name) === "success" &&
          (!consolidated ||
            hasRuntimeSteps(byName.get(name), index + 1, count)),
      )
    );
  if (
    run.event !== "pull_request" ||
    scope.conclusion !== "success" ||
    conclusion(staticName) !== "skipped"
  )
    return false;
  const proofs = [
    "Classify the immutable merge and check ledger links",
    "Verify ledger formatting and documentation",
  ];
  if (
    !proofs.every((name) =>
      scope.steps?.some(
        (step) => step.name === name && step.conclusion === "success",
      ),
    )
  )
    return false;
  // Job-level skips usually leave matrices unexpanded. Accept either complete form.
  if (byName.size === fullWorkers.length + 3)
    return fullWorkers.every((name) => conclusion(name) === "skipped");
  return (
    byName.size === groups.length + 3 &&
    groups.every(
      ([group, count]) =>
        conclusion(group + " (${{ matrix.shard }}/" + count + ")") ===
        "skipped",
    )
  );
}

function gh(...args) {
  return JSON.parse(execFileSync("gh", args, { encoding: "utf8" }));
}

/** Requires both pinned documentation checks to have succeeded on this PR revision. */
export function hasDocumentationEvidence(run, jobs, head, jobId) {
  const job = jobs[0];
  if (
    run.head_sha !== head ||
    run.path !== ".github/workflows/doc-gates.yml" ||
    run.event !== "pull_request" ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    jobs.length !== 1 ||
    job.id !== jobId ||
    job.run_id !== run.id ||
    job.head_sha !== head ||
    job.name !== documentationName ||
    job.status !== "completed" ||
    job.conclusion !== "success"
  )
    return false;
  return [
    "Check the architecture documents",
    "Check the code doc comments",
    "Confirm both documentation checks",
  ].every((name) => {
    const steps = job.steps?.filter((step) => step.name === name) ?? [];
    return (
      steps.length === 1 &&
      steps[0].status === "completed" &&
      steps[0].conclusion === "success"
    );
  });
}

function checkedActionsJob(check, pr, verify) {
  const link = new URL(check.detailsUrl),
    pull = new URL(pr.url);
  const route = /^\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/job\/(\d+)$/.exec(
    link.pathname,
  );
  const repo = /^\/([^/]+\/[^/]+)\/pull\/\d+\/?$/.exec(pull.pathname);
  if (
    !route ||
    !repo ||
    link.origin !== pull.origin ||
    route[1].toLowerCase() !== repo[1].toLowerCase()
  )
    return false;
  const endpoint = "repos/" + repo[1] + "/actions/runs/" + route[2];
  const run = gh("api", endpoint),
    page = gh("api", endpoint + "/jobs?per_page=100");
  return (
    page.total_count === page.jobs.length &&
    verify(run, page.jobs, pr.headRefOid, Number(route[3]))
  );
}

/** Requires a ready-for-review PR and exactly one completed result for each expected check. */
export function mergeableCiCheck(pr, verifyDocumentation) {
  if (
    pr.baseRefName !== "main" ||
    pr.state !== "OPEN" ||
    pr.isDraft !== false ||
    pr.mergeStateStatus !== "CLEAN"
  )
    throw Error("The pull request is not ready to merge into main.");
  const check = (name, workflow) => {
    const matches = pr.statusCheckRollup.filter(
      (c) => c.name === name && c.workflowName === workflow,
    );
    if (matches.length !== 1 || matches[0].status !== "COMPLETED")
      throw Error("Missing or ambiguous completed check: " + name);
    return matches[0];
  };
  const docs = pr.statusCheckRollup.filter(
    (c) => c.workflowName === "Doc Gates",
  );
  if (docs.some((c) => c.name === documentationName)) {
    const combined = check(documentationName, "Doc Gates");
    if (
      docs.length !== 1 ||
      combined.conclusion !== "SUCCESS" ||
      !verifyDocumentation?.(combined)
    )
      throw Error(
        "The combined documentation check lacks both successful steps on this revision.",
      );
  } else {
    if (docs.length !== 2)
      throw Error("Missing or ambiguous documentation checks.");
    for (const name of ["Architecture docs gate", "Code docs gate"])
      if (check(name, "Doc Gates").conclusion !== "SUCCESS")
        throw Error(name + " did not pass.");
  }
  return check(gateName, "CI");
}

/** Returns the mergeable head after verifying the required CI context and both documentation gates. */
function verifiedHead(number, repository) {
  if (!/^[1-9]\d*$/.test(number ?? ""))
    throw Error("Usage: node tools/ci/verified-pr.mjs PR [OWNER/REPO]");
  const pr = gh(
    "pr",
    "view",
    number,
    ...(repository ? ["-R", repository] : []),
    "--json",
    "url,headRefOid,baseRefName,state,isDraft,mergeStateStatus,statusCheckRollup",
  );
  const gate = mergeableCiCheck(pr, (check) =>
    checkedActionsJob(check, pr, hasDocumentationEvidence),
  );
  if (gate.conclusion === "SUCCESS") return pr.headRefOid;
  if (gate.conclusion !== "SKIPPED")
    throw Error("The required CI result did not pass.");
  if (!checkedActionsJob(gate, pr, hasWorkerEvidence))
    throw Error(
      "The skipped check lacks affirmative verification evidence for this head.",
    );
  return pr.headRefOid;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(verifiedHead(process.argv[2], process.argv[3]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
