import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { hasWorkerEvidence } from "./verified-pr.mjs";

const sha = /^[0-9a-f]{40}$/;
const workflow = ".github/workflows/ci-work.yml";

// Changes to test routing, build commands or dependency resolution need a fresh main run.
function changesVerification(path) {
  const file = path.split("/").at(-1);
  if ([".npmrc", "bunfig.toml", ".gitmodules"].includes(file)) return true;
  return /^(\.github\/|tools\/|\.changeset\/config\.json$)|(^|\/)(scripts\/|package\.json$|bun\.lock$|[^/]*(?:\.config(?:\.[^/]+)?|tsconfig[^/]*\.json)$)/.test(
    path,
  );
}

/** Identifies a completed full PR run for the exact Git tree accepted in a single main squash. */
export async function reusableVerification(push, api) {
  const { before, after, repository } = push;
  const repo = repository?.full_name;
  if (
    push.ref !== "refs/heads/main" ||
    push.forced !== false ||
    push.deleted !== false ||
    !sha.test(before) ||
    !sha.test(after) ||
    !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
    !Number.isSafeInteger(repository.id)
  )
    return;
  const [tip, commit, associated, changed] = await Promise.all([
    api("git/ref/heads/main"),
    api("git/commits/" + after),
    api("commits/" + after + "/pulls"),
    api("compare/" + before + "..." + after),
  ]);
  if (
    tip.object.sha !== after ||
    commit.sha !== after ||
    commit.parents.length !== 1 ||
    commit.parents[0].sha !== before ||
    !sha.test(commit.tree.sha) ||
    changed.status !== "ahead" ||
    changed.base_commit.sha !== before ||
    changed.merge_base_commit.sha !== before ||
    changed.total_commits !== 1 ||
    changed.commits[0]?.sha !== after ||
    !changed.files?.length ||
    changed.files.length >= 300 ||
    changed.files.some(
      (f) =>
        changesVerification(f.filename) ||
        (f.previous_filename && changesVerification(f.previous_filename)),
    ) ||
    associated.length !== 1
  )
    return;
  const pr = associated[0];
  if (
    !Number.isSafeInteger(pr.number) ||
    !pr.merged_at ||
    pr.state !== "closed" ||
    pr.merge_commit_sha !== after ||
    pr.base.ref !== "main" ||
    pr.base.repo.id !== repository.id ||
    pr.head.repo?.id !== repository.id ||
    !["OWNER", "MEMBER", "COLLABORATOR"].includes(pr.author_association) ||
    pr.head.ref.startsWith("changeset-release/") ||
    !sha.test(pr.head.sha)
  )
    return;
  // The list endpoint omits referenced_workflows. Read the immutable run itself.
  const candidates = await api(
    "actions/workflows/ci.yml/runs?event=pull_request&head_sha=" +
      pr.head.sha +
      "&per_page=2",
  );
  if (candidates.total_count !== 1 || candidates.workflow_runs.length !== 1)
    return;
  const id = candidates.workflow_runs[0].id;
  if (!Number.isSafeInteger(id)) return;
  const [run, page] = await Promise.all([
    api("actions/runs/" + id),
    api("actions/runs/" + id + "/attempts/1/jobs?per_page=100"),
  ]);
  const used = run.referenced_workflows;
  if (
    run.id !== id ||
    run.run_attempt !== 1 ||
    !(Date.parse(run.updated_at) <= Date.parse(pr.merged_at)) ||
    run.event !== "pull_request" ||
    run.repository.id !== repository.id ||
    run.head_repository.id !== repository.id ||
    used?.length !== 1 ||
    !sha.test(used[0].sha) ||
    used[0].path !== repo + "/" + workflow + "@" + used[0].sha ||
    used[0].ref !== "refs/pull/" + pr.number + "/merge" ||
    page.total_count !== page.jobs.length ||
    !page.jobs.every((j) => j.run_id === id && j.status === "completed") ||
    !page.jobs.some(
      (j) =>
        j.name === "work / Build and static checks" &&
        j.conclusion === "success",
    ) ||
    !page.jobs.some(
      (j) =>
        j.name === "work / Runtime tests (2/2)" && j.conclusion === "success",
    )
  )
    return;
  const gate = page.jobs.find((j) => j.name === "Build, test, and checks");
  if (!hasWorkerEvidence(run, page.jobs, pr.head.sha, gate?.id)) return;
  // GitHub resolves a local reusable workflow from the caller's exact event commit.
  // Its pull merge ref is metadata from GitHub, independent of test output and PR text.
  const tested = await api("git/commits/" + used[0].sha);
  if (
    tested.sha === used[0].sha &&
    tested.parents.length === 2 &&
    tested.parents[0].sha === before &&
    tested.parents[1].sha === pr.head.sha &&
    tested.tree.sha === commit.tree.sha
  )
    return id;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const env = process.env;
    const push = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
    if (
      env.GITHUB_EVENT_NAME === "push" &&
      env.GITHUB_RUN_ATTEMPT === "1" &&
      env.GITHUB_REPOSITORY === push.repository.full_name &&
      env.GITHUB_SHA === push.after
    ) {
      const api = (route) =>
        JSON.parse(
          execFileSync(
            "gh",
            ["api", "repos/" + env.GITHUB_REPOSITORY + "/" + route],
            {
              encoding: "utf8",
              maxBuffer: 16 * 1024 * 1024,
              timeout: 15000,
              stdio: ["ignore", "pipe", "pipe"],
            },
          ),
        );
      const id = await reusableVerification(push, api);
      if (id) {
        console.log(
          "Full PR verification covered this main tree in Actions run " + id,
        );
        appendFileSync(env.GITHUB_OUTPUT, "matched=true\n");
      }
    }
  } catch {
    console.log(
      "Could not establish exact PR verification from GitHub. Full release verification will run.",
    );
  }
}
