import type { ThreeAnimationClip } from "@fourjs/animation";
import type { Node } from "@fourjs/scene";

/** Imported clips follow their node when exporting a detached subtree. */
export const importedNodeAnimations = /* @__PURE__ */ new WeakMap<
  Node,
  readonly ThreeAnimationClip[]
>();

/** A validated Three.js JSON record. */
export type Doc = Readonly<Record<string, unknown>>;
/** Reads an object record. */
export function doc(value: unknown): Doc {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Expected a Three Object JSON record.");
  return value as Doc;
}
/** Reads an optional JSON array. */
export function records(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    throw new TypeError("Expected a Three Object JSON array.");
  return value;
}
/** Validates a nonempty resource identifier. */
export function id(value: unknown): string {
  if (typeof value !== "string" || !value)
    throw new TypeError("Expected a Three Object UUID.");
  return value;
}
/** Rejects duplicate resource UUIDs. */
export function unique<T>(map: Map<string, T>, key: string) {
  if (map.has(key)) throw new RangeError("Duplicate Three Object UUID: " + key);
}
/** Resolves a required resource by UUID. */
export function byId<T>(map: ReadonlyMap<string, T>, key: unknown): T {
  const name = id(key),
    result = map.get(name);
  if (result === undefined)
    throw new RangeError("Missing Three Object resource: " + name);
  return result;
}
/** Reads a finite JSON number. */
export function finite(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new RangeError("Invalid Three Object numeric value.");
  return value;
}
/** Reads a fixed-width array of finite numbers. */
export function vector(value: unknown, width: number): number[] {
  const array = records(value);
  if (array.length !== width)
    throw new RangeError("Invalid Three Object vector width.");
  return array.map(finite);
}
