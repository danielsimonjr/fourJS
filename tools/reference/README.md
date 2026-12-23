# Recorded reference values

Some fourJS tests compare results with Three.js r187, Babylon.js 9.40.0 or
rhino3dm. The repository does not install those packages. Their results are
recorded, and the tests check fourJS against the recording.

```js
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
expect(mesh.positions).toEqual(reference("quad positions"));
```

Values for `tests/mesh.test.mjs` live in `tests/recorded/mesh.test.json`. The
`source` field names the package and version. Short values can be literals in
the test, with the source named beside them. A missing name fails the test.

Run `bun run check-reference` after the workspace build for the suites in this
folder. The [babylon](babylon) folder holds the Babylon.js comparisons behind
[the parity guides](../../docs/BABYLON-PARITY-STATUS.md). Commit 53d5c7b has the
live Babylon.js scenes behind those recordings, in `tools/babylon-*.test.mjs` and
`tests/browser/fixtures/babylon-*`.

## Record a value

1. Install the reference package locally with `bun add --no-save`. Keep it out of `package.json` and `bun.lock`.
2. Import it in the test and pass the live result: `reference("quad positions", () => Array.from(geometry.attributes.position.array))`.
3. Run the test with `FOURJS_RECORD_REFERENCE="three 0.187.0"`.
4. Remove the import and the callback, then run the test again without the variable.

Record plain data such as numbers, arrays and typed arrays. Never record a
value produced by fourJS, because the comparison would always pass.
