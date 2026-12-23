# Recorded reference values

Some fourJS tests compare results with Three.js r187, Babylon.js 9.40.0,
rhino3dm or meshoptimizer 1.3.0. The repository does not install those packages. Their results are
recorded, and the tests check fourJS against the recording. The test of
`tools/workflow-expressions.mjs` does the same with `@actions/expressions`.

```js
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
expect(mesh.positions).toEqual(reference("quad positions"));
```

Values for `tests/mesh.test.mjs` live in `tests/recorded/mesh.test.json`. The
`source` field names the package and version. Short values can be literals in
the test, with the source named beside them. A missing name fails the test.

A test that asks for the same value repeatedly, for example inside loops, opens
one group. Each label returns its values in the order they were recorded:

```js
const r187 = reference.inOrder("quad corners");
for (const corner of corners)
  expect(mesh.closest(corner)).toEqual(r187("closest"));
```

Keep the loop order when you edit such a test, or record it again.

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

[record-meshoptimizer.mjs](record-meshoptimizer.mjs) records every meshoptimizer
result at once.

## Browser pages

A page runs in a browser and cannot read files, so it imports its recording:

```js
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/lit-page.json" with { type: "json" };

const recorded = recordedPage(recording);
window.litProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  // ...draw with fourJS and read `actual`...
  return { actual, expected: r187("expected") };
};
```

`recorded("name")` and `recorded.inOrder("group")` work as they do in tests. Put
everything that changes the result in the group name, such as the backend, the
size and the probe's arguments.

To record a page:

1. Install the reference package as above, and import it in the page.
2. Pass each live reading: `r187("expected", () => readReference())`. The callback may return a promise.
3. Run the page's tests through `record-pages.mjs`. List every page that records, and run all the Playwright projects that use them:

   ```sh
   FOURJS_RECORD_REFERENCE="three 0.187.0" node tools/reference/record-pages.mjs \
     tests/browser/fixtures/lit-page.mjs \
     -- bunx playwright test lit.spec.ts --project chromium --project webgpu
   ```

4. Remove the reference engine and the callbacks, then run the same tests without the recorder.

Each run starts the listed recordings from nothing. A value read twice under
one name must be the same both times. If it is not, the run fails, because the
name lacks something or the value is not deterministic.

Record the smallest reading that the assertion needs, such as sampled pixels
instead of a whole frame. Long arrays are compressed.

Do not record pixels that a 2D canvas antialiased or shaded with a gradient.
They depend on the CPU, so they fail on another machine. Record the drawing
commands with `observeCanvas`, and draw them in the page with `replayCanvas`.
Both are in [canvas-commands.ts](../../tests/browser/fixtures/canvas-commands.ts).
