import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  linearMeshChannel,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError } from "./model-package.js";

/** A texture name and its UV transform, resolved by the caller relative to the model. */
export interface TdsMap {
  name: string;
  scale: [number, number];
  offset: [number, number];
}
/** Material properties from a 3D Studio mesh file. Ambient, diffuse and specular colors use red, green, blue order. */
export interface TdsMaterial {
  name: string;
  diffuse: readonly [red: number, green: number, blue: number];
  specular: readonly [red: number, green: number, blue: number];
  ambient: readonly [red: number, green: number, blue: number];
  shininess: number;
  opacity: number;
  doubleSided: boolean;
  additive: boolean;
  wireframe: boolean;
  wireWidth: number;
  maps: Partial<Record<"diffuse" | "opacity" | "bump" | "specular", TdsMap>>;
}
/** Geometry vertices are stored in file space. The 12-value local frame places the editable mesh origin. */
export interface TdsMesh {
  name: string;
  mode: "triangles";
  positions: Float32Array;
  indices: Uint16Array;
  uvs?: Float32Array;
  localFrame?: Float32Array;
  smoothingGroups?: Uint32Array;
  /** One material name per contiguous range of indices. Unassigned faces have an empty name. */
  groups: { start: number; count: number; material: string }[];
}
/** Native triangle geometry, material definitions and the file-wide unit scale. */
export interface TdsAsset {
  meshes: TdsMesh[];
  materials: TdsMaterial[];
  masterScale: number;
}

function invalid(message: string): never {
  return modelError("3ds", message);
}
class Chunk {
  constructor(
    readonly data: DataView,
    public pos: number,
    readonly end: number,
    readonly id: number,
  ) {}
  /** Advances within the current chunk and returns the starting offset. */
  take(n: number) {
    if (n > this.end - this.pos) invalid("Truncated 3DS chunk.");
    const at = this.pos;
    this.pos += n;
    return at;
  }
  /** Reads an unsigned byte. */
  u8() {
    return this.data.getUint8(this.take(1));
  }
  /** Reads a little-endian unsigned word. */
  u16() {
    return this.data.getUint16(this.take(2), true);
  }
  /** Reads a little-endian unsigned double word. */
  u32() {
    return this.data.getUint32(this.take(4), true);
  }
  /** Reads a finite single-precision coordinate. */
  float() {
    const v = this.data.getFloat32(this.take(4), true);
    if (!Number.isFinite(v)) invalid("Non-finite 3DS value.");
    return v;
  }
  /** Reads a bounded null-terminated file name or label. */
  string() {
    let name = "";
    for (;;) {
      const ch = this.u8();
      if (!ch) return name;
      if (name.length >= 4096) invalid("3DS name too long.");
      name += String.fromCharCode(ch);
    }
  }
  /** Iterates length-prefixed child chunks within the parent boundary. */
  *children() {
    while (this.pos < this.end) {
      const id = this.u16(),
        length = this.u32();
      if (length < 6) invalid("Invalid 3DS chunk length.");
      const at = this.take(length - 6);
      yield new Chunk(this.data, at, at + length - 6, id);
    }
  }
}
function floats(chunk: Chunk, count: number, budget: ModelBudget) {
  budget.take(count * 4);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = chunk.float();
  return out;
}
function color(
  parent: Chunk,
  fallback: TdsMaterial["diffuse"],
): TdsMaterial["diffuse"] {
  let result = fallback;
  for (const c of parent.children()) {
    const linear = c.id === 0x12 || c.id === 0x13;
    if (!linear && c.id !== 0x10 && c.id !== 0x11) continue;
    const channel = () => {
      const v = c.id === 0x10 || c.id === 0x13 ? c.float() : c.u8() / 255;
      return linear ? v : linearMeshChannel(v);
    };
    result = [channel(), channel(), channel()];
    if (linear) break;
  }
  return result;
}
function fraction(parent: Chunk) {
  for (const c of parent.children()) {
    if (c.id === 0x30) return c.u16() / 100;
    if (c.id === 0x31) return c.float();
  }
  return 0;
}
function texture(parent: Chunk): TdsMap {
  const m: TdsMap = { name: "", scale: [1, 1], offset: [0, 0] };
  for (const c of parent.children()) {
    if (c.id === 0xa300) m.name = c.string();
    else if (c.id === 0xa354 || c.id === 0xa356)
      m.scale[Number(c.id === 0xa356)] = c.float();
    else if (c.id === 0xa358 || c.id === 0xa35a)
      m.offset[Number(c.id === 0xa35a)] = c.float();
  }
  return m;
}
function material(parent: Chunk): TdsMaterial {
  const highlight = linearMeshChannel(0x11 / 255);
  const m: TdsMaterial = {
    name: "",
    diffuse: [1, 1, 1],
    ambient: [0, 0, 0],
    specular: [highlight, highlight, highlight],
    opacity: 1,
    shininess: 30,
    doubleSided: false,
    additive: false,
    wireframe: false,
    wireWidth: 1,
    maps: {},
  };
  for (const c of parent.children()) {
    switch (c.id) {
      case 0xa000:
        m.name = c.string();
        break;
      case 0xa010:
        m.ambient = color(c, m.ambient);
        break;
      case 0xa020:
        m.diffuse = color(c, m.diffuse);
        break;
      case 0xa030:
        m.specular = color(c, m.specular);
        break;
      case 0xa040:
        m.shininess = fraction(c) * 100;
        break;
      case 0xa050:
        m.opacity = 1 - fraction(c);
        break;
      case 0xa081:
        m.doubleSided = true;
        break;
      case 0xa083:
        m.additive = true;
        break;
      case 0xa085:
        m.wireframe = true;
        break;
      case 0xa087:
        m.wireWidth = c.end - c.pos === 1 ? c.u8() : c.float();
        break;
      case 0xa200:
        m.maps.diffuse = texture(c);
        break;
      case 0xa210:
        m.maps.opacity = texture(c);
        break;
      case 0xa230:
        m.maps.bump = texture(c);
        break;
      case 0xa204:
        m.maps.specular = texture(c);
        break;
    }
  }
  return m;
}
function faces(c: Chunk, mesh: TdsMesh, budget: ModelBudget) {
  const n = c.u16();
  budget.take(n * 14);
  const indices = new Uint16Array(n * 3),
    names = new Array<string>(n).fill("");
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) indices[i * 3 + j] = c.u16();
    c.u16();
  }
  for (const child of c.children()) {
    if (child.id === 0x4130) {
      const name = child.string(),
        count = child.u16();
      for (let i = 0; i < count; i++) {
        const face = child.u16();
        if (face >= n) invalid("Invalid 3DS material face index.");
        names[face] = name;
      }
    } else if (child.id === 0x4150) {
      budget.take(n * 4);
      mesh.smoothingGroups = new Uint32Array(n);
      for (let i = 0; i < n; i++) mesh.smoothingGroups[i] = child.u32();
    }
  }
  mesh.indices = indices;
  for (let i = 0; i < n; i++) {
    const last = mesh.groups.at(-1);
    if (last && last.material === names[i]) last.count += 3;
    else {
      budget.take(32);
      mesh.groups.push({ start: i * 3, count: 3, material: names[i] });
    }
  }
}
function mesh(parent: Chunk, name: string, budget: ModelBudget): TdsMesh {
  const m: TdsMesh = {
    name,
    mode: "triangles",
    positions: new Float32Array(),
    indices: new Uint16Array(),
    groups: [],
  };
  const seen = new Set<number>();
  for (const c of parent.children()) {
    if (![0x4110, 0x4120, 0x4140, 0x4160].includes(c.id)) continue;
    if (seen.has(c.id)) invalid("Duplicate 3DS mesh stream.");
    seen.add(c.id);
    if (c.id === 0x4110) m.positions = floats(c, c.u16() * 3, budget);
    else if (c.id === 0x4120) faces(c, m, budget);
    else if (c.id === 0x4140) m.uvs = floats(c, c.u16() * 2, budget);
    else m.localFrame = floats(c, 12, budget);
  }
  if (m.uvs && m.uvs.length !== (m.positions.length / 3) * 2)
    invalid("3DS UV and vertex counts differ.");
  for (const i of m.indices)
    if (i >= m.positions.length / 3) invalid("Invalid 3DS vertex index.");
  return m;
}

/** Loads static triangle meshes, material groups and texture references from binary 3D Studio files. */
export function createTdsLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<TdsAsset> & { parse(bytes: ArrayBuffer): TdsAsset } {
  const limits = meshLoaderSettings(options, "3DS");
  function parse(bytes: ArrayBuffer): TdsAsset {
    if (bytes.byteLength > limits.maximumBytes)
      invalid("3DS exceeds maximumBytes.");
    const file = new Chunk(new DataView(bytes), 0, bytes.byteLength, 0);
    const budget = new ModelBudget(limits.maximumDecodedBytes, "3ds");
    const asset: TdsAsset = { meshes: [], materials: [], masterScale: 1 };
    const [root] = file.children();
    if (
      !root ||
      ![0x4d4d, 0x3daa, 0xc23d].includes(root.id) ||
      root.end !== bytes.byteLength
    )
      invalid("Invalid 3DS root.");
    for (const block of root.children()) {
      if (block.id !== 0x3d3d) continue;
      for (const entry of block.children()) {
        if (entry.id === 0x0100) asset.masterScale = entry.float();
        else if (entry.id === 0xafff) {
          budget.take(128);
          asset.materials.push(material(entry));
        } else if (entry.id === 0x4000) {
          const name = entry.string();
          for (const object of entry.children())
            if (object.id === 0x4100) {
              budget.take(64);
              asset.meshes.push(mesh(object, name, budget));
            }
        }
      }
    }
    return asset;
  }
  return {
    name: "3ds",
    parse,
    async load(response) {
      return parse(
        await readBoundedBytes(response, limits.maximumBytes, () =>
          invalid("3DS exceeds maximumBytes."),
        ),
      );
    },
  };
}
