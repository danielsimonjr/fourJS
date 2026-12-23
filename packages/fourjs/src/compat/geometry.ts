import {
  BufferGeometry as NativeGeometry,
  BufferAttribute as NativeAttribute,
  type AttributeArray,
  type AttributeSize,
  type GeometryIndexArray,
  type WebglBufferUsage,
  edgesGeometry,
  setWebglGeometryUsage,
  wireframeGeometry,
} from "@fourjs/geometry";
import { parseObjectGeometry } from "../three-primitive.js";
import { EventDispatcher } from "./events.js";
import { MathUtils, Sphere, Box3, Vector3 } from "./math.js";

/** Packed attribute with Three's component setters and native decoding rules. */
export class BufferAttribute extends NativeAttribute {
  readonly isBufferAttribute = true;
  name = "";
  gpuType = 1015;
  get usage() {
    return this.webglUsage ?? 35044;
  }
  toJSON() {
    return {
      itemSize: this.itemSize,
      type: this.array.constructor.name,
      array: Array.from(this.array),
      normalized: this.normalized,
      name: this.name,
      usage: this.usage,
      gpuType: this.gpuType,
    };
  }
  setX(i: number, value: number) {
    return this.setComponent(i, 0, value);
  }
  setY(i: number, value: number) {
    return this.setComponent(i, 1, value);
  }
  setZ(i: number, value: number) {
    return this.setComponent(i, 2, value);
  }
  setW(i: number, value: number) {
    return this.setComponent(i, 3, value);
  }
  setXY(i: number, x: number, y: number) {
    return this.setX(i, x).setY(i, y);
  }
  setXYZ(i: number, x: number, y: number, z: number) {
    return this.setXY(i, x, y).setZ(i, z);
  }
  setXYZW(i: number, x: number, y: number, z: number, w: number) {
    return this.setXYZ(i, x, y, z).setW(i, w);
  }
  set(values: ArrayLike<number>, offset = 0) {
    this.array.set(values, offset);
    return this;
  }
  protected override withArray(array: AttributeArray): this {
    const Constructor = this.constructor as typeof BufferAttribute;
    const clone = new Constructor(
      array,
      this.itemSize,
      this.normalized,
      this.rate,
      this.webglUsage,
    );
    clone.name = this.name;
    clone.gpuType = this.gpuType;
    return clone as this;
  }
}

/** A fresh binary32 copy, including when the input already uses binary32. */
export class Float32BufferAttribute extends BufferAttribute {
  constructor(
    values: ArrayLike<number>,
    itemSize: AttributeSize,
    normalized = false,
  ) {
    super(new Float32Array(values), itemSize, normalized);
  }
}

const streams = { position: 3, normal: 3, uv: 2, color: 4 } as const;
function rgba(stream?: BufferAttribute) {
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
  attributes: Record<string, BufferAttribute> = Object.create(null) as Record<
    string,
    BufferAttribute
  >;
  index: BufferAttribute | null = null;
  boundingSphere: Sphere | null = null;
  #native: NativeGeometry;
  #versions = new Map<BufferAttribute, number>();
  #changed = false;
  #wireframe?: NativeGeometry;
  #wireframeVersion = -1;
  constructor(source?: NativeGeometry) {
    super();
    const native =
      source ?? new NativeGeometry({ positions: new Float32Array() });
    this.#native = native;
    if (source) this.#read(native);
  }
  #read(g: NativeGeometry) {
    this.attributes = Object.create(null) as Record<string, BufferAttribute>;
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
    if (g.colors) this.attributes.color = stream(g.colors, 4, usage?.colors);
    for (const [key, attr] of g.attributes?.entries() ?? [])
      this.attributes[key] = new BufferAttribute(
        attr.array,
        attr.itemSize,
        attr.normalized,
        attr.rate,
        attr.webglUsage,
      );
    this.index = g.indices
      ? new BufferAttribute(g.indices, 1, false, "vertex", usage?.indices)
      : null;
    this.#remember();
  }
  #remember() {
    this.#versions.clear();
    for (const a of Object.values(this.attributes))
      this.#versions.set(a, a.version);
    if (this.index) this.#versions.set(this.index, this.index.version);
    this.#changed = false;
  }
  #replace(next: NativeGeometry) {
    this.#wireframe?.dispose();
    this.#wireframe = undefined;
    this.#native.dispose();
    this.#native = next;
  }
  get native() {
    if (this.#changed) {
      const { position, normal, uv, color } = this.attributes;
      const next = new NativeGeometry({
        positions: position?.toFloat32() ?? new Float32Array(),
        normals: normal?.toFloat32(),
        uvs: uv?.toFloat32(),
        colors: rgba(color),
        indices: this.index?.array as GeometryIndexArray | undefined,
        mode: this.#native.mode,
      });
      const usage = {
        positions: position?.webglUsage,
        normals: normal?.webglUsage,
        uvs: uv?.webglUsage,
        colors: color?.webglUsage,
        indices: this.index?.webglUsage,
      };
      if (Object.values(usage).some((hint) => hint !== undefined))
        setWebglGeometryUsage(next, usage);
      try {
        for (const [key, attribute] of Object.entries(this.attributes))
          if (!Object.hasOwn(streams, key)) next.setAttribute(key, attribute);
      } catch (error) {
        next.dispose();
        throw error;
      }
      for (const g of this.groups)
        next.addGroup(g.start, g.count, g.materialIndex);
      next.setDrawRange(this.drawRange.start, this.drawRange.count);
      this.#replace(next);
      this.#remember();
    } else {
      for (const [a, version] of this.#versions) {
        if (a.version !== version) {
          if (a === this.attributes.color && a.itemSize === 3)
            this.#native.colors!.set(rgba(a)!);
          this.#native.markDirty();
          this.#versions.set(a, a.version);
        }
      }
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
    if (
      value &&
      (value.itemSize !== 1 ||
        !(
          value.array instanceof Uint32Array ||
          value.array instanceof Uint16Array
        ))
    )
      throw new TypeError("Expected a packed unsigned index.");
    this.index = value;
    this.#changed = true;
    return this;
  }
  getAttribute(name: string) {
    return this.attributes[name];
  }
  hasAttribute(name: string) {
    return Object.hasOwn(this.attributes, name);
  }
  setAttribute(name: string, attribute: BufferAttribute) {
    if (
      Object.hasOwn(streams, name)
        ? (attribute.itemSize !== streams[name as keyof typeof streams] &&
            !(name === "color" && attribute.itemSize === 3)) ||
          !(attribute.array instanceof Float32Array)
        : !NativeAttribute.acceptsName(name)
    )
      throw new TypeError(
        "Expected xyz, uv, RGB or RGBA floats, or a valid named shader input.",
      );
    this.attributes[name] = attribute;
    this.#changed = true;
    return this;
  }
  deleteAttribute(name: string) {
    delete this.attributes[name];
    this.#changed = true;
    return this;
  }
  /** Use the furthest vertex from the box center, as required by Three's frustum test. */
  computeBoundingSphere(): void {
    const sphere = (this.boundingSphere ??= new Sphere());
    const position = this.attributes.position;
    if (!position) return;
    new Box3().setFromBufferAttribute(position).getCenter(sphere.center);
    const vertex = new Vector3();
    let radiusSq = 0;
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i);
      radiusSq = Math.max(radiusSq, vertex.distanceToSquared(sphere.center));
    }
    sphere.radius = Math.sqrt(radiusSq);
  }
  computeVertexNormals() {
    const g = this.native;
    g.computeVertexNormals();
    const { normal } = this.attributes;
    if (normal) normal.needsUpdate = true;
    else this.attributes.normal = new BufferAttribute(g.normals!, 3);
    this.#remember();
  }
  normalizeNormals() {
    this.native.normalizeNormals();
  }
  toNonIndexed() {
    return this.index ? new BufferGeometry(this.native.toNonIndexed()) : this;
  }
  copy(source: BufferGeometry): this {
    const next = source.native.clone();
    this.#replace(next);
    this.#read(next);
    if (!source.attributes.position) delete this.attributes.position;
    if (source.attributes.color?.itemSize === 3)
      this.attributes.color = source.attributes.color.clone();
    for (const [key, attr] of Object.entries(source.attributes)) {
      this.attributes[key].name = attr.name;
      this.attributes[key].gpuType = attr.gpuType;
    }
    this.#remember();
    this.boundingSphere = source.boundingSphere?.clone() ?? null;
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
    if (this.type !== "BufferGeometry")
      return { ...result, ...this.parameters };

    result.data = {
      attributes: Object.fromEntries(
        Object.entries(this.attributes).map(([name, a]) => [name, a.toJSON()]),
      ),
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

/** Serialized 3D curves are decoded by the same bounded reader as scene assets. */
export class TubeGeometry extends BufferGeometry {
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
    const params = {
      path:
        typeof path.toJSON === "function"
          ? (path as { toJSON(): Record<string, unknown> }).toJSON()
          : path,
      tubularSegments,
      radius,
      radialSegments,
      closed,
    };
    super(parseObjectGeometry({ type: "TubeGeometry", ...params }).geometry);
    this.type = "TubeGeometry";
    this.parameters = params;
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
