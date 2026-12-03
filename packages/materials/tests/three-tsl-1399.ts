/**
 * The r187 `three/tsl` runtime namespace as this packet needs it.
 *
 * `@types/three@0.187.0`'s `three/tsl` view omits `NodeMaterial`,
 * `NodeMaterialObserver`, `RangeNode`, `reference$1` and
 * `Three_TSL` — all of them real exports of
 * `three.tsl.js` — and its observer module publishes only the fields, not the
 * `equals`/`needsRefresh` pair. The runtime exports therefore reach these tests
 * through this structural view of the same bundle, which is how
 * `shadow-node.test.ts` and `lighting-nodes.test.ts` handle the same gap.
 */

/** r187's `NodeMaterial` surface the tests read. */
export interface RefNodeMaterialShape {
  type: string;
  readonly isNodeMaterial: boolean;
  fog: boolean;
  lights: boolean;
  lightsNode: unknown;
  envNode: unknown;
  transparent: boolean;
  opacity: number;
  visible: boolean;
  roughness?: number;
  metalness?: number;
  userData: Record<string, unknown>;
  setupObserver(builder: object): RefNodeMaterialObserverShape;
}

/** r187's `NodeMaterialObserver` surface: its fields plus both dirty checks. */
export interface RefNodeMaterialObserverShape {
  readonly renderObjects: WeakMap<object, unknown>;
  readonly hasNode: boolean;
  readonly hasAnimation: boolean;
  readonly refreshUniforms: readonly string[];
  renderId: number;
  equals(
    renderObject: unknown,
    lightsData: readonly unknown[],
    renderId: number,
  ): boolean;
  needsRefresh(renderObject: unknown, nodeFrame: unknown): number;
}

/** r187's `RangeNode` surface: the two bounds and the salt. */
export interface RefRangeNodeShape {
  readonly minNode: { readonly value: number };
  readonly maxNode: { readonly value: number };
  readonly _salt: number;
  isCacheable(builder: unknown): boolean;
  getVectorLength(builder: unknown): number;
  getConstNode(node: unknown): { readonly value: unknown };
  setup?(builder: unknown): unknown;
}

/** r187's `ReferenceBaseNode` surface. */
export interface RefReferenceBaseNodeShape {
  readonly property: string;
  readonly uniformType: string;
  readonly object: object | null;
  readonly count: number | null;
  readonly properties: readonly string[];
  reference: object | null;
  node: { value: unknown; array?: unknown } | null;
  getValueFromReference(object?: object | null): unknown;
  updateReference(state: object): object | null;
  updateValue(): void;
  setup(): unknown;
}

/** The `three/tsl` bindings this packet compares against. */
export interface Tsl1399 {
  readonly NodeMaterial: { new (): RefNodeMaterialShape };
  readonly NodeMaterialObserver: {
    new (builder: object): RefNodeMaterialObserverShape;
  };
  readonly RangeNode: { new (min?: unknown, max?: unknown): RefRangeNodeShape };
  readonly range: (min?: unknown, max?: unknown) => RefRangeNodeShape;
  readonly ReferenceBaseNode: {
    new (
      property: string,
      uniformType: string,
      object?: object | null,
      count?: number | null,
    ): RefReferenceBaseNodeShape;
  };
  readonly reference$1: (
    name: string,
    type: string,
    object: object,
  ) => RefReferenceBaseNodeShape;
  readonly Three_TSL: Readonly<Record<string, unknown>>;
}
