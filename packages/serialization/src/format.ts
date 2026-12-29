/**
 * The §79 scene document — its types, its JSON encoding, and its canonical
 * validation (plan P11-1).
 *
 * §79 fixes the goals a scene file has to meet: *versioned; deterministic;
 * backend-independent; schema-validatable; diff-friendly; extensible; capable of
 * preserving unknown extension data*, with node ids that "serialize with the
 * scene" and components that "serialize under registered type names". This
 * module is that document written down as a type plus the three operations a
 * document needs: **validate** an arbitrary value into canonical form, **encode**
 * it to text, and **decode** text back into it. Producing one from a live scene
 * graph is `serializer.ts`'s job; upgrading an older one is `migration.ts`'s.
 *
 * ## What the document holds — and what it deliberately does not
 *
 * A node carries its identity, its name, its type name, its transform, its §42
 * transform authority, the §6 display flags (`visible`, `enabled`, `opacity`),
 * its tags, its free-form metadata, its components, and its children. That is
 * everything `Node` itself owns.
 *
 * It does not *interpret* subclass state — a camera's field of view, a mesh's
 * geometry reference, a widget's box model. `@fourjs/serialization` may depend on
 * `core`, `math`, and `scene` only (plan §3.1), so it cannot even name those
 * types, and inventing a schema for them here would pin an API this packet may
 * not open. It does **carry** it, opaquely: {@link SceneNodeDocument.data} is
 * one JSON value per node, written by
 * {@link SerializeSceneOptions.nodeDataOf} and read back by the matching
 * {@link InstantiateSceneOptions.nodeFactory}, exactly as
 * {@link ComponentDocument.data} carries a component payload this package
 * cannot read either (2026-08-06 — the note that used to stand here said
 * subclass state "belongs in … a later revision of this format", and left every
 * non-trivial scene needing application-authored round-trip code; the umbrella
 * `four` package now ships `registerSceneNodeTypes()` over this seam).
 *
 * The field is optional and absent unless a writer produces one, so every
 * document written before it existed encodes byte for byte as it did.
 *
 * §79 runtime sections are optional application-supplied JSON records. A
 * static scene carries none. Reading a document does not invoke a solver,
 * evaluate animation or start playback.
 *
 * ## Canonical form
 *
 * {@link validateSceneDocument} does not merely check a document — it rebuilds
 * it, field by field, in a fixed key order, dropping every field it does not
 * know and every field that already holds its default. So one scene has exactly
 * one spelling, `encodeSceneDocument(decodeSceneDocument(text)) === text` for
 * every document this package produced, and
 * `serialize(instantiate(serialize(scene)))` is textually identical to
 * `serialize(scene)` — the round-trip gate of plan P11-1. Dropping unknown keys
 * is also what keeps a `__proto__` — or any other injected field — out of the
 * objects handed to the instantiator.
 *
 * ## Numbers
 *
 * Every number is finite: `NaN` and `±Infinity` are refused rather than written,
 * because `JSON.stringify` turns them into `null` and a scene that reloads with
 * a `null` position is a defect discovered far from its cause. `-0` is
 * normalized to `0`, matching `JSON.stringify` and the §33 checksum's treatment
 * of the two zeros. Angles are radians and times are seconds throughout (§7a);
 * this format contains neither, but the math types it stores are authored in
 * those units.
 */

import {
  FourError,
  cloneJsonValue,
  parseUntrustedJson,
  type JsonValue,
  type UntrustedJsonLimits,
} from "@fourjs/core";
import {
  DEFAULT_TRANSFORM_AUTHORITY,
  LAYER_COUNT,
  MAXIMUM_SCENE_DEPTH,
  TRANSFORM_AUTHORITIES,
  type TransformAuthority,
  type HitTestMode,
} from "@fourjs/scene";

/**
 * Any value JSON can carry, losslessly — `@fourjs/core`'s {@link JsonValue},
 * re-exported so this format keeps naming its own payload type.
 *
 * This module originally *transcribed* the type (and `cloneJsonValue`) from
 * `@fourjs/diagnostics` — the §3.1 matrix has no serialization → diagnostics
 * edge — with a dated note naming the hoist into `@fourjs/core` as the fix.
 * That hoist landed 2026-08-04, taking this module's `__proto__`
 * strengthening with it, so the shared definition below both packages is
 * exactly what this file shipped.
 *
 * Component payloads and node metadata are typed with this rather than
 * `unknown`: a scene file is JSON, so a value that cannot survive
 * `JSON.stringify` unchanged (a `Date`, a `Map`, `undefined`, a function, `NaN`)
 * is not serializable, and it is better to say so in the type than to discover
 * it as a silent `null` after a reload.
 */
export type { JsonValue } from "@fourjs/core";

/** A JSON object — the shape of component payloads and node metadata. */
export type JsonObject = { readonly [key: string]: JsonValue };

/**
 * The scene-format version this build writes and is willing to read.
 *
 * §80 makes scene-format versioning independent of package semantic versioning,
 * so this number moves only when the document's *shape* changes, and every bump
 * ships a migration (`migration.ts`) from the version before it. A document
 * declaring any other version is refused by {@link validateSceneDocument} and
 * has to go through {@link runSceneMigrations} first.
 */
export const SCENE_FORMAT_VERSION = 1;

/** A `Vector3` as three finite numbers (§7a: right-handed, +Y up). */
export interface Vector3Document {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A `Quaternion` as four finite numbers; not renormalized on either side. */
export interface QuaternionDocument {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

/**
 * A node's local transform (§7).
 *
 * Every field is optional and **absent means default**: the identity transform
 * serializes to `{}` (and is then dropped from the node entirely), which is what
 * makes a hand-edited scene file readable and its diffs small (§79).
 *
 * `matrixAutoUpdate: false` is §7's user-owned matrix: the authored
 * position/rotation/scale/pivot are still recorded (they are the node's stored
 * state, stale or not — §7 never back-derives them) and {@link
 * TransformDocument.localMatrix} carries the sixteen column-major elements the
 * user wrote. A document that supplies `localMatrix` while leaving
 * `matrixAutoUpdate` at its default is refused rather than silently stripped:
 * under auto-update the engine owns that matrix and would recompose over it.
 */
export interface TransformDocument {
  /** Local translation; absent means the origin. */
  readonly position?: Vector3Document;
  /** Local rotation; absent means identity. */
  readonly rotation?: QuaternionDocument;
  /** Local scale; absent means `(1, 1, 1)`. */
  readonly scale?: Vector3Document;
  /** Pivot the rotation and scale act about; absent means the node origin. */
  readonly pivot?: Vector3Document;
  /** Absent means `true` — the engine owns the local matrix (§7). */
  /** Whether the world matrix is derived from the local pose and parent. */
  readonly matrixWorldAutoUpdate?: boolean;
  /** Sixteen authored world-space matrix entries when world updates are manual. */
  readonly worldMatrix?: readonly number[];
  readonly matrixAutoUpdate?: boolean;
  /** Sixteen column-major elements; only with `matrixAutoUpdate: false`. */
  readonly localMatrix?: readonly number[];
}

/**
 * One component of a node (§6a, §79).
 *
 * `type` is the component class's `static readonly typeName` — §6a's registry
 * key, which §79 makes the serialization name too. `data` is whatever that
 * type's registered serializer produced; this module treats it as opaque JSON
 * and neither reads nor rewrites it, which is how a document carries component
 * data for types the reading build has never heard of.
 */
export interface ComponentDocument {
  /** The component class's `typeName` (§6a). */
  readonly type: string;
  /** The serializer's payload; `null` when the component has no state. */
  readonly data: JsonValue;
}

/**
 * One node of the scene tree (§6, §79).
 *
 * Optional fields are absent at their defaults, exactly as in
 * {@link TransformDocument}. `id` is optional because a *hand-authored* document
 * may leave identity to the engine; a document this package writes always
 * carries one, because §79 requires that a deserialized node keep the id it was
 * saved with.
 */
export interface SceneNodeDocument {
  /** Stable node id (§6, §79); unique within the document. */
  readonly id?: string;
  /** Optional §79 cross-check against the enclosing node. Roots omit it. */
  readonly parentId?: string;
  /** Human-readable name (§6); absent means `""`. */
  readonly name?: string;
  /** The node's type name — `"scene"`, `"group"`, or an application's own. */
  readonly type: string;
  /** Local transform (§7); absent means the identity transform. */
  readonly transform?: TransformDocument;
  /** Which system owns the transform (§42); absent means `"manual"`. */
  readonly transformAuthority?: TransformAuthority;
  /** §6 visibility; absent means `true`. */
  readonly visible?: boolean;
  /** Legacy numeric mask, or unnamed positional bits to combine with layerNames. */
  readonly layers?: number;
  /** Symbolic memberships, resolved against the receiving process registry. */
  readonly layerNames?: readonly string[];
  /** World-space up direction used for aiming. Absent means (0, 1, 0). */
  readonly up?: Vector3Document;
  /** Group ordering scope. Null inherits the parent, and a missing value keeps the group default. */
  readonly groupRenderOrder?: number | null;
  /** Whether this node clips descendants, default false. */
  readonly clip?: boolean;
  /** Picking override, default null. */
  readonly hitTestMode?: HitTestMode;
  /** §6 enablement; absent means `true`. */
  readonly enabled?: boolean;
  /** §6 opacity; absent means `1`. Not range-checked, as `Node` does not clamp. */
  readonly opacity?: number;
  /** §6 tags in insertion order, without duplicates; absent means none. */
  readonly tags?: readonly string[];
  /** §6 free-form user data; absent means empty. Must be representable JSON. */
  readonly metadata?: JsonObject;
  /**
   * The node's **subclass** state, opaque to this package (§79, 2026-08-06).
   *
   * Whatever {@link SerializeSceneOptions.nodeDataOf} returned for the node —
   * a camera's projection parameters, a widget's box model and accessibility
   * record — carried verbatim and handed straight back to
   * {@link InstantiateSceneOptions.nodeFactory}, which receives this whole
   * document. Validated as JSON and nothing more: this module has no idea what
   * a `"ui:button"` is, which is precisely why a document can carry one written
   * by a build that did.
   *
   * Distinct from {@link SceneNodeDocument.metadata}, and deliberately: §6's
   * `metadata` is the *application's* free-form data and belongs to whoever
   * authored the scene, so an engine writing its own fields into it would both
   * collide with that data and lose the ability to tell the two apart.
   *
   * Absent means the node had none, which is every node whose class this build
   * treats as plain — so a document produced without a `nodeDataOf` is
   * unchanged by this field's existence.
   */
  readonly data?: JsonValue;
  /** Components in registration order (§6a); absent means none. */
  readonly components?: readonly ComponentDocument[];
  /** Children in insertion order (§6); absent means none. */
  readonly children?: readonly SceneNodeDocument[];
}

/**
 * A complete §79 scene document.
 *
 * Directly `JSON.stringify`-able: every field is JSON already. `nodes` holds the
 * document's **root** nodes — one for a document written by `serializeScene`,
 * which serializes a single subtree; the array shape is what lets a document
 * carry several roots at all, and `instantiateSceneNodes` reads them back.
 */
export interface SceneDocument {
  /** Always {@link SCENE_FORMAT_VERSION} for a document this build accepted. */
  readonly formatVersion: number;
  /** The document's root nodes, in order. */
  readonly nodes: readonly SceneNodeDocument[];
  /** Optional §34 physics snapshot envelope. */
  readonly physics?: JsonObject;
  /** Optional animation playback state. */
  readonly animation?: JsonObject;
  /** Optional §34 replay document. */
  readonly replay?: JsonObject;
}

// --- JSON payloads ----------------------------------------------------------

/**
 * Validates a value as JSON and returns a deep-frozen copy of it —
 * `@fourjs/core`'s {@link cloneJsonValue}, re-exported.
 *
 * The `__proto__` refusal this module added over the diagnostics original
 * (`JSON.parse` makes `__proto__` an ordinary own property, and copying it
 * with `copy[key] = …` would re-parent the fresh object instead of storing a
 * key) went into the shared implementation with the 2026-08-04 hoist, so
 * every consumer downstream (`instantiateScene`'s metadata copy in
 * particular) can still assign keys without a guard.
 */
export { cloneJsonValue } from "@fourjs/core";

// --- primitive validators ---------------------------------------------------

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${path} must be an array.`);
  }
  return value as readonly unknown[];
}

/**
 * Ceiling on any single string field a document carries (ids, names, tags,
 * types, authority, …). `maximumTextLength` bounds the document; this bounds
 * the one field that becomes a `Map` key or an error message (§96).
 */
const MAXIMUM_STRING_LENGTH = 4096;

function asString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${path} must be a string.`);
  }
  if (value.length > MAXIMUM_STRING_LENGTH) {
    throw new TypeError(
      `${path} is ${String(value.length)} characters, over the ${String(MAXIMUM_STRING_LENGTH)}-character limit (§96).`,
    );
  }
  return value;
}

function asNonEmptyString(value: unknown, path: string): string {
  const text = asString(value, path);
  if (text === "") {
    throw new TypeError(`${path} must not be empty.`);
  }
  return text;
}

/** A finite number with `-0` normalized to `0`. */
function asFiniteNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || value - value !== 0) {
    throw new TypeError(`${path} must be a finite number.`);
  }
  return value === 0 ? 0 : value;
}

function asFiniteField(value: unknown, path: string, field: string): number {
  if (typeof value !== "number" || value - value !== 0) {
    throw new TypeError(`${path}.${field} must be a finite number.`);
  }
  return value === 0 ? 0 : value;
}

function asStringField(value: unknown, path: string, field: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${path}.${field} must be a string.`);
  }
  if (value.length > MAXIMUM_STRING_LENGTH) {
    throw new TypeError(
      `${path}.${field} is ${String(value.length)} characters, over the ${String(MAXIMUM_STRING_LENGTH)}-character limit (§96).`,
    );
  }
  return value;
}

function asNonEmptyStringField(
  value: unknown,
  path: string,
  field: string,
): string {
  const text = asStringField(value, path, field);
  if (text === "") {
    throw new TypeError(`${path}.${field} must not be empty.`);
  }
  return text;
}

function asBooleanField(value: unknown, path: string, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new TypeError(`${path}.${field} must be a boolean.`);
  }
  return value;
}

/**
 * Validates a value as three finite numbers.
 *
 * Exported because component serializers (§79 registers them per type) store
 * positions and directions constantly, and re-deriving this check per package
 * would be the same six lines with different error messages.
 *
 * @param value the candidate `{ x, y, z }`
 * @param path a dotted path used in error messages
 * @returns the frozen, canonical vector document
 * @throws TypeError if a component is missing or not finite
 */
export function validateVector3Document(
  value: unknown,
  path: string,
): Vector3Document {
  const record = asRecord(value, path);
  return Object.freeze({
    x: asFiniteField(record.x, path, "x"),
    y: asFiniteField(record.y, path, "y"),
    z: asFiniteField(record.z, path, "z"),
  });
}

/**
 * Validates a value as four finite numbers.
 *
 * The quaternion is **not** renormalized: a document stores what it was given
 * and restores it bit for bit, so a round trip cannot quietly change a rotation.
 *
 * @param value the candidate `{ x, y, z, w }`
 * @param path a dotted path used in error messages
 * @returns the frozen, canonical quaternion document
 * @throws TypeError if a component is missing or not finite
 */
export function validateQuaternionDocument(
  value: unknown,
  path: string,
): QuaternionDocument {
  const record = asRecord(value, path);
  return Object.freeze({
    x: asFiniteField(record.x, path, "x"),
    y: asFiniteField(record.y, path, "y"),
    z: asFiniteField(record.z, path, "z"),
    w: asFiniteField(record.w, path, "w"),
  });
}

/**
 * Whether a JSON value is an array.
 *
 * A named guard rather than a bare `Array.isArray`: the standard library types
 * that predicate as `arg is any[]`, which does not narrow a `readonly` array out
 * of a union, and {@link JsonValue}'s array member is `readonly`.
 */
export function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

/** Whether a JSON value is an object — neither `null` nor an array. */
export function isJsonObject(value: JsonValue): value is JsonObject {
  return typeof value === "object" && value !== null && !isJsonArray(value);
}

/**
 * Validates a value as a JSON object and returns a deep-frozen copy.
 *
 * The object form of {@link cloneJsonValue}, exported for the same reason as
 * {@link validateVector3Document}: a component serializer's payload is nearly
 * always an object, and its `deserialize` has to say so before reading fields.
 *
 * @param value the candidate object
 * @param path a dotted path used in error messages
 * @returns the frozen deep copy
 * @throws TypeError if the value is not a plain JSON object
 */
export function asJsonObject(value: unknown, path: string): JsonObject {
  const clone = cloneJsonValue(value, path);
  if (!isJsonObject(clone)) {
    throw new TypeError(`${path} must be an object.`);
  }
  return clone;
}

// --- document validation ----------------------------------------------------

/** §42's authorities as a lookup, so validation states the vocabulary once. */
const AUTHORITIES = /* @__PURE__ */ new Set<string>(TRANSFORM_AUTHORITIES);

/** Check the transform owner when reading or writing a scene.
 * @internal
 */
export function validateAuthority(value: unknown, path: string): string {
  const authority = asStringField(value, path, "transformAuthority");
  if (!AUTHORITIES.has(authority)) {
    throw new TypeError(
      `${path}.transformAuthority is ${JSON.stringify(authority)}; expected one of ${TRANSFORM_AUTHORITIES.join(", ")} (§42).`,
    );
  }
  return authority;
}

/** Check the picking mode when reading or writing a scene.
 * @internal
 */
export function validateHitTestMode(value: unknown, path: string): string {
  const mode = asStringField(value, path, "hitTestMode");
  if (!["bounds", "geometry", "pixel", "gpu", "custom"].includes(mode)) {
    throw new TypeError(`${path}.hitTestMode is unknown.`);
  }
  return mode;
}

/**
 * The refusal for a document whose `children` nest past `@fourjs/scene`'s
 * {@link MAXIMUM_SCENE_DEPTH} — the same code `Node.add` reports for a tree
 * that deep, raised here before the recursion that walks the document can
 * exhaust the stack (§96).
 */
export function sceneDepthExceeded(): FourError {
  return new FourError(
    "INVALID_SCENE_GRAPH",
    `Scene document nests nodes deeper than the ${String(MAXIMUM_SCENE_DEPTH)}-level limit (§85, §96).`,
    { context: { maximumDepth: MAXIMUM_SCENE_DEPTH } },
  );
}

/**
 * The JSON nesting bound {@link decodeSceneDocument} applies by default.
 *
 * A node on level *n* of a scene sits at JSON depth `2n + 1` (each generation
 * is a `children` array and a node object), so a scene at
 * {@link MAXIMUM_SCENE_DEPTH} needs twice that before any of its payloads is
 * counted; the remaining 128 levels are for the transform, `metadata`, `data`
 * and component payloads of the deepest nodes. Every scene `serializeScene`
 * can write therefore decodes under the default unless a payload that deep in
 * the tree nests further than that, and the bound stays well inside what the
 * engine's own `JSON.stringify` recursion survives when the document is saved
 * again.
 */
export const SCENE_DOCUMENT_MAXIMUM_JSON_DEPTH = 2 * MAXIMUM_SCENE_DEPTH + 128;

/**
 * Canonical frozen documents produced by {@link validateSceneDocument} (or
 * directly by `serializeScene`). Every nested object and array in a tracked
 * document is deep-frozen, so {@link encodeSceneDocument} can serialize it
 * directly without re-running a second full-tree validation pass.
 */
const validatedDocuments = /* @__PURE__ */ new WeakSet<object>();

/**
 * Marks a freshly constructed, deep-frozen canonical SceneDocument as validated.
 * @internal
 */
export function markValidatedSceneDocument(doc: SceneDocument): SceneDocument {
  validatedDocuments.add(doc);
  return doc;
}

/** Module-level index stack for lazy error-path formatting in validateSceneDocument. */
const pathStack: number[] = [];

function currentNodePath(): string {
  let out = "document.nodes[" + String(pathStack[0]) + "]";
  for (let i = 1; i < pathStack.length; i += 1) {
    out += ".children[" + String(pathStack[i]) + "]";
  }
  return out;
}

/** Validate a scene vector, formatting the node path only on errors.
 * @internal
 */
export function validateVector3Lazy(
  value: unknown,
  field: string,
  nodePath = currentNodePath,
): Vector3Document {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${nodePath()}.${field} must be an object.`);
  }
  const r = value as Record<string, unknown>;
  const x = r.x;
  const y = r.y;
  const z = r.z;
  if (typeof x !== "number" || x - x !== 0) {
    throw new TypeError(`${nodePath()}.${field}.x must be a finite number.`);
  }
  if (typeof y !== "number" || y - y !== 0) {
    throw new TypeError(`${nodePath()}.${field}.y must be a finite number.`);
  }
  if (typeof z !== "number" || z - z !== 0) {
    throw new TypeError(`${nodePath()}.${field}.z must be a finite number.`);
  }
  return Object.freeze({
    x: x === 0 ? 0 : x,
    y: y === 0 ? 0 : y,
    z: z === 0 ? 0 : z,
  });
}

/** Validate a scene quaternion, formatting the node path only on errors.
 * @internal
 */
export function validateQuaternionLazy(
  value: unknown,
  field: string,
  nodePath = currentNodePath,
): QuaternionDocument {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${nodePath()}.${field} must be an object.`);
  }
  const r = value as Record<string, unknown>;
  const x = r.x;
  const y = r.y;
  const z = r.z;
  const w = r.w;
  if (typeof x !== "number" || x - x !== 0) {
    throw new TypeError(`${nodePath()}.${field}.x must be a finite number.`);
  }
  if (typeof y !== "number" || y - y !== 0) {
    throw new TypeError(`${nodePath()}.${field}.y must be a finite number.`);
  }
  if (typeof z !== "number" || z - z !== 0) {
    throw new TypeError(`${nodePath()}.${field}.z must be a finite number.`);
  }
  if (typeof w !== "number" || w - w !== 0) {
    throw new TypeError(`${nodePath()}.${field}.w must be a finite number.`);
  }
  return Object.freeze({
    x: x === 0 ? 0 : x,
    y: y === 0 ? 0 : y,
    z: z === 0 ? 0 : z,
    w: w === 0 ? 0 : w,
  });
}

function validateTransformLazy(value: unknown): TransformDocument | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${currentNodePath()}.transform must be an object.`);
  }
  const record = value as Record<string, unknown>;
  const canonical: Record<string, unknown> = {};
  let hasField = false;

  if (record.position !== undefined) {
    const position = validateVector3Lazy(record.position, "transform.position");
    if (position.x !== 0 || position.y !== 0 || position.z !== 0) {
      canonical.position = position;
      hasField = true;
    }
  }
  if (record.rotation !== undefined) {
    const rotation = validateQuaternionLazy(
      record.rotation,
      "transform.rotation",
    );
    if (
      rotation.x !== 0 ||
      rotation.y !== 0 ||
      rotation.z !== 0 ||
      rotation.w !== 1
    ) {
      canonical.rotation = rotation;
      hasField = true;
    }
  }
  if (record.scale !== undefined) {
    const scale = validateVector3Lazy(record.scale, "transform.scale");
    if (scale.x !== 1 || scale.y !== 1 || scale.z !== 1) {
      canonical.scale = scale;
      hasField = true;
    }
  }
  if (record.pivot !== undefined) {
    const pivot = validateVector3Lazy(record.pivot, "transform.pivot");
    if (pivot.x !== 0 || pivot.y !== 0 || pivot.z !== 0) {
      canonical.pivot = pivot;
      hasField = true;
    }
  }

  if (
    record.matrixAutoUpdate !== undefined ||
    record.localMatrix !== undefined ||
    record.matrixWorldAutoUpdate !== undefined ||
    record.worldMatrix !== undefined
  ) {
    const path = `${currentNodePath()}.transform`;
    for (const [enabledKey, matrixKey] of [
      ["matrixAutoUpdate", "localMatrix"],
      ["matrixWorldAutoUpdate", "worldMatrix"],
    ] as const) {
      const enabled =
        record[enabledKey] === undefined ||
        asBooleanField(record[enabledKey], path, enabledKey);
      if (!enabled) {
        canonical[enabledKey] = false;
        hasField = true;
      }
      if (record[matrixKey] === undefined) continue;
      if (enabled)
        throw new TypeError(
          `${path}.${matrixKey} is only recorded with "${enabledKey}": false.`,
        );
      const source = asArray(record[matrixKey], `${path}.${matrixKey}`);
      if (source.length !== 16)
        throw new TypeError(
          `${path}.${matrixKey} must hold 16 column-major elements (got ${String(source.length)}).`,
        );
      canonical[matrixKey] = Object.freeze(
        source.map((v, i) => asFiniteNumber(v, `${path}.${matrixKey}[${i}]`)),
      );
      hasField = true;
    }
  }

  return hasField ? Object.freeze(canonical) : undefined;
}

/** Create frozen component records with unique, validated type names.
 * @internal
 */
export function validateComponents(
  value: unknown,
  path: string,
): readonly ComponentDocument[] {
  const source = asArray(value, path);
  const components: ComponentDocument[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < source.length; i += 1) {
    const entryPath = `${path}[${String(i)}]`;
    const entry = asRecord(source[i], entryPath);
    const type = asNonEmptyString(entry.type, `${entryPath}.type`);
    if (seen.has(type)) {
      throw new TypeError(
        `${entryPath}.type is ${JSON.stringify(type)}, which this node already carries; a node holds at most one component of a given type (§6a).`,
      );
    }
    seen.add(type);
    components.push(
      Object.freeze({
        type,
        data:
          entry.data === undefined
            ? null
            : cloneJsonValue(entry.data, `${entryPath}.data`),
      }),
    );
  }
  return Object.freeze(components);
}

function validateTagsLazy(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    throw new TypeError(`${currentNodePath()}.tags must be an array.`);
  }
  const len = value.length;
  if (len === 0) return Object.freeze([]);
  if (len === 1) {
    const tag: unknown = value[0];
    if (
      typeof tag !== "string" ||
      tag === "" ||
      tag.length > MAXIMUM_STRING_LENGTH
    ) {
      asNonEmptyString(tag, `${currentNodePath()}.tags[0]`);
    }
    return Object.freeze([tag as string]);
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < len; i += 1) {
    const raw: unknown = value[i];
    const tag =
      typeof raw === "string" &&
      raw !== "" &&
      raw.length <= MAXIMUM_STRING_LENGTH
        ? raw
        : asNonEmptyString(raw, `${currentNodePath()}.tags[${String(i)}]`);
    if (seen.has(tag)) {
      throw new TypeError(
        `${currentNodePath()}.tags[${String(i)}] repeats the tag ${JSON.stringify(tag)}; tags are a set (§6).`,
      );
    }
    seen.add(tag);
    tags.push(tag);
  }
  return Object.freeze(tags);
}

function validateNode(
  value: unknown,
  ids: Set<string>,
  level: number,
  parentId?: string,
): SceneNodeDocument {
  if (level > MAXIMUM_SCENE_DEPTH) {
    throw sceneDepthExceeded();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${currentNodePath()} must be an object.`);
  }
  const record = value as Record<string, unknown>;
  const canonical: Record<string, unknown> = {};

  const rawId = record.id;
  if (rawId !== undefined) {
    const id =
      typeof rawId === "string" &&
      rawId !== "" &&
      rawId.length <= MAXIMUM_STRING_LENGTH
        ? rawId
        : asNonEmptyStringField(rawId, currentNodePath(), "id");
    if (ids.has(id)) {
      throw new TypeError(
        `${currentNodePath()}.id is ${JSON.stringify(id)}, which another node in this document already uses; node ids are unique and references resolve by id (§79).`,
      );
    }
    ids.add(id);
    canonical.id = id;
  }
  if (record.parentId !== undefined) {
    const claimed = asNonEmptyStringField(
      record.parentId,
      currentNodePath(),
      "parentId",
    );
    if (claimed !== parentId)
      throw new TypeError(
        `${currentNodePath()}.parentId must match the enclosing node's explicit id (§79).`,
      );
    canonical.parentId = claimed;
  }
  const rawName = record.name;
  if (rawName !== undefined) {
    const name =
      typeof rawName === "string" && rawName.length <= MAXIMUM_STRING_LENGTH
        ? rawName
        : asStringField(rawName, currentNodePath(), "name");
    if (name !== "") {
      canonical.name = name;
    }
  }
  const rawType = record.type;
  canonical.type =
    typeof rawType === "string" &&
    rawType !== "" &&
    rawType.length <= MAXIMUM_STRING_LENGTH
      ? rawType
      : asNonEmptyStringField(rawType, currentNodePath(), "type");

  if (record.transform !== undefined) {
    const transform = validateTransformLazy(record.transform);
    if (transform !== undefined) {
      canonical.transform = transform;
    }
  }
  if (record.transformAuthority !== undefined) {
    const authority = validateAuthority(
      record.transformAuthority,
      currentNodePath(),
    );
    if (authority !== DEFAULT_TRANSFORM_AUTHORITY) {
      canonical.transformAuthority = authority;
    }
  }
  if (record.up !== undefined) {
    const up = validateVector3Lazy(record.up, "up");
    if (up.x !== 0 || up.y !== 1 || up.z !== 0) canonical.up = up;
  }
  if (record.groupRenderOrder !== undefined)
    canonical.groupRenderOrder =
      record.groupRenderOrder === null
        ? null
        : asFiniteField(
            record.groupRenderOrder,
            currentNodePath(),
            "groupRenderOrder",
          );
  if (record.layers !== undefined) {
    const mask = asFiniteField(record.layers, currentNodePath(), "layers");
    if (!Number.isInteger(mask) || mask < -0x80000000 || mask > 0xffffffff)
      throw new TypeError(
        `${currentNodePath()}.layers must be a 32-bit layer mask.`,
      );
    canonical.layers = mask;
  }
  if (record.layerNames !== undefined) {
    const path = currentNodePath();
    const values = asArray(record.layerNames, `${path}.layerNames`);
    if (values.length > LAYER_COUNT)
      throw new TypeError(`${path}.layerNames exceeds ${LAYER_COUNT} layers.`);
    const names = values.map((v, i) =>
      asNonEmptyString(v, `${path}.layerNames[${i}]`),
    );
    if (new Set(names).size !== names.length)
      throw new TypeError(`${path}.layerNames must be unique.`);
    canonical.layerNames = Object.freeze(names);
  }
  if (
    record.clip !== undefined &&
    asBooleanField(record.clip, currentNodePath(), "clip")
  )
    canonical.clip = true;
  if (record.hitTestMode != null) {
    canonical.hitTestMode = validateHitTestMode(
      record.hitTestMode,
      currentNodePath(),
    );
  }
  if (record.visible !== undefined) {
    const visible = asBooleanField(
      record.visible,
      currentNodePath(),
      "visible",
    );
    if (!visible) {
      canonical.visible = false;
    }
  }
  if (record.enabled !== undefined) {
    const enabled = asBooleanField(
      record.enabled,
      currentNodePath(),
      "enabled",
    );
    if (!enabled) {
      canonical.enabled = false;
    }
  }
  if (record.opacity !== undefined) {
    const opacity = asFiniteField(record.opacity, currentNodePath(), "opacity");
    if (opacity !== 1) {
      canonical.opacity = opacity;
    }
  }
  if (record.tags !== undefined) {
    const tags = validateTagsLazy(record.tags);
    if (tags.length > 0) {
      canonical.tags = tags;
    }
  }
  if (record.metadata !== undefined) {
    const metadata = asJsonObject(
      record.metadata,
      `${currentNodePath()}.metadata`,
    );
    for (const _ in metadata) {
      canonical.metadata = metadata;
      break;
    }
  }
  if (record.data !== undefined) {
    canonical.data = cloneJsonValue(record.data, `${currentNodePath()}.data`);
  }
  if (record.components !== undefined) {
    const components = validateComponents(
      record.components,
      `${currentNodePath()}.components`,
    );
    if (components.length > 0) {
      canonical.components = components;
    }
  }
  if (record.children !== undefined) {
    const source = record.children;
    if (!Array.isArray(source)) {
      throw new TypeError(`${currentNodePath()}.children must be an array.`);
    }
    const len = source.length;
    if (len > 0) {
      const children = new Array<SceneNodeDocument>(len);
      const idForChild = canonical.id as string | undefined;
      const depthIdx = pathStack.length;
      for (let i = 0; i < len; i += 1) {
        pathStack[depthIdx] = i;
        children[i] = validateNode(source[i], ids, level + 1, idForChild);
      }
      pathStack.length = depthIdx;
      canonical.children = Object.freeze(children);
    }
  }

  return Object.freeze(canonical) as unknown as SceneNodeDocument;
}

/**
 * Validates an arbitrary value as a §79 scene document and returns it in
 * canonical form.
 *
 * The result is a fresh, deep-frozen document holding *only* the fields this
 * format defines, in a fixed key order, with every default omitted — so
 * re-encoding it is byte-stable and no unknown field from an untrusted document
 * survives into the instantiator.
 *
 * @param value the candidate document (typically `JSON.parse` output)
 * @returns the canonical, frozen document
 * @throws FourError `SERIALIZATION_VERSION_MISMATCH` if `formatVersion` is not
 * {@link SCENE_FORMAT_VERSION} — run the value through `runSceneMigrations`
 * (§80) first
 * @throws FourError `INVALID_SCENE_GRAPH` if `children` nest deeper than
 * `MAXIMUM_SCENE_DEPTH` levels
 * @throws TypeError if any field is missing, mistyped, or out of range; the
 * message names the field's path
 */
export function validateSceneDocument(value: unknown): SceneDocument {
  const record = asRecord(value, "document");
  const formatVersion = asFiniteNumber(
    record.formatVersion,
    "document.formatVersion",
  );
  if (formatVersion !== SCENE_FORMAT_VERSION) {
    throw new FourError(
      "SERIALIZATION_VERSION_MISMATCH",
      `Scene document declares formatVersion ${String(formatVersion)}; this build reads ${String(SCENE_FORMAT_VERSION)} only. Migrate it first (§80).`,
      {
        context: { expected: SCENE_FORMAT_VERSION, found: formatVersion },
      },
    );
  }
  const source = asArray(record.nodes, "document.nodes");
  const ids = new Set<string>();
  const len = source.length;
  const nodes = new Array<SceneNodeDocument>(len);
  pathStack.length = 0;
  try {
    for (let i = 0; i < len; i += 1) {
      pathStack[0] = i;
      pathStack.length = 1;
      nodes[i] = validateNode(source[i], ids, 1);
    }
  } finally {
    pathStack.length = 0;
  }
  const sections: Partial<
    Record<"physics" | "animation" | "replay", JsonObject>
  > = {};
  for (const key of ["physics", "animation", "replay"] as const) {
    if (Object.hasOwn(record, key) && record[key] !== undefined) {
      sections[key] = asJsonObject(record[key], `document.${key}`);
    }
  }
  const frozen = Object.freeze({
    formatVersion: SCENE_FORMAT_VERSION,
    nodes: Object.freeze(nodes),
    ...sections,
  });
  validatedDocuments.add(frozen);
  return frozen;
}

/**
 * Serializes a document to its JSON text, validating it on the way out.
 *
 * Compact rather than indented: the text is a wire and storage format, and a
 * caller who wants it readable can `JSON.stringify(document, null, 2)` — the
 * document is a plain JSON value, and its key order is already canonical.
 *
 * @param document the document to encode
 * @returns compact JSON text in canonical key order
 * @throws FourError / TypeError exactly as {@link validateSceneDocument}
 */
export function encodeSceneDocument(document: SceneDocument): string {
  if (validatedDocuments.has(document)) {
    return JSON.stringify(document);
  }
  return JSON.stringify(validateSceneDocument(document));
}

/**
 * Size and nesting bounds for an untrusted document — `@fourjs/core`'s
 * {@link UntrustedJsonLimits}, re-exported so a caller of
 * {@link decodeSceneDocument} does not have to reach past this package for the
 * type of its own second argument.
 *
 * The same type bounds `@fourjs/diagnostics`' §34 recordings; see `@fourjs/core`'s
 * `untrusted.ts` for why one definition sits below both.
 */
export type { UntrustedJsonLimits } from "@fourjs/core";

/**
 * Parses and validates JSON text as a §79 scene document, treating the text as
 * **untrusted** (§96).
 *
 * §96 requires that "scene deserializers shall treat external content as
 * untrusted", with input-size limits among its named requirements. This is that
 * enforcement point for the §79 format, and it is the *only* one on this path:
 * the text length is checked before `JSON.parse` runs, and the nesting depth
 * before {@link validateSceneDocument} — whose `validateNode` recurses once per
 * `children` generation — ever sees the value. A caller that parses the text
 * itself and hands the result to {@link validateSceneDocument} has opted out of
 * both, deliberately; that entry point stays unguarded because by then the
 * value is already a live object the caller built or vouched for.
 *
 * Both bounds default to finite, generous values (`DEFAULT_MAXIMUM_TEXT_LENGTH`,
 * {@link SCENE_DOCUMENT_MAXIMUM_JSON_DEPTH}), so every document
 * `serializeScene` can write decodes. Raising one is an explicit, per-call
 * decision. Node nesting has its own bound that no option raises:
 * `MAXIMUM_SCENE_DEPTH` levels, checked by {@link validateSceneDocument}.
 *
 * @param text JSON text, typically read from a `.four.json` file (§79)
 * @param limits optional §96 bounds; omitted fields take their defaults
 * @returns the canonical, frozen document
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` if the text is too long or nests
 * too deeply
 * @throws SyntaxError if the text is not JSON; then exactly as
 * {@link validateSceneDocument}
 */
export function decodeSceneDocument(
  text: string,
  limits?: UntrustedJsonLimits,
): SceneDocument {
  return validateSceneDocument(
    parseUntrustedJson(text, "Scene document", {
      maximumTextLength: limits?.maximumTextLength,
      maximumDepth: limits?.maximumDepth ?? SCENE_DOCUMENT_MAXIMUM_JSON_DEPTH,
    }),
  );
}
