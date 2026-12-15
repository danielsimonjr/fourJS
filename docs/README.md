# fourJS documentation

## Build an application

| Task                        | Start here                                                                                                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run a scene                 | [Install or build from source](../README.md#quick-start-93), open the [first 2D scene](../examples/first-2d-scene/main.ts), then pick another [example](../examples/README.md).                                                     |
| Find a public API           | Look up a task in the [API reference map](Architecture/API.md) or browse the [guides](guides/README.md). Check [import spellings](Architecture/API.md#import-spellings) against your package version.                               |
| Move from Three.js          | Compare [the same scene in both engines](guides/from-three.md). Use the [r187 migration guide](guides/three-compatibility.md) for import aliases and the [parity tracker](R187-PARITY-STATUS.md) for evidence and outstanding gaps. |
| Choose a renderer or solver | Check the [compatibility tables](COMPATIBILITY.md) for runtime support, capabilities and file formats.                                                                                                                              |
| Debug a scene               | Check [development warnings](guides/development-warnings.md) and [transform ownership](guides/transform-authority.md). For frame time or memory issues, start with [performance measurements](guides/performance-optimization.md).  |

## Work on the engine

- **Locate code.** The [package map](Architecture/OVERVIEW.md#package-map-25-packages)
  links each package README, public entry point and tests. After installing dependencies, run
  `bun run find-api Application` from the repository root to locate a public
  symbol before the first build.
- **Follow a frame.** Trace [data flow](Architecture/DATAFLOW.md), then check the
  [dependency rules](Architecture/ARCHITECTURE.md) and [package responsibilities](Architecture/COMPONENTS.md).
- **Verify a change.** Start with [contributor commands](../CONTRIBUTING.md#2-commands)
  and the [test inventory](../tests/README.md). For performance work, follow the
  [benchmark instructions](../benchmarks/README.md).
- **Check a requirement.** Section numbers refer to the [working specification](SPECIFICATION.md).
  Use the [conformance records](conformance/README.md) and [MVP audit](AUDIT-120.md)
  to find implementation evidence. Propose architectural changes through the
  [RFC process](rfcs/README.md).

## Generated references and history

Run `bun run docs` to generate the full TypeDoc API reference. The
[dependency graph](Architecture/DEPENDENCY_GRAPH.md) and [export inventory](Architecture/package-export-surfaces.json)
are snapshots. Regenerate them with `bun run graph` and `bun run graph:query`.
Edit the source files to change the results.

The [implementation plan](plans/IMPLEMENTATION_PLAN.md) describes completed work.
The [errata](ERRATA.md) map section numbers from the [archived specification](archive/four-js-specification.pdf)
to the working document. Check [open work](../TODO.md) and [release history](../CHANGELOG.md) for changes since then.
