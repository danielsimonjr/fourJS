# Tools

Start with the [contributor commands](../CONTRIBUTING.md#2-commands).
Run `bun run find-api Mesh` from the repository root to locate a public API
and see the test command for each package that defines it.

## Run checks for one package

Run `bun run build` after a fresh install. It builds library packages sequentially with
`tsc -b`. From the repository root, use the same test and coverage scripts as CI.

```sh
bun run test --list
bun run test --package=diagnostics
bun run test --package=@fourjs/diagnostics -- tests/checksum.test.ts
bun run coverage --package=fourJS
bun run coverage --shard=1/2 --list
```

- `--list` prints one package folder per line without running tests.
- `--package=` selects one exact folder or workspace package name. For example,
  `fourjs` and `fourJS` both select the umbrella package.
- `--` forwards subsequent arguments to the child command. Run the whole selected
  package when measuring coverage to include every test in its thresholds.
- `--shard=1/2` and `--shard=2/2` take alternating entries from the full sorted
  list. A package filter preserves that assignment. Empty selections fail.

[The runner](run-in-packages.mjs) launches up to four packages at once for these
root scripts. Use `--sequential` for one at a time. On self-hosted runners, each
package's Vitest process uses at most four workers, and plain tests allow 30 seconds
per test and hook because several jobs share the CPU. Hosted and local runs keep
their existing settings. Explicit Vitest options override these defaults. [Package discovery](workspace-packages.mjs)
includes direct children of `packages/` with a `package.json`. Lint, documentation,
compatibility checks and release staging use the same rule. Staging also reads
explicit workspace entries such as `tools/docs`. Run `bun run lint:test` to check the
runner and lint startup decisions.

## Checking a pull request for merge

The **Build, test, and checks** job shows **Skipped** when the CI workflow
has already verified that revision. Open the CI run from the pull request's
Checks tab to inspect its evidence. A full run uses one worker for static checks, both coverage partitions
and both complementary plain package partitions. Two x64 workers run every
browser lane at its original worker count. The first runs lanes one and three
and checks bundle size. The second runs lanes two and four and the remaining
root suites, including the deterministic SVG golden. Each worker checks its
assigned outcomes. Each browser lane records success after Playwright exits. On a
prose-only pull request, the immutable ledger classification
and the ledger formatting and documentation steps both pass, and the runtime
jobs are skipped. Missing verification evidence, canceled runs and failed checks
prevent a checked merge.

The **Documentation checks** job runs the architecture drift check and the code
comment check on one runner. When `CI_RUNNER` is set, both the build and static
checks and the documentation checks use that label, except for pull requests from
forks. Otherwise, build and static checks use `ubuntu-24.04-arm`; documentation
checks use `ubuntu-24.04-arm` for pull requests and `ubuntu-slim` for main pushes
and manual runs. Each check installs its pinned version of
`repo-tools` in a separate directory. The code comment check also runs when the
architecture check fails, so both results are visible in the job log.

A merge monitor can use the read-only verifier with an authenticated GitHub
CLI. It checks that both documentation steps succeeded on the exact PR head.
For earlier workflow revisions, it checks both individual documentation jobs.
The verifier prints the verified commit SHA. Passing that SHA to GitHub keeps a
later push from being merged on older results.

```bash
head_sha=$(node tools/ci/verified-pr.mjs "$pr_number" danielsimonjr/fourJS) &&
  gh pr merge "$pr_number" --squash --match-head-commit "$head_sha"
```

## Available now

- `check-spec.mjs` — mechanical consistency checks for `docs/SPECIFICATION.md`: section
  sequence (1–120 + the frozen lettered insertions), duplicate detection, code-fence
  balance, TOC/body agreement, §-reference validity, and banned pre-revision terms
  (`MotionAuthority`, `syncToScene`, positive-Y 2D gravity, …). Run after any spec edit:

  ```sh
  bun run check-spec
  ```

- `check-docs.mjs` — doc-truth CI gate (added 2026-08-05): pins mechanically-checkable
  documentation claims — example counts against `git ls-files`, placeholder directories
  docs must not send readers to, and the exact wording of retired claims — so a revert or
  a stale copy-paste fails in CI instead of shipping.

  ```sh
  bun run check-docs
  ```

- `generate-compatibility.mjs` — §90 compatibility-table generator (added 2026-08-07, gap
  A-26; renderer backends added 2026-09-06, A-26 follow-up; document format versions
  added 2026-12-04, #1407a). Rebuilds the solver-adapter,
  renderer-backend and format-version blocks of `docs/COMPATIBILITY.md` between their
  generated-block markers from **live** declarations (imports each built `dist/`, constructs
  the adapter or renderer, reads `capabilities`; probes
  `SolverBodyAccess`/`SolverJointAccess` structurally against `@fourjs/physics`'s emitted
  declarations; parses `RendererCapabilities` members from `@fourjs/render`'s emitted
  `renderer.d.ts`; reads `SCENE_FORMAT_VERSION`, `FOUR_BINARY_STATUS` and the replay version
  range from their shipped barrels). Requires a built tree. Adding an adapter or renderer
  package adds a column with no tool edit, and a writer or reader landing for the `.four`
  package flips a `—` in the format table because the cell is `FOUR_BINARY_STATUS`'s list,
  not a transcription.

  ```sh
  bun run check-compat                # CI gate — doc drift AND generator tests
  node tools/generate-compatibility.mjs   # regenerate in place after an adapter change
  node --test tools/generate-compatibility.test.mjs   # the format block alone
  ```

  The format block is rendered by `tools/docs/compatibility-formats.mjs`, which is pure so
  the test can compare a hand-edited row against the regenerated one without writing a file.

- `render-guides.mjs` — Pages HTML for `docs/guides/*.md` (added 2026-09-06). Pages
  serves files and does not render Markdown, so the docs workflow runs this at
  assemble time into `_site/guides/`. Same CSS as `website/index.html`. Does not
  write into `docs/guides/`.

  ```sh
  bun tools/render-guides.mjs --out=_site/guides
  ```

- `render-spec-pdf.mjs` — optional derived PDF of `docs/SPECIFICATION.md` (added
  2026-09-06). Writes `docs/SPECIFICATION.generated.pdf` when `pandoc` is on
  PATH; no-ops with a message when it is not. Never touches
  `docs/archive/four-js-specification.pdf`.

  ```sh
  bun tools/render-spec-pdf.mjs
  ```

- `apply-publish-names.mjs` — §98 publish-name mapping (added 2026-08-07, gap A-25).
  Rewrites `@fourjs/x` → `@danielsimonjr/fourjs-x` (and `fourJS` → `@danielsimonjr/fourjs`)
  into a **staging copy**, never in place: package manifests, `workspace:*` ranges
  (resolved the way the workspace protocol publishes), and quoted workspace specifiers in emitted `.js`/`.d.ts`
  (tsc writes workspace names straight through, so manifests alone would publish 24
  mutually-unresolvable packages). Check mode by default; `--out=<dir>` stages.

  ```sh
  bun run publish-names               # check mode: verify the mapping, write nothing
  bun run publish-names:test          # its own node --test suite
  bun run release:publish             # staging + npm publish loop (owner-gated; see
                                   # .changeset/README.md)
  ```

- `check-parity-score.mjs` — checks the Three.js r187 evidence. It compares the
  [score](../docs/parity-score.json) with a [recorded r187 surface](docs/r187-surface.json)
  and [recorded method calls](docs/r187-method-calls.json), and fails when a credit is
  lost or a cited test file is missing. The calls come from the last commit whose tests
  imported `three`. No upstream package is installed. See
  [how the counts are made](../docs/R187-PARITY-STATUS.md#reading-and-reproducing-the-counts).

  ```sh
  node tools/check-parity-score.mjs --verify
  ```

- `check-removed-packages.mjs` — lists each tracked file that imports, installs or locks
  Three.js, Babylon.js, rhino3dm, meshoptimizer or opentype.js, and fails if there are any. Tests use
  [recorded results](reference/README.md) from those packages. Aliases such as
  `fourJS/compat/three` do not count. Add an exception with a reason to `allowlist` in
  the script.

  ```sh
  node tools/check-removed-packages.mjs            # file, line and specifier
  node tools/check-removed-packages.mjs --summary  # counts by folder
  ```

- `check-bundle-size.mjs` — compares the gzip size of the built examples with the
  limits in [.size-limit.json](../.size-limit.json). It fails when a bundle is too large
  or missing. Each entry names a path pattern and a limit in decimal B, kB or MB. Files
  that match one pattern are compressed one by one and added up.

  ```sh
  bun run examples:build
  bun run size
  ```

- `yaml.mjs` — `parseYaml(text)` reads a workflow file with Bun's YAML parser, also from
  a Node test. It rejects a repeated key, as GitHub does.

- `workflow-expressions.mjs` — evaluates the `if:` and `${{ }}` expressions of the
  workflow files in tests. It covers part of
  [GitHub's expression syntax](https://docs.github.com/actions/reference/workflows-and-actions/expressions)
  and throws on anything else. Its test compares it with recorded results of the npm
  package `@actions/expressions`.

- `docs/find-api.mjs` — locate an exact, case-sensitive public export. Run after
  `bun install --frozen-lockfile`. The lookup follows the current source, including
  uncommitted re-exports. It works before a build and does not execute package code.

  ```sh
  bun run find-api Application
  bun run find-api Mesh
  ```

  Each result gives a definition with a line number, its package guide, a focused
  test command and the import paths for workspace and release builds. Check your
  installed version for new paths. A type-only path uses `import type`. For names
  such as `Mesh`, check which definition your scene uses. To find callers instead,
  query the dependency graph below. Run `bun run check-docs` to verify the guide
  catalog, package map and local links in navigation pages.

- `create-dependency-graph/` (**CDG**) — full-parse generator. Walks every workspace
  package and writes `docs/Architecture/` (dependency graph, file inventory, export
  surfaces, duplicate symbols, unused/dormant analysis). Heavy; run it when structure
  changes, not on every edit.

  ```sh
  bun run graph
  ```

  CDG's directory also carries the **duplicate-symbol gate**:

  ```sh
  bun run graph:duplicates            # CI gate — fails on NEW TRUE_DUPLICATE names
  ```

  `check-duplicates.mjs` reads `docs/Architecture/duplicate-symbols.json` (fresh after
  `bun run graph`; the script's `--no-regen` flag skips its own re-parse) and fails if any
  `TRUE_DUPLICATE` name exists beyond `docs/Architecture/duplicate-baseline.json` — the
  accepted, shrinking consolidation backlog (seeded 2026-08-04: `cloneJsonValue`,
  `DEFAULT_GRAVITY_Y`, `SeededRandom`, `ColorRGBA`, `JsonValue`). Legitimately-independent
  duplicates are instead _allowlisted_ in `duplicate-allowlist.json` with a reason
  (fourJS entries: per-package `PACKAGE_NAME`; `PARTICLE_INSTANCE_FLOATS`, a deliberate
  duck-typed contract because the dependency matrix forbids the particles↔render edge).
  After consolidating a baselined name, shrink the baseline with:

  ```sh
  node tools/create-dependency-graph/gen-duplicate-baseline.mjs
  ```

- `query-dependency-graph/` (**QDG**) — read-only consumer of CDG's JSON. Answers
  structural questions without re-parsing, and emits `dependency-reverse.json` +
  `node-safety.json`.

  ```sh
  bun run graph:query                 # emit derived artifacts
  bun run graph:check                 # CI gate — see below
  bun run graph:test                  # QDG's own unit tests

  node tools/query-dependency-graph/query-dependency-graph.mjs cycles
  node tools/query-dependency-graph/query-dependency-graph.mjs dependents <file>
  node tools/query-dependency-graph/query-dependency-graph.mjs symbol-users <symbol>
  node tools/query-dependency-graph/query-dependency-graph.mjs is-public <pkg> <symbol>
  ```

### Why `graph:check` gates CI

`bun run graph:check` checks each package’s main entry for imports of Node
built-ins. A Node-based unit test can pass even if a transitive `node:` import
would break a browser build. See [dependency rules](../docs/Architecture/ARCHITECTURE.md#layering-and-the-frozen-dependency-matrix).

### Origin

CDG and QDG were written for MathTS and are vendored here rather than published. Workspace
discovery reads `package.json`'s `workspaces` field (array form or `{ packages: [...] }`),
which is what Bun uses (RFC 0006), and then the `packages` list of a `pnpm-workspace.yaml`.
Its own `yaml.ts` reads that list and writes `dependency-graph.yaml`, because the standalone
build runs in Node. Negated globs are dropped rather than treated as literal
directory names. Keep this copy in sync with `llm-wiki/tools/` when that tree carries the
same fix.

The byte-identity rule covers the tool **code** only. `duplicate-allowlist.json` is
per-repo _data_ (it ships with MathTS's entries, which are inert here because their file
paths never match) — fourJS appends its own entries to it and the two copies are expected
to differ. Likewise `docs/Architecture/duplicate-baseline.json` is generated per repo.
