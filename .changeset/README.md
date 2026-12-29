# Changesets

Each user-visible change adds a changeset under §94. The
[release workflow](../.github/workflows/release.yml) gathers pending changesets
into a version pull request. Review publication readiness before merging it.
See [The publish is an owner step](#the-publish-is-an-owner-step).

```sh
bunx changeset          # describe a change: pick packages, pick a bump, write a summary
bunx changeset status   # what would be released right now
bunx changeset version  # apply the bumps locally (CI normally does this)
```

The general docs are at
[changesets/changesets](https://github.com/changesets/changesets/blob/main/docs/detailed-explanation.md).
What follows is only what is specific to this repository.

## Published names are not workspace names

The workspace calls its packages `fourJS` and `@fourjs/*`. npm publishes them as `@danielsimonjr/fourjs`
and `@danielsimonjr/fourjs-<name>` (owner decision 2026-07-29, spec §98 revision 1.6). Changesets
works entirely in **workspace** names: a changeset file names `@fourjs/scene`, not
`@danielsimonjr/fourjs-scene`. The rename is applied last, mechanically, by
`tools/apply-publish-names.mjs`, which stages a renamed copy of the workspace and never edits the
checkout. Do not rename anything by hand in a changeset.

## `linked`, and why the two families are grouped

`@fourjs/render` is the §62 renderer interface and `render-webgl` / `render-webgpu` / `render-canvas` /
`render-svg` are backends implementing it; `@fourjs/physics` is the §37 stable solver API and
`physics-rapier` / `physics-box2d` / `physics-soft` are adapters behind it. Within each family the
interface and its implementations only make sense at matching versions — a consumer reading a
capability table needs to know which interface revision an adapter was built against — so each family
is `linked`: when several members are released together they take the same version number. They are
deliberately not `fixed`, which would force every member into every release whether it changed or not.

## Keep workspace dependencies available

The umbrella package depends on the solver and renderer packages and re-exports
them through paths such as `fourJS/render-canvas` and `fourJS/physics-soft`.
Changesets rejects an ignored package when a released package depends on it.
Keep `ignore` empty so that installed consumers can resolve these dependencies.
Use `bun run publish-names` after building to check the release mapping.

## The publish is an owner step

Each push to `main` queues one read-only release verification. GitHub admits one push at a time
before allocating verification runners. The candidate checks the current main tip on admission and
again when each runner starts. A confirmed superseded candidate yields its runners to PRs. An
unavailable or malformed lookup runs the full suite. Pull requests and manual CI dispatches run CI
directly. A manual Release dispatch also verifies its exact SHA independently of the push queue.
For the first attempt of a normal squash push, the candidate can reuse the completed checks from
a trusted same-repository PR. GitHub must identify exactly one full CI run and the immutable
pull-request merge commit that ran the shared CI workflow. Its tree must equal the pushed tree,
and its parents must be the preceding main commit and the checked PR head. The candidate also
checks the reviewed CI workflow versions, runs the dependency audits again and confirms the tip
after the critical audit. Changed verification tools, prose-only PRs, manual runs, retries and
incomplete or ambiguous evidence use full CI.

The release graph requires every static, unit, coverage and browser check to verify that SHA.
Only a successful verification on `refs/heads/main` can start the version-and-publish job. Its checkout
uses that exact SHA. Release writes are serialized, and the job checks the main tip immediately before
running Changesets so that an older verification finishing late cannot replace a newer version PR.
Failed or cancelled verification leaves the release steps skipped.

The owner controls npm publication through the `NPM_TOKEN` secret. Without it the
workflow can maintain the version PR and cannot publish. With it, a verified
current main run with **no pending changesets** can invoke `release:publish`.
This includes a run after merging the version PR and a retry on that same tip.
A run that has changesets but no requested releases can instead do nothing.

Before approving publication, check out the current version PR and run
`node tools/check-release-versions.mjs`. The command uses the same package
mapping as staging. It reads public npm metadata without authentication and
checks all listed versions, including those outside the latest tag.

A zero exit means every candidate was absent from an existing public listing.
A nonzero exit requires review. A 404 can mean a new package or a listing that
is unavailable to anonymous readers. Confirm access separately. Recheck after
a version PR refresh or partial publication. The command cannot verify
publisher access, reserve a version or attest to provenance.

[The publisher](../tools/publish-packages.mjs) looks up the entire staged set
before its first write. It skips exact versions already present on npm. Check
that those rows correspond to unchanged packages or prior successful uploads
from this release. Investigate an unexpected collision before merging the
version PR. A missing public listing remains eligible for first publication,
so confirm access to any new names during review. Network failures, other
HTTP errors and incomplete metadata stop the run before any upload.

The dependency order includes unchanged packages. Their dependencies still
precede their consumers, and the umbrella package goes last. Publication
stops at the first npm error. After a partial run, verify the uploaded
tarballs and their provenance before retrying. A retry checks npm again.

The pinned [Changesets action](https://github.com/changesets/action/blob/8e7ff653316c02f4d48119ea3c54515d9625d65a/src/run.ts)
reads tag events from `CHANGESETS_OUTPUT`. The custom npm loop emits no such
events. Its success can therefore leave `published` false and `publishedPackages`
empty. Verify publication and provenance on npm directly. The loop creates no
GitHub releases.
