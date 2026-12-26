# Large asset acceptance checks

[large-asset-acceptance.test.ts](large-asset-acceptance.test.ts) generates valid inputs in memory and loads them through the public APIs. Run the following from the repository root after building the workspace.

```sh
cd packages/assets
bun run test tests/large-asset-acceptance.test.ts
```

| Case            | Accepted with defaults                                                                                                       | Boundary and override                                                                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| glTF geometry   | 17 translated meshes share one 589,824-byte position accessor. The 278,528 triangles use 10,027,008 decoded position bytes.  | Setting `maximumBytes` to the source buffer length allows 16 copies by default. The 17th fits with `maximumAccessorBytes: 10027008`. One byte less fails.                  |
| glTF textures   | 33 materials reference separate textures backed by one 256 × 256 PNG. The bounded PNG decoder produces 8,650,752 RGBA bytes. | With `maximumDecodedBytes: 262144`, 32 decodes exhaust the derived budget. The next decode requires a larger budget. Setting `maximumTextureBytes: 8650752` admits all 33. |
| Asset graph     | 4,096 unique URLs supply 88,961 bytes of JSON. The root lists 4,094 parts that share one dependency.                         | Adding one part yields 4,097 URLs and 88,983 bytes. The default refuses that graph and releases its references. Retrying with `maximumAssets: 4097` succeeds.              |
| USD composition | Three USDA layers totaling 3,255 bytes reach 256 path segments. The deepest prim retains its authored value.                 | Adding one parent to the last layer reaches 257 segments and fails. The composition limit is fixed. Shorten the composed path to fit.                                      |

The glTF samples exercise the default 1 GiB accessor and 2 GiB texture budgets at modest memory use. For boundary checks they reduce the per-resource limits, preserving the default multipliers of 16 and 32. The reported byte counts describe payloads and decoded arrays. They exclude parser overhead and do not measure peak memory.

See also the [Rhino SubD measurements](../README.md#rhino-3dm).

## Image working limits

[Issue #1808](https://github.com/danielsimonjr/fourJS/issues/1808) records independent 1920 × 1080 file comparisons on Node and Bun. OpenEXR 3.5.5 and tifffile 2026.12.12 wrote and read back the reference files. Both runtimes matched every output byte at the default and exact limits.

- A ZIP EXR with four RGBA layers of half samples uses 1920 × 1080 × 16 × 2 = 66,355,200 channel bytes. Selecting only beauty or emission still requires the full amount. Setting `maximumChannelBytes` one byte lower refused both decodes.
- A Deflate float32 TIFF with associated alpha in separate planes and 64-row strips uses 1920 × 64 × 4 = 491,520 bytes of alpha scratch. Setting `maximumFloatScratchBytes` one byte lower refused it. The same samples interleaved without prediction decoded with zero float scratch.

## Ordered SubD sums

The [ordered reference](rhino-subd-sums.test.ts) checks both windings, including an odd ring with repeated corners and a rotated closing edge. The reader checks that every directed edge ends at the next corner. Refinement can therefore visit each start vertex in sequence and skip all occurrences of either endpoint. Independent x, y and z accumulators preserve the addition order for each coordinate. Work across all edges of a face remains quadratic when the exact-total shortcut cannot apply.

Local medians in milliseconds for a pair of opposite 1,024-sided rings, alternating the previous and current implementation over 25 measured refinements after five warmups per implementation, were as follows. Each pair of outputs matched. Timings depend on the host.

| Runtime      | Inexact coordinates | Repeated corner |
| ------------ | ------------------: | --------------: |
| Node 24.22.3 |        16.22 → 9.82 |   15.65 → 10.02 |
| Bun 1.4.2    |        12.92 → 4.89 |    12.90 → 4.89 |
