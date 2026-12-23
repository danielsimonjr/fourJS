# Parity builder's guide

> **Archived 2026-12-14.** The first sprint ended with [#1547](https://github.com/danielsimonjr/fourJS/pull/1547). For the current score and Phase 2 evidence, see [R187-PARITY-STATUS.md](../R187-PARITY-STATUS.md). The packet order and counts below describe the earlier sprint.
>
> `three` is no longer a dependency. The steps below that import it or read
> `node_modules/three` describe the tests as of [53d5c7b](https://github.com/danielsimonjr/fourJS/commit/53d5c7b42cff978994f8d763bad9331b85f93bf0),
> the last revision with live comparisons. To check a new name today, read the
> [r187 sources](https://github.com/mrdoob/three.js/tree/r187), [record the
> reference result](../../tools/reference/README.md#record-a-value) and assert
> fourJS against the recording. [Update the score](#update-the-score) still applies.

This guide is for implementing one open packet in
[THREEJS-PARITY-PLAN.md](THREEJS-PARITY-PLAN.md). Follow it in order. Copy the
merged pull request the packet names. Read the r187 file the packet cites under
`node_modules/three` after `bun install`. The pinned package is `three@0.187.0`.

On `main` at `caf56447f` the machine-readable score is **807 of 819**
(`docs/parity-score.json`: 526 inventory + 281 outside). Read the JSON on the
commit you branched from. Do not copy 687, 742, 768, or 807 if `main` has
moved. `ToonOutlinePassNode`, `toonOutlinePass`, `PassNode`, `pass`,
`passTexture`, and `depthPass` are already in that 807. The twelve names still
absent are `Fn`, `frontFacing`, `glsl`, `glslFn`, `renderOutput`,
`screenCoordinate`, `screenSize`, `screenUV`, `time`, `viewport`, `wgsl`, and
`wgslFn`. remainder-a credits the five screen/facing factories.
remainder-b credits `Fn` and `time` and documents the four language wrappers.
#1428 credits `renderOutput` only after the DPR-2 row is non-black. Do not
write `Closes #1373`.

`node tools/check-parity-score.mjs` compares that JSON to the first lower-bound
sentence in `docs/R187-TSL-ENTRYPOINT.md` and in `docs/R187-PARITY-STATUS.md`.
A later sentence that names an older total is a revision note. It does not
satisfy the check. See [Update the score](#update-the-score).

## How a comparison works

A credited `three/tsl` name has three results that agree:

1. fourJS draws the operation.
2. three.js r187 draws the same operation through a named import from
   `three/tsl` (not a string key).
3. A CPU function in the repo computes the same number without calling either
   renderer.

Static presence of the import is not credit.

The browser fixture is a page module under `tests/browser/fixtures/`. It builds
a fourJS graph with `ShaderGraphBuilder`, builds an r187 `MeshBasicNodeMaterial`
whose `fragmentNode` is the r187 node, renders both into a 1×1 or small target,
and returns rows to the Playwright spec. The spec lives in two files so both
Playwright projects run it:

- `tests/browser/<topic>.spec.ts` for project `chromium` (WebGL2, SwiftShader).
- `tests/browser/webgpu/<topic>.spec.ts` for project `webgpu`.

`playwright.config.ts` sets project `webgpu` `testDir` to `tests/browser/webgpu`
and ignores that directory in `chromium`. One spec file is not enough.

Float readback uses `RenderTarget` format `rgba16float` on fourJS and
`THREE.HalfFloatType` on r187. fourJS `readPixels` comes back as float32.
r187 `readRenderTargetPixelsAsync` on a half-float target comes back as raw
half-float bits. Decode them with `DataUtils.fromHalfFloat` before comparing.
See `compareValue` in `tests/browser/fixtures/shader-viewport-depth-page.mjs`.

An RGBA8 / unorm target stores values in \[0, 1\]. Negative numbers and integers
outside that range become 0 or 1, so both sides can match while the math is
wrong. Either render to `rgba16float`, or map the value into (0, 1) with an
affine transform on both sides and in the CPU value. #1419 does the second for
integer lanes (`encodeLane` in `shader-constructors-page.mjs`).

The spec tolerance for #1374 is per row: a unit derived from the magnitude of
the CPU value, then an exact match between fourJS and r187 after that check
(`tests/browser/fixtures/viewport-depth-check.ts`). Do not replace that with a
wide constant such as `toBeCloseTo(expected, 1)` unless the packet's own merged
PR already did, and say why.

Every row must change when the input changes, and every row must differ from
the clear color on both fourJS and r187. A black row against a black clear is
not a comparison. #1426 failed this way until the scene actually drew a
gradient (`bc6e9d809a`).

Host-only names (`js`, `Three_TSL`, plain constants) use a package test that
calls the r187 export and the fourJS helper. Say that in the ledger. Do not
leave the name out.

## Walkthrough of #1420 (#1374)

Merged PR: https://github.com/danielsimonjr/fourJS/pull/1420
Branch shape: `cursor/parity-1374-viewport-depth`. Issue closed by `Closes #1374`.

Do these steps in this order for a new packet.

### 1. Read the r187 exports

For #1374 the exports are in
`node_modules/three/src/nodes/display/ViewportDepthNode.js`. The fixture imports
them by name from `three/tsl`:

```29:45:tests/browser/fixtures/shader-viewport-depth-page.mjs
import * as T from "three/webgpu";
import {
  ViewportDepthNode,
  depth,
  linearDepth,
  logarithmicDepthToViewZ,
  orthographicDepthToViewZ,
  perspectiveDepthToViewZ,
  projectionDepth,
  uniform,
  vec4,
  viewZToLogarithmicDepth,
  viewZToOrthographicDepth,
  viewZToPerspectiveDepth,
  viewZToReversedOrthographicDepth,
  viewZToReversedPerspectiveDepth,
} from "three/tsl";
```

The native call and the r187 call sit side by side. Argument order matches the
r187 function. `viewZToOrthographicDepth(u.viewZ, u.near, u.far)` is view Z,
near, far.

```139:143:tests/browser/fixtures/shader-viewport-depth-page.mjs
      op: "viewZToOrthographicDepth",
      native: (b, u) =>
        shaderViewZToOrthographicDepth(b, u.viewZ, u.near, u.far),
      ref: (u) => viewZToOrthographicDepth(u.viewZ, u.near, u.far),
```

### 2. Write the CPU formula in its own file

`tests/browser/fixtures/shader-viewport-depth-expected.mjs` does not import
fourJS or three. Perspective decode is a division, which review commit
`6efd49ccec` had to fix after the first version multiplied:

```22:25:tests/browser/fixtures/shader-viewport-depth-expected.mjs
  if (op === "perspectiveDepthToViewZ")
    return reversed
      ? (near * far) / ((near - far) * depth - near)
      : (near * far) / ((far - near) * depth - far);
```

Reversed depth is applied only to the decode operations. Encode operations stay
on the forward formula. Review commit `a4b7a53e78` limited the reversed flag to
`orthographicDepthToViewZ` and `perspectiveDepthToViewZ`.

### 3. Add the fourJS helper

`packages/materials/src/shader-projection.ts` gained one function per export.
The body is the same arithmetic as the CPU file, written as graph operations.
The builder is the first argument.

```132:143:packages/materials/src/shader-projection.ts
/** Converts a view-space Z to normalized orthographic depth. */
export function shaderViewZToOrthographicDepth(
  b: ShaderGraphBuilder,
  viewZ: ShaderOperand,
  near: ShaderOperand,
  far: ShaderOperand,
): ShaderExpression {
  const z = b.expression(viewZ),
    n = b.expression(near),
    f = b.expression(far);
  return z.add(n).divide(n.subtract(f));
}
```

Append the new names at the end of the matching `export { ... }` block in
`packages/materials/src/index.ts`. Do not sort or rewrite the rest of the file.

### 4. Draw both sides into float targets

fourJS uses `format: "rgba16float"`. r187 uses `HalfFloatType`. The first
channel is the value. The other channels are padding (`vec4(value, 0, 0, 1)`).

```125:131:tests/browser/fixtures/shader-viewport-depth-page.mjs
  const target = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
```

```102:107:tests/browser/fixtures/shader-viewport-depth-page.mjs
  const actual = Array.from(
    new Float32Array(await native.readPixels(target)),
  )[0];
  const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
  const reference = T.DataUtils.fromHalfFloat(bytes[0]);
```

The page assigns `window.viewportDepthProbe`. WebGPU is a boolean argument.
Review commit `810319c742` added the WebGPU project. The r187 WebGPU renderer
cannot set `reversedDepthBuffer` after `initialize`. Set it before the first
render, which is what the page does now.

### 5. Register the same probe in both specs

`tests/browser/viewport-depth.spec.ts` and
`tests/browser/webgpu/viewport-depth.spec.ts` both call
`registerViewportDepthTest()` from `viewport-depth-check.ts`. The check treats
`testInfo.project.name === "webgpu"` as the GPU flag. It requires every export
name in the row set, checks the CPU value, then requires `actual === reference`.

### 6. Package test

`packages/materials/tests/shader-projection.test.ts` locks the same formulas at
explicit numbers so a broken graph fails without a browser. Run it with:

```sh
cd packages/materials && bun run test shader-projection.test.ts
```

### 7. Ledger files this PR edited

- `docs/R187-TSL-ENTRYPOINT.md` — section `Named comparisons through #1374`
- `docs/R187-PARITY-STATUS.md` — the public-shader paragraph and a short bullet
- `docs/guides/shader-display-colors.md` — a section that names each export
- `docs/parity-score.json` — regenerated, not hand-edited name by name
- `tools/docs/parity-score-ledger.mjs` — the new heading must be listed or the
  regenerator ignores the table
- `tools/check-parity-score.test.mjs` — the hard-coded lower bound
- `TODO.md`, `CHANGELOG.md`, `MEMORY.md`, and a `.changeset/*.md` file

Later review commits on the other merged PRs fixed the same class of mistakes:
#1421 (`0e0b2e3780`) put closed-form RGBA checks back after they had been
weakened; #1422 (`c9df3cfbf8`) compared constant rows as float32 bit patterns
and fixed `MathNode` step argument order; #1419 (`fdadf50832`, `bdd94926b0`,
`dd982faf79`) fixed `element` index order, the expected row count, and Matrix3
/ Matrix4 constructor types that TypeDoc checks; #1423 (`60d57ee0ca`) matched
the r187 tangent frame.

## Commands

Run these from the repository root (`/agent/repos/fourJS` in this VM). `bun`
was not on `PATH` until Bun 1.4.2 was installed into `~/.bun/bin`. Prefix
`PATH="$HOME/.bun/bin:$PATH"` when the shell does not have it.

These results are from this VM on 2026-12-02, starting at `main` `c83ef1e5e`
before the guide files existed. `bun install` and `bun run build` do not need
the guide.

| Command                                                           | Result here                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| `bun install --frozen-lockfile`                                   | Exit 0. Bun 1.4.2.                                                 |
| `bun run build`                                                   | Exit 0. Sequential package `tsc` builds.                           |
| `bun run typecheck:tests`                                         | Exit 0. This is `tsc --noEmit -p tests`.                           |
| `bun run lint`                                                    | Exit 0. This is `oxlint --type-aware`.                             |
| `bun run format:check`                                            | Exit 0 on the tree before this guide. Run it again after you edit. |
| `cd packages/materials && bun run test shader-projection.test.ts` | Exit 0. 6 tests.                                                   |
| `bun run check-docs`                                              | Exit 0.                                                            |
| `node tools/check-parity-score.mjs`                               | Exit 0. Printed `687 credited (687 of 819)`.                       |

`bun run lint` and `bun run typecheck:tests` exit 1 with `Script not found`
when the shell's current directory is a package. Run them from the root.

`bunx playwright test tests/browser/viewport-depth.spec.ts --project=chromium --project=webgpu`
exited 1 before any test. Playwright starts `node tools/ci/preview-examples.mjs`,
which requires `examples/<site>/dist/index.html` for every site in
`examplePreviews`. The first missing file was
`examples/physics-playground/dist/index.html`.

`bun run examples:build` then exited 0 (about 3 seconds in this VM; the example
dists were produced by the repo's Vite build). The spec command that passes
both files then exited 0: 2 passed in 6.3s, one `chromium` and one `webgpu`.
Project `webgpu` does not collect `tests/browser/viewport-depth.spec.ts`. Pass
both files:

```sh
bun run examples:build
bunx playwright test \
  tests/browser/viewport-depth.spec.ts \
  tests/browser/webgpu/viewport-depth.spec.ts \
  --project=chromium --project=webgpu
```

CI also runs `bun run typecheck:examples`, `typecheck:benchmarks`,
`typecheck:config`, and `typecheck:ts6`. This VM run used `typecheck:tests`,
which is the project the new spec is typechecked with.

### Update the score

After the new names are in a ledger table:

1. Add the heading to the `comparisonSections` array in
   `tools/docs/parity-score-ledger.mjs`. A table under a heading that is not
   in that array is invisible.
2. In `docs/R187-TSL-ENTRYPOINT.md`, the first sentence
   `documented lower bound is **N of 819**` must use the new N. Older sentences
   later in the file can stay.
3. In `docs/R187-PARITY-STATUS.md`, the first phrase
   `**N of 819 public TSL bindings**` must use the new N.
4. Set `outsideBehavioralCredit` and `creditedLowerBound` in
   `tools/check-parity-score.test.mjs` to the new totals (today those asserts
   are 161 and 687).
5. Regenerate and check:

```sh
node tools/check-parity-score.mjs --write
node tools/check-parity-score.mjs --verify
node tools/check-parity-score.mjs
```

`--write` rebuilds `docs/parity-score.json` from the inventory plus the prose
tables. Inventory names use `source: "inventory"`. New behavioral names use
`source: "outside"`. The evidence cell must be a markdown link to a file that
contains the export name as text. The rebuild keeps a recorded evidence file while
its row still links to it.

Count: `creditedLowerBound = inventoryCredit + outsideBehavioralCredit`.
Inventory credit stays 526 unless the inventory files change. New TSL names add
only to the outside count. N of 819 is that sum. Show the addition in the PR
(`526 + outside = N`).

`bun run check-docs` does not check the 819 count. `check-parity-score` does.

## Traps from review fixes

Check all of these before you push.

- **Black on black.** Every row is non-constant across its inputs and differs
  from the clear color on fourJS and on r187. #1426's first viewport color pass
  sampled an empty framebuffer (`bc6e9d809a`).
- **Shared texture lifetime.** Dispose a texture or render target after every
  material that samples it has finished. Disposing it with the first material
  makes the second sample black.
- **Unorm clipping.** Negative or integer values written to a normalized target
  become 0 or 1. Map them into (0, 1) or use `rgba16float`. #1419 maps integer
  lanes. #1422 compares `PI`, `HALF_PI`, and `EPSILON` as float32 bits because a
  loose window could not tell them apart (`c9df3cfbf8`).
- **Argument order.** Read the r187 signature. #1420's CPU perspective inverse
  was multiplied instead of divided (`6efd49ccec`). #1422's `MathNode` step used
  the wrong edge argument. #1419's `element` index did not match r187
  (`fdadf50832`).
- **Loose or empty asserts.** `expect.any`, `toBeCloseTo` with one decimal, or
  "length greater than zero" without per-name checks will not survive review.
  #1421 had to restore closed-form channel checks (`0e0b2e3780`).
- **Wrong r187 export.** `reference` and `reference$1` are different classes.
  `three` `PMREMGenerator` and `three/tsl` `PMREMGenerator` are different files.
  `log` on `three/tsl` is not the logger.
- **WebGPU project missing.** A spec only under `tests/browser/` does not run
  in project `webgpu`. #1420 needed `810319c742`.
- **Double-counting.** A name already in an inventory file, or already in an
  earlier ledger table, must not be added again. The regenerator throws
  `Outside credit listed under inventory` or keeps a single row. Do not add the
  49 `mx_*` names in a MaterialX follow-up.
- **Ledger merge.** When `main` moves, merge `origin/main` into your branch.
  Recompute N from the regenerated JSON. Do not rebase. Do not force-push.
  Keep both sides' names when the conflict is a list.
- **No stacked PRs.** A split packet is two branches that each start from
  `main`. Do not set one packet's base to the other packet's branch. The PR
  that lands second writes `Closes #<issue>` after the first is already on
  `main`.
- **Region bounds.** A reflector or multi-texel row compares named texels
  (center and a neighbor), per channel. Do not average a rectangle and do not
  widen the window until fourJS and r187 both fall inside it.
- **Half-float tolerance.** CPU error is per channel and only a few half-float
  units (about 3 ulps of the CPU value). It is not a multiple of the row's
  peak, and it is not `toBeCloseTo(expected, 1)`.
- **Host-only scope.** If a name has no pixel (`js` is the wave 3a case), the
  ledger row must say host-only and name the package test that calls the r187
  export. Do not leave the scope implied.
- **Coverage.** Package branch coverage is gated at 95%. A new helper needs a
  unit test that hits its branches. #1420 and #1419 added tests after CI
  reported the drop.
- **TypeDoc / API extractor.** Exported function parameter types must be real
  types. #1419 (`dd982faf79`) had to accept `Matrix3` and `Matrix4` because the
  docs build typechecks the signature.
- **CI still running.** Required checks are Documentation checks, work / Build
  and static checks, Runtime tests 1/2, and Runtime tests 2/2. The aggregate
  name is `Build, test, and checks`. Do not merge or report the PR done while
  any of those are pending or failed. A docs-only PR still waits until
  Documentation checks is green.
- **Asymmetric probes.** Place the test object off-axis. A symmetric scene hides
  a mirrored sampler: the center texel still matches when U or V is flipped.
- **Apply the declared bounds.** A fixture margin, crop, or texel rectangle
  written in the check file is the rectangle the spec samples. A constant that
  nothing reads does not constrain the comparison.
- **Prove the catching row.** When the writeup says a particular row fails if a
  formula is wrong, mutate that input and run the check. Do not assert the
  claim without the mutation.
- **Backend readback conventions.** r187 WebGL and r187 WebGPU differ in Y
  origin and in readback row order. Name which convention the fixture uses.
  Do not treat one backend's row 0 as the other's row 0 without saying so.
- **WebGPU PCF rotation.** r187 WebGPU multi-row PCF rotation is unstable. Do
  not gate a taller WebGPU fixture on that rotation.
- **Conflict means no pull_request CI.** A PR that GitHub marks `CONFLICTING`
  does not run pull_request CI here. Merge `origin/main` as soon as `main`
  moves. Do not rebase. Do not force-push.
- **Ledger prose and backticks.** The TSL evidence classifier treats a
  backticked identifier as a name. In `docs/R187-TSL-ENTRYPOINT.md` and
  `docs/R187-PARITY-STATUS.md`, keep formula text out of backticks. Backtick
  only the export name being credited.
- **Storage and buffer layouts.** A `vec3` storage element uses a 16-byte
  stride, and 8-bit and 16-bit integer attributes widen to 32-bit, matching
  r187 `WebGPUAttributeUtils`. `clone()` must return the same subclass, not a
  plain attribute.
- **Compute count guard.** A compute shader returns before writing when
  `instanceIndex >= count`, the same guard r187 uses, so padding lanes do not
  write.
- **Memory and byte accounting.** Match r187's rounding. Mip estimates use
  `Math.round(size * 1.333)`. Split colour bytes from depth bytes. Refuse a
  product that is past `Number.MAX_SAFE_INTEGER` instead of reporting a
  rounded unsafe integer.
- **Cube faces.** r187 WebGL and r187 WebGPU use different face orientations.
  Use the mapping for the backend under test. Assert orientation inside the
  face, not only which face was selected.
- **Observers and caches.** A texture observer or cache key includes the
  texture version and the texture transform. Object identity is not enough.
- **Constant bounds.** A TSL helper that requires a constant bound, `range`
  included, throws when an argument is a uniform or any other non-constant.
  Do not bake the uniform's current value and call that a constant.
- **Out-parameter write-back.** A write to an `out` or `inout` parameter
  follows `?:`, `&&`, and `||` selection masks. A store on the untaken side
  must not land.
- **Upstream defects.** Confirm an r187 defect against the pinned
  `three@0.187.0` sources and record it as a divergence. Do not copy the
  defect into fourJS to make a pixel match.
- **"Part of" and auto-close.** GitHub closes an issue when the merged PR body
  contains `Closes`, `Fixes`, or `Resolves` next to the issue number. A
  sub-packet that is not the last one writes `Part of #N` on its own line and
  does not write those three words anywhere in the body, including in a
  sentence that says the PR does not close the issue. The plan's last
  sub-packet is the only one that writes `Closes #N`, and only after the other
  parts are already on `main`.
  This applies to every PR body, not only packet PRs. A plan or docs PR
  that quotes a future packet's line ("#1403b (Closes #1403) waits for it")
  closes that issue on merge. #1489 did exactly that and auto-closed #1386,
  #1388, #1403, #1404, #1408 and #1409, which had to be reopened. In a plan
  PR body, name a future closer as "the last packet of #N" and never put a
  closing word in front of the number.
- **One three module graph.** A browser fixture imports r187 from `three/tsl`
  or `three/webgpu` only. `three/src/...` is a second copy of the node core
  (`tsl.RenderOutputNode === src.default` is false). #1485's
  `screen-coordinate-page.ts` imported `RenderOutputNode` and `ScreenNode`
  from `three/src/nodes/display/` beside `three/tsl`, and at pixel ratio 2
  `Node.build()` threw `RangeError: Maximum call stack size exceeded` while
  the r187 reference went black. That is issue #1486. `three/src/nodes/core/constants.js`
  has no further imports and may stay allowlisted. Do not import `SMAAPass`:
  it pulls `three/src`.
- **Named-comparison prose is not code.** In `docs/R187-TSL-ENTRYPOINT.md`,
  a fenced code span or an inline code span inside the "Named comparisons"
  prose is parsed as a binding by `tools/ci/parity-ledgers.mjs` and the page
  stops routing. Write that prose as sentences. Backtick only a `three/tsl`
  export that the ledger is supposed to count.
- **Premultiplied alpha needs a fractional alpha.** An opaque swatch
  (`alpha = 1`) is identical whether or not the RGB was premultiplied.
  #1483's texture JSON round trip had to use a non-default
  `premultiplyAlpha` with an alpha below 1 before the flag changed a byte.
  A row that claims premultiplication uses alpha `0.5` and a non-grey RGB.
- **Divergence is a source quote.** A sentence that fourJS and r187 disagree
  is not evidence. Open the pinned `three@0.187.0` file, quote the function,
  and show the texel where the two results differ. #1409d-b's note that
  native FXAA diverges was that kind of sentence. The #1409e FXAA packet
  checks `FXAAShader.js` before it repeats the claim.
- **Bokeh default packing is not GTAO depth.** r187 `BokehShader.js` sets
  `DEPTH_PACKING` to **1** (RGBA `unpackRGBAToDepth`). r187 `GTAOShader.js`
  `getDepth` reads `textureLod(tDepth, uv, 0).r` (window depth in red). A
  harness that invents one packing for both without setting Bokeh's define
  to `0` is wrong. Copy those two functions; do not guess.

## Definition of done

How a `three/tsl` name counts toward 819:

- **Credited.** The spelling is a key in `docs/parity-score.json` because a
  three-way GPU comparison or a host test that calls the r187 export exists.
  Only credited names increment `creditedLowerBound`.
- **Documented-unverifiable.** The spelling is named in
  `docs/R187-TSL-ENTRYPOINT.md` and `docs/R187-PARITY-STATUS.md` as a non-goal
  or unverifiable export, with the RFC or issue that records the decision.
  It is **not** in `parity-score.json`. It **does not** increment N.
  `glsl`, `glslFn`, `wgsl`, and `wgslFn` are this class once remainder-b's
  ledger sentences and #1405's RFC exist. Do not hide them, and do not credit
  them to reach 819.

A packet is done when all of the following are true:

- Each of the packet's names is either **credited** or
  **documented-unverifiable**. There is no third silent state.
- WebGL2 and WebGPU both ran for GPU names, unless the ledger states that
  WebGL2 rejects that name and the test asserts the rejection.
- `docs/parity-score.json`, the two prose phrases, and
  `tools/check-parity-score.test.mjs` all show the same N.
- `node tools/check-parity-score.mjs --verify` exits 0.
- `bun run check-docs` exits 0.
- The PR body contains `Closes #<issue>` on its own line, unless this PR is a
  split and a later PR will close the issue. Remainder PRs use the remainder
  tracking issue, never #1373.
- The PR says the new N of 819 and the addition (`526 + outside = N`), and
  lists any documented-unverifiable names that stayed out of the score.
- CI has finished. You polled it. You did not stop on a yellow pending state.

## Sprint definition of done

The r187 TSL parity sprint is done when all three are true:

- `docs/parity-score.json` reports **819 of 819**, or every name still absent
  is **documented-unverifiable** in both ledgers (today that set is expected
  to be `glsl`, `glslFn`, `wgsl`, `wgslFn` if #1405 stands). Do not credit a
  name to reach 819. Expected credited total after remainder-a (+5),
  remainder-b (+2), and #1428 (+1) is **815 of 819** if those four wrappers
  stay unverifiable.
- Every wave 4 issue in [THREEJS-PARITY-PLAN.md](THREEJS-PARITY-PLAN.md) is
  closed: #1383, #1384, #1386, #1387, #1388, #1402, #1403, #1404, #1405, #1406,
  #1407, #1408, #1409, #1410, #1411, #1412, #1413, #1428, #1454, #1457, and the
  remainder tracking issue filed from that plan. [#1373](https://github.com/danielsimonjr/fourJS/issues/1373)
  stays closed.
- #1414 and #1415 stay open; they are outside this sprint.

## PR checklist

- Branch `cursor/parity-<issue>-<slug>`.
- One issue per PR, or one planned sub-packet (`1394a`, `1380c`, …). Under
  about 800 changed lines. Each sub-packet branches from `main`. Do not stack.
- New fixture file. Do not edit another packet's exclusive file (see the plan's
  conflict table).
- `packages/materials/src/index.ts` only appends exports.
- CPU expected file has no renderer import.
- Both Playwright projects for GPU work.
- Ledger heading registered in `tools/docs/parity-score-ledger.mjs`.
- `Closes #N` on its own line when this PR finishes the issue.
- Honest `N of 819` taken from `docs/parity-score.json` after `--write`.
- Merge `origin/main` if the branch is behind. No rebase. No force-push.
- Poll CI until the required checks finish green.
