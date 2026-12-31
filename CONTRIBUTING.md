# Contributing to fourJS

Start with the [documentation index](docs/README.md) for a task or the
[package map](docs/Architecture/OVERVIEW.md#package-map) for source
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
bun run find-api Mesh
bun run build
bun run test --list
bun run test --package=scene
bun run test --package=diagnostics -- tests/checksum.test.ts
```

`find-api` reads the source directly. When several definitions share a name,
choose the result matching your import. `--list` shows package folders.
Paths after `--` are relative to the selected package. Run
`bun run coverage --package=scene` for coverage across the entire package.

After building, run `bunx vite examples/first-2d-scene` to open the
[first scene](examples/first-2d-scene/main.ts). See the [example catalog](examples/README.md)
for individual builds and the [test inventory](tests/README.md) for cross-package checks.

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
| `bun run check-compat`   | Compare renderer and solver tables with their declarations                               |
| `bun run check-spec`     | Specification integrity                                                                  |
| `bun run docs`           | TypeDoc API reference in `docs/api`                                                      |
| `bun run examples:build` | [Build the browser fixtures](tools/ci/build-examples.mjs) with their Vite configurations |
| `bun run size`           | Example gzip budgets, after `bun run examples:build`                                     |

The [TypeDoc workspace](tools/docs/package.json) pins its own compiler. When a
type has no public documentation page, the [source link resolver](tools/docs/source-type-links.mjs)
links to its declaration at the checkout revision. Investigate any unresolved
reference warnings. Keep toolchain changes separate from feature work.

## 3. How work is organized: work packets

The [implementation plan](docs/plans/IMPLEMENTATION_PLAN.md) defines packet
format and phase order in §2. For a packet, list dependencies, required reading,
files, steps and completion commands. Stay within the listed files and flag
scope changes. Run every completion command before marking the work done.
Use one commit per packet with the message `WP-<id>: <title>`.

At a phase exit, record defects as follow-up packets. The maintainer updates
the lockfile and tracking files. Start the next phase after the exit checks
pass and `MEMORY.md`, `TODO.md` and `CHANGELOG.md` are current.

Keep the [dependency matrix](docs/Architecture/ARCHITECTURE.md#layering-and-the-frozen-dependency-matrix)
and package list intact. Use right-handed Y-up coordinates, radians and
seconds. Give each transform one owner. Keep wall-clock time and `Math.random`
out of simulation code. Use mutable math types and output parameters on hot
paths, and `.js` suffixes for relative imports.

## 4. Architectural changes need an RFC

Major architecture changes and new cross-package APIs outside the specification
or plan §3.5 need an owner-approved RFC or ADR before implementation (§95).
Small implementation choices inside a package can proceed directly.

Follow the [RFC process](docs/rfcs/README.md). Copy the [template](docs/rfcs/0000-template.md)
to `docs/rfcs/NNNN-short-title.md` using the next free number. Complete every
section, including alternatives, compatibility and a prototype or benchmark
where practical. Record the owner’s decision and date in the header and in
`MEMORY.md`.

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
temporary Git objects and leaves the checkout, index and refs untouched. Git
versions before 2.38 perform the merges in a temporary detached worktree, which
the command removes when it finishes.

## 7. Reporting problems

Open an issue describing what you expected (with a spec § reference where one applies),
what happened, and how to reproduce it. Spec defects and internal contradictions are
valuable — report them as issues rather than patching the spec.
