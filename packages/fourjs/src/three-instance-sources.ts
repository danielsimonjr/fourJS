import type { BufferGeometry } from "@fourjs/geometry";
import type { PickPrimitiveKind } from "@fourjs/input";
import type { Node } from "@fourjs/scene";

/** Imported instanced meshes expand into native draws; these weak mappings retain authored hit IDs. */
export const threeInstanceSources = new WeakMap<
  Node,
  { host: Node; index: number }
>();
export const threeInstanceHosts = new WeakSet<Node>();

/** Original topology and draw interval before strips, loops or dashed lines are expanded for GPU rendering. */
export const threePrimitiveSources = new WeakMap<
  BufferGeometry,
  {
    geometry: BufferGeometry;
    kind: PickPrimitiveKind;
    start: number;
    count: number;
    /** Present when the view is a dash subdivision, whose index stream is derived rather than authored. */
    dash?: readonly [number, number, number];
  }
>();

/**
 * The authored geometry a primitive view was expanded from, when the view
 * covers the whole primitive. A dash subdivision is excluded: its index stream
 * is a baked dash pattern, not the authored strip, and r187 recomputes dashes
 * from a LineDashedMaterial record the native asset does not carry back.
 * Exporting the source otherwise reproduces r187's own record: the object type
 * carries the strip/loop/segment topology, so two draws of one geometry stay one.
 */
export function threeAuthoredGeometry(
  view: BufferGeometry,
): BufferGeometry | undefined {
  const source = threePrimitiveSources.get(view);
  if (!source || source.dash || source.start !== 0) return undefined;
  const total = source.geometry.indices?.length ?? source.geometry.vertexCount;
  return source.count === total ? source.geometry : undefined;
}
