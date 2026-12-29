import type { BufferGeometry } from "@fourjs/geometry";
import type { PickPrimitiveKind } from "@fourjs/input";
import type { Node } from "@fourjs/scene";

/** Imported instanced meshes expand into native draws; these weak mappings retain authored hit IDs. */
export const threeInstanceSources = /* @__PURE__ */ new WeakMap<
  Node,
  { host: Node; index: number }
>();
export const threeInstanceHosts = /* @__PURE__ */ new WeakSet<Node>();

/** Original topology and draw interval before strips, loops or dashed lines are expanded for GPU rendering. */
export const threePrimitiveSources = /* @__PURE__ */ new WeakMap<
  BufferGeometry,
  {
    geometry: BufferGeometry;
    kind: PickPrimitiveKind;
    start: number;
    count: number;
  }
>();

/**
 * The authored geometry a primitive view was expanded from, when the view
 * covers the whole primitive. A dash subdivision still points at the authored
 * stream: r187 recomputes the dashes from a `LineDashedMaterial` record, so the
 * authored geometry plus that record is exactly r187's own saved form.
 * Exporting the source keeps two draws of one geometry one object after reload.
 */
export function threeAuthoredGeometry(
  view: BufferGeometry,
): BufferGeometry | undefined {
  const source = threePrimitiveSources.get(view);
  if (!source || source.start !== 0) return undefined;
  const total = source.geometry.indices?.length ?? source.geometry.vertexCount;
  return source.count === total ? source.geometry : undefined;
}

/**
 * The `LineDashedMaterial` values (dash, gap, scale) a native line material was
 * imported with. r187 stores them on the material record, and fourJS expands
 * the dashes into geometry, so a re-export needs them back to write the record
 * r187 would have written itself.
 */
export const threeLineDashPatterns = /* @__PURE__ */ new WeakMap<
  object,
  readonly [number, number, number]
>();
