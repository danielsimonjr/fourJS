# fourJS documentation

## Build an application

Start with the [quick start](../README.md#quick-start-93) or open the
[first 2D scene](../examples/first-2d-scene/main.ts). The [example catalog](../examples/README.md)
includes local build commands.

| Task                        | Where to look                                                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Learn a feature             | [Guides by task](guides/README.md) · [API map](Architecture/API.md)                                                                                   |
| Check an import             | [Workspace and npm names](Architecture/API.md#import-spellings) · [TypeScript settings](COMPATIBILITY.md#0-what-a-consumers-typescript-needs)         |
| Move from Three.js          | [Compare scenes](guides/from-three.md) · [Route r187 imports](guides/three-compatibility.md) · [Known gaps](R187-PARITY-STATUS.md)                    |
| Compare Babylon.js          | [Evidence and gaps](BABYLON-PARITY-STATUS.md) · [Implementation plan](plans/BABYLON-PARITY-PLAN.md)                                                   |
| Choose a renderer or solver | [Platforms and capabilities](COMPATIBILITY.md)                                                                                                        |
| Debug a scene               | [Warnings](guides/development-warnings.md) · [Transform ownership](guides/transform-authority.md) · [Performance](guides/performance-optimization.md) |

## Work on the engine

After installing dependencies, run `bun run find-api Mesh` from the repository
root. It reads source before the first build. For `Mesh`, choose the native
renderer or the Three.js adapter to match your import.

- The [package map](Architecture/OVERVIEW.md#package-map) links to each README, source entry and test directory.
- [Find the code and tests](Architecture/OVERVIEW.md#where-shared-rules-live) for viewport rounding, asset ownership, replay checksums and umbrella exports.
- [Data flow](Architecture/DATAFLOW.md), [package responsibilities](Architecture/COMPONENTS.md) and [dependency rules](Architecture/ARCHITECTURE.md) explain how features fit together.
- [Contributor commands](../CONTRIBUTING.md#2-commands), [test inventory](../tests/README.md) and [benchmarks](../benchmarks/README.md) explain how to verify a change.

Section numbers refer to the [working specification](SPECIFICATION.md).
Check [conformance records](conformance/README.md) and the [MVP audit](AUDIT-120.md)
for implementation evidence. Propose architectural changes through the
[RFC process](rfcs/README.md).

## Generated references and history

The [architecture folder](Architecture/) includes [repository reports](Architecture/OVERVIEW.md#repository-reports).
Run `bun run tools:deps:full` to refresh the source inventory (`docs/Architecture/repo-tools/FILE_INVENTORY.md`),
the import graph (`docs/Architecture/repo-tools/DEPENDENCY_GRAPH.md`) and the test import report (`docs/Architecture/repo-tools/TEST_COVERAGE.md`). These reports are generated and ignored by Git.

Run `bun run docs` to generate the full TypeDoc API reference. The dependency graph (`docs/Architecture/DEPENDENCY_GRAPH.md`) and export inventory (`docs/Architecture/package-export-surfaces.json`)
are generated and ignored by Git. Regenerate them with `bun run graph` and `bun run graph:query`.
Edit the source files to change the results.

The [implementation plan](plans/IMPLEMENTATION_PLAN.md) describes completed work.
The [errata](ERRATA.md) map section numbers from the [archived specification](archive/four-js-specification.pdf)
to the working document. Check [open work](../TODO.md) and [release history](../CHANGELOG.md) for changes since then.
