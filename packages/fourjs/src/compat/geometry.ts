import {
  compressedNormalEncoding,
  markCompressedNormal,
} from "./compressed-normal.js";
import {
  BufferGeometry as NativeGeometry,
  BufferAttribute as NativeAttribute,
  type AttributeSize,
  type GeometryIndexArray,
  type WebglBufferUsage,
  computeMorphBoundingBox,
  computeMorphBoundingSphere,
  computeTangents,
  curveTubeGeometry,
  edgesGeometry,
  setWebglGeometryUsage,
  wireframeGeometry,
} from "@fourjs/geometry";
import {
  Matrix3,
  Matrix4,
  type PathFrames,
  type Quaternion,
  type Vector3 as Point3,
} from "@fourjs/math";
import { parseObjectGeometry } from "../three-primitive.js";
import { reserve, segments } from "../three-primitive-surface.js";
import { curvePath } from "../three-tube.js";
import { Curve } from "./curves.js";
import { EventDispatcher } from "./events.js";
import {
  checkMorphExpansion,
  maximumMorphChannels,
  prepareMorphs,
  copyMorphs,
  type MorphAttributes,
} from "./morph-targets.js";
import { MathUtils, Sphere, Box3, Vector3 } from "./math.js";

import {
  BufferAttribute,
  Float16BufferAttribute,
  InstancedBufferAttribute,
  type PackedAttribute,
} from "./attributes.js";
import {
  InterleavedBufferAttribute,
  type InterleavedCopies,
  type InterleavedJSON,
} from "./interleaved.js";
import {
  GLBufferAttribute,
  glFields,
  requireReadableFields,
} from "./gl-buffer-attribute.js";
export { GLBufferAttribute };
export * from "./attributes.js";
export * from "./interleaved.js";

/** Supported packed and strided fields for mesh editing and native rendering. */
export type GeometryAttribute = PackedAttribute | InterleavedBufferAttribute;

type Input = GeometryAttribute | GLBufferAttribute;
const streams = {
  position: 3,
  normal: 3,
  uv: 2,
  uv1: 2,
  tangent: 4,
  skinIndex: 4,
  skinWeight: 4,
  color: 4,
} as const;
type Fields = Record<string, Input> &
  Record<keyof typeof streams, GeometryAttribute>;
function checkIndex(value: BufferAttribute | null) {
  if (
    value &&
    (!(value instanceof NativeAttribute) ||
      value.itemSize !== 1 ||
      value.normalized ||
      value.rate !== "vertex" ||
      value instanceof Float16BufferAttribute ||
      !(
        value.array instanceof Uint8Array ||
        value.array instanceof Uint32Array ||
        value.array instanceof Uint16Array
      ))
  )
    throw new TypeError("Expected a packed unsigned index.");
}
function checkField(name: string, attribute: Input, geometry?: BufferGeometry) {
  if (attribute instanceof GLBufferAttribute && Object.hasOwn(streams, name))
    throw new TypeError(
      "GLBufferAttribute requires a named custom input. Standard geometry streams require CPU access.",
    );
  if (
    Object.hasOwn(streams, name)
      ? (attribute.itemSize !== streams[name as keyof typeof streams] &&
          !(name === "color" && attribute.itemSize === 3) &&
          !(
            name === "normal" &&
            attribute.itemSize === 2 &&
            geometry !== undefined &&
            compressedNormalEncoding(geometry) !== undefined
          )) ||
        attribute.rate !== "vertex"
      : !NativeAttribute.acceptsName(name)
  )
    throw new TypeError(
      "Expected xyz, uv, xyzw tangent, four skin influences, RGB or RGBA vertex data, or a valid named shader input.",
    );
}
// The compatibility API accepts integer-valued float indices as well as
// packed integers. Validate before narrowing into the native joint stream.
function joints(attribute: GeometryAttribute) {
  if (attribute.normalized)
    throw new TypeError("Skin indices cannot be normalized.");
  if (
    attribute.array instanceof Uint16Array &&
    !(attribute instanceof InterleavedBufferAttribute) &&
    !(attribute instanceof Float16BufferAttribute)
  )
    return attribute.array;
  const values = attribute.toFloat32();
  return Uint16Array.from(values, (value) => {
    if (!Number.isInteger(value) || value < 0 || value > 65535)
      throw new RangeError("Expected a uint16 joint index.");
    return value;
  });
}

function rgba(stream?: GeometryAttribute) {
  if (!stream || stream.itemSize === 4) return stream?.toFloat32();
  const result = new Float32Array(stream.count * 4);
  for (let i = 0; i < stream.count; i++) {
    result[4 * i] = stream.getX(i);
    result[4 * i + 1] = stream.getY(i);
    result[4 * i + 2] = stream.getZ(i);
    result[4 * i + 3] = 1;
  }
  return result;
}
let nextId = 0;

/** A native buffer with Three-style attribute access and lazy stream replacement. */
export class BufferGeometry extends EventDispatcher {
  readonly isBufferGeometry = true;
  readonly id = nextId++;
  uuid = MathUtils.generateUUID();
  type = "BufferGeometry";
  name = "";
  userData: Record<string, unknown> = {};
  parameters: Record<string, unknown> = {};
  attributes = Object.create(null) as Fields;
  morphAttributes: MorphAttributes = {};
  morphTargetsRelative = false;
  index: BufferAttribute | null = null;
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  #baked = false;
  #publishedMorphs = false;
  #native: NativeGeometry;
  #mode: NativeGeometry["mode"];
  #versions = new Map<
    GeometryAttribute,
    {
      version: number;
      array: GeometryAttribute["array"];
      webglUsage?: WebglBufferUsage;
    }
  >();
  #changed = false;
  #wireframe?: NativeGeometry;
  #wireframeVersion = -1;
  constructor(source?: NativeGeometry) {
    super();
    const native =
      source ?? new NativeGeometry({ positions: new Float32Array() });
    this.#native = native;
    this.#mode = native.mode;
    if (source) this.#read(native);
  }
  #authoredMorphs() {
    return !!(
      this.morphAttributes.position?.length ||
      this.morphAttributes.normal?.length
    );
  }
  // A native mesh can have target normals without base normals and sparse
  // tangent channels. Keep these absolute targets out of the editable palette.
  #nativeMorphs() {
    const g = this.#native;
    return (
      !this.#publishedMorphs &&
      !this.#authoredMorphs() &&
      !!(
        g.positions1 ||
        g.normals1 ||
        g.tangents1 ||
        g.extraMorphTargets?.length
      )
    );
  }
  #read(g: NativeGeometry) {
    this.attributes = Object.create(null) as Fields;
    const usage = g.webglUsage;
    const stream = (
      array: Float32Array,
      size: AttributeSize,
      hint: WebglBufferUsage | undefined,
    ) => new BufferAttribute(array, size, false, "vertex", hint);
    this.attributes.position = stream(g.positions, 3, usage?.positions);
    if (g.normals)
      this.attributes.normal = stream(g.normals, 3, usage?.normals);
    if (g.uvs) this.attributes.uv = stream(g.uvs, 2, usage?.uvs);
    if (g.uvs1) this.attributes.uv1 = stream(g.uvs1, 2, usage?.uvs);
    if (g.tangents)
      this.attributes.tangent = stream(g.tangents, 4, usage?.tangents);
    if (g.joints)
      this.attributes.skinIndex = new BufferAttribute(
        g.joints,
        4,
        false,
        "vertex",
        usage?.joints,
      );
    if (g.weights)
      this.attributes.skinWeight = stream(g.weights, 4, usage?.weights);
    if (g.colors) this.attributes.color = stream(g.colors, 4, usage?.colors);
    for (const [key, attr] of g.attributes?.entries() ?? []) {
      // A custom native input cannot shadow an existing standard stream.
      if (Object.hasOwn(this.attributes, key)) continue;
      this.attributes[key] = attr.isFloat16BufferAttribute
        ? new Float16BufferAttribute(
            attr.array,
            attr.itemSize,
            attr.normalized,
            attr.rate,
            attr.webglUsage,
          )
        : attr.rate === "instance"
          ? new InstancedBufferAttribute(
              attr.array,
              attr.itemSize,
              attr.normalized,
              1,
              attr.webglUsage,
            )
          : new BufferAttribute(
              attr.array,
              attr.itemSize,
              attr.normalized,
              attr.rate,
              attr.webglUsage,
            );
    }
    this.index = g.indices
      ? new BufferAttribute(g.indices, 1, false, "vertex", usage?.indices)
      : null;
    this.#remember();
  }
  #remember() {
    this.#versions.clear();
    glFields.delete(this);
    const attributes = Object.entries(this.attributes);
    if (this.index) attributes.push(["", this.index]);
    for (const [name, a] of attributes) {
      if (a instanceof GLBufferAttribute) {
        let fields = glFields.get(this);
        if (!fields)
          glFields.set(this, (fields = new Map<string, GLBufferAttribute>()));
        fields.set(name, a);
        continue;
      }
      this.#versions.set(a, {
        version: a.version,
        array: a.array,
        webglUsage: a.webglUsage,
      });
    }
    this.#changed = false;
  }
  #replace(next: NativeGeometry) {
    this.#wireframe?.dispose();
    this.#wireframe = undefined;
    this.#native.dispose();
    this.#native = next;
    this.#publishedMorphs = false;
  }
  /** Topology supplied by the author before incomplete edits are staged as point data. */
  get authoredMode() {
    return this.#mode;
  }
  get native(): NativeGeometry {
    return this.#syncNative();
  }
  #syncNative(): NativeGeometry {
    if (this.#changed) {
      // copy() can replace the declaration of an already attached attribute.
      checkIndex(this.index);
      for (const [key, field] of Object.entries(this.attributes))
        checkField(key, field, this);
      const {
        position,
        normal,
        uv,
        uv1,
        tangent,
        color,
        skinIndex,
        skinWeight,
      } = this.attributes;
      const count = this.index?.count ?? position?.count ?? 0;
      const size =
        this.#mode === "triangles" ? 3 : this.#mode === "lines" ? 2 : 1;
      const next = new NativeGeometry({
        positions: position?.toFloat32() ?? new Float32Array(),
        ...(this.#nativeMorphs() && {
          positions1: this.#native.positions1,
          normals1: this.#native.normals1,
          tangents1: this.#native.tangents1,
          extraMorphTargets: this.#native.extraMorphTargets,
        }),
        normals: normal?.toFloat32(),
        uvs: uv?.toFloat32(),
        uvs1: uv1?.toFloat32(),
        tangents: tangent?.toFloat32(),
        colors: rgba(color),
        joints: skinIndex && joints(skinIndex),
        weights: skinWeight?.toFloat32(),
        indices:
          this.index?.array instanceof Uint8Array
            ? Uint16Array.from(this.index.array)
            : (this.index?.array as GeometryIndexArray | undefined),
        // A compatibility buffer has no topology of its own. Keep unaligned
        // streams intact for lines and points until a draw supplies its mode.
        mode: count % size === 0 ? this.#mode : "points",
      });
      const usage = {
        positions: position?.webglUsage,
        normals: normal?.webglUsage,
        // Both UV sets use the same native allocation.
        uvs: uv?.webglUsage ?? uv1?.webglUsage,
        tangents: tangent?.webglUsage,
        colors: color?.webglUsage,
        joints: skinIndex?.webglUsage,
        weights: skinWeight?.webglUsage,
        indices: this.index?.webglUsage,
      };
      if (Object.values(usage).some((hint) => hint !== undefined))
        setWebglGeometryUsage(next, usage);
      try {
        for (const [key, attribute] of Object.entries(this.attributes))
          if (attribute instanceof GLBufferAttribute) {
            if (attribute.count !== next.vertexCount)
              throw new RangeError(
                "GLBufferAttribute count must match the position stream.",
              );
          } else if (!Object.hasOwn(streams, key))
            next.setAttribute(key, attribute.native);
      } catch (error) {
        next.dispose();
        throw error;
      }
      for (const g of this.groups)
        next.addGroup(g.start, g.count, g.materialIndex);
      next.setDrawRange(this.drawRange.start, this.drawRange.count);
      if (this.drawRange.instanceCount !== undefined)
        next.drawRange.instanceCount = this.drawRange.instanceCount;
      this.#replace(next);
      this.#remember();
    } else {
      for (const [a, prior] of this.#versions) {
        if (a.array !== prior.array || a.webglUsage !== prior.webglUsage) {
          this.#changed = true;
          return this.native;
        }
        if (a.version !== prior.version) {
          // Packed built-ins expand to binary32 and byte indices widen
          // to 16 bits. Keep those derived arrays current between draws.
          const g = this.#native;
          if (a === this.attributes.position && a.array !== g.positions)
            g.positions.set(a.toFloat32());
          if (a === this.attributes.normal && a.array !== g.normals)
            g.normals!.set(a.toFloat32());
          if (a === this.attributes.uv && a.array !== g.uvs)
            g.uvs!.set(a.toFloat32());
          // An older wrapped geometry can have only a named input here.
          if (a === this.attributes.uv1 && a.array !== g.uvs1)
            g.uvs1?.set(a.toFloat32());
          if (a === this.attributes.tangent && a.array !== g.tangents)
            g.tangents?.set(a.toFloat32());
          if (a === this.attributes.color && a.array !== g.colors)
            g.colors!.set(rgba(a)!);
          if (a === this.attributes.skinIndex && a.array !== g.joints)
            g.joints!.set(joints(a));
          if (a === this.attributes.skinWeight && a.array !== g.weights)
            g.weights!.set(a.toFloat32());
          if (a === this.index && a.array !== g.indices)
            g.indices!.set(a.array);
          if (a instanceof Float16BufferAttribute) {
            for (const [key, src] of Object.entries(this.attributes)) {
              if (src === a && !Object.hasOwn(streams, key)) {
                const current = g.getAttribute(key)!;
                if (current !== a) {
                  current.array.set(a.array);
                  current.markDirty();
                }
              }
            }
          }
          if (a instanceof InstancedBufferAttribute) a.syncInstances();
          this.#native.markDirty();
          prior.version = a.version;
        }
      }
    }
    // Only the wrapper that published an editable palette may clear it.
    // Reading a native source from a second wrapper must be side-effect free.
    const authored = this.#authoredMorphs();
    if (authored || this.#publishedMorphs) {
      prepareMorphs(
        this.#native,
        this.morphAttributes,
        this.morphTargetsRelative,
      );
      this.#publishedMorphs = authored;
    }
    return this.#native;
  }
  /** Cache a single edge stream for all wireframe instances until the next edit. */
  wireframe() {
    const source = this.native;
    if (!this.#wireframe || this.#wireframeVersion !== source.version) {
      const next = wireframeGeometry(source);
      this.#wireframe?.dispose();
      this.#wireframe = next;
      this.#wireframeVersion = source.version;
    }
    if (source.drawRange.instanceCount !== undefined)
      this.#wireframe.drawRange.instanceCount = source.drawRange.instanceCount;
    return this.#wireframe;
  }
  get groups() {
    return this.#native.groups;
  }
  get drawRange() {
    return this.#native.drawRange;
  }
  setDrawRange(start: number, count: number) {
    this.#native.setDrawRange(start, count);
  }
  addGroup(start: number, count: number, materialIndex = 0) {
    this.#native.addGroup(start, count, materialIndex);
  }
  clearGroups() {
    this.#native.clearGroups();
  }
  getIndex() {
    return this.index;
  }
  setIndex(value: number[] | BufferAttribute | null) {
    if (Array.isArray(value)) {
      if (
        value.some((n) => !Number.isSafeInteger(n) || n < 0 || n > 0xffffffff)
      )
        throw new RangeError("Expected unsigned indices.");
      const Type = value.some((n) => n >= 65535) ? Uint32Array : Uint16Array;
      value = new BufferAttribute(new Type(value), 1);
    }
    checkIndex(value);
    this.index = value;
    this.#changed = true;
    return this;
  }
  /** Set XYZ positions from spatial or planar points, preserving existing storage. */
  setFromPoints(points: readonly { x: number; y: number; z?: number }[]): this {
    const current = this.attributes.position;
    const position =
      current ?? new BufferAttribute(new Float32Array(points.length * 3), 3);
    for (let i = 0; i < Math.min(position.count, points.length); i++) {
      const point = points[i];
      position.setXYZ(i, point.x, point.y, point.z ?? 0);
    }
    if (current) {
      current.needsUpdate = true;
      this.#refreshBounds();
    } else this.setAttribute("position", position);
    return this;
  }
  getAttribute(name: keyof typeof streams): GeometryAttribute;
  getAttribute(name: string): Input;
  getAttribute(name: string) {
    return this.attributes[name];
  }
  hasAttribute(name: string) {
    return Object.hasOwn(this.attributes, name);
  }
  setAttribute(name: string, attribute: Input) {
    if (name === "normal") markCompressedNormal(this, undefined);
    checkField(name, attribute, this);
    if (name === "position") this.boundingBox = this.boundingSphere = null;
    this.attributes[name] = attribute;
    this.#changed = true;
    return this;
  }
  deleteAttribute(name: string) {
    if (name === "position") this.boundingBox = this.boundingSphere = null;
    delete this.attributes[name];
    this.#changed = true;
    return this;
  }
  #refreshBounds() {
    if (this.boundingBox) this.computeBoundingBox();
    if (this.boundingSphere) this.computeBoundingSphere();
  }
  /** Bake the base streams in place. Keep morph attributes in their authored coordinate space. */
  applyMatrix4(matrix: Matrix4): this {
    if (!matrix.elements.every(Number.isFinite))
      throw new RangeError("Expected a finite transform.");
    const normalMatrix = new Matrix3().getNormalMatrix(matrix);
    const point = new Vector3();
    // Stage just the affected fields. A failed perspective divide must not
    // leave part of a mesh transformed or dirty a shared interleaved buffer.
    const writes: { field: GeometryAttribute; data: PackedAttribute }[] = [];
    for (const name of ["position", "normal", "tangent"] as const) {
      const field = this.attributes[name];
      if (!field) continue;
      checkField(name, field, this);
      const data = field.clone();
      for (let i = 0; i < field.count; i++) {
        point.fromBufferAttribute(field, i);
        if (name === "position") point.applyMatrix4(matrix);
        else if (name === "normal")
          point.applyMatrix3(normalMatrix).normalize();
        else point.transformDirection(matrix).normalize();
        if (
          !Number.isFinite(Math.fround(point.x)) ||
          !Number.isFinite(Math.fround(point.y)) ||
          !Number.isFinite(Math.fround(point.z))
        )
          throw new RangeError(
            "Transformed coordinates must fit finite Float32 storage.",
          );
        data.setXYZ(i, point.x, point.y, point.z);
      }
      writes.push({ field, data });
    }
    for (const { field, data } of writes) {
      if (field instanceof InterleavedBufferAttribute) {
        const { itemSize, offset, array } = field;
        for (let i = 0; i < field.count; i++)
          for (let c = 0; c < 3; c++)
            array[i * field.data.stride + offset + c] =
              data.array[i * itemSize + c];
        field.data.native.markDirty();
      } else {
        field.array.set(data.array);
        field.markDirty();
      }
    }
    this.#baked = true;
    // Publish in-place edits to any native geometry already held by a mesh.
    if (!this.#changed) this.#syncNative();
    this.#refreshBounds();
    return this;
  }
  /** Apply a unit quaternion about the local origin. */
  applyQuaternion(rotation: Quaternion): this {
    return this.applyMatrix4(
      new Matrix4().makeRotationFromQuaternion(rotation),
    );
  }
  /** Rotate around local X by an angle in radians. */
  rotateX(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationX(angle));
  }
  /** Rotate around local Y by an angle in radians. */
  rotateY(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationY(angle));
  }
  /** Rotate around local Z by an angle in radians. */
  rotateZ(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationZ(angle));
  }
  /** Move the base vertices without translating normals or tangent directions. */
  translate(x: number, y: number, z: number): this {
    return this.applyMatrix4(new Matrix4().makeTranslation(x, y, z));
  }
  /** Scale about the origin and transform normals by the inverse transpose. */
  scale(x: number, y: number, z: number): this {
    return this.applyMatrix4(new Matrix4().makeScale(x, y, z));
  }
  /** Rotate the positive Z axis toward a target, with positive Y up. */
  lookAt(target: Point3): this {
    return this.applyMatrix4(
      new Matrix4().lookAt(target, new Vector3(), new Vector3(0, 1, 0)),
    );
  }
  /** Translate by the negative midpoint of the local bounding box. */
  center(): this {
    this.computeBoundingBox();
    const c = this.boundingBox!.getCenter(new Vector3());
    return this.translate(-c.x, -c.y, -c.z);
  }
  #bounds() {
    const position = this.attributes.position;
    const box = new Box3();
    const targets = this.morphAttributes.position ?? [];
    if (!position) return box;
    if (targets.length > maximumMorphChannels)
      throw new RangeError("Too many morph targets for bounds.");
    checkMorphExpansion(this.morphAttributes, position.count);
    box.setFromBufferAttribute(position);
    const extent = new Box3();
    const offset = new Vector3();
    for (const target of targets) {
      if (
        !target ||
        target.itemSize !== 3 ||
        target.count !== position.count ||
        target.rate !== "vertex"
      )
        throw new RangeError("Expected one XYZ tuple per morph vertex.");
      extent.setFromBufferAttribute(target);
      if (this.morphTargetsRelative) {
        // A relative channel contributes only its negative and positive
        // excursions. Multiple channels can act at once.
        box.min.add(extent.min.min(offset));
        box.max.add(extent.max.max(offset));
      } else box.union(extent);
    }
    if (
      position.count &&
      (!Number.isFinite(box.min.lengthSq()) ||
        !Number.isFinite(box.max.lengthSq()))
    )
      throw new RangeError("Expected finite vertex and morph positions.");
    return box;
  }
  /** Enclose the base stream and position morph targets, including CPU palettes. */
  computeBoundingBox(): void {
    if (this.#nativeMorphs()) {
      computeMorphBoundingBox(this.native, (this.boundingBox ??= new Box3()));
      return;
    }
    const box = this.#bounds();
    (this.boundingBox ??= new Box3()).copy(box);
  }
  /** Measure the furthest authored vertex from the morph-aware box midpoint. */
  computeBoundingSphere(): void {
    if (this.#nativeMorphs()) {
      computeMorphBoundingSphere(
        this.native,
        (this.boundingSphere ??= new Sphere()),
      );
      return;
    }
    const center = this.#bounds().getCenter(new Vector3());
    const sphere = (this.boundingSphere ??= new Sphere());
    const position = this.attributes.position;
    if (!position) {
      sphere.makeEmpty();
      return;
    }
    const vertex = new Vector3(),
      base = new Vector3();
    let radiusSq = 0;
    const measure = (field: GeometryAttribute, relative: boolean) => {
      for (let i = 0; i < field.count; i++) {
        vertex.fromBufferAttribute(field, i);
        if (relative) vertex.add(base.fromBufferAttribute(position, i));
        radiusSq = Math.max(radiusSq, vertex.distanceToSquared(center));
      }
    };
    measure(position, false);
    for (const target of this.morphAttributes.position ?? [])
      measure(target, this.morphTargetsRelative);
    sphere.center.copy(center);
    sphere.radius = Math.sqrt(radiusSq);
  }
  /** Compute XYZW tangent frames from UV gradients, normals and triangle groups. */
  computeTangents(): void {
    const source = this.native;
    const values = computeTangents(source);
    const field = this.attributes.tangent;
    if (!field) {
      source.tangents = values;
      this.attributes.tangent = new BufferAttribute(values, 4);
      this.#remember();
    } else {
      for (let i = 0; i < field.count; i++)
        field.setXYZW(
          i,
          values[4 * i],
          values[4 * i + 1],
          values[4 * i + 2],
          values[4 * i + 3],
        );
      this.#syncNative();
    }
    this.#baked = true;
  }
  #publishNormals() {
    const values = this.#native.normals;
    if (!values) return;
    const { normal } = this.attributes;
    if (!normal) this.attributes.normal = new BufferAttribute(values, 3);
    else if (normal.array === values) normal.needsUpdate = true;
    else {
      for (let i = 0; i < normal.count; i++)
        normal.setXYZ(i, values[3 * i], values[3 * i + 1], values[3 * i + 2]);
      values.set(normal.toFloat32());
    }
    this.#remember();
  }
  computeVertexNormals() {
    this.native.computeVertexNormals();
    this.#publishNormals();
  }
  normalizeNormals() {
    this.native.normalizeNormals();
    this.#publishNormals();
  }
  #copyAttributes(source: BufferGeometry, order?: GeometryIndexArray) {
    if (!source.attributes.position) this.deleteAttribute("position");
    const copies: InterleavedCopies = {};
    for (const [key, src] of Object.entries(source.attributes)) {
      if (src instanceof GLBufferAttribute) {
        this.attributes[key] = src.clone();
        continue;
      }
      const attr =
        src instanceof InterleavedBufferAttribute
          ? order && src.rate === "vertex"
            ? src.clone().clone(order)
            : src.clone(copies)
          : src.clone(order);
      this.attributes[key] = attr;
      if (!Object.hasOwn(streams, key))
        this.#native.setAttribute(key, attr.native);
    }
    if (!order && source.index) this.index = source.index.clone();
    this.morphTargetsRelative = source.morphTargetsRelative;
    this.morphAttributes = copyMorphs(source.morphAttributes, order);
    this.#remember();
  }
  toNonIndexed(): BufferGeometry {
    if (!this.index) return this;
    requireReadableFields(this);
    checkMorphExpansion(this.morphAttributes, this.index.count);
    const data = this.native.toNonIndexed();
    const expanded =
      this instanceof InstancedBufferGeometry
        ? new InstancedBufferGeometry(data)
        : new BufferGeometry(data);
    expanded.#copyAttributes(this, this.native.indices);
    return expanded;
  }
  copy(source: BufferGeometry): this {
    const next = source.native.clone();
    this.#mode = source.#mode;
    this.#replace(next);
    this.#read(next);
    this.#copyAttributes(source);
    const encoded = compressedNormalEncoding(source);
    if (encoded) markCompressedNormal(this, encoded);
    else markCompressedNormal(this, undefined);
    this.boundingBox = source.boundingBox?.clone() ?? null;
    this.boundingSphere = source.boundingSphere?.clone() ?? null;
    this.#baked = source.#baked;
    this.name = source.name;
    this.userData = source.userData;
    this.parameters = { ...source.parameters };
    return this;
  }
  clone(): this {
    const Constructor = this.constructor as new () => this;
    return new Constructor().copy(this);
  }
  /** Preserve constructor parameters for reloading or emit editable buffer streams. */
  toJSON(): Record<string, unknown> {
    requireReadableFields(this);
    if (this.#authoredMorphs() || this.#nativeMorphs())
      throw new TypeError(
        "Morph palettes require a model format that retains morph targets.",
      );
    const result: Record<string, unknown> = {
      metadata: {
        version: 4.7,
        type: "BufferGeometry",
        generator: "BufferGeometry.toJSON",
      },
      uuid: this.uuid,
      type: this.type,
      name: this.name,
    };
    if (Object.keys(this.userData).length) result.userData = this.userData;
    // Primitive constructors cannot reproduce baked edits or joint assignments.
    // Keep the resource UUID and serialize the actual vertex streams instead.
    if (this.#baked || this.attributes.skinIndex || this.attributes.skinWeight)
      result.type = "BufferGeometry";
    else if (
      this.type !== "BufferGeometry" &&
      !(this instanceof InstancedBufferGeometry)
    )
      return { ...result, ...this.parameters };

    const tables: InterleavedJSON = {};
    result.data = {
      attributes: Object.fromEntries(
        Object.entries(this.attributes).map(([name, a]) => [
          name,
          a instanceof InterleavedBufferAttribute
            ? a.toJSON(tables)
            : a.toJSON(),
        ]),
      ),
      ...tables,
      ...(this.index
        ? {
            index: {
              type: this.index.array.constructor.name,
              array: Array.from(this.index.array),
            },
          }
        : {}),
      ...(this.boundingSphere
        ? { boundingSphere: this.boundingSphere.toJSON() }
        : {}),
      ...(this.groups.length
        ? { groups: this.groups.map((g) => ({ ...g })) }
        : {}),
    };
    return result;
  }
  dispose() {
    this.#wireframe?.dispose();
    this.#native.dispose();
    this.dispatchEvent({ type: "dispose" });
  }
}

/**
 * Repeats the same topology with per-instance shader inputs. The native
 * draw range carries the authored limit, and each shader caps its draw at
 * the shortest active instance stream after expanding tuple divisors.
 */
export class InstancedBufferGeometry extends BufferGeometry {
  readonly isInstancedBufferGeometry = true;
  override type = "InstancedBufferGeometry";

  constructor(source?: NativeGeometry) {
    super(source);
    this.instanceCount = source?.drawRange.instanceCount ?? Infinity;
  }

  /** Infinity selects the available capacity. Zero pauses the draw. */
  get instanceCount(): number {
    return this.drawRange.instanceCount ?? Infinity;
  }
  set instanceCount(value: number) {
    if (
      value !== Infinity &&
      (!Number.isSafeInteger(value) || value < 0 || value > 1_048_576)
    )
      throw new RangeError(
        "Instance count must be Infinity or an integer from 0 through 1048576.",
      );
    this.drawRange.instanceCount = value;
  }

  override toNonIndexed(): InstancedBufferGeometry {
    return super.toNonIndexed() as InstancedBufferGeometry;
  }

  override copy(source: BufferGeometry): this {
    if (source === this) return this;
    super.copy(source);
    this.instanceCount = source.drawRange.instanceCount ?? Infinity;
    this.parameters = {};
    return this;
  }

  override toJSON(): Record<string, unknown> {
    return {
      ...super.toJSON(),
      type: this.type,
      isInstancedBufferGeometry: true,
      instanceCount: this.instanceCount,
    };
  }
}

/** A parametric primitive can be built from positional arguments or a Three JSON record. */
export interface PrimitiveConstructor<Args extends unknown[]> {
  new (...args: Partial<Args>): BufferGeometry;
  fromJSON(record: Record<string, unknown>): BufferGeometry;
}
const tau = 2 * Math.PI;
function primitive<Args extends unknown[]>(
  type: string,
  keys: { [K in keyof Args]: string },
  ...defaults: Args
): PrimitiveConstructor<Args> {
  return class extends BufferGeometry {
    constructor(...args: Partial<Args>) {
      const parameters = Object.fromEntries(
        keys.map((key, i) => [
          key,
          args[i] === undefined ? defaults[i] : args[i],
        ]),
      );
      super(parseObjectGeometry({ type, ...parameters }).geometry);
      this.type = type;
      this.parameters = parameters;
    }
    static fromJSON(record: Record<string, unknown>) {
      return new this(...(keys.map((k) => record[k]) as Partial<Args>));
    }
  };
}
/** Six independent faces in Object JSON order. */
export class BoxGeometry extends primitive(
  "BoxGeometry",
  [
    "width",
    "height",
    "depth",
    "widthSegments",
    "heightSegments",
    "depthSegments",
  ],
  1,
  1,
  1,
  1,
  1,
  1,
) {}
/** A rectangle in the XY plane. */
export class PlaneGeometry extends primitive(
  "PlaneGeometry",
  ["width", "height", "widthSegments", "heightSegments"],
  1,
  1,
  1,
  1,
) {}
/** A circular or sector fan. */
export class CircleGeometry extends primitive(
  "CircleGeometry",
  ["radius", "segments", "thetaStart", "thetaLength"],
  1,
  32,
  0,
  tau,
) {}
/** A sphere with configurable longitude and polar bounds. */
export class SphereGeometry extends primitive(
  "SphereGeometry",
  [
    "radius",
    "widthSegments",
    "heightSegments",
    "phiStart",
    "phiLength",
    "thetaStart",
    "thetaLength",
  ],
  1,
  32,
  16,
  0,
  tau,
  0,
  Math.PI,
) {}
/** An annulus with radial and angular divisions. */
export class RingGeometry extends primitive(
  "RingGeometry",
  [
    "innerRadius",
    "outerRadius",
    "thetaSegments",
    "phiSegments",
    "thetaStart",
    "thetaLength",
  ],
  0.5,
  1,
  32,
  1,
  0,
  tau,
) {}
/** A tapered cylinder. */
export class CylinderGeometry extends primitive(
  "CylinderGeometry",
  [
    "radiusTop",
    "radiusBottom",
    "height",
    "radialSegments",
    "heightSegments",
    "openEnded",
    "thetaStart",
    "thetaLength",
  ],
  1,
  1,
  1,
  32,
  1,
  false,
  0,
  tau,
) {}
/** A cylinder with a point at the top. */
export class ConeGeometry extends primitive(
  "ConeGeometry",
  [
    "radius",
    "height",
    "radialSegments",
    "heightSegments",
    "openEnded",
    "thetaStart",
    "thetaLength",
  ],
  1,
  1,
  32,
  1,
  false,
  0,
  tau,
) {}
/** A capsule swept along the Y axis. */
export class CapsuleGeometry extends primitive(
  "CapsuleGeometry",
  ["radius", "height", "capSegments", "radialSegments", "heightSegments"],
  1,
  1,
  4,
  8,
  1,
) {}
/** Revolve a profile about the Y axis. */
export class LatheGeometry extends primitive(
  "LatheGeometry",
  ["points", "segments", "phiStart", "phiLength"],
  [
    { x: 0, y: -0.5 },
    { x: 0.5, y: 0 },
    { x: 0, y: 0.5 },
  ],
  12,
  0,
  tau,
) {}
/** A toroidal surface with optional angular bounds. */
export class TorusGeometry extends primitive(
  "TorusGeometry",
  [
    "radius",
    "tube",
    "radialSegments",
    "tubularSegments",
    "arc",
    "thetaStart",
    "thetaLength",
  ],
  1,
  0.4,
  12,
  48,
  tau,
  0,
  tau,
) {}
/** Tube swept around a torus knot. */
export class TorusKnotGeometry extends primitive(
  "TorusKnotGeometry",
  ["radius", "tube", "tubularSegments", "radialSegments", "p", "q"],
  1,
  0.4,
  64,
  8,
  2,
  3,
) {}
/** A subdivided tetrahedron. */
export class TetrahedronGeometry extends primitive(
  "TetrahedronGeometry",
  ["radius", "detail"],
  1,
  0,
) {}
/** A subdivided octahedron. */
export class OctahedronGeometry extends primitive(
  "OctahedronGeometry",
  ["radius", "detail"],
  1,
  0,
) {}
/** A subdivided dodecahedron. */
export class DodecahedronGeometry extends primitive(
  "DodecahedronGeometry",
  ["radius", "detail"],
  1,
  0,
) {}
/** A subdivided icosahedron. */
export class IcosahedronGeometry extends primitive(
  "IcosahedronGeometry",
  ["radius", "detail"],
  1,
  0,
) {}
/** Distinct edges with coincident positions welded. */
export class WireframeGeometry extends BufferGeometry {
  constructor(geometry?: BufferGeometry) {
    super(geometry ? wireframeGeometry(geometry.native) : undefined);
    this.type = "WireframeGeometry";
    this.parameters = { geometry };
  }
}
/** Boundary and crease edges with an angular threshold in degrees. */
export class EdgesGeometry extends BufferGeometry {
  constructor(geometry?: BufferGeometry, thresholdAngle = 1) {
    super(
      geometry
        ? edgesGeometry(geometry.native, (thresholdAngle * Math.PI) / 180)
        : undefined,
    );
    this.type = "EdgesGeometry";
    this.parameters = { geometry, thresholdAngle };
  }
}

/** A flat or subdivided triangular solid. */
export class PolyhedronGeometry extends primitive(
  "PolyhedronGeometry",
  ["vertices", "indices", "radius", "detail"],
  [] as number[],
  [] as number[],
  1,
  0,
) {}

const tubePathTypes = new Set([
  "LineCurve3",
  "QuadraticBezierCurve3",
  "CubicBezierCurve3",
  "CatmullRomCurve3",
  "CurvePath",
]);
function frameVectors(values: PathFrames["tangents"]) {
  return values.map((v) => new Vector3().copy(v));
}

/** Sweep a circle along a spatial curve. Standard paths retain their editable
 * JSON records. A custom Curve subclass is saved as a baked BufferGeometry,
 * since an Object JSON document cannot restore its sampling code. */
export class TubeGeometry extends BufferGeometry {
  /** Unit tangents at the tube rings, including both ends. */
  tangents: Vector3[];
  /** Transported normal directions used to orient each ring. */
  normals: Vector3[];
  /** Directions perpendicular to the corresponding normal and tangent. */
  binormals: Vector3[];

  constructor(
    path: Record<string, unknown> | { toJSON(): Record<string, unknown> } = {
      type: "QuadraticBezierCurve3",
      v0: [-1, -1, 0],
      v1: [-1, 1, 0],
      v2: [1, 1, 0],
    },
    tubularSegments = 64,
    radius = 1,
    radialSegments = 8,
    closed = false,
  ) {
    const params = { tubularSegments, radius, radialSegments, closed };
    const rows = segments(params, "tubularSegments", 64);
    const cols = segments(params, "radialSegments", 8);
    reserve((rows + 1) * (cols + 1));
    // Only directly authored Curve instances can supply custom sampling code.
    // Ordinary scene records always go through the bounded native reader.
    let source: Curve<Vector3> | Record<string, unknown>;
    if (path instanceof Curve && !tubePathTypes.has(path.type)) {
      source = path as Curve<Vector3>;
    } else {
      source =
        typeof path.toJSON === "function"
          ? (path as { toJSON(): Record<string, unknown> }).toJSON()
          : path;
    }
    const sampler = source instanceof Curve ? source : curvePath(source);
    let frames!: PathFrames;
    super(
      curveTubeGeometry(sampler, {
        tubularSegments: rows,
        radialSegments: cols,
        radius,
        closed: closed === true,
        onFrames(value) {
          frames = value;
        },
      }),
    );
    this.type = "TubeGeometry";
    this.parameters = { path: source, ...params };
    this.tangents = frameVectors(frames.tangents);
    this.normals = frameVectors(frames.normals);
    this.binormals = frameVectors(frames.binormals);
  }
  override copy(source: TubeGeometry): this {
    super.copy(source);
    this.tangents = frameVectors(source.tangents);
    this.normals = frameVectors(source.normals);
    this.binormals = frameVectors(source.binormals);
    return this;
  }
  override toJSON(): Record<string, unknown> {
    if (!(this.parameters.path instanceof Curve)) return super.toJSON();
    const baked = new BufferGeometry().copy(this);
    baked.uuid = this.uuid;
    try {
      return baked.toJSON();
    } finally {
      baked.dispose();
    }
  }
  static fromJSON(data: Record<string, unknown>) {
    const { path, tubularSegments, radius, radialSegments, closed } = data;
    return new TubeGeometry(
      path as Record<string, unknown>,
      tubularSegments as number,
      radius as number,
      radialSegments as number,
      closed as boolean,
    );
  }
}
