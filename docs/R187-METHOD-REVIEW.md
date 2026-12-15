# Three.js r187 method review

## Changes since the 501-method baseline

At [7ea7f88](https://github.com/danielsimonjr/fourJS/commit/7ea7f88784ed89a4f2ab61c8c907b0aba5cfcee0), the direct call scan found 501 of 5,009 class methods. Run the following after a frozen install to inspect the other 4,508 methods on a committed revision.

```sh
node tools/docs/three-method-sites.mjs --review
node tools/docs/three-method-sites.mjs --review --json > method-review.json
```

Each row identifies the original declaring class, method and source file. The [baseline](../tools/docs/r187-method-baseline.json) records the original calls and a digest of the full set of method names. The parity guard checks every baseline identity, even when a new call in the same family would keep the total unchanged.

- **Direct** means the scanner recognized at least one call. Follow the file and line to inspect what the test asserts. Setup and cleanup calls also appear.
- **Dynamic** means a listed test exercises the method by name. The [swizzle test](../packages/materials/tests/r187-swizzle-methods.test.mjs) enumerates all 2,040 generated `set` and `flip` methods on r187's Node prototype. It compares the emitted lanes with evaluated native graphs for a four-component input. It also checks narrower inputs separately. This covers the tested graph operations, without claiming a driver compiled every expression.
- **Remaining** means neither source of evidence located a call. An operation may already exist under a different name or appear in an indirect call.

A method with both direct and dynamic evidence counts once, under direct. The separate [public export inventory](R187-PUBLIC-EXPORTS.md) counts names across entry points.
