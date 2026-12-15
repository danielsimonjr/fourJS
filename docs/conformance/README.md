# Specification review

The [working specification](../SPECIFICATION.md) defines the requirements. This review maps them to implementation paths, tests and scope limits. Each of the 120 numbered sections and 11 lettered sections has one entry. A single test or source reference may cover several related requirements.

| Sections           | Evidence                                                                |
| ------------------ | ----------------------------------------------------------------------- |
| 1–19               | [Core model, transforms, clock and animation](01-core.md)               |
| 20–44              | [Physics, simulation, motion and authority](20-physics.md)              |
| 45–51, 70–75       | [Application, cameras, paths, post-processing, input and UI](45-app.md) |
| 52–60a             | [Geometry, materials, shaders and color](52-geometry.md)                |
| 61–69, 82          | [Rendering, passes, visibility and lighting](61-render.md)              |
| 76–81, 83–85, 96   | [Assets, persistence, plugins, validation and security](76-assets.md)   |
| 86–95              | [Performance, testing, releases and governance](86-platform.md)         |
| 97–120, appendices | [API examples, packaging, phases and defaults](97-delivery.md)          |

The [§120 table](../AUDIT-120.md) breaks down the MVP checklist. [Integration tests](../../tests/integration/specification-defaults.test.ts) cover Appendix A. Run `bun run check-spec` to check section coverage and `bun run typecheck:tests` after building to check the seven worked examples. Heading coverage alone cannot verify behavior.

## Reading the results

[Issue #1641](https://github.com/danielsimonjr/fourJS/issues/1641) tracks the corrections. Individual issues link to merged changes, test cases and CI results. Examples and recommendations are identified separately from mandatory behavior. Section 94 describes release milestones. It does not certify a published release.

- Distance and gear constraints use post-step projections. The gear implementation assumes parallel Z shafts. Native solver reaction data is unavailable for these projections.
- Weighted transparency and contact shadows operate on supplied CPU images. GPU data requires readback. WebGPU device replacement is explicit.
- The host supplies gamepad samples, device capabilities and platform services. The owner deferred physical device checks until hardware is available under [#1414](https://github.com/danielsimonjr/fourJS/issues/1414).
- The owner [accepted RFC 0012](https://github.com/danielsimonjr/fourJS/issues/1638) on 2026-12-15. The shader source restrictions remain in force.
