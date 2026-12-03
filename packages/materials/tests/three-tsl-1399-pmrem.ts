/**
 * The r187 `three/tsl` runtime namespace as the PMREM-texture packet needs it.
 *
 * `@types/three@0.187.0`'s `three/tsl` view omits `PMREMNode`, `pmremTexture`
 * and the TSL-side `PMREMGenerator` — all of them real exports of
 * `three.tsl.js`. The runtime exports therefore reach the tests through this
 * structural view of the same bundle, which is how `shadow-node.test.ts` and
 * `lighting-nodes.test.ts` handle the same gap.
 */

/** r187's `PMREMNode` surface: the source texture, uv and level nodes. */
export interface RefPmremNodeShape {
  readonly value: unknown;
  readonly uvNode: unknown;
  readonly levelNode: unknown;
}

/** The `three/tsl` bindings this packet compares against. */
export interface Tsl1399Pmrem {
  readonly PMREMNode: {
    new (value: unknown, uv?: unknown, level?: unknown): RefPmremNodeShape;
  };
  readonly pmremTexture: (
    value: unknown,
    uv?: unknown,
    level?: unknown,
  ) => RefPmremNodeShape;
  readonly PMREMGenerator: {
    new (renderer: unknown): unknown;
    lodToRoughness(lod: number, maxLod: number): number;
  };
}
