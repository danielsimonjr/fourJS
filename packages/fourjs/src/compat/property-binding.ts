import {
  AnimationTargetGroup,
  animationBinding,
  booleanAdapter,
  colorAdapter,
  createBinding,
  discreteAdapter,
  numberAdapter,
  parseThreeTrackPath,
  quaternionAdapter,
  sanitizeAnimationNodeName,
  vector3Adapter,
  MAXIMUM_THREE_TRACK_PATH_LENGTH,
  type AnimationBindingTarget,
  type ColorRGBA,
  type PropertyBinding as NativeBinding,
  type ThreeTrackPath,
  type ValueAdapter,
} from "@fourjs/animation";
import { Color } from "./basic.js";
import { Mesh } from "./mesh.js";
import { Bone, SkinnedMesh } from "./skinning.js";
import { maximumMorphChannels } from "./morph-targets.js";
import { MathUtils, Quaternion, Vector3 } from "./math.js";
import { Object3D } from "./object3d.js";

type Track = { name: string; ValueTypeName: string; getValueSize(): number };
type Format = { type: string; size: number; adapter: ValueAdapter<unknown> };
type Channel = Format & { parsed: ThreeTrackPath; field: string };
type Output = { readonly length: number; [index: number]: unknown };
/** A single scene object or a set of objects sharing one animation. */
export type AnimationRoot = Object3D | AnimationObjectGroup;

function parse(path: string) {
  if (path.length > MAXIMUM_THREE_TRACK_PATH_LENGTH)
    throw new RangeError(
      "Animation track name is longer than " +
        String(MAXIMUM_THREE_TRACK_PATH_LENGTH) +
        " characters.",
    );
  return parseThreeTrackPath(path);
}

// Use a closed property list. A supplied parsedPath is never authority for a
// read or write, and a node selector is never part of the native field path.
function safeSelector(value: string) {
  return (
    value.length > 0 &&
    !/(^|[./:])(constructor|prototype|__proto__)($|[./:])/.test(value)
  );
}
function channel(path: string): Channel {
  const parsed = parse(path);
  const {
    objectName: object,
    objectIndex,
    propertyName: key,
    propertyIndex: index,
  } = parsed;
  const field =
    (object === "material" ? "material." : "") +
    key +
    (index === undefined ? "" : "." + index);
  const spec = (
    type: string,
    size: number,
    adapter: ValueAdapter<unknown>,
  ) => ({ parsed, field, type, size, adapter });
  const vector = key === "position" || key === "scale";
  const legalName = !parsed.nodeName
    ?.split(".")
    .some(
      (name) =>
        name === "__proto__" || name === "constructor" || name === "prototype",
    );
  if (
    legalName &&
    object === "bones" &&
    objectIndex !== undefined &&
    safeSelector(objectIndex)
  ) {
    if (index === undefined && vector) return spec("vector", 3, vector3Adapter);
    if (index === undefined && key === "quaternion")
      return spec("quaternion", 4, quaternionAdapter);
    if (
      index !== undefined &&
      (vector || key === "rotation") &&
      /^[xyz]$/.test(index)
    )
      return spec("number", 1, numberAdapter);
  }
  if (legalName && objectIndex === undefined) {
    if (
      !object &&
      key === "morphTargetInfluences" &&
      (index === undefined || safeSelector(index))
    )
      return spec("number", index === undefined ? 0 : 1, numberAdapter);
    if (
      !object &&
      key === "matrix" &&
      index !== undefined &&
      /^(?:[0-9]|1[0-5])$/.test(index)
    ) {
      return spec("number", 1, numberAdapter);
    }
    if (object === "material" && index === undefined) {
      if (key === "color" || key === "emissive")
        return spec("color", 3, colorAdapter);
      if (key === "opacity") return spec("number", 1, numberAdapter);
    } else if (!object && index === undefined) {
      if (key === "color" || key === "groundColor")
        return spec("color", 3, colorAdapter);
      if (vector) return spec("vector", 3, vector3Adapter);
      if (key === "quaternion") return spec("quaternion", 4, quaternionAdapter);
      if (key === "visible") return spec("bool", 1, booleanAdapter);
      if (key === "name") return spec("string", 1, discreteAdapter);
    } else if (
      !object &&
      (vector || key === "rotation") &&
      /^[xyz]$/.test(index!)
    )
      return spec("number", 1, numberAdapter);
  }
  throw new TypeError("Unsupported transform track: " + path);
}

function findNode(root: Object3D, selector?: string | -1) {
  if (
    selector === undefined ||
    selector === -1 ||
    selector === "" ||
    selector === "." ||
    root.name === selector ||
    root.uuid === selector
  )
    return root;
  const rig = (root as Object3D & { skeleton?: { bones: readonly Object3D[] } })
    .skeleton;
  return (
    rig?.bones.find(
      (bone) => bone.name === selector || bone.uuid === selector,
    ) ??
    root.getObjectByName(selector) ??
    root.getObjectByProperty("uuid", selector) ??
    null
  );
}

function resolve(root: Object3D, info: Channel) {
  let node = findNode(root, info.parsed.nodeName);
  if (!node)
    throw new TypeError(
      "Unknown animation target: " + String(info.parsed.nodeName),
    );
  if (info.parsed.objectName === "bones") {
    if (!(node instanceof SkinnedMesh) || !node.skeleton)
      throw new TypeError("Expected an animation skeleton.");
    const bones = node.skeleton.bones;
    const label = info.parsed.objectIndex!;
    if (bones.length > 65536)
      throw new RangeError("Too many animation joints.");
    const joint = /^(0|[1-9][0-9]*)$/.test(label)
      ? bones[Number(label)]
      : bones.find((bone) => bone.name === label);
    if (!(joint instanceof Bone))
      throw new TypeError("Unknown animation joint.");
    node = joint;
  }
  if (info.parsed.propertyName === "morphTargetInfluences") {
    const weights =
      node instanceof Mesh ? node.morphTargetInfluences : undefined;
    if (
      !(node instanceof Mesh) ||
      !weights ||
      weights.length > maximumMorphChannels
    )
      throw new TypeError("Expected mesh morph target influences.");
    const label = info.parsed.propertyIndex;
    const dictionary = node.morphTargetDictionary;
    const index =
      label === undefined
        ? undefined
        : /^(0|[1-9][0-9]*)$/.test(label)
          ? Number(label)
          : dictionary && Object.hasOwn(dictionary, label)
            ? dictionary[label]
            : -1;
    if (
      index !== undefined &&
      (!Number.isSafeInteger(index) || index < 0 || index >= weights.length)
    )
      throw new RangeError("Unknown morph target.");
    const lanes = Array.from(
      { length: index === undefined ? weights.length : 1 },
      (_, i) => {
        const slot = index ?? i;
        if (!Number.isFinite(weights[slot]))
          throw new RangeError("Expected finite morph influences.");
        const binding = createBinding(weights, String(slot), numberAdapter);
        return {
          ...binding,
          set(value: unknown) {
            if (
              typeof value !== "number" ||
              !Number.isFinite(Math.fround(value))
            )
              throw new TypeError("Expected a finite morph influence.");
            weights[slot] = value;
          },
        };
      },
    );
    return { node, binding: lanes[0], lanes };
  }
  if (info.parsed.propertyName === "matrix") {
    if (node.matrixAutoUpdate) {
      throw new TypeError(
        "Matrix tracks require a manually updated local matrix.",
      );
    }
    const binding = createBinding(
      node.matrix.elements,
      info.parsed.propertyIndex!,
      numberAdapter,
    );
    return {
      node,
      binding: {
        ...binding,
        set(value: unknown) {
          binding.set(value);
          node.native.transform.markDirty();
          node.matrixWorldNeedsUpdate = true;
        },
      } satisfies NativeBinding,
    };
  }
  if (
    info.parsed.objectName === "material" &&
    !("material" in node && node.material)
  )
    throw new TypeError("Expected an animation material.");
  const binding = createBinding(node, info.field, info.adapter);
  const value = binding.get();
  if (info.type === "color") {
    if (!(value instanceof Color))
      throw new TypeError("Expected a live animation color.");
    return {
      node,
      binding: {
        ...binding,
        get: (): ColorRGBA => [value.r, value.g, value.b, 1],
        set: (rgb: ColorRGBA) => value.setRGB(rgb[0], rgb[1], rgb[2]),
      } satisfies NativeBinding,
    };
  }
  if (info.type === "number" && typeof value !== "number")
    throw new TypeError("Expected an animation scalar.");
  return { node, binding };
}

function offsetOf(index: number, size: number) {
  if (!Number.isSafeInteger(index) || index < 0 || index + size > 0xffff_ffff)
    throw new RangeError("Invalid animation buffer offset.");
}
/**
 * Convert the public packed layout to the native adapter's logical value.
 * @internal
 */
export function unpackSample(
  info: Format,
  array: ArrayLike<unknown>,
  offset: number,
) {
  offsetOf(offset, info.size);
  const value = array[offset];
  if (
    (info.type === "bool" && typeof value === "boolean") ||
    (info.type === "string" && typeof value === "string")
  )
    return value;
  if (info.type === "bool" || info.type === "string")
    throw new TypeError("Invalid discrete animation value.");
  const number = (component: number) => {
    const n = array[offset + component];
    if (typeof n !== "number" || !Number.isFinite(n))
      throw new TypeError("Expected finite animation values.");
    return n;
  };
  if (info.type === "number") return number(0);
  const x = number(0),
    y = number(1),
    z = number(2);
  if (info.type === "vector") return new Vector3(x, y, z);
  if (info.type === "quaternion") return new Quaternion(x, y, z, number(3));
  return [x, y, z, 1];
}

/** A resolved, typed animation channel. The packed accessors use RGB, XYZ or XYZW order. */
export class PropertyBinding {
  static readonly parseTrackName = parse;
  static readonly sanitizeNodeName = sanitizeAnimationNodeName;
  static readonly findNode = findNode;
  static get Composite() {
    return CompositeBinding;
  }
  static create(
    root: Object3D,
    path: string,
    parsedPath?: ThreeTrackPath,
  ): PropertyBinding;
  static create(
    root: AnimationObjectGroup,
    path: string,
    parsedPath?: ThreeTrackPath,
  ): CompositeBinding;
  static create(
    root: AnimationRoot,
    path: string,
    parsedPath?: ThreeTrackPath,
  ): PropertyBinding | CompositeBinding;
  static create(
    root: AnimationRoot,
    path: string,
    parsedPath?: ThreeTrackPath,
  ) {
    return root instanceof AnimationObjectGroup
      ? new CompositeBinding(root, path, parsedPath)
      : new PropertyBinding(root, path, parsedPath);
  }
  readonly parsedPath: ThreeTrackPath;
  readonly #channel: Channel;
  #binding?: NativeBinding;
  #lanes?: NativeBinding[];
  node: Object3D | null;
  constructor(
    readonly rootNode: Object3D,
    readonly path: string,
    _parsedPath?: ThreeTrackPath,
  ) {
    this.#channel = channel(path);
    this.parsedPath = { ...this.#channel.parsed };
    this.node = findNode(rootNode, this.#channel.parsed.nodeName);
  }
  bind() {
    if (this.#binding) return;
    const resolved = resolve(this.rootNode, this.#channel);
    this.node = resolved.node;
    this.#binding = resolved.binding;
    this.#lanes = resolved.lanes ?? [resolved.binding];
  }
  unbind() {
    this.node = null;
    this.#binding = undefined;
    this.#lanes = undefined;
  }
  /** Scalar morph lanes, or a single native property for transform and color tracks.
   * @internal
   */
  get lanes(): readonly NativeBinding[] {
    this.bind();
    return this.#lanes!;
  }
  /** Native binding, resolved on the first read or after unbinding. */
  get native(): NativeBinding {
    this.bind();
    if (this.#lanes!.length > 1)
      throw new TypeError(
        "Packed morph targets use separate scalar bindings. Read lanes instead.",
      );
    return this.#binding!;
  }
  getValue(array: Output, offset = 0) {
    const size = this.#channel.size || this.lanes.length;
    offsetOf(offset, size);
    if (!Array.isArray(array) && offset + size > array.length)
      throw new RangeError("Animation output is too short.");
    if (!this.#channel.size) {
      for (let i = 0; i < size; i++) array[offset + i] = this.lanes[i].get();
      return;
    }
    const value = this.native.get();
    if (size === 1) array[offset] = value;
    else if (Array.isArray(value))
      for (let i = 0; i < size; i++) array[offset + i] = value[i];
    else (value as Vector3 | Quaternion).toArray(array as number[], offset);
  }
  setValue(array: ArrayLike<unknown>, offset = 0) {
    if (!this.#channel.size) {
      const lanes = this.lanes;
      offsetOf(offset, lanes.length);
      const values = Array.from({ length: lanes.length }, (_, i) => {
        const value = array[offset + i];
        if (typeof value !== "number" || !Number.isFinite(Math.fround(value)))
          throw new TypeError("Expected finite morph influences.");
        return value;
      });
      lanes.forEach((binding, i) => binding.set(values[i]));
      return;
    }
    const value = unpackSample(this.#channel, array, offset);
    this.native.set(value);
  }
}

/**
 * Keep each validated binding stable through hierarchy reordering.
 * @internal
 */
export class AnimationTargets implements AnimationBindingTarget {
  readonly slots = new Map<string, PropertyBinding>();
  readonly #retained = new Map<
    string,
    { native: NativeBinding; users: number }
  >();
  retain(channels: ReadonlyMap<string, NativeBinding>) {
    let size = this.#retained.size;
    for (const key of channels.keys()) if (!this.#retained.has(key)) size++;
    checkSlots(1, size);
    for (const [key, native] of channels) {
      const slot = this.#retained.get(key);
      if (slot) slot.users++;
      else this.#retained.set(key, { native, users: 1 });
    }
  }
  release(channels: ReadonlyMap<string, NativeBinding>) {
    for (const key of channels.keys()) {
      const slot = this.#retained.get(key)!;
      if (--slot.users === 0) this.#retained.delete(key);
    }
  }
  [animationBinding](
    path: string,
    adapter?: ValueAdapter<unknown>,
  ): NativeBinding {
    const binding =
      this.#retained.get(path)?.native ?? this.slots.get(path)?.native;
    if (!binding || (adapter && binding.adapter.kind !== adapter.kind))
      throw new TypeError("Unknown or incompatible animation channel: " + path);
    return binding;
  }
}

/**
 * Validate track layout before a clip or group receives any subscriptions.
 * @internal
 */
function trackChannel(track: Track) {
  const info = channel(track.name);
  if (
    track.ValueTypeName !== info.type ||
    (info.size
      ? track.getValueSize() !== info.size
      : !(
          track.getValueSize() >= 1 &&
          track.getValueSize() <= maximumMorphChannels
        ))
  )
    throw new TypeError("Unsupported transform track: " + track.name);
  return info;
}

type Member = { target: AnimationTargets; active: boolean };
type Subscription = {
  bindings: PropertyBinding[];
  manual: boolean;
  users: number;
};
const slotKey = (path: string) => "channel[" + JSON.stringify(path) + "]";
const maxSlots = 100_000;
/**
 * Channel leases are shared by actions and direct composite bindings.
 * @internal
 */
export const retainChannels = Symbol("retainChannels");
export const releaseChannels = Symbol("releaseChannels");
function checkSlots(objects: number, paths: number) {
  if (Math.max(1, objects) * paths > maxSlots)
    throw new RangeError("Animation group exceeds 100,000 property bindings.");
}

/** A mutable animation root. Removed members keep their pose and cached channels until uncached. */
export class AnimationObjectGroup {
  readonly isAnimationObjectGroup = true;
  readonly uuid = MathUtils.generateUUID();
  readonly native = new AnimationTargetGroup();
  animations: unknown[] = [];
  readonly #members = new Map<Object3D, Member>();
  readonly #channels = new Map<string, Subscription>();
  readonly stats;
  constructor(...objects: Object3D[]) {
    this.add(...objects);
    const native = this.native,
      channels = this.#channels;
    this.stats = {
      objects: {
        get total() {
          return native.cachedSize;
        },
        get inUse() {
          return native.size;
        },
      },
      get bindingsPerObject() {
        return channels.size;
      },
    };
  }
  #refresh(channels: Iterable<[string, Subscription]> = this.#channels) {
    for (const [path, subscription] of channels) {
      const key = slotKey(path);
      subscription.bindings.length = 0;
      for (const active of [false, true])
        for (const { target, active: enabled } of this.#members.values())
          if (active === enabled)
            subscription.bindings.push(target.slots.get(key)!);
    }
  }
  add(...objects: Object3D[]) {
    const entries = new Map<Object3D, Member>();
    for (const object of objects) {
      if (!(object instanceof Object3D))
        throw new TypeError("An animation group needs Object3D members.");
      if (this.#members.get(object)?.active || entries.has(object)) continue;
      const member = this.#members.get(object) ?? {
        target: new AnimationTargets(),
        active: false,
      };
      entries.set(object, member);
    }
    checkSlots(
      this.#members.size +
        [...entries.keys()].filter((o) => !this.#members.has(o)).length,
      this.#channels.size,
    );
    for (const [object, { target }] of entries) {
      for (const path of this.#channels.keys()) {
        const key = slotKey(path);
        const binding =
          target.slots.get(key) ?? new PropertyBinding(object, path);
        binding.bind();
        target.slots.set(key, binding);
      }
    }
    this.native.add(...[...entries.values()].map((m) => m.target));
    for (const [object, member] of entries) {
      member.active = true;
      this.#members.set(object, member);
    }
    this.#refresh();
    return this;
  }
  remove(...objects: Object3D[]) {
    this.#drop(objects, false);
    return this;
  }
  uncache(...objects: Object3D[]) {
    this.#drop(objects, true);
    return this;
  }
  #drop(objects: Object3D[], uncache: boolean) {
    const targets: AnimationTargets[] = [];
    for (const object of objects) {
      const member = this.#members.get(object);
      if (!member) continue;
      member.active = false;
      targets.push(member.target);
      if (uncache) this.#members.delete(object);
    }
    if (uncache) this.native.uncache(...targets);
    else this.native.remove(...targets);
    this.#refresh();
  }
  #subscribe(path: string) {
    const existing = this.#channels.get(path);
    if (existing) return existing;
    if (!channel(path).size)
      throw new TypeError(
        "Use indexed morph channels with AnimationObjectGroup.",
      );
    checkSlots(this.#members.size, this.#channels.size + 1);
    const staged = new Map<AnimationTargets, PropertyBinding>();
    for (const [object, member] of this.#members) {
      const binding = new PropertyBinding(object, path);
      // A cached member only needs the new channel when it rejoins.
      if (member.active) binding.bind();
      staged.set(member.target, binding);
    }
    const key = slotKey(path);
    for (const [target, binding] of staged) target.slots.set(key, binding);
    const sub: Subscription = { bindings: [], manual: false, users: 0 };
    this.#channels.set(path, sub);
    this.#refresh([[path, sub]]);
    return sub;
  }
  /** Subscribe to a live list, with temporarily removed members at the front. */
  subscribe_(path: string, _parsedPath?: ThreeTrackPath) {
    const sub = this.#subscribe(path);
    sub.manual = true;
    return sub.bindings;
  }
  unsubscribe_(path: string) {
    const sub = this.#channels.get(path);
    if (sub) {
      sub.manual = false;
      this.#release(path, sub);
    }
  }
  #release(path: string, sub: Subscription) {
    if (sub.users || sub.manual) return;
    const key = slotKey(path);
    this.native.uncacheBindings(key);
    for (const member of this.#members.values())
      member.target.slots.delete(key);
    sub.bindings.length = 0;
    this.#channels.delete(path);
  }
  /**
   * Retain the union of channels for one cached action.
   * @internal
   */
  [retainChannels](paths: readonly string[]) {
    const added: string[] = [];
    let bindings: PropertyBinding[] = [];
    try {
      for (const path of paths) {
        const subscription = this.#subscribe(path);
        subscription.users++;
        bindings = subscription.bindings;
        added.push(path);
      }
      return bindings;
    } catch (error) {
      this[releaseChannels](added);
      throw error;
    }
  }
  /**
   * Release only the last cached subscriber's slots.
   * @internal
   */
  [releaseChannels](paths: readonly string[]) {
    for (const path of paths) {
      const sub = this.#channels.get(path)!;
      sub.users--;
      this.#release(path, sub);
    }
  }
}

/** A packed property view over the active members of an animation group. */
export class CompositeBinding {
  #members?: PropertyBinding[];
  constructor(
    readonly rootNode: AnimationObjectGroup,
    readonly path: string,
    _parsedPath?: ThreeTrackPath,
  ) {
    this.bind();
  }
  bind() {
    this.#members ??= this.rootNode[retainChannels]([this.path]);
  }
  unbind() {
    if (this.#members) this.rootNode[releaseChannels]([this.path]);
    this.#members = undefined;
  }
  /** Currently participating member bindings in their shared channel order. */
  get bindings() {
    this.bind();
    const members = this.#members!;
    return members.slice(members.length - this.rootNode.native.size);
  }
  getValue(array: Output, offset = 0) {
    this.bindings[0]?.getValue(array, offset);
  }
  setValue(array: ArrayLike<unknown>, offset = 0) {
    for (const binding of this.bindings) binding.setValue(array, offset);
  }
}

/**
 * Stable mixer path and binding for one validated channel.
 * @internal
 */
export function prepareTrack(root: AnimationRoot, track: Track) {
  const info = trackChannel(track);
  if (root instanceof AnimationObjectGroup) {
    if (!info.size)
      throw new TypeError(
        "Use indexed morph channels with AnimationObjectGroup.",
      );
    return { key: slotKey(track.name) };
  }
  const binding = new PropertyBinding(root, track.name);
  binding.bind();
  const base = "node" + String(binding.node!.id) + ".";
  if (info.parsed.propertyName === "morphTargetInfluences") {
    const lanes = binding.lanes;
    if (lanes.length !== track.getValueSize())
      throw new RangeError(
        "Morph track width differs from the target palette.",
      );
    const path = base + "morphTargetInfluences";
    return {
      key: lanes.length === 1 ? path + "[" + lanes[0].key + "]" : path,
      lanes,
    };
  }
  return { key: base + info.field, binding };
}

/**
 * Validate the layout of a public manual mixer's input lanes.
 * @internal
 */
export function mixerFormat(path: string, type: string, size: number): Format {
  const info = channel(path);
  if (
    info.type !== type ||
    (info.size
      ? info.size !== size
      : !(
          Number.isSafeInteger(size) &&
          size >= 1 &&
          size <= maximumMorphChannels
        ))
  )
    throw new TypeError(
      "PropertyMixer layout does not match the bound property.",
    );
  return info;
}
