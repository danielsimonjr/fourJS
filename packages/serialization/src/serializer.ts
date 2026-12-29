/**
 * Scene ⇄ document (§79) — the component-serializer registry, the writer, and
 * the reader (plan P11-1).
 *
 * `format.ts` defines what a scene document *is*; this module is the pair of
 * functions that turn a live scene graph into one ({@link serializeScene}) and
 * back ({@link instantiateScene}), plus the registry that decides how components
 * cross that boundary.
 *
 * ## Why components go through a registry
 *
 * §79 says components "serialize under registered type names; plugins register
 * theirs (§81)", and the dependency matrix (plan §3.1) makes that the only
 * possible design: `@fourjs/serialization` may depend on `core`, `math`, and
 * `scene` only, so it can never name `RigidBody`, an animation component, or an
 * application's own. Each package (or the application wiring them together)
 * registers a serializer for the components it owns, keyed by the component
 * class's `static readonly typeName` — the §6a registry key, which §79 makes the
 * serialization name too. This package ships the serializers for the components
 * it *can* see: `PoseTarget` (§19, §42), which lives in `@fourjs/scene`.
 *
 * ## The writer walks the node, the registry fixes the order (2026-08-06, A-15)
 *
 * The writer enumerates `node.components` (§6a) and looks each one up by its
 * `typeName`. A component whose type has **no registered serializer is
 * refused**, by name, with a `FourError` — because a save that silently drops
 * state is a save that lies, and the caller is entitled to choose between
 * failing and dropping rather than having the choice made for them
 * ({@link SerializeSceneOptions.unknownComponents}, default `"throw"`, mirroring
 * the read side's {@link InstantiateSceneOptions.unknownComponents}).
 *
 * It did not always work that way. Until 2026-08-06 `Node` exposed
 * `addComponent` / `getComponent` / `removeComponent` and no enumeration, so the
 * writer walked the **serializer registry** instead and probed each registered
 * type with `node.getComponent(type)` — which meant an unregistered component
 * was not written *and the omission could not be detected here*. `Node.components`
 * (a four-line getter forwarding §6a's registry, which had exposed the iterator
 * all along) closed it; the staging note that stood in this header is gone with
 * the defect.
 *
 * Components still appear in the document in **registration order**, not the
 * node's attach order: the walk collects what is attached, and the emit loop
 * runs over the registry. That is what keeps two nodes carrying the same
 * components spelled identically whatever order they were attached in, and it
 * is what makes this change byte-invisible to every document written before it.
 *
 * ## Node types
 *
 * The built-in types are `"scene"` for a `Scene`, `"group"` for a `Group`, and `"lod"` for an `LOD`,
 * matched by **exact class identity**, not `instanceof`. A subclass is not a
 * `Group` for this purpose: writing `class Mesh extends Group {}` out as
 * `"group"` would reload it as a plain group and lose everything that made it a
 * mesh, silently. Applications map their own classes through
 * {@link SerializeSceneOptions.nodeTypeOf} and reconstruct them through
 * {@link InstantiateSceneOptions.nodeFactory}; a node with no mapping is a
 * `FourError`, never a silent downgrade.
 *
 * ## Identity (§79)
 *
 * §79 requires that "node and resource ids are stable: they serialize with the
 * scene, and deserialization restores them (the engine assigns ids only to newly
 * created objects)". `Node.id` is `readonly` and assigned from `@fourjs/scene`'s
 * monotonic counter at construction. That counter now knows about restored ids
 * (2026-08-06, A-17): `@fourjs/scene` exports `restoreNodeId`, which reserves the
 * id against the counter as it writes it, and `NodeOptions.id` does the same at
 * construction time — so a node built *after* a load can no longer be handed an
 * id a loaded node already holds. {@link instantiateScene} additionally refuses
 * a document that names one id twice, since reserving cannot help there.
 */

import { FourError, type Component, type ComponentType } from "@fourjs/core";
import type { Quaternion, Vector3 } from "@fourjs/math";
import {
  ALL_LAYERS,
  Camera,
  DEFAULT_LAYER_MASK,
  LAYER_COUNT,
  defineLayer,
  layerMask,
  layerMaskNames,
  layerNames,
  Group,
  LOD,
  MAXIMUM_SCENE_DEPTH,
  Node,
  PoseTarget,
  Scene,
  restoreNodeId,
  type Transform,
} from "@fourjs/scene";

import {
  SCENE_FORMAT_VERSION,
  asJsonObject,
  cloneJsonValue,
  markValidatedSceneDocument,
  sceneDepthExceeded,
  isJsonArray,
  isJsonObject,
  validateQuaternionDocument,
  validateSceneDocument,
  validateVector3Document,
  type ComponentDocument,
  type JsonObject,
  type JsonValue,
  type SceneDocument,
  type SceneNodeDocument,
  type TransformDocument,
} from "./format.js";

/** The `type` a `Scene` (§46) serializes as. */
export const SCENE_NODE_TYPE = "scene";

/** The `type` a `Group` (§6, §104) serializes as. */
export const GROUP_NODE_TYPE = "group";

/** The document type for a distance-selected representation group. */
export const LOD_NODE_TYPE = "lod";

/**
 * §79 diagnostics name types from authored strings, never `constructor.name`.
 *
 * A 2026-09-07 dogfooding round hit *"Node node-3 is a **Ur**"* — the node was
 * a `Renderable`; `Ur` is what the minifier called it. Every consumer ships a
 * minified build, so interpolating `constructor.name` sent readers hunting a
 * symbol that appears nowhere in their source. The 2026-09-07 caveat noted the
 * problem; this rewrite removes the name. Built-in document types
 * (`SCENE_NODE_TYPE`, `GROUP_NODE_TYPE`, `LOD_NODE_TYPE`) and registered `typeName`s are
 * string constants a minifier cannot rewrite.
 */

// --- component serializers ---------------------------------------------------

/**
 * How one component type crosses the document boundary (§79).
 *
 * Declared with method syntax on purpose: TypeScript's methods are bivariant in
 * their parameters, which is what lets a `ComponentSerializer<PoseTarget>` be
 * stored in a registry that hands out `ComponentSerializer<Component>`. The
 * substitution is sound here because the registry is keyed by `typeName`, so the
 * component a serializer is handed is always an instance of the very class it
 * was registered with.
 */
export interface ComponentSerializer<T extends Component> {
  /**
   * Produces the component's payload. Must return representable JSON — the
   * document validator refuses anything else, naming the field.
   */
  serialize(
    component: T,
    reference?: (target: Node) => string | undefined,
  ): JsonValue;
  /**
   * Rebuilds the component from a payload.
   *
   * `node` is the node the component is about to be attached to, for the rare
   * component that needs it while constructing. Attaching is the caller's job:
   * {@link instantiateScene} calls `node.addComponent` on the returned instance.
   * A deserializer that attaches it itself is harmless — §6a's registry treats
   * re-adding the same instance as a no-op — but it is not required.
   */
  deserialize(
    data: JsonValue,
    node: Node,
    link?: (id: string, bind: (target: Node) => void) => void,
  ): T;
}

interface RegisteredSerializer {
  readonly type: ComponentType<Component>;
  readonly serializer: ComponentSerializer<Component>;
}

/**
 * What to do with a component this build cannot carry across the document
 * boundary — one with no registered serializer (§79).
 *
 * `"throw"` on both sides by default: losing state must be opt-in, whether it
 * is lost on the way out or on the way in.
 */
export type UnknownComponentPolicy = "throw" | "skip";

/**
 * The `typeName` of a component instance, read through its constructor (§6a,
 * plan D2).
 *
 * Transcribed from `@fourjs/core`'s own private helper rather than imported: the
 * function is not part of that package's public surface, and the alternative —
 * widening `@fourjs/core`'s exports so one caller can read a static field it can
 * already reach — is a larger change than four lines. Returns `undefined` for a
 * component class that omits `typeName`, which §6a's registry rejects at attach
 * time, so it can only be seen here on a component attached through some other
 * route.
 */
function componentTypeNameOf(component: Component): string | undefined {
  const constructor = (component as { constructor?: unknown }).constructor as
    { typeName?: unknown } | undefined;
  const typeName = constructor?.typeName;
  return typeof typeName === "string" ? typeName : undefined;
}

/**
 * The per-type component serializers a document is read and written with
 * (§79, §81).
 *
 * Keyed by the component class's `typeName`; iteration — and therefore the
 * order components appear in a document — is registration order.
 *
 * ```ts
 * const registry = createDefaultComponentSerializers();
 * registry.register(RigidBody, {
 *   serialize: (body) => ({ kind: body.kind }),
 *   deserialize: (data) => new RigidBody(readKind(data)),
 * });
 * ```
 */
export class ComponentSerializerRegistry {
  /** `Map` preserves insertion order (ground rule 5). */
  readonly #entries = new Map<string, RegisteredSerializer>();

  /**
   * Registers `serializer` for the component class `type`, keyed by its
   * `typeName` (§6a, §79). Returns `this` so registrations chain.
   *
   * @throws FourError `INVALID_APPLICATION_STATE` if the class carries no
   * `typeName`, or if that name is already registered — a silent overwrite would
   * make the shape of a document depend on module evaluation order. Build a
   * fresh registry to serialize a type differently.
   */
  register<T extends Component>(
    type: ComponentType<T>,
    serializer: ComponentSerializer<T>,
  ): this {
    const typeName: unknown = type.typeName;
    if (typeof typeName !== "string" || typeName === "") {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Component class is missing a usable `static readonly typeName` (plan D2); it cannot be serialized (§79).",
        { context: { typeName } },
      );
    }
    if (this.#entries.has(typeName)) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `A serializer for component type ${JSON.stringify(typeName)} is already registered (§79).`,
        { context: { typeName } },
      );
    }
    this.#entries.set(typeName, { type, serializer });
    return this;
  }

  /** Whether a serializer is registered under `typeName`. */
  has(typeName: string): boolean {
    return this.#entries.has(typeName);
  }

  /** Number of registered serializers. */
  get size(): number {
    return this.#entries.size;
  }

  /** Registered `typeName`s in registration order. */
  get typeNames(): IterableIterator<string> {
    return this.#entries.keys();
  }

  /**
   * The document entries for the components attached to `node`, in
   * **registration** order (§6a, §79).
   *
   * Every attached component is accounted for: the walk is over `node.components`
   * (2026-08-06, A-15), so a component whose type this registry does not know
   * is *seen* rather than silently missed, and `unknownComponents` decides what
   * happens to it. Emission then runs over the registry, which is what keeps the
   * output order independent of the order the components were attached in.
   *
   * @param node the node whose components to write
   * @param unknownComponents `"throw"` (the default) refuses an unserializable
   * component; `"skip"` drops it
   * @throws FourError `INVALID_APPLICATION_STATE` for a component with no
   * registered serializer, or one whose class carries no `typeName` (plan D2),
   * under the default policy
   */
  serializeComponents(
    node: Node,
    unknownComponents: UnknownComponentPolicy = "throw",
    reference?: (target: Node) => string | undefined,
  ): ComponentDocument[] {
    let attached: Map<string, Component> | undefined;
    for (const component of node.components) {
      const typeName = componentTypeNameOf(component);
      if (typeName === undefined || !this.#entries.has(typeName)) {
        if (unknownComponents === "skip") {
          continue;
        }
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          typeName === undefined
            ? `Node ${node.id} carries a component with no static typeName and no registered serializer (§79); add \`static readonly typeName\` (plan D2), register a serializer, or pass { unknownComponents: "skip" } to drop it from the document.`
            : `Node ${node.id} carries a component of type ${JSON.stringify(typeName)}, which has no registered serializer (§79); register one, or pass { unknownComponents: "skip" } to drop it from the document.`,
          {
            context: {
              node: node.id,
              typeName: typeName ?? null,
            },
          },
        );
      }
      (attached ??= new Map()).set(typeName, component);
    }

    if (attached === undefined) {
      return [];
    }

    const documents: ComponentDocument[] = [];
    for (const [typeName, entry] of this.#entries) {
      const component = attached.get(typeName);
      if (component === undefined) {
        continue;
      }
      documents.push({
        type: entry.type.typeName,
        data: entry.serializer.serialize(component, reference),
      });
    }
    return documents;
  }

  /**
   * Rebuilds one component from its document, or returns `undefined` when no
   * serializer is registered for its type. Attaching is the caller's job.
   */
  deserializeComponent(
    document: ComponentDocument,
    node: Node,
    link?: (id: string, bind: (target: Node) => void) => void,
  ): Component | undefined {
    const entry = this.#entries.get(document.type);
    if (entry === undefined) {
      return undefined;
    }
    return entry.serializer.deserialize(document.data, node, link);
  }
}

/**
 * The `PoseTarget` (§19, §42) serializer.
 *
 * Stores the target pose only. `previousPosition` / `previousRotation` are the
 * finite-difference history of a *running* simulation, and §79 keeps simulation
 * state out of a static scene definition ("physics state, animation state, and
 * replay data must be separate optional sections"), so the history is not
 * written; on load it is seeded to the restored pose (`capturePrevious`), which
 * is the same state a freshly authored target has and differences to zero
 * velocity rather than to a spurious spike.
 *
 * Scale is omitted when it is identity `(1, 1, 1)` so a document written
 * before the channel still round-trips. A present scale restores; absence
 * leaves the default. The physical side of a §19 blend is identity
 * (decision, 2026-09-06).
 */
export const POSE_TARGET_SERIALIZER: ComponentSerializer<PoseTarget> = {
  /**
   * Writes a {@link PoseTarget} as a JSON record with the position and the
   * rotation. The scale is written only when it is not the unit scale.
   */
  serialize(component: PoseTarget): JsonValue {
    const { scale } = component;
    return {
      position: vector3Json(component.position),
      rotation: quaternionJson(component.rotation),
      ...(scale.x === 1 && scale.y === 1 && scale.z === 1
        ? {}
        : { scale: vector3Json(scale) }),
    };
  },
  /**
   * Builds a {@link PoseTarget} from a JSON record. A field that is missing
   * keeps its default. The previous pose is set to the restored pose, so the
   * first frame does not interpolate from the default.
   */
  deserialize(data: JsonValue): PoseTarget {
    const record = asJsonObject(data, "pose-target");
    const target = new PoseTarget();
    if (record.position !== undefined) {
      const position = validateVector3Document(
        record.position,
        "pose-target.position",
      );
      target.position.set(position.x, position.y, position.z);
    }
    if (record.rotation !== undefined) {
      const rotation = validateQuaternionDocument(
        record.rotation,
        "pose-target.rotation",
      );
      target.rotation.set(rotation.x, rotation.y, rotation.z, rotation.w);
    }
    if (record.scale !== undefined) {
      const scale = validateVector3Document(record.scale, "pose-target.scale");
      target.scale.set(scale.x, scale.y, scale.z);
    }
    // Seed the history to the restored pose; see the doc comment above.
    target.capturePrevious();
    return target;
  },
};

/**
 * A registry holding the serializers this package ships — `PoseTarget` today.
 *
 * A fresh instance per call, never a shared singleton: registries are mutable,
 * and two applications (or two tests) registering their own component types must
 * not see each other's.
 */
export function createDefaultComponentSerializers(): ComponentSerializerRegistry {
  return new ComponentSerializerRegistry().register(
    PoseTarget,
    POSE_TARGET_SERIALIZER,
  );
}

// --- transforms --------------------------------------------------------------

function vector3Json(v: Vector3): JsonObject {
  return { x: v.x, y: v.y, z: v.z };
}

function quaternionJson(q: Quaternion): JsonObject {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

/**
 * The raw (pre-canonical) transform document for `transform`. Defaults are
 * omitted early when clearly at default and non-NaN; `validateSceneDocument`
 * still validates every emitted field.
 */
function serializeTransform(
  transform: Transform,
): Record<string, unknown> | undefined {
  const pos = transform.position;
  const rot = transform.rotation;
  const scl = transform.scale;
  const piv = transform.pivot;
  let document: Record<string, unknown> | undefined;

  if (pos.x !== 0 || pos.y !== 0 || pos.z !== 0) {
    (document ??= {}).position = vector3Json(pos);
  }
  if (rot.x !== 0 || rot.y !== 0 || rot.z !== 0 || rot.w !== 1) {
    (document ??= {}).rotation = quaternionJson(rot);
  }
  if (scl.x !== 1 || scl.y !== 1 || scl.z !== 1) {
    (document ??= {}).scale = vector3Json(scl);
  }
  if (piv.x !== 0 || piv.y !== 0 || piv.z !== 0) {
    (document ??= {}).pivot = vector3Json(piv);
  }
  if (!transform.matrixAutoUpdate) {
    (document ??= {}).matrixAutoUpdate = false;
    document.localMatrix = Array.from(transform.localMatrix.elements);
  }
  if (!transform.matrixWorldAutoUpdate) {
    (document ??= {}).matrixWorldAutoUpdate = false;
    document.worldMatrix = Array.from(transform.worldMatrix.elements);
  }
  return document;
}

/**
 * Writes `document` into `transform`, restoring absent fields to their §7
 * defaults.
 *
 * Values are restored exactly as stored — no renormalization of the quaternion,
 * no recomposition of a user-owned matrix — so a round trip is bit-for-bit.
 * Exported because a {@link InstantiateSceneOptions.nodeFactory} that builds a
 * node from more than the base document may want to apply the transform itself.
 */
export function applyTransformDocument(
  document: TransformDocument | undefined,
  transform: Transform,
): void {
  const position = document?.position;
  if (position !== undefined) {
    transform.position.set(position.x, position.y, position.z);
  } else {
    const p = transform.position;
    if (p.x !== 0 || p.y !== 0 || p.z !== 0) p.set(0, 0, 0);
  }
  const rotation = document?.rotation;
  if (rotation !== undefined) {
    transform.rotation.set(rotation.x, rotation.y, rotation.z, rotation.w);
  } else {
    const r = transform.rotation;
    if (r.x !== 0 || r.y !== 0 || r.z !== 0 || r.w !== 1) r.set(0, 0, 0, 1);
  }
  const scale = document?.scale;
  if (scale !== undefined) {
    transform.scale.set(scale.x, scale.y, scale.z);
  } else {
    const s = transform.scale;
    if (s.x !== 1 || s.y !== 1 || s.z !== 1) s.set(1, 1, 1);
  }
  const pivot = document?.pivot;
  if (pivot !== undefined) {
    transform.pivot.set(pivot.x, pivot.y, pivot.z);
  } else {
    const pv = transform.pivot;
    if (pv.x !== 0 || pv.y !== 0 || pv.z !== 0) pv.set(0, 0, 0);
  }

  transform.matrixWorldAutoUpdate = document?.matrixWorldAutoUpdate ?? true;
  if (!transform.matrixWorldAutoUpdate) {
    transform.worldMatrix.identity();
    if (document?.worldMatrix)
      transform.worldMatrix.fromArray(document.worldMatrix);
    transform.worldVersion += 1;
    transform.markDirty();
  }
  transform.matrixAutoUpdate = document?.matrixAutoUpdate ?? true;
  if (document?.localMatrix !== undefined) {
    // Auto-update is already off (the document format forbids the pair), so
    // nothing will recompose over this; `markDirty` is what a direct write into
    // `elements` owes the version channel (§7, plan D3).
    transform.localMatrix.fromArray(document.localMatrix);
    transform.markDirty();
  }
}

// --- writing -----------------------------------------------------------------

/** Options for {@link serializeScene}. */
export interface SerializeSceneOptions {
  /** Emit parentId on descendants for cross-checking hierarchy by ID (§79).
   * Defaults to false for byte-compatible nested documents. */
  readonly includeParentIds?: boolean;
  /** Optional §79 runtime data. The host chooses what to capture and restore. */
  readonly sections?: Pick<SceneDocument, "physics" | "animation" | "replay">;
  /**
   * The document `type` for a node this package has no name for — an
   * application's own `Node` subclass. Returning `undefined` falls back to the
   * built-in `Scene`, `Group`, and `LOD` names, and a node with neither is a `FourError`.
   */
  readonly nodeTypeOf?: (node: Node) => string | undefined;
  /**
   * The node's **subclass** state, written to {@link SceneNodeDocument.data}
   * and handed back verbatim to
   * {@link InstantiateSceneOptions.nodeFactory} (2026-08-06).
   *
   * Return `undefined` — as this option does for every node when it is omitted
   * — and the node carries no `data` at all, so a document written without it
   * is byte-identical to one written before the field existed. Anything else
   * must be representable JSON; `validateSceneDocument` refuses the rest,
   * naming the node.
   *
   * The pair with {@link SerializeSceneOptions.nodeTypeOf}: `nodeTypeOf` says
   * *what class* the node was, `nodeDataOf` says *what state* it held, and the
   * factory needs both to rebuild it.
   */
  readonly nodeDataOf?: (node: Node) => JsonValue | undefined;
  /**
   * What to do with a component whose type has no registered serializer
   * (2026-08-06, A-15).
   *
   * `"throw"` (the default) refuses the save: an unserializable component is
   * state that would be gone after the round trip, and a save that quietly
   * loses state is worse than one that fails. `"skip"` drops it — the right
   * choice for a writer that deliberately carries the hierarchy only, and the
   * reason the choice is the caller's.
   *
   * The mirror of {@link InstantiateSceneOptions.unknownComponents}, same
   * spelling and same default, so a program that has to be lenient says so once
   * on each side rather than discovering the asymmetry.
   */
  readonly unknownComponents?: UnknownComponentPolicy;
}

function resolveNodeType(node: Node, options: SerializeSceneOptions): string {
  const custom = options.nodeTypeOf?.(node);
  if (custom !== undefined) {
    return custom;
  }
  // Exact class identity, not `instanceof`: see the module documentation.
  const constructor = node.constructor;
  if (constructor === Scene) {
    return SCENE_NODE_TYPE;
  }
  if (constructor === LOD) return LOD_NODE_TYPE;
  if (constructor === Group) {
    return GROUP_NODE_TYPE;
  }
  throw new FourError(
    "INVALID_APPLICATION_STATE",
    `Node ${node.id} has no serializable type name (§79). This format knows "${SCENE_NODE_TYPE}", "${GROUP_NODE_TYPE}", "${LOD_NODE_TYPE}" built in; every other class needs serializeScene's \`nodeTypeOf\` option and the matching \`nodeFactory\` on load, or \`registerSceneNodeTypes()\` from the umbrella package.`,
    {
      context: {
        node: node.id,
        builtInTypes: [SCENE_NODE_TYPE, GROUP_NODE_TYPE, LOD_NODE_TYPE],
      },
    },
  );
}

function isEmptyPlainObject(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return false;
  }
  for (const _ in value) return false;
  return true;
}

function serializeNode(
  node: Node,
  registry: ComponentSerializerRegistry,
  options: SerializeSceneOptions,
  reference: (target: Node) => string | undefined,
  parentId?: string,
): Record<string, unknown> {
  const nodeChildren = node.children;
  let children: Record<string, unknown>[] | undefined;
  if (nodeChildren.length > 0) {
    children = [];
    for (let i = 0; i < nodeChildren.length; i += 1) {
      children.push(
        serializeNode(nodeChildren[i], registry, options, reference, node.id),
      );
    }
  }
  const document: Record<string, unknown> = {
    id: node.id,
    parentId: options.includeParentIds ? parentId : undefined,
    name: node.name === "" ? undefined : node.name,
    type: resolveNodeType(node, options),
    transform: serializeTransform(node.transform),
    transformAuthority:
      node.transformAuthority === "manual"
        ? undefined
        : node.transformAuthority,
    visible: node.visible ? undefined : false,
    up: node.hasCustomUp ? vector3Json(node.up) : undefined,
    groupRenderOrder:
      node instanceof Group && node.groupRenderOrder !== 0
        ? (node.groupRenderOrder ?? null)
        : undefined,
    clip: node.clip ? true : undefined,
    hitTestMode: node.hitTestMode ?? undefined,
    enabled: node.enabled ? undefined : false,
    opacity: node.opacity === 1 ? undefined : node.opacity,
    tags: node.tags.size > 0 ? [...node.tags] : undefined,
    // Validated (and refused, if it holds anything JSON cannot carry) by
    // `validateSceneDocument` below, which names the offending path.
    metadata: isEmptyPlainObject(node.metadata) ? undefined : node.metadata,
  };
  // A wildcard also selects future layers. Unregistered bits have only their
  // numeric position as identity and are carried alongside any named bits.
  const mask = node.layers;
  if (mask !== DEFAULT_LAYER_MASK || node instanceof Camera) {
    if (
      !Number.isInteger(mask) ||
      mask < -0x80000000 ||
      mask > ALL_LAYERS ||
      mask >>> 0 === ALL_LAYERS
    ) {
      document.layers = mask;
    } else {
      const names = layerMaskNames(mask);
      if (!names.length) document.layers = mask;
      else {
        document.layerNames = names.sort();
        const raw = (mask & ~layerMask(...names)) >>> 0;
        if (raw) document.layers = raw;
      }
    }
  }
  const data = options.nodeDataOf?.(node);
  if (data !== undefined) {
    document.data = data;
  } else if (document.type === LOD_NODE_TYPE && node instanceof LOD) {
    document.data = {
      autoUpdate: node.autoUpdate,
      levels: node.levels.map((level) => ({
        node: level.node.id,
        distance: level.distance,
        hysteresis: level.hysteresis,
      })),
    };
  }
  const components = registry.serializeComponents(
    node,
    options.unknownComponents ?? "throw",
    reference,
  );
  if (components.length > 0) {
    document.components = components;
  }
  if (children !== undefined) {
    document.children = children;
  }
  return document;
}

/**
 * Serializes the subtree rooted at `root` into a canonical §79 document.
 *
 * The document holds one root node, whose `type` records whether it was a
 * `Scene` or a `Group` so the reader rebuilds the same class. Traversal is
 * depth-first in insertion order (§6), and components appear in the registry's
 * registration order, so serializing one scene twice yields identical text
 * (§33).
 *
 * @param root the node to serialize, with its descendants
 * @param registry the component serializers to apply
 * @param options node-type mapping and subclass-state writer for application
 * classes, and the unknown-component policy
 * @returns the canonical, frozen document
 * @throws FourError `INVALID_APPLICATION_STATE` for a node class with no type
 * name, or a component with no registered serializer (unless
 * {@link SerializeSceneOptions.unknownComponents} is `"skip"`)
 * @throws TypeError if any value cannot be represented as JSON — a `NaN` in a
 * transform, a `Map` in `metadata`, a component payload holding `undefined`
 */
const serPathStack: number[] = [];

function currentSerNodePath(): string {
  let out = "document.nodes[" + String(serPathStack[0]) + "]";
  for (let i = 1; i < serPathStack.length; i += 1) {
    out += ".children[" + String(serPathStack[i]) + "]";
  }
  return out;
}

function serializeTransformCanonical(
  transform: Transform,
): TransformDocument | undefined {
  const pos = transform.position;
  const rot = transform.rotation;
  const scl = transform.scale;
  const piv = transform.pivot;
  const px = pos.x,
    py = pos.y,
    pz = pos.z;
  const rx = rot.x,
    ry = rot.y,
    rz = rot.z,
    rw = rot.w;
  const sx = scl.x,
    sy = scl.y,
    sz = scl.z;
  const pvx = piv.x,
    pvy = piv.y,
    pvz = piv.z;

  const hasPos = px !== 0 || py !== 0 || pz !== 0;
  const hasRot = rx !== 0 || ry !== 0 || rz !== 0 || rw !== 1;
  const hasScl = sx !== 1 || sy !== 1 || sz !== 1;
  const hasPiv = pvx !== 0 || pvy !== 0 || pvz !== 0;
  const manualLocal = !transform.matrixAutoUpdate;
  const manualWorld = !transform.matrixWorldAutoUpdate;

  if (
    !hasPos &&
    !hasRot &&
    !hasScl &&
    !hasPiv &&
    !manualLocal &&
    !manualWorld
  ) {
    return undefined;
  }

  const canonical: Record<string, unknown> = {};
  if (hasPos) {
    if (px - px !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.position.x must be a finite number.`,
      );
    if (py - py !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.position.y must be a finite number.`,
      );
    if (pz - pz !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.position.z must be a finite number.`,
      );
    canonical.position = Object.freeze({
      x: px === 0 ? 0 : px,
      y: py === 0 ? 0 : py,
      z: pz === 0 ? 0 : pz,
    });
  }
  if (hasRot) {
    if (rx - rx !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.rotation.x must be a finite number.`,
      );
    if (ry - ry !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.rotation.y must be a finite number.`,
      );
    if (rz - rz !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.rotation.z must be a finite number.`,
      );
    if (rw - rw !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.rotation.w must be a finite number.`,
      );
    canonical.rotation = Object.freeze({
      x: rx === 0 ? 0 : rx,
      y: ry === 0 ? 0 : ry,
      z: rz === 0 ? 0 : rz,
      w: rw === 0 ? 0 : rw,
    });
  }
  if (hasScl) {
    if (sx - sx !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.scale.x must be a finite number.`,
      );
    if (sy - sy !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.scale.y must be a finite number.`,
      );
    if (sz - sz !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.scale.z must be a finite number.`,
      );
    canonical.scale = Object.freeze({
      x: sx === 0 ? 0 : sx,
      y: sy === 0 ? 0 : sy,
      z: sz === 0 ? 0 : sz,
    });
  }
  if (hasPiv) {
    if (pvx - pvx !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.pivot.x must be a finite number.`,
      );
    if (pvy - pvy !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.pivot.y must be a finite number.`,
      );
    if (pvz - pvz !== 0)
      throw new TypeError(
        `${currentSerNodePath()}.transform.pivot.z must be a finite number.`,
      );
    canonical.pivot = Object.freeze({
      x: pvx === 0 ? 0 : pvx,
      y: pvy === 0 ? 0 : pvy,
      z: pvz === 0 ? 0 : pvz,
    });
  }
  if (manualLocal) {
    canonical.matrixAutoUpdate = false;
    const elems = transform.localMatrix.elements;
    const arr = new Array<number>(16);
    for (let i = 0; i < 16; i += 1) {
      const v = elems[i];
      if (v - v !== 0)
        throw new TypeError(
          `${currentSerNodePath()}.transform.localMatrix[${i}] must be a finite number.`,
        );
      arr[i] = v === 0 ? 0 : v;
    }
    canonical.localMatrix = Object.freeze(arr);
  }
  if (manualWorld) {
    canonical.matrixWorldAutoUpdate = false;
    const elems = transform.worldMatrix.elements;
    const arr = new Array<number>(16);
    for (let i = 0; i < 16; i += 1) {
      const v = elems[i];
      if (v - v !== 0)
        throw new TypeError(
          `${currentSerNodePath()}.transform.worldMatrix[${i}] must be a finite number.`,
        );
      arr[i] = v === 0 ? 0 : v;
    }
    canonical.worldMatrix = Object.freeze(arr);
  }
  return Object.freeze(canonical) as TransformDocument;
}

function serializeNodeCanonical(
  node: Node,
  registry: ComponentSerializerRegistry,
  options: SerializeSceneOptions,
  reference: (target: Node) => string | undefined,
  ids: Set<string>,
  level: number,
  parentId?: string,
): SceneNodeDocument {
  if (level > MAXIMUM_SCENE_DEPTH) {
    throw sceneDepthExceeded();
  }
  const nodeId = node.id;
  if (typeof nodeId !== "string" || nodeId === "" || nodeId.length > 4096) {
    return validateSceneDocument({
      formatVersion: SCENE_FORMAT_VERSION,
      nodes: [serializeNode(node, registry, options, reference, parentId)],
    }).nodes[0];
  }
  if (ids.has(nodeId)) {
    throw new TypeError(
      `${currentSerNodePath()}.id is ${JSON.stringify(nodeId)}, which another node in this document already uses; node ids are unique and references resolve by id (§79).`,
    );
  }
  ids.add(nodeId);

  const canonical: Record<string, unknown> = { id: nodeId };
  if (options.includeParentIds && parentId !== undefined) {
    canonical.parentId = parentId;
  }
  const name = node.name;
  if (name !== "") {
    if (typeof name !== "string" || name.length > 4096) {
      throw new TypeError(`${currentSerNodePath()}.name is invalid.`);
    }
    canonical.name = name;
  }
  const nodeType = resolveNodeType(node, options);
  if (
    typeof nodeType !== "string" ||
    nodeType === "" ||
    nodeType.length > 4096
  ) {
    throw new TypeError(`${currentSerNodePath()}.type must not be empty.`);
  }
  canonical.type = nodeType;

  const transform = serializeTransformCanonical(node.transform);
  if (transform !== undefined) {
    canonical.transform = transform;
  }
  const authority = node.transformAuthority;
  if (authority !== "manual") {
    canonical.transformAuthority = authority;
  }
  if (node.hasCustomUp) {
    const up = node.up;
    if (up.x - up.x !== 0 || up.y - up.y !== 0 || up.z - up.z !== 0) {
      throw new TypeError(`${currentSerNodePath()}.up must be finite.`);
    }
    const ux = up.x === 0 ? 0 : up.x;
    const uy = up.y === 0 ? 0 : up.y;
    const uz = up.z === 0 ? 0 : up.z;
    if (ux !== 0 || uy !== 1 || uz !== 0) {
      canonical.up = Object.freeze({ x: ux, y: uy, z: uz });
    }
  }
  if (node instanceof Group && node.groupRenderOrder !== 0) {
    const gro = node.groupRenderOrder ?? null;
    if (gro !== null && (typeof gro !== "number" || gro - gro !== 0)) {
      throw new TypeError(
        `${currentSerNodePath()}.groupRenderOrder must be a finite number.`,
      );
    }
    canonical.groupRenderOrder = gro === 0 ? 0 : gro;
  }
  const mask = node.layers;
  if (mask !== DEFAULT_LAYER_MASK || node instanceof Camera) {
    if (
      !Number.isInteger(mask) ||
      mask < -0x80000000 ||
      mask > ALL_LAYERS ||
      mask >>> 0 === ALL_LAYERS
    ) {
      if (typeof mask !== "number" || mask - mask !== 0) {
        throw new TypeError(
          `${currentSerNodePath()}.layers must be a finite number.`,
        );
      }
      if (!Number.isInteger(mask) || mask < -0x80000000 || mask > 0xffffffff) {
        throw new TypeError(
          `${currentSerNodePath()}.layers must be a 32-bit layer mask.`,
        );
      }
      canonical.layers = mask === 0 ? 0 : mask;
    } else {
      const names = layerMaskNames(mask);
      if (!names.length) {
        canonical.layers = mask === 0 ? 0 : mask;
      } else {
        names.sort();
        const raw = (mask & ~layerMask(...names)) >>> 0;
        if (raw) canonical.layers = raw;
        canonical.layerNames = Object.freeze(names);
      }
    }
  }
  if (node.clip) {
    canonical.clip = true;
  }
  if (node.hitTestMode != null) {
    canonical.hitTestMode = node.hitTestMode;
  }
  if (!node.visible) {
    canonical.visible = false;
  }
  if (!node.enabled) {
    canonical.enabled = false;
  }
  const opacity = node.opacity;
  if (opacity !== 1) {
    if (typeof opacity !== "number" || opacity - opacity !== 0) {
      throw new TypeError(
        `${currentSerNodePath()}.opacity must be a finite number.`,
      );
    }
    canonical.opacity = opacity === 0 ? 0 : opacity;
  }
  const tags = node.tags;
  if (tags.size > 0) {
    if (tags.size === 1) {
      const first = tags.values().next().value as string;
      if (typeof first !== "string" || first === "" || first.length > 4096) {
        throw new TypeError(
          `${currentSerNodePath()}.tags[0] must not be empty.`,
        );
      }
      canonical.tags = Object.freeze([first]);
    } else {
      const arr: string[] = [];
      let ti = 0;
      for (const tag of tags) {
        if (typeof tag !== "string" || tag === "" || tag.length > 4096) {
          throw new TypeError(
            `${currentSerNodePath()}.tags[${String(ti)}] must not be empty.`,
          );
        }
        arr.push(tag);
        ti += 1;
      }
      canonical.tags = Object.freeze(arr);
    }
  }
  if (!isEmptyPlainObject(node.metadata)) {
    const metadata = asJsonObject(
      node.metadata,
      `${currentSerNodePath()}.metadata`,
    );
    for (const _ in metadata) {
      canonical.metadata = metadata;
      break;
    }
  }
  const data = options.nodeDataOf?.(node);
  if (data !== undefined) {
    canonical.data = cloneJsonValue(data, `${currentSerNodePath()}.data`);
  } else if (nodeType === LOD_NODE_TYPE && node instanceof LOD) {
    canonical.data = cloneJsonValue(
      {
        autoUpdate: node.autoUpdate,
        levels: node.levels.map((levelEntry) => ({
          node: levelEntry.node.id,
          distance: levelEntry.distance,
          hysteresis: levelEntry.hysteresis,
        })),
      },
      `${currentSerNodePath()}.data`,
    );
  }
  const components = registry.serializeComponents(
    node,
    options.unknownComponents ?? "throw",
    reference,
  );
  if (components.length > 0) {
    const path = currentSerNodePath();
    const frozenComps = new Array<ComponentDocument>(components.length);
    for (let i = 0; i < components.length; i += 1) {
      const comp = components[i];
      frozenComps[i] = Object.freeze({
        type: comp.type,
        data:
          comp.data === undefined
            ? null
            : cloneJsonValue(
                comp.data,
                `${path}.components[${String(i)}].data`,
              ),
      });
    }
    canonical.components = Object.freeze(frozenComps);
  }
  const nodeChildren = node.children;
  const childLen = nodeChildren.length;
  if (childLen > 0) {
    const children = new Array<SceneNodeDocument>(childLen);
    const depthIdx = serPathStack.length;
    for (let i = 0; i < childLen; i += 1) {
      serPathStack[depthIdx] = i;
      children[i] = serializeNodeCanonical(
        nodeChildren[i],
        registry,
        options,
        reference,
        ids,
        level + 1,
        nodeId,
      );
    }
    serPathStack.length = depthIdx;
    canonical.children = Object.freeze(children);
  }
  return Object.freeze(canonical) as unknown as SceneNodeDocument;
}

export function serializeScene(
  root: Node,
  registry: ComponentSerializerRegistry,
  options: SerializeSceneOptions = {},
): SceneDocument {
  // Key by identity, so an external node reusing an internal ID cannot alias it.
  const reference = (target: Node): string | undefined => {
    for (let n: Node | null = target; n; n = n.parent)
      if (n === root) return target.id;
    return undefined;
  };
  const ids = new Set<string>();
  serPathStack.length = 1;
  serPathStack[0] = 0;
  let rootDoc: SceneNodeDocument;
  try {
    rootDoc = serializeNodeCanonical(
      root,
      registry,
      options,
      reference,
      ids,
      1,
    );
  } finally {
    serPathStack.length = 0;
  }
  const sections: Partial<
    Record<"physics" | "animation" | "replay", JsonObject>
  > = {};
  if (options.sections !== undefined) {
    for (const key of ["physics", "animation", "replay"] as const) {
      if (
        Object.hasOwn(options.sections, key) &&
        options.sections[key] !== undefined
      ) {
        sections[key] = asJsonObject(options.sections[key], `document.${key}`);
      }
    }
  }
  return markValidatedSceneDocument(
    Object.freeze({
      formatVersion: SCENE_FORMAT_VERSION,
      nodes: Object.freeze([rootDoc]),
      ...sections,
    }),
  );
}

// --- reading -----------------------------------------------------------------

/** Options for {@link instantiateScene} and {@link instantiateSceneNodes}. */
export interface InstantiateSceneOptions {
  /** Inclusive count of all roots and descendants. Defaults to unlimited. */
  readonly maximumNodes?: number;
  /** Inclusive count of explicit points across all roots. Defaults to unlimited.
   * A finite limit requires a {@link InstantiateSceneOptions.pointCountOf} reader. */
  readonly maximumPoints?: number;
  /**
   * Returns the number of authored points in this node's payload, or
   * `undefined` for an unrecognized type. Called only with a finite point limit.
   * The shape serializers supply this hook, keeping subclass data opaque here.
   * Custom counters must be pure and return a nonnegative safe integer.
   */
  readonly pointCountOf?: (document: SceneNodeDocument) => number | undefined;
  /**
   * Constructs a node for a document this package has no class for — the
   * counterpart of {@link SerializeSceneOptions.nodeTypeOf}. Returning
   * `undefined` falls back to the built-in `"scene"`, `"group"`, and `"lod"` types, and a
   * document type with neither is a `FourError`.
   *
   * The returned node's transform, flags, tags, metadata, components, and
   * children are applied afterwards by the instantiator; the factory only has to
   * produce the right class.
   */
  readonly nodeFactory?: (document: SceneNodeDocument) => Node | undefined;
  /**
   * What to do with a component whose `type` has no registered serializer.
   *
   * `"throw"` (the default) refuses the load: an unknown component is unsaved
   * state, and continuing would hand the application a scene that is quietly
   * missing behavior. `"skip"` drops it — the right choice for a viewer or an
   * inspector that only needs the hierarchy, and the reason the choice is the
   * caller's rather than this package's.
   *
   * Note that the *document* preserves unknown component data either way (§79:
   * "capable of preserving unknown extension data"): validation keeps every
   * component entry whatever its type, so decode → encode round-trips data this
   * build cannot instantiate. Only the live scene loses it.
   */
  readonly unknownComponents?: UnknownComponentPolicy;
}

function sceneLimit(
  name: "maximumNodes" | "maximumPoints",
  value?: number,
): number {
  if (value === undefined || value === Infinity) return Infinity;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `${name} must be a nonnegative safe integer or Infinity.`,
      { context: { limitName: name, found: value } },
    );
  }
  return value;
}

function checkSceneCount(
  limitName: string,
  limit: number,
  observed: number,
): void {
  if (observed > limit) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      `Scene document exceeds ${limitName} (${String(limit)}).`,
      { context: { document: "Scene document", limitName, limit, observed } },
    );
  }
}

/** Reject the entire document before any factory, component or node allocation. */
function checkSceneCounts(
  document: SceneDocument,
  options: InstantiateSceneOptions,
): void {
  const maximumNodes = sceneLimit("maximumNodes", options.maximumNodes);
  const maximumPoints = sceneLimit("maximumPoints", options.maximumPoints);
  if (maximumNodes === Infinity && maximumPoints === Infinity) return;
  const count = maximumPoints === Infinity ? undefined : options.pointCountOf;
  if (maximumPoints !== Infinity && typeof count !== "function")
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      "A finite maximumPoints requires pointCountOf from the scene reader.",
    );
  let nodes = 0;
  let points = 0;
  function visit(siblings: readonly SceneNodeDocument[], level: number): void {
    if (level > MAXIMUM_SCENE_DEPTH) throw sceneDepthExceeded();
    for (const node of siblings) {
      checkSceneCount("maximumNodes", maximumNodes, ++nodes);
      if (count) {
        const n = count(node) ?? 0;
        if (!Number.isSafeInteger(n) || n < 0)
          throw new FourError(
            "INVALID_APPLICATION_STATE",
            "pointCountOf must return a nonnegative safe integer or undefined.",
          );
        points += n;
        checkSceneCount("maximumPoints", maximumPoints, points);
      }
      if (node.children?.length) visit(node.children, level + 1);
    }
  }
  visit(document.nodes, 1);
}

/** A deep, *unfrozen* copy of a validated JSON value. */
function thawJson(value: JsonValue): JsonValue {
  if (isJsonArray(value)) {
    const copy: JsonValue[] = [];
    for (const entry of value) {
      copy.push(thawJson(entry));
    }
    return copy;
  }
  if (isJsonObject(value)) {
    return thawJsonObject(value);
  }
  return value;
}

function thawJsonObject(source: JsonObject): Record<string, JsonValue> {
  const copy: Record<string, JsonValue> = {};
  // `__proto__` cannot appear: `cloneJsonValue` refuses it, so this assignment
  // can never re-parent `copy` (see `format.ts`).
  for (const key of Object.keys(source)) {
    copy[key] = thawJson(source[key]);
  }
  return copy;
}

const reusableIdOption: { id: string } = { id: "" };

function createNode(
  document: SceneNodeDocument,
  options: InstantiateSceneOptions,
): Node {
  const custom = options.nodeFactory?.(document);
  if (custom !== undefined) {
    return custom;
  }
  // The id goes in through the constructor (§79, 2026-08-06 A-17), which also
  // reserves it against `@fourjs/scene`'s counter. A `nodeFactory` cannot be made
  // to do that — it constructs the node itself — so that path restores the id
  // afterwards through `restoreNodeId`, which reserves it too.
  let id: { id: string } | undefined;
  if (document.id !== undefined) {
    reusableIdOption.id = document.id;
    id = reusableIdOption;
  }
  if (document.type === GROUP_NODE_TYPE) {
    return new Group(id);
  }
  if (document.type === SCENE_NODE_TYPE) {
    return new Scene(id);
  }
  if (document.type === LOD_NODE_TYPE) return new LOD(id);
  throw new FourError(
    "INVALID_SCENE_GRAPH",
    `Scene document uses node type ${JSON.stringify(document.type)}, which this build has no class for; supply instantiateScene's \`nodeFactory\` option (§79).`,
    { context: { type: document.type, node: document.id } },
  );
}

function restoreLevels(node: LOD, data: JsonValue | undefined): void {
  if (data === undefined) return;
  const invalid = () =>
    new FourError(
      "INVALID_SCENE_GRAPH",
      `Invalid level data for LOD ${node.id}. Levels must identify distinct direct children and valid distances.`,
    );
  if (
    !isJsonObject(data) ||
    (data.autoUpdate !== undefined && typeof data.autoUpdate !== "boolean") ||
    data.levels === undefined ||
    !isJsonArray(data.levels)
  )
    throw invalid();
  const children = new Map(node.children.map((child) => [child.id, child]));
  const levels: { node: Node; distance: number; hysteresis: number }[] = [];
  for (const value of data.levels) {
    if (
      !isJsonObject(value) ||
      typeof value.node !== "string" ||
      typeof value.distance !== "number" ||
      (value.hysteresis !== undefined && typeof value.hysteresis !== "number")
    )
      throw invalid();
    const child = children.get(value.node);
    if (!child) throw invalid();
    children.delete(child.id);
    levels.push({
      node: child,
      distance: value.distance,
      hysteresis: value.hysteresis ?? 0,
    });
  }
  // One call, one sort: a level list is as long as the file makes it.
  node.addLevels(levels);
  node.autoUpdate = data.autoUpdate ?? true;
}

/** Plan assignments locally so component readers see their host's layer mask
 * before a later factory or component has had a chance to fail the load. */
function stageLayerMask(
  doc: SceneNodeDocument,
  indices: Map<string, number>,
): number {
  let mask = doc.layers ?? 0;
  for (const name of doc.layerNames!) {
    let index = indices.get(name);
    if (index === undefined) {
      if (
        typeof name !== "string" ||
        !name.length ||
        indices.size >= LAYER_COUNT
      )
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          `Cannot resolve scene layer in the ${LAYER_COUNT}-layer registry.`,
        );
      index = indices.size;
      indices.set(name, index);
    }
    mask |= 1 << index;
  }
  return mask >>> 0;
}

function instantiateNode(
  document: SceneNodeDocument,
  registry: ComponentSerializerRegistry,
  options: InstantiateSceneOptions,
  seenIds: Set<string>,
  staged: {
    nodes: Map<Node, SceneNodeDocument>;
    indices?: Map<string, number>;
    named: Map<string, Node>;
    link: (id: string, bind: (target: Node) => void) => void;
  },
  level: number,
  parentId?: string,
): Node {
  // Children are built before they are attached, so `Node.add` would only see
  // a document nested too deeply after this recursion had already reached its
  // deepest level.
  if (level > MAXIMUM_SCENE_DEPTH) {
    throw sceneDepthExceeded();
  }
  if (document.parentId !== undefined && document.parentId !== parentId)
    throw new FourError(
      "INVALID_SCENE_GRAPH",
      "Scene parentId does not match its enclosing node (§79).",
    );
  const node = createNode(document, options);

  if (document.id !== undefined && node.id !== document.id) {
    // Only reachable through a `nodeFactory`, which built the node itself and
    // so could not take the id at construction; see `createNode`.
    restoreNodeId(node, document.id);
  }
  if (seenIds.has(node.id)) {
    throw new FourError(
      "INVALID_SCENE_GRAPH",
      `Scene document produces node id ${JSON.stringify(node.id)} twice; node ids are unique and references resolve by id (§79).`,
      { context: { node: node.id } },
    );
  }
  seenIds.add(node.id);
  if (document.id !== undefined) staged.named.set(document.id, node);
  if (document.name !== undefined) {
    node.name = document.name;
  } else if (node.name !== "") {
    node.name = "";
  }
  // Factory nodes may disable matrix updates without changing the version.
  if (
    document.transform !== undefined ||
    options.nodeFactory !== undefined ||
    node.transform.version !== 0
  ) {
    applyTransformDocument(document.transform, node.transform);
  }
  if (document.transformAuthority !== undefined) {
    node.transformAuthority = document.transformAuthority;
  } else if (node.transformAuthority !== "manual") {
    node.transformAuthority = "manual";
  }
  if (document.visible !== undefined) {
    node.visible = document.visible;
  } else if (!node.visible) {
    node.visible = true;
  }
  if (document.up) node.up.set(document.up.x, document.up.y, document.up.z);
  else if (node.hasCustomUp) node.up.set(0, 1, 0);
  if (document.layers !== undefined) node.layers = document.layers;
  if (document.layerNames !== undefined) {
    staged.indices ??= new Map(
      layerNames().map((name, index) => [name, index]),
    );
    node.layers = stageLayerMask(document, staged.indices);
    staged.nodes.set(node, document);
  }
  if (node instanceof Group && document.groupRenderOrder !== undefined)
    node.groupRenderOrder = document.groupRenderOrder ?? undefined;
  if (document.clip !== undefined) node.clip = document.clip;
  if (document.hitTestMode !== undefined)
    node.hitTestMode = document.hitTestMode;
  if (document.enabled !== undefined) {
    node.enabled = document.enabled;
  } else if (!node.enabled) {
    node.enabled = true;
  }
  if (document.opacity !== undefined) {
    node.opacity = document.opacity;
  } else if (node.opacity !== 1) {
    node.opacity = 1;
  }
  if (document.tags !== undefined) {
    const nodeTags = node.tags;
    if (nodeTags.size > 0) nodeTags.clear();
    const docTags = document.tags;
    for (let i = 0; i < docTags.length; i += 1) {
      nodeTags.add(docTags[i]);
    }
  } else if (node.tags.size > 0) {
    node.tags.clear();
  }
  if (document.metadata !== undefined) {
    node.metadata = thawJsonObject(document.metadata);
  } else if (
    options.nodeFactory !== undefined ||
    !isEmptyPlainObject(node.metadata)
  ) {
    node.metadata = {};
  }

  if (document.components !== undefined) {
    for (const componentDocument of document.components) {
      const component = registry.deserializeComponent(
        componentDocument,
        node,
        staged.link,
      );
      if (component === undefined) {
        if (options.unknownComponents === "skip") {
          continue;
        }
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          `Scene document carries a component of type ${JSON.stringify(componentDocument.type)}, which has no registered serializer (§79); register one, or pass { unknownComponents: "skip" } to drop it.`,
          { context: { typeName: componentDocument.type, node: node.id } },
        );
      }
      node.addComponent(component);
    }
  }

  if (document.children !== undefined) {
    const childDocs = document.children;
    for (let i = 0; i < childDocs.length; i += 1) {
      node.add(
        instantiateNode(
          childDocs[i],
          registry,
          options,
          seenIds,
          staged,
          level + 1,
          document.id,
        ),
      );
    }
  }
  if (document.type === LOD_NODE_TYPE && node instanceof LOD)
    restoreLevels(node, document.data);
  return node;
}

/**
 * Rebuilds every root node of `document`, in document order.
 *
 * @param document a validated §79 document
 * @param registry the component serializers to apply
 * @param options document count limits, node factory and unknown-component policy
 * @returns the root nodes, each with its subtree attached
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for an exceeded document count
 * @throws FourError `INVALID_SCENE_GRAPH` for an unknown node type,
 * `INVALID_APPLICATION_STATE` for an unknown component type under the default
 * policy
 */
export function instantiateSceneNodes(
  document: SceneDocument,
  registry: ComponentSerializerRegistry,
  options: InstantiateSceneOptions = {},
): Node[] {
  checkSceneCounts(document, options);
  const roots: Node[] = [];
  // One id set across every root: a document's ids are unique document-wide,
  // not per root (§79).
  const seenIds = new Set<string>();
  // Resolve authored IDs only, after all roots exist. Generated IDs are local
  // to this load and must never accidentally satisfy a document reference.
  const pending: { id: string; bind: (target: Node) => void }[] = [];
  const staged = {
    nodes: new Map<Node, SceneNodeDocument>(),
    named: new Map<string, Node>(),
    link(id: string, bind: (target: Node) => void) {
      pending.push({ id, bind });
    },
  };
  for (const nodeDocument of document.nodes) {
    roots.push(
      instantiateNode(nodeDocument, registry, options, seenIds, staged, 1),
    );
  }
  for (const { id, bind } of pending) {
    const target = staged.named.get(id);
    if (!target)
      throw new FourError(
        "INVALID_SCENE_GRAPH",
        `Unresolved scene node reference ${JSON.stringify(id)}.`,
      );
    bind(target);
  }
  if (staged.nodes.size) {
    // User factories and components have all succeeded; preflight the union
    // before defining any name so a capacity error cannot consume live bits.
    const names = new Set(layerNames());
    for (const doc of staged.nodes.values())
      for (const name of doc.layerNames!) names.add(name);
    if (names.size > LAYER_COUNT)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Scene layer names exceed the ${LAYER_COUNT}-layer registry.`,
      );
    for (const name of names) defineLayer(name);
    for (const [node, doc] of staged.nodes)
      node.layers = ((doc.layers ?? 0) | layerMask(...doc.layerNames!)) >>> 0;
  }
  return roots;
}

/**
 * Rebuilds the single-root scene held by `document`.
 *
 * The returned node is the class the document names — a `Scene` for
 * `"scene"`, a `Group` for `"group"`, whatever
 * {@link InstantiateSceneOptions.nodeFactory} returns otherwise — so a document
 * written by {@link serializeScene} reloads as the same class it was saved
 * from.
 *
 * A document with several roots is refused rather than silently reduced to its
 * first: use {@link instantiateSceneNodes}, which returns all of them.
 *
 * @param document a validated §79 document holding exactly one root
 * @param registry the component serializers to apply
 * @param options document count limits, node factory and unknown-component policy
 * @returns the root node, with its subtree attached
 * @throws FourError `UNTRUSTED_INPUT_REJECTED` for an exceeded document count
 * @throws FourError `INVALID_SCENE_GRAPH` if the document does not hold exactly
 * one root, or names a node type this build has no class for
 */
export function instantiateScene(
  document: SceneDocument,
  registry: ComponentSerializerRegistry,
  options: InstantiateSceneOptions = {},
): Node {
  if (document.nodes.length !== 1) {
    throw new FourError(
      "INVALID_SCENE_GRAPH",
      `Scene document holds ${String(document.nodes.length)} root nodes; instantiateScene rebuilds exactly one — use instantiateSceneNodes for the rest (§79).`,
      { context: { roots: document.nodes.length } },
    );
  }
  return instantiateSceneNodes(document, registry, options)[0];
}
