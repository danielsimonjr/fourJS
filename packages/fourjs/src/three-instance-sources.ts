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
  }
>();
