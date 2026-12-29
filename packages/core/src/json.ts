/**
 * JSON value typing and validation shared by every document format (§34, §79).
 *
 * Both persistence surfaces in the engine — `@fourjs/diagnostics`' §34 replay
 * envelope and `@fourjs/serialization`'s §79 scene document — are JSON on the
 * wire, and both need the same two things: a type that says "representable
 * JSON, nothing else" ({@link JsonValue}) and a validating deep-copy that
 * enforces it ({@link cloneJsonValue}). Each package originally carried its own
 * copy because the §3.1 dependency matrix puts them side by side with no edge
 * between them; both copies carried a dated note naming the hoist into
 * `@fourjs/core` as the fix. This module is that hoist (2026-08-04): one
 * definition, below every consumer, re-exported unchanged by both packages.
 *
 * The consolidated {@link cloneJsonValue} is `@fourjs/serialization`'s variant —
 * the diagnostics original **plus** the `__proto__` refusal — because the
 * strengthening is correct everywhere: `JSON.parse` makes `__proto__` an
 * ordinary own property, and copying it with `copy[key] = …` would run the
 * inherited setter and re-parent the fresh object instead of storing a key —
 * silently losing the value and handing the caller an object with a surprising
 * prototype. Nothing legitimate needs that key, so it is refused, and every
 * consumer downstream can assign keys without a guard.
 */

import { FourError } from "./errors.js";

/**
 * A value `JSON.stringify` can represent losslessly.
 *
 * Document payloads are typed with this rather than `unknown`: replay
 * recordings and scene files are JSON, so a value that cannot survive
 * `JSON.stringify` unchanged (a `Date`, a `Map`, `undefined`, a function,
 * `NaN`) is not representable, and it is better to say so in the type than to
 * discover it as a silent `null` after a reload.
 */
export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/**
 * Validates a value as JSON and returns a deep-frozen copy of it.
 *
 * Values are copied rather than referenced because a caller usually hands over
 * a live object; a document that kept the reference would not be a snapshot.
 * `-0` is normalized to `0`. A `__proto__` own key is refused — see the module
 * note for why copying one would re-parent the copy instead of storing a key.
 *
 * @param value the value to validate and copy
 * @param path a dotted path used in error messages, e.g. `"metadata"`
 * The nesting ceiling is **fixed**, not an option: this function takes no
 * limits argument, so a caller cannot raise or disable it. The refusal's
 * `context.limitName` reads `"maximumDepth"` to match `parseUntrustedJson`'s
 * vocabulary — it names the *kind* of limit, not a knob reachable from here.
 *
 * @returns a frozen deep copy
 * @throws TypeError if the value is not representable JSON — a `Date`, a
 * `Map`, `undefined`, a function, a non-finite number, or a `__proto__` own key
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` if the value nests deeper than
 * the fixed ceiling. **This one is not a `TypeError`**, so `catch (e) { if (e
 * instanceof TypeError) … }` does not cover it; use `isFourError` or
 * catch both. (Measured 2026-09-19 from an installed tarball: the depth refusal
 * reports `instanceof TypeError === false`, while the `Date` refusal above
 * reports `true`.)
 */
export function cloneJsonValue(value: unknown, path = "value"): JsonValue {
  if (value === null) {
    return null;
  }
  if (typeof value === "boolean" || typeof value === "string") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError(
        `${path} is ${String(value)}, which JSON cannot represent (it would round-trip as null).`,
      );
    }
    return value === 0 ? 0 : value;
  }
  if (typeof value !== "object") {
    throw new TypeError(
      `${path} is a ${typeof value}, which JSON cannot represent.`,
    );
  }
  try {
    return cloneJsonObject(value, new Set<object>(), 1);
  } catch (error) {
    if (error instanceof JsonPathError) {
      throw error.materialize(path);
    }
    throw error;
  }
}

/**
 * Nesting ceiling for {@link cloneJsonValue} — the same figure
 * `parseUntrustedJson` enforces (`DEFAULT_MAXIMUM_DEPTH`, §96), restated here
 * because `json.ts` sits below `untrusted.ts`. A value that reaches this deep
 * is not a scene; the recursion below would otherwise be the stack-exhaustion
 * a document parsed by plain `JSON.parse` can force (the migration entry
 * point documents that pairing).
 */
const MAXIMUM_CLONE_DEPTH = 1024;

type JsonPathErrorKind =
  | "depth"
  | "nonfinite"
  | "type"
  | "circular"
  | "nonplain"
  | "proto"
  | "undefined";

/** Deferred path builder: avoids allocating error path strings on valid JSON. */
class JsonPathError extends Error {
  readonly segments: (string | number)[] = [];
  constructor(
    readonly kind: JsonPathErrorKind,
    readonly detail?: string,
  ) {
    super(kind);
  }

  materialize(rootPath: string): Error {
    let fullPath = rootPath;
    for (let i = this.segments.length - 1; i >= 0; i -= 1) {
      const seg = this.segments[i];
      fullPath += typeof seg === "number" ? `[${String(seg)}]` : `.${seg}`;
    }
    switch (this.kind) {
      case "depth":
        return new FourError(
          "UNTRUSTED_INPUT_REJECTED",
          `${fullPath} is nested deeper than ${String(MAXIMUM_CLONE_DEPTH)} levels (§96).`,
          {
            context: {
              limitName: "maximumDepth",
              limit: MAXIMUM_CLONE_DEPTH,
              path: fullPath,
            },
          },
        );
      case "nonfinite":
        return new TypeError(
          `${fullPath} is ${this.detail ?? ""}, which JSON cannot represent (it would round-trip as null).`,
        );
      case "type":
        return new TypeError(
          `${fullPath} is a ${this.detail ?? ""}, which JSON cannot represent.`,
        );
      case "circular":
        return new TypeError(`${fullPath} is a circular reference.`);
      case "nonplain":
        return new TypeError(
          `${fullPath} is ${this.detail ?? ""}, not a plain object; JSON cannot represent it losslessly.`,
        );
      case "proto":
        return new TypeError(
          `${fullPath} has a "__proto__" key, which no fourJS document may carry (it would re-parent the object it was copied into).`,
        );
      case "undefined":
        return new TypeError(
          `${fullPath}.${this.detail ?? ""} is undefined; JSON would drop the key.`,
        );
    }
  }
}

function cloneJson(
  value: unknown,
  ancestors: Set<object>,
  depth: number,
): JsonValue {
  if (value === null) {
    return null;
  }
  if (depth > MAXIMUM_CLONE_DEPTH) {
    throw new JsonPathError("depth");
  }
  if (typeof value === "boolean" || typeof value === "string") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new JsonPathError("nonfinite", String(value));
    }
    return value === 0 ? 0 : value;
  }
  if (typeof value !== "object") {
    throw new JsonPathError("type", typeof value);
  }
  return cloneJsonObject(value, ancestors, depth);
}

function cloneJsonObject(
  object: object,
  ancestors: Set<object>,
  depth: number,
): JsonValue {
  if (ancestors.has(object)) {
    throw new JsonPathError("circular");
  }
  ancestors.add(object);
  if (Array.isArray(object)) {
    const source = object as readonly unknown[];
    const length = source.length;
    const copy = new Array<JsonValue>(length);
    const nextDepth = depth + 1;
    let index = 0;
    try {
      for (; index < length; index += 1) {
        copy[index] = cloneJson(source[index], ancestors, nextDepth);
      }
      return Object.freeze(copy);
    } catch (error) {
      if (error instanceof JsonPathError) {
        error.segments.push(index);
      }
      throw error;
    } finally {
      ancestors.delete(object);
    }
  }
  const prototype = Object.getPrototypeOf(object) as object | null;
  if (prototype !== Object.prototype && prototype !== null) {
    ancestors.delete(object);
    throw new JsonPathError(
      "nonplain",
      Object.prototype.toString.call(object),
    );
  }
  const source = object as Record<string, unknown>;
  const copy: Record<string, JsonValue> = {};
  const nextDepth = depth + 1;
  let currentKey = "";
  let inChild = false;
  try {
    for (const key in source) {
      if (!Object.hasOwn(source, key)) {
        continue;
      }
      if (key === "__proto__") {
        throw new JsonPathError("proto");
      }
      const entry = source[key];
      if (entry === undefined) {
        throw new JsonPathError("undefined", key);
      }
      currentKey = key;
      inChild = true;
      copy[key] = cloneJson(entry, ancestors, nextDepth);
      inChild = false;
    }
    return Object.freeze(copy);
  } catch (error) {
    if (inChild && error instanceof JsonPathError) {
      error.segments.push(currentKey);
    }
    throw error;
  } finally {
    ancestors.delete(object);
  }
}
