# Contributing to fourJS

Start with the [documentation index](docs/README.md) for a task or the
[package map](docs/Architecture/OVERVIEW.md#package-map-25-packages) for source
and tests. Contributions use the [MIT license](LICENSE) and follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## 1. Current state of the repository

The [specification](docs/SPECIFICATION.md) is the working reference. The
[original implementation plan](docs/plans/IMPLEMENTATION_PLAN.md) is complete.
See [open work](TODO.md), [changes](CHANGELOG.md) and [decisions](MEMORY.md)
for current context. [AGENTS.md](AGENTS.md) covers repository conventions.

When changing rendering or physics, start at the public contract in
[`@fourjs/render`](packages/render/README.md) or [`@fourjs/physics`](packages/physics/README.md).
Keep GPU handles, shader programs and solver objects private to their backend
or adapter. Select an implementation at application setup and check its
[capabilities](docs/COMPATIBILITY.md). Keep shared scene code independent of
concrete backends. The [renderer](docs/guides/custom-renderer-backends.md) and
[solver](docs/guides/custom-solver-adapters.md) guides explain these boundaries.

## 2. Commands

Use Bun 1.4.2 as pinned in [package.json](package.json). CI uses Node.js 22.22
for the Node-based tools. This workspace uses strict TypeScript and ESM.
Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run find-api Application
bun run build
bun run test --package=scene
bun run coverage --package=scene
```

`find-api` reads the source directly and works before the first build.
The build creates the package outputs that examples and downstream imports need.
Try `bunx vite examples/first-2d-scene` to explore the
[first scene](examples/first-2d-scene/main.ts). Use the [example catalog](examples/README.md)
for individual build scripts or the [test inventory](tests/README.md) for
cross-package checks.

| Command                  | What it runs                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `bun run build`          | Sequential workspace package builds                                                      |
| `bun run test`           | All package unit tests                                                                   |
| `bun run coverage`       | Package coverage with thresholds                                                         |
| `bun run test:suites`    | Cross-package and determinism suites                                                     |
| `bun run test:browser`   | Playwright browser checks                                                                |
| `bun run lint`           | Type-aware [Oxlint](tools/lint.mjs)                                                      |
| `bun run format:check`   | Prettier formatting check                                                                |
| `bun run check-docs`     | Documentation, inventory and navigation checks                                           |
| `bun run check-spec`     | Specification integrity                                                                  |
| `bun run docs`           | TypeDoc API reference in `docs/api`                                                      |
| `bun run examples:build` | [Build the browser fixtures](tools/ci/build-examples.mjs) with their Vite configurations |
| `bun run size`           | Example gzip budgets, after `bun run examples:build`                                     |

The [TypeDoc workspace](tools/docs/package.json) pins its own compiler. When a
type has no public documentation page, the [source link resolver](tools/docs/source-type-links.mjs)
links to its declaration at the checkout revision. Investigate any unresolved
reference warnings. Keep toolchain changes separate from feature work.

## 3. How work is organized: work packets

Work is done in packets, not in free-form branches. The packet format (plan §2) is:

```
WP-<phase>.<n> [H|S] <title>
Depends: <packet ids or ->
Reads:   <files/§ to read first>
Files:   <exact files to create or edit>
Steps:   <numbered, imperative>
Done:    <shell commands that must succeed>
```

Rules that apply to anyone executing a packet:

1. **Scope.** Touch only the files the packet's `Files` list names. If the work seems to
   need more, stop and say so rather than improvising.
2. **Done means done.** A packet is complete only when its `Done` commands pass. Phase
   exit packets _verify and fix nothing_ — they file defects as `WP-<phase>.<n>-fix<k>`
   packets.
3. **One commit per packet**, message `WP-<id>: <title>`, staging only the packet's files.
   The lockfile is refreshed by the maintainer, not inside a feature packet.
4. **Dependency direction** follows the plan's §3.1 matrix exactly; never add or reverse
   an edge, and never add a package (§98, ERRATA E-3).
5. **Conventions are non-negotiable** (plan §1, spec §7a/§7b): right-handed Y-up in both
   2D and 3D, radians everywhere, **all times in seconds**, mutable math types with
   `out`-parameter hot paths, no `Math.random`/`Date.now` in simulation code (§33),
   one transform authority per node (§42), relative imports ending in `.js` (NodeNext).
6. **Phases close in order.** Phase N+1 does not start before phase N's exit is green and
   `MEMORY.md` / `TODO.md` / `CHANGELOG.md` are updated.

Tracking files (`MEMORY.md`, `TODO.md`, `CHANGELOG.md`) are maintained at phase
boundaries by the maintainer, not edited inside individual packets.

## 4. Architectural changes need an RFC

Per specification **§95 (Governance)** and the plan's governance rule (§2), a major
architectural change — including any packet that fixes a **new cross-package API surface
not already pinned by the specification or plan §3.5** — requires an RFC or ADR accepted
by the owner **before** implementation.

Process ([`docs/rfcs/README.md`](docs/rfcs/README.md)):

1. Copy `docs/rfcs/0000-template.md` to `docs/rfcs/NNNN-short-title.md` (next free number).
2. Fill in every section. §95 requires: context; proposed decision; alternatives;
   consequences; compatibility analysis; prototype or benchmark where practical;
   maintainer approval.
3. The owner accepts, rejects, or requests changes; the decision and date are recorded in
   the RFC header and echoed in `MEMORY.md`.

Small implementation choices inside a single package do not need an RFC. If you are
unsure, ask in the RFC's Context section whether the change crosses a package boundary —
if it does, it needs one.

## 5. Amending the specification

`docs/SPECIFICATION.md` is **frozen to contributors**. Do not edit it as part of an
ordinary change; if code and spec disagree, the spec wins until it is amended.

Amendments are an **owner decision**. When one is made:

- the change is recorded as a new row in the **amendments table** at the top of the spec,
  with a revision number, date, and summary;
- **§ numbering 1–120 is frozen** — new material gets letter-suffixed sections
  (e.g. 6a, 7b, 60a), never a renumbering;
- `bun run check-spec` (`tools/check-spec.mjs`) must pass afterwards — it verifies
  section sequence, fence balance, TOC anchors, and banned pre-revision terms;
- `docs/archive/four-js-specification.pdf` is never edited. It is frozen at the pre-1.0
  text and still contains the original numbering defects; translate references through
  [`docs/ERRATA.md`](docs/ERRATA.md).

## 6. Pull requests

- Branch from the default branch; keep the change to one packet's worth of work.
- Before opening a PR, run at minimum `bun run build`, `bun run test`, and
  `bun run lint`. Run `bun run check-docs` for documentation changes and
  `bun run check-spec` for anything under `docs/`.
- Describe which packet (or which spec section) the change implements, and call out
  anything you had to decide that the packet or spec did not pin down.
- CI runs the full verification stack; it must be green before merge.

For several PRs targeting the same base, fetch their current heads and preview the
squash merges locally. The command
`node tools/ci/preview-merges.mjs origin/main feature-a feature-b` checks that order. Add `--all-orders` before the base to
check every ordering in a small batch. The command reports conflicting paths or
different final trees and exits with a failure status in either case. It writes
temporary Git objects and leaves the checkout, index and refs untouched.

## 7. Reporting problems

Open an issue describing what you expected (with a spec § reference where one applies),
what happened, and how to reproduce it. Spec defects and internal contradictions are
valuable — report them as issues rather than patching the spec.
