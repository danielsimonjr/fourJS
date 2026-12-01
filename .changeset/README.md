# Changesets

Release machinery for §94. Every user-visible change adds a changeset;
`.github/workflows/release.yml` turns the accumulated changesets into a "Version Packages" pull
request, and merging that PR is what cuts a release. Nothing here publishes on its own — see
"The publish is an owner step" below.

```sh
bunx changeset          # describe a change: pick packages, pick a bump, write a summary
bunx changeset status   # what would be released right now
bunx changeset version  # apply the bumps locally (CI normally does this)
```

The general docs are at
[changesets/changesets](https://github.com/changesets/changesets/blob/main/docs/detailed-explanation.md).
What follows is only what is specific to this repository.

## Published names are not workspace names

The workspace calls its packages `four` and `@fourjs/*`. npm publishes them as `@danielsimonjr/fourjs`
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

## `ignore` is empty, and that is not an oversight

The intent was to `ignore` the five reserved stubs (`@fourjs/physics-box2d`, `@fourjs/physics-soft`,
`@fourjs/render-webgpu`, `@fourjs/render-canvas`, `@fourjs/render-svg`) so they never publish. Changesets
rejects that configuration, and it is right to:

```
The package "four" depends on the skipped package "@fourjs/physics-box2d",
but "four" is not being skipped. Please add "four" to the `ignore` option.
```

The umbrella package lists all five in its `dependencies` and re-exports each as a subpath
(`four/render-canvas`, `four/physics-soft`, …). An ignored package is one npm never sees, so
`@danielsimonjr/fourjs` would install with five unresolvable dependencies. Ignoring them requires
first changing how the umbrella depends on them — dropping those subpaths, or making the five
optional peers — which is a packaging decision for the owner and a change to `packages/**`, not to
this file. Until then the stubs publish alongside everything else; each one's README says what it is.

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
Failed or cancelled verification leaves the release steps skipped. The workflow publishes only
when an `NPM_TOKEN` secret exists; with no token configured the publish step is skipped and the
workflow still succeeds. Adding that secret is the owner's decision (§94 0.1) and is the single
action that turns this machinery on.
