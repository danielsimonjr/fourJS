import type { BufferAttribute } from "./buffer-attribute.js";
import { cloneJsonValue } from "@fourjs/core";
import {
  geometryPrimitiveRange,
  type GeometryDrawRange,
  type BufferGeometry,
} from "./buffer-geometry.js";

import { encodeRgbaPng } from "./glb-png.js";

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

function flipUvY(uvs: Float32Array): Float32Array {
  const len = uvs.length;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i += 2) {
    out[i] = uvs[i];
    out[i + 1] = 1 - uvs[i + 1];
  }
  return out;
}

type Stream = Float32Array | Uint16Array | Uint32Array;

interface Accessor {
  bufferView: number;
  byteOffset?: number;
  normalized?: boolean;
  componentType: number;
  count: number;
  type: "SCALAR" | "VEC2" | "VEC3" | "VEC4" | "MAT4";
  min?: number[];
  max?: number[];
}

/** Registers a callback that attaches resource extensions before the prepared GLB is serialized. */
type DeferExtensions = (
  apply: (extensions: Readonly<Record<string, unknown>>) => void,
) => void;

/** Linear PBR factors and optional embedded texture bindings of a glTF material. */
export interface GlbSurface {
  readonly deferExtensions?: DeferExtensions;
  /** Optional application-defined material extension payloads. */
  readonly customExtensions?: Readonly<Record<string, unknown>>;
  /** Images contain bottom-up RGBA8 texels encoded for the target binding. Samplers use glTF numeric enums. */
  readonly textures?: Partial<
    Record<
      | "baseColorTexture"
      | "metallicRoughnessTexture"
      | "emissiveTexture"
      | "bumpTexture"
      | "normalTexture"
      | "occlusionTexture"
      | "specularTexture"
      | "specularColorTexture"
      | "diffuseRoughnessTexture"
      | "diffuseTransmissionTexture"
      | "diffuseTransmissionColorTexture"
      | "anisotropyTexture"
      | "iridescenceTexture"
      | "iridescenceThicknessTexture"
      | "sheenColorTexture"
      | "sheenRoughnessTexture"
      | "thicknessTexture"
      | "transmissionTexture"
      | "clearcoatTexture"
      | "clearcoatRoughnessTexture"
      | "clearcoatNormalTexture",
      {
        readonly deferExtensions?: DeferExtensions;
        /** Called once when this image and sampler produce a texture definition. */
        readonly writeExtensions?: () =>
          Readonly<Record<string, unknown>> | undefined;
        readonly image: { width: number; height: number; data: Uint8Array };
        readonly sampler: {
          magFilter: number;
          minFilter: number;
          wrapS: number;
          wrapT: number;
        };
        readonly transform?: {
          offset: number[];
          scale: number[];
          rotation: number;
        };
        readonly texCoord?: 0 | 1;
        readonly scale?: number;
        readonly strength?: number;
      }
    >
  >;
  readonly color: readonly [number, number, number, number];
  readonly metalness: number;
  readonly roughness: number;
  readonly emissive: readonly [number, number, number];
  readonly ior: number;
  /** Dielectric reflection weight and linear tint of a standard material. */
  readonly specularIntensity?: number;
  readonly specularColor?: readonly [number, number, number];
  readonly anisotropy?: number;
  readonly anisotropyRotation?: number;
  readonly iridescence?: number;
  readonly iridescenceIOR?: number;
  readonly iridescenceThicknessRange?: readonly [number, number];
  readonly sheenColor?: readonly [number, number, number];
  readonly sheenRoughness?: number;
  readonly diffuseTransmission?: number;
  readonly diffuseTransmissionColor?: readonly [number, number, number];
  readonly diffuseRoughness?: number;
  readonly dispersion?: number;
  readonly thickness?: number;
  readonly attenuationColor?: readonly [number, number, number];
  readonly attenuationDistance?: number;
  readonly transmission?: number;
  readonly clearcoat?: number;
  readonly clearcoatRoughness?: number;
  readonly transparent: boolean;
  /** Render both triangle faces in glTF. The default draws the authored front. */
  readonly doubleSided?: boolean;
  readonly alphaCutoff?: number | null;
  /** Omit COLOR_0 on primitives where the native surface disables vertex colours. Defaults to preserving the stream. */
  readonly vertexColors?: boolean;
  readonly unlit?: boolean;
}

/** Lens parameters for a glTF 2.0 camera, in radians and scene units. */
export type GlbCamera =
  | {
      readonly type: "perspective";
      readonly perspective: {
        readonly yfov: number;
        readonly aspectRatio?: number;
        readonly znear: number;
        readonly zfar?: number;
      };
    }
  | {
      readonly type: "orthographic";
      readonly orthographic: {
        readonly xmag: number;
        readonly ymag: number;
        readonly znear: number;
        readonly zfar: number;
      };
    };

/** Checks the bounds and finite JSON numbers required by core glTF camera projections. */
function validateCamera(camera: GlbCamera): void {
  const lens =
    camera.type === "perspective" ? camera.perspective : camera.orthographic;
  if (
    !Number.isFinite(lens.znear) ||
    lens.znear < 0 ||
    (lens.zfar !== undefined &&
      !(Number.isFinite(lens.zfar) && lens.zfar > lens.znear))
  ) {
    throw new RangeError("Invalid glTF camera clipping distances.");
  }
  if (camera.type === "perspective") {
    const { yfov, aspectRatio, znear } = camera.perspective;
    if (
      !(yfov > 0 && yfov < Math.PI) ||
      znear === 0 ||
      (aspectRatio !== undefined &&
        !(Number.isFinite(aspectRatio) && aspectRatio > 0))
    ) {
      throw new RangeError("Invalid glTF perspective camera.");
    }
  } else {
    const { xmag, ymag } = camera.orthographic;
    if (!(
      Number.isFinite(xmag) &&
      xmag !== 0 &&
      Number.isFinite(ymag) &&
      ymag !== 0
    ))
      throw new RangeError("Invalid glTF orthographic magnification.");
  }
}

/** Linear colour, photometric intensity, and attenuation for KHR_lights_punctual. */
export type GlbPunctualLight = {
  readonly name?: string;
  readonly color: readonly [number, number, number];
  readonly intensity: number;
} & (
  | { readonly type: "directional" }
  | { readonly type: "point"; readonly range?: number }
  | {
      readonly type: "spot";
      readonly range?: number;
      readonly spot: {
        readonly innerConeAngle: number;
        readonly outerConeAngle: number;
      };
    }
);

const LIGHTS_EXTENSION = "KHR_lights_punctual";

/** Refuse values which would lose energy or alter the native spotlight cone in glTF. */
function validateLight(light: GlbPunctualLight): void {
  if (
    light.color.length !== 3 ||
    light.color.some((v) => !(v >= 0 && v <= 1)) ||
    !(Number.isFinite(light.intensity) && light.intensity >= 0)
  ) {
    throw new RangeError("Invalid glTF punctual light color or intensity.");
  }
  if (
    light.type !== "directional" &&
    light.range !== undefined &&
    !(Number.isFinite(light.range) && light.range > 0)
  ) {
    throw new RangeError("Invalid glTF punctual light range.");
  }
  if (light.type === "spot") {
    const { innerConeAngle, outerConeAngle } = light.spot;
    if (!(
      innerConeAngle >= 0 &&
      innerConeAngle < outerConeAngle &&
      outerConeAngle <= Math.PI / 2
    ))
      throw new RangeError("Invalid glTF spot light cone angles.");
  }
}

/** Joint node indices in palette order, with column-major inverse bind matrices. */
export interface GlbSkin {
  readonly joints: readonly number[];
  readonly inverseBindMatrices: Float32Array;
}

/** A packed glTF transform or morph-weight animation channel. Cubic output stores incoming tangent, value and outgoing tangent per key. */
export interface GlbAnimationChannel {
  readonly node: number;
  readonly path: "translation" | "rotation" | "scale" | "weights";
  readonly times: Float32Array;
  readonly values: Float32Array;
  readonly interpolation: "LINEAR" | "STEP" | "CUBICSPLINE";
}

/** Named animation channels played on one timeline. */
export interface GlbAnimation {
  readonly name: string;
  readonly channels: readonly GlbAnimationChannel[];
}

/** A node in an exported static mesh scene. Children refer to indices in the node list. */
export interface GlbMeshNode {
  /** Authored morph target names in primitive target order. */
  readonly targetNames?: readonly string[];
  /** Optional application metadata, validated as JSON when exporting. */
  readonly extras?: unknown;
  /** Optional application-defined glTF node extensions, each carrying a JSON object. */
  readonly customExtensions?: unknown;
  /** Additional node payloads produced by scene exporter callbacks. */
  readonly generatedExtensions?: Readonly<Record<string, unknown>>;
  readonly name?: string;
  /** Called when a mesh definition is emitted for this node. */
  readonly writeMeshExtensions?: () =>
    Readonly<Record<string, unknown>> | undefined;
  readonly geometry?: BufferGeometry;
  /** EXT_mesh_gpu_instancing attributes in instance order. TRS streams use floats. */
  readonly instances?: {
    readonly count: number;
    readonly attributes: ReadonlyMap<string, Float32Array | Uint32Array>;
  };
  readonly surface?: GlbSurface;
  /** Material-group draws in submission order. An empty list exports only the node transform. */
  readonly draws?: readonly (Readonly<GeometryDrawRange> & {
    readonly surface?: GlbSurface;
  })[];
  readonly camera?: GlbCamera;
  readonly light?: GlbPunctualLight;
  readonly skin?: GlbSkin;
  readonly trs?: {
    readonly translation: readonly number[];
    readonly rotation: readonly number[];
    readonly scale: readonly number[];
  };
  readonly matrix?: readonly number[];
  readonly children?: readonly number[];
  readonly weights?: readonly number[];
}

/** glTF local matrices have affine TRS columns, including signed and zero scales. */
function isTrsMatrix(m: readonly number[]): boolean {
  if (
    m.length !== 16 ||
    !m.every(Number.isFinite) ||
    m[3] !== 0 ||
    m[7] !== 0 ||
    m[11] !== 0 ||
    m[15] !== 1
  )
    return false;
  for (const [a, b] of [
    [0, 4],
    [0, 8],
    [4, 8],
  ]) {
    const u = Math.hypot(m[a], m[a + 1], m[a + 2]);
    const v = Math.hypot(m[b], m[b + 1], m[b + 2]);
    if (!u || !v) continue;
    const dot =
      (m[a] / u) * (m[b] / v) +
      (m[a + 1] / u) * (m[b + 1] / v) +
      (m[a + 2] / u) * (m[b + 2] / v);
    if (Math.abs(dot) > 1e-6) return false;
  }
  return true;
}

/** A named glTF scene containing a list of root node indices. */
export interface GlbExportScene {
  /** Authored scene metadata serialized as glTF extras. */
  readonly extras?: unknown;
  /** Optional scene extension payloads, recorded in extensionsUsed. */
  readonly extensions?: unknown;
  readonly name?: string;
  readonly nodes: readonly number[];
}
/** Writes a hierarchy in node order, sharing accessors and meshes when geometry is reused. */
export function exportMeshHierarchyGlb(
  nodes: readonly GlbMeshNode[],
  roots: readonly number[] | readonly GlbExportScene[],
  animations: readonly GlbAnimation[] = [],
  copyright?: string,
  defaultScene: number | null = 0,
): ArrayBuffer {
  return prepareMeshHierarchyGlb(
    nodes,
    roots,
    animations,
    copyright,
    defaultScene,
  )();
}

/** Builds resource definitions and returns a serializer. Deferred extensions may be supplied before serialization. */
export function prepareMeshHierarchyGlb(
  nodes: readonly GlbMeshNode[],
  roots: readonly number[] | readonly GlbExportScene[],
  animations: readonly GlbAnimation[] = [],
  copyright?: string,
  defaultScene: number | null = 0,
): () => ArrayBuffer {
  const streams: (Stream | Uint8Array)[] = [];
  const accessors: Accessor[] = [];
  const bufferViews: {
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target?: number;
    byteStride?: number;
  }[] = [];
  let binarySize = 0;

  /** Appends an aligned attribute or index stream and returns its accessor index. */
  function append(
    data: Stream,
    size: 1 | 2 | 3 | 4 | 16,
    bounds = false,
    animationData = false,
  ): number {
    const index = accessors.length;
    const componentType =
      data instanceof Float32Array
        ? 5126
        : data instanceof Uint16Array
          ? 5123
          : 5125;
    const accessor: Accessor = {
      bufferView: bufferViews.length,
      componentType,
      count: data.length / size,
      type:
        size === 16
          ? "MAT4"
          : (["SCALAR", "VEC2", "VEC3", "VEC4"] as const)[size - 1],
    };
    if (bounds) {
      if (size === 3) {
        let min0 = Infinity,
          min1 = Infinity,
          min2 = Infinity;
        let max0 = -Infinity,
          max1 = -Infinity,
          max2 = -Infinity;
        for (let i = 0; i < data.length; i += 3) {
          const x = data[i],
            y = data[i + 1],
            z = data[i + 2];
          if (x < min0) min0 = x;
          if (x > max0) max0 = x;
          if (y < min1) min1 = y;
          if (y > max1) max1 = y;
          if (z < min2) min2 = z;
          if (z > max2) max2 = z;
        }
        accessor.min = [min0, min1, min2];
        accessor.max = [max0, max1, max2];
      } else {
        const min = Array<number>(size).fill(Infinity),
          max = Array<number>(size).fill(-Infinity);
        for (let i = 0; i < data.length; i++) {
          const axis = i % size;
          const v = data[i];
          if (v < min[axis]) min[axis] = v;
          if (v > max[axis]) max[axis] = v;
        }
        accessor.min = min;
        accessor.max = max;
      }
    }
    bufferViews.push({
      buffer: 0,
      byteOffset: binarySize,
      byteLength: data.byteLength,
      target:
        animationData || size === 16 ? undefined : size === 1 ? 34963 : 34962,
    });
    binarySize += Math.ceil(data.byteLength / 4) * 4;
    streams.push(data);
    accessors.push(accessor);
    return index;
  }

  /** Emits a glTF application vertex stream with four-byte-aligned vertices, including byte/short VEC3. */
  function appendCustom(attribute: BufferAttribute): number {
    const { itemSize, count } = attribute;
    const array = attribute.isFloat16BufferAttribute
      ? attribute.toFloat32()
      : attribute.array;
    const normalized =
      attribute.normalized && !attribute.isFloat16BufferAttribute;
    if (
      array instanceof Int32Array ||
      array instanceof Uint32Array ||
      (array instanceof Float32Array && normalized)
    )
      throw new RangeError(
        "Unsupported glTF custom vertex attribute component type or normalization.",
      );
    const componentType =
      array instanceof Int8Array
        ? 5120
        : array instanceof Uint8Array
          ? 5121
          : array instanceof Int16Array
            ? 5122
            : array instanceof Uint16Array
              ? 5123
              : 5126;
    const elementSize = itemSize * array.BYTES_PER_ELEMENT,
      stride = Math.ceil(elementSize / 4) * 4;
    const packed = new Uint8Array(count * stride),
      view = new DataView(packed.buffer);
    for (let vertex = 0; vertex < count; vertex++)
      for (let c = 0; c < itemSize; c++) {
        const at = vertex * stride + c * array.BYTES_PER_ELEMENT,
          value = array[vertex * itemSize + c];
        if (componentType === 5126) {
          if (!Number.isFinite(value))
            throw new RangeError("Non-finite glTF custom vertex attribute.");
          view.setFloat32(at, value, true);
        } else if (array.BYTES_PER_ELEMENT === 1) view.setUint8(at, value);
        else view.setUint16(at, value, true);
      }
    const index = accessors.length;
    accessors.push({
      bufferView: bufferViews.length,
      componentType,
      count,
      type: (["SCALAR", "VEC2", "VEC3", "VEC4"] as const)[itemSize - 1],
      ...(normalized && { normalized }),
    });
    bufferViews.push({
      buffer: 0,
      byteOffset: binarySize,
      byteLength: packed.length,
      target: 34962,
      ...(stride !== elementSize && { byteStride: stride }),
    });
    binarySize += packed.length;
    streams.push(packed);
    return index;
  }

  // A shared stream must be emitted once if any draw uses it. An unused native
  // colour stream need not meet glTF's tighter normalized range constraints.
  const coloredGeometries = new Set<BufferGeometry>();
  const drawsByNode = nodes.map(({ geometry, surface, draws }) => {
    if (!geometry) return [];
    if (!geometry.drawCount)
      throw new RangeError("A glTF mesh needs at least one primitive.");
    const authored = draws ?? [{ start: 0, count: Infinity, surface }];
    return authored.flatMap((draw) => {
      const range = geometryPrimitiveRange(geometry, draw);
      if (!range.count) return [];
      if (geometry.colors && draw.surface?.vertexColors !== false)
        coloredGeometries.add(geometry);
      if (
        Object.values(draw.surface?.textures ?? {}).some(
          (slot) =>
            slot && !(slot.texCoord === 1 ? geometry.uvs1 : geometry.uvs),
        )
      )
        throw new RangeError("Textured glTF geometry requires UV coordinates.");
      return [{ ...range, surface: draw.surface }];
    });
  });

  /** Encodes shared geometry streams exactly once. */
  function primitiveFor(geometry: BufferGeometry) {
    const attributes: Record<string, number> = {
      POSITION: append(geometry.positions, 3, true),
    };
    if (geometry.attributes)
      for (const [name, attribute] of geometry.attributes.entries()) {
        if (attribute.rate !== "vertex") continue;
        const semantic = attribute.semantic ?? "_" + name;
        if (!semantic.startsWith("_") || Object.hasOwn(attributes, semantic))
          throw new RangeError(
            "Invalid or duplicate glTF custom vertex semantic.",
          );
        Object.defineProperty(attributes, semantic, {
          value: appendCustom(attribute),
          enumerable: true,
        });
      }
    if (geometry.joints && geometry.weights) {
      const w = geometry.weights;
      for (let i = 0; i < w.length; i += 4) {
        if (
          w[i] < 0 ||
          w[i + 1] < 0 ||
          w[i + 2] < 0 ||
          w[i + 3] < 0 ||
          Math.abs(w[i] + w[i + 1] + w[i + 2] + w[i + 3] - 1) > 0.00001
        )
          throw new RangeError(
            "glTF skin weights must be nonnegative and sum to one per vertex.",
          );
      }
      attributes.JOINTS_0 = append(geometry.joints, 4);
      attributes.WEIGHTS_0 = append(w, 4);
    }
    if (geometry.normals) {
      const n = geometry.normals;
      for (let i = 0; i < n.length; i += 3) {
        const nx = n[i],
          ny = n[i + 1],
          nz = n[i + 2];
        if (!(Math.abs(Math.sqrt(nx * nx + ny * ny + nz * nz) - 1) <= 0.0005))
          throw new RangeError("glTF base normals must have unit length.");
      }
      attributes.NORMAL = append(n, 3);
    }
    if (geometry.tangents) {
      if (!geometry.normals)
        throw new RangeError("glTF tangents require normals.");
      const tangents = geometry.tangents.slice();
      for (let i = 0; i < tangents.length; i += 4) {
        const tx = tangents[i],
          ty = tangents[i + 1],
          tz = tangents[i + 2];
        if (
          !(Math.abs(Math.sqrt(tx * tx + ty * ty + tz * tz) - 1) <= 0.0005) ||
          Math.abs(tangents[i + 3]) !== 1
        )
          throw new RangeError(
            "glTF tangents require unit XYZ and W of +1 or -1.",
          );
        tangents[i + 3] = -tangents[i + 3];
      }
      attributes.TANGENT = append(tangents, 4);
    }
    if (geometry.uvs) attributes.TEXCOORD_0 = append(flipUvY(geometry.uvs), 2);
    if (geometry.uvs1 && !geometry.uvs)
      throw new RangeError(
        "glTF TEXCOORD_1 requires TEXCOORD_0 on the same primitive.",
      );
    if (geometry.uvs1)
      attributes.TEXCOORD_1 = append(flipUvY(geometry.uvs1), 2);
    if (geometry.colors && coloredGeometries.has(geometry)) {
      const c = geometry.colors;
      for (let i = 0; i < c.length; i++) {
        if (c[i] < 0 || c[i] > 1)
          throw new RangeError("glTF vertex colors must be in [0, 1].");
      }
      attributes.COLOR_0 = append(c, 4);
    }
    let indexStream = geometry.indices;
    if (indexStream) {
      const vertexCount = geometry.vertexCount;
      let hasRestart = false;
      const isU16 = indexStream instanceof Uint16Array;
      for (let i = 0; i < indexStream.length; i++) {
        const v = indexStream[i];
        if (v >= vertexCount)
          throw new RangeError("glTF indices must refer to mesh vertices.");
        if (isU16 && v === 65535) hasRestart = true;
      }
      // glTF reserves each integer type's maximum as a primitive restart index.
      if (hasRestart) indexStream = new Uint32Array(indexStream);
    }
    const indices = indexStream ? append(indexStream, 1) : undefined;
    const targets: Record<string, number>[] = [];

    /** Encodes an absolute morph target relative to the corresponding rest attributes. */
    function appendTarget(
      positions?: Float32Array,
      normals?: Float32Array,
      tangents?: Float32Array,
    ): void {
      const target: Record<string, number> = {};
      if (positions)
        target.POSITION = append(
          positions.map((v, i) => v - geometry.positions[i]),
          3,
          true,
        );
      if (normals) {
        const base = geometry.normals;
        if (!base)
          throw new RangeError("A glTF normal target requires base normals.");
        target.NORMAL = append(
          normals.map((v, i) => v - base[i]),
          3,
        );
      }
      if (tangents) {
        const base = geometry.tangents!;
        target.TANGENT = append(
          tangents.map(
            (value, i) => value - base[4 * Math.floor(i / 3) + (i % 3)],
          ),
          3,
        );
      }
      targets.push(target);
    }
    if (geometry.positions1 || geometry.normals1 || geometry.tangents1)
      appendTarget(geometry.positions1, geometry.normals1, geometry.tangents1);
    if (geometry.extraMorphTargets) {
      if (!targets.length && geometry.extraMorphTargets.length)
        throw new RangeError("An extra morph target requires a first target.");
      for (const target of geometry.extraMorphTargets)
        appendTarget(target.positions, target.normals, target.tangents);
    }
    return {
      attributes,
      indices,
      mode: { triangles: 4, lines: 1, points: 0 }[geometry.mode],
      targets: targets.length ? targets : undefined,
    };
  }
  const primitiveCache = new Map<
    BufferGeometry,
    ReturnType<typeof primitiveFor>
  >();
  const meshIndices = new Map<
    BufferGeometry,
    Map<string, Map<GlbSurface | GlbMeshNode["draws"], number>>
  >();
  function instanceAttributes(
    instances: NonNullable<GlbMeshNode["instances"]>,
    hasMesh: boolean,
  ) {
    const { count, attributes } = instances;
    if (
      !hasMesh ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      !attributes.size
    )
      throw new RangeError(
        "glTF instancing requires a mesh, a positive count and instance attributes.",
      );
    const entries: [string, number][] = [];
    for (const [name, values] of attributes) {
      const width = values.length / count;
      if (width !== 1 && width !== 2 && width !== 3 && width !== 4)
        throw new RangeError("Invalid glTF instance attribute width or count.");
      const rotation = name === "ROTATION";
      const vector = name === "SCALE" || name === "TRANSLATION";
      if (rotation || vector) {
        if (!(values instanceof Float32Array) || width !== (rotation ? 4 : 3))
          throw new RangeError("Invalid glTF instance transform accessor.");
        if (rotation)
          for (let i = 0; i < values.length; i += 4)
            if (
              Math.abs(
                Math.hypot(
                  values[i],
                  values[i + 1],
                  values[i + 2],
                  values[i + 3],
                ) - 1,
              ) > 0.0005
            )
              throw new RangeError(
                "glTF instance rotations must have unit length.",
              );
      } else if (
        !name.startsWith("_") ||
        (name === "_COLOR_0" &&
          (width < 3 || !(values instanceof Float32Array)))
      ) {
        throw new RangeError(
          "Invalid glTF instance attribute semantic or color accessor.",
        );
      }
      if (!values.every(Number.isFinite))
        throw new RangeError("Non-finite glTF instance attribute.");
      entries.push([name, append(values, width, name === "TRANSLATION", true)]);
    }
    return Object.fromEntries(entries);
  }
  const instancingExtension = "EXT_mesh_gpu_instancing";
  const extensionsUsed = new Set<string>();
  const surfaces = new Map<GlbSurface, number>();
  type Slots = NonNullable<GlbSurface["textures"]>;
  const images: { bufferView: number; mimeType: string }[] = [];
  const samplers: NonNullable<Slots["normalTexture"]>["sampler"][] = [];
  const textures: {
    source: number;
    sampler: number;
    extensions?: Record<string, unknown>;
  }[] = [];
  const imageCache = new Map<
    NonNullable<Slots["normalTexture"]>["image"],
    number
  >();
  function textureInfo(slot: Slots[keyof Slots]) {
    if (!slot) return undefined;
    let source = imageCache.get(slot.image);
    if (source === undefined) {
      const png = encodeRgbaPng(
        slot.image.width,
        slot.image.height,
        slot.image.data,
      );
      source = images.length;
      imageCache.set(slot.image, source);
      images.push({ bufferView: bufferViews.length, mimeType: "image/png" });
      bufferViews.push({
        buffer: 0,
        byteOffset: binarySize,
        byteLength: png.length,
      });
      streams.push(png);
      binarySize += Math.ceil(png.length / 4) * 4;
    }
    let sampler = samplers.findIndex(
      (s) =>
        s.magFilter === slot.sampler.magFilter &&
        s.minFilter === slot.sampler.minFilter &&
        s.wrapS === slot.sampler.wrapS &&
        s.wrapT === slot.sampler.wrapT,
    );
    if (sampler === -1) sampler = samplers.push(slot.sampler) - 1;
    let index = textures.findIndex(
      (t) => t.source === source && t.sampler === sampler,
    );
    if (index === -1) {
      const definition = {
        source,
        sampler,
        extensions: resourceExtensions(slot.writeExtensions),
      };
      index = textures.push(definition) - 1;
      deferExtensions(definition, slot.deferExtensions);
    }
    if (slot.transform) extensionsUsed.add("KHR_texture_transform");
    return {
      index,
      texCoord: slot.texCoord,
      scale: slot.scale,
      strength: slot.strength,
      extensions: slot.transform
        ? { KHR_texture_transform: slot.transform }
        : undefined,
    };
  }

  function addExtensions(
    target: Record<string, unknown>,
    source: unknown,
    node = false,
  ): void {
    if (source === undefined) return;
    const custom = cloneJsonValue(source, "customExtensions");
    if (!custom || typeof custom !== "object" || Array.isArray(custom))
      throw new TypeError("glTF extensions require an object.");
    for (const [name, payload] of Object.entries(custom)) {
      if (
        !name ||
        (node && (name === LIGHTS_EXTENSION || name === instancingExtension))
      )
        throw new RangeError("Empty or reserved glTF extension name.");
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        throw new TypeError("Each glTF extension payload must be an object.");
      if (Object.hasOwn(target, name))
        throw new RangeError("Duplicate glTF extension: " + name);
      Object.defineProperty(target, name, { value: payload, enumerable: true });
      extensionsUsed.add(name);
    }
  }

  function deferExtensions(
    definition: { extensions?: Record<string, unknown> },
    defer?: DeferExtensions,
  ) {
    defer?.((payload) => {
      const target = definition.extensions ?? {};
      addExtensions(target, payload);
      if (Object.keys(target).length) definition.extensions = target;
    });
  }

  function resourceExtensions(
    write?: () => Readonly<Record<string, unknown>> | undefined,
  ) {
    const source = write?.();
    if (!source) return undefined;
    const result = {};
    addExtensions(result, source);
    return Object.keys(result).length ? result : undefined;
  }

  function encodeSurface(s: GlbSurface) {
    if (s.color.some((n) => !(n >= 0 && n <= 1)))
      throw new RangeError("Material factors exceed glTF limits.");
    const cutoff = s.alphaCutoff ?? null;
    if (
      cutoff !== null &&
      (s.transparent || !Number.isFinite(cutoff) || cutoff < 0)
    )
      throw new RangeError(
        "glTF alpha masking needs a nonnegative cutoff and opaque blending.",
      );
    const coverage = {
      doubleSided: s.doubleSided || undefined,
      alphaMode: cutoff !== null ? "MASK" : s.transparent ? "BLEND" : "OPAQUE",
      alphaCutoff: cutoff ?? undefined,
    };
    if (s.unlit) {
      extensionsUsed.add("KHR_materials_unlit");
      const extensions = { KHR_materials_unlit: {} };
      addExtensions(extensions, s.customExtensions);
      return {
        extensions,
        pbrMetallicRoughness: {
          baseColorFactor: s.color,
          baseColorTexture: textureInfo(s.textures?.baseColorTexture),
        },
        ...coverage,
      };
    }
    const specularFactor = s.specularIntensity ?? 1;
    const specularColorFactor = s.specularColor ?? [1, 1, 1];
    const transmissionFactor = s.transmission ?? 0;
    const clearcoatFactor = s.clearcoat ?? 0;
    const clearcoatRoughnessFactor = s.clearcoatRoughness ?? 0;
    if (
      ![
        s.metalness,
        s.roughness,
        transmissionFactor,
        clearcoatFactor,
        clearcoatRoughnessFactor,
        specularFactor,
      ].every((n) => n >= 0 && n <= 1) ||
      specularColorFactor.some((n) => !Number.isFinite(n) || n < 0) ||
      s.emissive.some((n) => !Number.isFinite(n) || n < 0) ||
      !Number.isFinite(s.ior) ||
      (s.ior !== 0 && s.ior < 1)
    )
      throw new RangeError("Material factors exceed glTF limits.");
    const strength = Math.max(1, ...s.emissive);
    const extensions: Record<string, Record<string, unknown>> = {};
    const diffuseTransmissionFactor = s.diffuseTransmission ?? 0,
      diffuseTransmissionColorFactor = s.diffuseTransmissionColor ?? [1, 1, 1];
    if (
      ![diffuseTransmissionFactor, ...diffuseTransmissionColorFactor].every(
        (v) => v >= 0 && v <= 1,
      )
    )
      throw new RangeError("Diffuse transmission factors must be in [0,1].");
    if (
      diffuseTransmissionFactor ||
      diffuseTransmissionColorFactor.some((v) => v !== 1) ||
      s.textures?.diffuseTransmissionTexture ||
      s.textures?.diffuseTransmissionColorTexture
    )
      extensions["KHR_materials_diffuse_transmission"] = {
        diffuseTransmissionFactor,
        diffuseTransmissionColorFactor,
        diffuseTransmissionTexture: textureInfo(
          s.textures?.diffuseTransmissionTexture,
        ),
        diffuseTransmissionColorTexture: textureInfo(
          s.textures?.diffuseTransmissionColorTexture,
        ),
      };
    const diffuseRoughnessFactor = s.diffuseRoughness ?? 0;
    if (!(diffuseRoughnessFactor >= 0 && diffuseRoughnessFactor <= 1))
      throw new RangeError("Diffuse roughness must be between zero and one.");
    if (diffuseRoughnessFactor || s.textures?.diffuseRoughnessTexture)
      extensions["KHR_materials_diffuse_roughness"] = {
        diffuseRoughnessFactor,
        diffuseRoughnessTexture: textureInfo(
          s.textures?.diffuseRoughnessTexture,
        ),
      };
    const dispersion = s.dispersion ?? 0;
    if (!Number.isFinite(dispersion) || dispersion < 0)
      throw new RangeError("Dispersion must be finite and nonnegative.");
    if (dispersion) extensions["KHR_materials_dispersion"] = { dispersion };
    const thicknessFactor = s.thickness ?? 0;
    const attenuationDistance = s.attenuationDistance ?? Infinity;
    const attenuationColor = s.attenuationColor ?? [1, 1, 1];
    if (
      !Number.isFinite(thicknessFactor) ||
      thicknessFactor < 0 ||
      !(attenuationDistance > 0) ||
      attenuationColor.some((c) => !(c >= 0 && c <= 1))
    )
      throw new RangeError("Invalid volume attenuation or thickness.");
    if (
      thicknessFactor ||
      attenuationDistance !== Infinity ||
      attenuationColor.some((c) => c !== 1) ||
      s.textures?.thicknessTexture
    )
      extensions["KHR_materials_volume"] = {
        thicknessFactor,
        attenuationDistance:
          attenuationDistance === Infinity ? undefined : attenuationDistance,
        attenuationColor,
        thicknessTexture: textureInfo(s.textures?.thicknessTexture),
      };
    const anisotropyStrength = s.anisotropy ?? 0,
      anisotropyRotation = s.anisotropyRotation ?? 0;
    if (
      !Number.isFinite(anisotropyStrength) ||
      !Number.isFinite(anisotropyRotation) ||
      anisotropyStrength < 0 ||
      anisotropyStrength > 1
    )
      throw new RangeError("Invalid anisotropy strength or rotation.");
    if (
      anisotropyStrength !== 0 ||
      anisotropyRotation !== 0 ||
      s.textures?.anisotropyTexture
    )
      extensions["KHR_materials_anisotropy"] = {
        anisotropyStrength,
        anisotropyRotation,
        anisotropyTexture: textureInfo(s.textures?.anisotropyTexture),
      };
    const iridescenceFactor = s.iridescence ?? 0,
      iridescenceIor = s.iridescenceIOR ?? 1.3;
    const [iridescenceThicknessMinimum, iridescenceThicknessMaximum] =
      s.iridescenceThicknessRange ?? [100, 400];
    if (
      ![
        iridescenceFactor,
        iridescenceIor,
        iridescenceThicknessMinimum,
        iridescenceThicknessMaximum,
      ].every(Number.isFinite) ||
      iridescenceFactor < 0 ||
      iridescenceFactor > 1 ||
      iridescenceIor < 1 ||
      iridescenceThicknessMinimum < 0 ||
      iridescenceThicknessMaximum < iridescenceThicknessMinimum
    )
      throw new RangeError(
        "Invalid iridescence factor, film IOR or film thickness range.",
      );
    if (
      iridescenceFactor !== 0 ||
      iridescenceIor !== 1.3 ||
      iridescenceThicknessMinimum !== 100 ||
      iridescenceThicknessMaximum !== 400 ||
      s.textures?.iridescenceTexture ||
      s.textures?.iridescenceThicknessTexture
    )
      extensions["KHR_materials_iridescence"] = {
        iridescenceFactor,
        iridescenceIor,
        iridescenceThicknessMinimum,
        iridescenceThicknessMaximum,
        iridescenceTexture: textureInfo(s.textures?.iridescenceTexture),
        iridescenceThicknessTexture: textureInfo(
          s.textures?.iridescenceThicknessTexture,
        ),
      };
    const sheenColorFactor = s.sheenColor ?? [0, 0, 0];
    const sheenRoughnessFactor = s.sheenRoughness ?? 0;
    if (
      [...sheenColorFactor, sheenRoughnessFactor].some(
        (v) => !Number.isFinite(v) || v < 0 || v > 1,
      )
    )
      throw new RangeError("Sheen factors must be in [0,1].");
    if (
      sheenColorFactor.some((v) => v !== 0) ||
      sheenRoughnessFactor ||
      s.textures?.sheenColorTexture ||
      s.textures?.sheenRoughnessTexture
    )
      extensions["KHR_materials_sheen"] = {
        sheenColorFactor,
        sheenRoughnessFactor,
        sheenColorTexture: textureInfo(s.textures?.sheenColorTexture),
        sheenRoughnessTexture: textureInfo(s.textures?.sheenRoughnessTexture),
      };
    if (transmissionFactor || s.textures?.transmissionTexture)
      extensions["KHR_materials_transmission"] = {
        transmissionFactor,
        transmissionTexture: textureInfo(s.textures?.transmissionTexture),
      };
    if (strength > 1)
      extensions["KHR_materials_emissive_strength"] = {
        emissiveStrength: strength,
      };
    if (s.ior !== 1.5) extensions["KHR_materials_ior"] = { ior: s.ior };
    if (
      specularFactor !== 1 ||
      specularColorFactor.some((v) => v !== 1) ||
      s.textures?.specularTexture ||
      s.textures?.specularColorTexture
    )
      extensions["KHR_materials_specular"] = {
        specularFactor,
        specularColorFactor,
        specularTexture: textureInfo(s.textures?.specularTexture),
        specularColorTexture: textureInfo(s.textures?.specularColorTexture),
      };
    if (
      clearcoatFactor ||
      clearcoatRoughnessFactor ||
      s.textures?.clearcoatTexture ||
      s.textures?.clearcoatRoughnessTexture ||
      s.textures?.clearcoatNormalTexture
    )
      extensions["KHR_materials_clearcoat"] = {
        clearcoatFactor,
        clearcoatRoughnessFactor,
        clearcoatTexture: textureInfo(s.textures?.clearcoatTexture),
        clearcoatRoughnessTexture: textureInfo(
          s.textures?.clearcoatRoughnessTexture,
        ),
        clearcoatNormalTexture: textureInfo(s.textures?.clearcoatNormalTexture),
      };
    if (s.textures?.bumpTexture) {
      const { scale, ...texture } = s.textures.bumpTexture;
      extensions["EXT_materials_bump"] = {
        bumpFactor: scale ?? 1,
        bumpTexture: textureInfo(texture),
      };
    }
    for (const key of Object.keys(extensions)) extensionsUsed.add(key);
    addExtensions(extensions, s.customExtensions);
    return {
      pbrMetallicRoughness: {
        baseColorFactor: s.color,
        baseColorTexture: textureInfo(s.textures?.baseColorTexture),
        metallicRoughnessTexture: textureInfo(
          s.textures?.metallicRoughnessTexture,
        ),
        metallicFactor: s.metalness,
        roughnessFactor: s.roughness,
      },
      normalTexture: textureInfo(s.textures?.normalTexture),
      emissiveTexture: textureInfo(s.textures?.emissiveTexture),
      occlusionTexture: textureInfo(s.textures?.occlusionTexture),
      emissiveFactor: s.emissive.map((value) => value / strength),
      ...coverage,
      extensions: Object.keys(extensions).length ? extensions : undefined,
    };
  }
  const materials: ReturnType<typeof encodeSurface>[] = [];
  const meshes: {
    extras?: { targetNames: readonly string[] };
    extensions?: Record<string, unknown>;
    name?: string;
    primitives: (ReturnType<typeof primitiveFor> & { material?: number })[];
  }[] = [];
  const lights: GlbPunctualLight[] = [];
  const cameras: GlbCamera[] = [];
  const skins: { joints: readonly number[]; inverseBindMatrices: number }[] =
    [];
  const skinIndices = new Map<GlbSkin, number>();
  const encodedNodes = nodes.map((node, index) => {
    const draws = drawsByNode[index];
    let light: number | undefined;
    if (node.light) {
      validateLight(node.light);
      light = lights.length;
      lights.push(node.light);
      extensionsUsed.add(LIGHTS_EXTENSION);
    }
    let camera: number | undefined;
    if (node.camera) {
      validateCamera(node.camera);
      camera = cameras.length;
      cameras.push(node.camera);
    }
    let skin: number | undefined;
    const joints = node.geometry?.joints;
    if (node.skin && draws.length) {
      const rig = node.skin;
      if (
        !joints ||
        !node.geometry?.weights ||
        joints.some((index) => index >= rig.joints.length)
      )
        throw new RangeError("Mesh joint streams do not match the skeleton.");
      skin = skinIndices.get(rig);
      if (skin === undefined) {
        if (
          !rig.joints.length ||
          new Set(rig.joints).size !== rig.joints.length ||
          rig.joints.some(
            (index) => !Number.isInteger(index) || !nodes[index],
          ) ||
          rig.inverseBindMatrices.length !== rig.joints.length * 16
        )
          throw new RangeError(
            "Invalid glTF skin joint list or inverse bind matrices.",
          );
        for (let i = 0; i < rig.inverseBindMatrices.length; i += 16) {
          const m = rig.inverseBindMatrices;
          if (
            m[i + 3] !== 0 ||
            m[i + 7] !== 0 ||
            m[i + 11] !== 0 ||
            m[i + 15] !== 1
          )
            throw new RangeError("glTF inverse bind matrices must be affine.");
        }
        skin = skins.length;
        skins.push({
          joints: rig.joints,
          inverseBindMatrices: append(rig.inverseBindMatrices, 16),
        });
        skinIndices.set(rig, skin);
      }
    } else if (draws.length && (joints || node.geometry?.weights))
      throw new RangeError("Skinned geometry requires a scene skeleton.");
    let mesh: number | undefined;
    if (node.geometry && draws.length) {
      const source = node.geometry;
      const key = node.draws ?? node.surface;
      let names = meshIndices.get(source);
      if (!names) {
        names = new Map();
        meshIndices.set(source, names);
      }
      const namesKey = JSON.stringify(node.targetNames ?? null);
      let instances = names.get(namesKey);
      if (!instances) {
        instances = new Map();
        names.set(namesKey, instances);
      }
      mesh = instances.get(key);
      // Scene meshes may carry distinct material arrays with identical group draws.
      if (mesh === undefined && node.draws) {
        const authored = node.draws;
        for (const [other, index] of instances) {
          if (
            other &&
            !("color" in other) &&
            other.length === authored.length &&
            authored.every(
              (draw, i) =>
                draw.start === other[i].start &&
                draw.count === other[i].count &&
                draw.surface === other[i].surface,
            )
          ) {
            mesh = index;
            break;
          }
        }
      }
      if (mesh === undefined) {
        let geometry = primitiveCache.get(node.geometry);
        if (!geometry) {
          geometry = primitiveFor(node.geometry);
          primitiveCache.set(node.geometry, geometry);
        }
        if (
          node.targetNames &&
          (node.targetNames.length !== geometry.targets?.length ||
            !node.targetNames.every((name) => typeof name === "string"))
        )
          throw new RangeError("Invalid glTF mesh morph target names.");
        const shared = geometry;
        const primitives = draws.map(({ start, count, surface }) => {
          let material = surface && surfaces.get(surface);
          if (surface && material === undefined) {
            material = materials.length;
            const definition = encodeSurface(surface);
            materials.push(definition);
            deferExtensions(definition, surface.deferExtensions);
            surfaces.set(surface, material);
          }
          let attributes = shared.attributes;
          if (
            surface?.vertexColors === false &&
            attributes.COLOR_0 !== undefined
          ) {
            attributes = { ...attributes };
            delete attributes.COLOR_0;
          }
          let indices = shared.indices;
          if (count !== source.drawCount) {
            if (indices !== undefined) {
              const accessor = accessors[indices];
              indices = accessors.length;
              accessors.push({
                ...accessor,
                byteOffset: start * (accessor.componentType === 5123 ? 2 : 4),
                count,
              });
            } else {
              const sequential =
                start + count <= 65535
                  ? new Uint16Array(count)
                  : new Uint32Array(count);
              for (let i = 0; i < count; i++) sequential[i] = start + i;
              indices = append(sequential, 1);
            }
          }
          return { ...shared, attributes, indices, material };
        });
        mesh = meshes.length;
        meshes.push({
          name: node.name,
          extras: node.targetNames
            ? { targetNames: node.targetNames }
            : undefined,
          primitives,
          extensions: resourceExtensions(node.writeMeshExtensions),
        });
        instances.set(key, mesh);
      }
    }
    if (
      node.trs &&
      (node.matrix ||
        node.trs.translation.length !== 3 ||
        node.trs.rotation.length !== 4 ||
        node.trs.scale.length !== 3 ||
        ![
          ...node.trs.translation,
          ...node.trs.rotation,
          ...node.trs.scale,
        ].every(Number.isFinite) ||
        Math.abs(Math.hypot(...node.trs.rotation) - 1) > 0.00001)
    )
      throw new RangeError("Invalid glTF node TRS.");
    if (node.matrix && !isTrsMatrix(node.matrix))
      throw new RangeError("Invalid glTF node matrix.");
    if (
      node.weights &&
      (draws.length || !node.geometry) &&
      (mesh === undefined ||
        node.weights.length !== meshes[mesh].primitives[0].targets?.length ||
        node.weights.some((v) => !Number.isFinite(v)))
    )
      throw new RangeError("Invalid glTF node morph weights.");
    const extensions = Object.create(null) as Record<string, unknown>;
    for (const source of [node.customExtensions, node.generatedExtensions]) {
      addExtensions(extensions, source, true);
    }
    if (light !== undefined) extensions[LIGHTS_EXTENSION] = { light };
    if (node.instances && (draws.length || !node.geometry)) {
      extensions[instancingExtension] = {
        attributes: instanceAttributes(node.instances, mesh !== undefined),
      };
      extensionsUsed.add(instancingExtension);
    }
    return {
      extras:
        node.extras === undefined
          ? undefined
          : cloneJsonValue(node.extras, "node.extras"),
      name: node.name,
      mesh,
      camera,
      extensions: Object.keys(extensions).length ? extensions : undefined,
      skin,
      matrix: node.matrix,
      translation: node.trs?.translation,
      rotation: node.trs?.rotation,
      scale: node.trs?.scale,
      children: node.children?.length ? node.children : undefined,
      weights: mesh === undefined ? undefined : node.weights,
    };
  });
  // Each serialized node must be reachable once from the scene roots.
  const seen = new Set<number>();
  const scenes: readonly GlbExportScene[] =
    roots.length && typeof roots[0] === "object"
      ? (roots as readonly GlbExportScene[])
      : [{ nodes: roots as readonly number[] }];
  if (
    defaultScene !== null &&
    (!Number.isInteger(defaultScene) ||
      defaultScene < 0 ||
      defaultScene >= scenes.length)
  )
    throw new RangeError("Invalid glTF default scene index.");
  const allRoots = new Set<number>();
  for (const scene of scenes) {
    if (new Set(scene.nodes).size !== scene.nodes.length)
      throw new RangeError("Duplicate glTF scene root.");
    for (const i of scene.nodes) allRoots.add(i);
  }
  const pending = Array.from(allRoots, (root) => ({ index: root, root }));
  const treeRoots = new Map<number, number>();
  while (pending.length) {
    const { index, root } = pending.pop()!;
    if (!Number.isInteger(index) || !nodes[index] || seen.has(index))
      throw new RangeError("Invalid glTF node hierarchy.");
    seen.add(index);
    treeRoots.set(index, root);
    for (const child of nodes[index].children ?? [])
      pending.push({ index: child, root });
  }
  if (seen.size !== nodes.length)
    throw new RangeError("Unreachable glTF scene node.");
  for (const skin of skins) {
    const root = treeRoots.get(skin.joints[0]);
    if (skin.joints.some((joint) => treeRoots.get(joint) !== root))
      throw new RangeError("glTF skin joints must share a common ancestor.");
  }
  if (scenes.length > 1 && skins.length) {
    const requiredRoots = new Map<number, Set<number>>();
    for (const [index, node] of encodedNodes.entries()) {
      if (node.skin === undefined) continue;
      const meshRoot = treeRoots.get(index)!;
      let needed = requiredRoots.get(meshRoot);
      if (!needed) {
        needed = new Set();
        requiredRoots.set(meshRoot, needed);
      }
      needed.add(treeRoots.get(skins[node.skin].joints[0])!);
    }
    for (const scene of scenes) {
      const members = new Set(scene.nodes);
      for (const root of members)
        for (const required of requiredRoots.get(root) ?? [])
          if (!members.has(required))
            throw new RangeError("glTF scene omits a referenced skeleton.");
    }
  }
  const encodedAnimations = animations.map((clip) => {
    if (!clip.channels.length)
      throw new RangeError("A glTF animation needs channels.");
    const targets = new Set<string>();
    const samplers = clip.channels.map((channel) => {
      const { node, path, times, values, interpolation } = channel;
      const target = String(node) + "." + path;
      const size = path === "weights" ? 1 : path === "rotation" ? 4 : 3;
      const mesh = encodedNodes[node]?.mesh;
      const components =
        path === "weights"
          ? mesh === undefined
            ? 0
            : (meshes[mesh].primitives[0].targets?.length ?? 0)
          : size;
      const cubic = interpolation === "CUBICSPLINE";
      if (
        !Number.isInteger(node) ||
        !nodes[node] ||
        nodes[node].matrix ||
        targets.has(target) ||
        !times.length ||
        times.some(
          (t, i) =>
            !Number.isFinite(t) || t < 0 || (i > 0 && t <= times[i - 1]),
        ) ||
        !components ||
        values.length !== times.length * components * (cubic ? 3 : 1)
      )
        throw new RangeError("Invalid glTF animation target, times or values.");
      if (path === "rotation") {
        for (let i = cubic ? 4 : 0; i < values.length; i += cubic ? 12 : 4) {
          if (
            Math.abs(
              Math.hypot(
                values[i],
                values[i + 1],
                values[i + 2],
                values[i + 3],
              ) - 1,
            ) > 0.00001
          )
            throw new RangeError(
              "glTF rotation keyframes must be unit quaternions.",
            );
        }
      }
      targets.add(target);
      return {
        input: append(times, 1, true, true),
        output: append(values, size, false, true),
        interpolation,
      };
    });
    return {
      name: clip.name,
      samplers,
      channels: clip.channels.map(({ node, path }, sampler) => ({
        sampler,
        target: { node, path },
      })),
    };
  });
  const document = {
    asset: { version: "2.0", copyright: copyright || undefined },
    scene: defaultScene ?? undefined,
    scenes: scenes.map((s) => {
      const extensions = {};
      addExtensions(extensions, s.extensions);
      return {
        name: s.name || undefined,
        nodes: s.nodes.length ? s.nodes : undefined,
        extras:
          s.extras === undefined
            ? undefined
            : cloneJsonValue(s.extras, "scene.extras"),
        extensions: Object.keys(extensions).length ? extensions : undefined,
      };
    }),
    nodes: encodedNodes.length ? encodedNodes : undefined,
    animations: encodedAnimations.length ? encodedAnimations : undefined,
    extensions: lights.length ? { [LIGHTS_EXTENSION]: { lights } } : undefined,
    cameras: cameras.length ? cameras : undefined,
    skins: skins.length ? skins : undefined,
    images: images.length ? images : undefined,
    samplers: samplers.length ? samplers : undefined,
    textures: textures.length ? textures : undefined,
    materials: materials.length ? materials : undefined,
    extensionsRequired: extensionsUsed.has(instancingExtension)
      ? [instancingExtension]
      : undefined,
    extensionsUsed: undefined as string[] | undefined,
    meshes: meshes.length ? meshes : undefined,
    accessors: accessors.length ? accessors : undefined,
    bufferViews: bufferViews.length ? bufferViews : undefined,
    buffers: binarySize ? [{ byteLength: binarySize }] : undefined,
  };
  return () => {
    document.extensionsUsed = extensionsUsed.size
      ? [...extensionsUsed]
      : undefined;
    const json = new TextEncoder().encode(JSON.stringify(document));
    const jsonLength = Math.ceil(json.length / 4) * 4;
    const binaryHeader = 20 + jsonLength;
    const total = binaryHeader + (binarySize ? 8 + binarySize : 0);
    if (total > 0xffffffff)
      throw new RangeError("GLB exceeds the unsigned 32-bit file length.");
    const buffer = new ArrayBuffer(total);
    const view = new DataView(buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, total, true);
    view.setUint32(12, jsonLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    const jsonChunk = new Uint8Array(buffer, 20, jsonLength);
    jsonChunk.set(json);
    jsonChunk.fill(0x20, json.byteLength);
    if (!binarySize) return buffer;
    view.setUint32(binaryHeader, binarySize, true);
    view.setUint32(binaryHeader + 4, 0x004e4942, true);
    const binaryBytes = new Uint8Array(buffer);
    for (let i = 0; i < streams.length; i++) {
      const stream = streams[i];
      let offset = binaryHeader + 8 + bufferViews[i].byteOffset;
      if (stream instanceof Uint8Array) {
        binaryBytes.set(stream, offset);
        continue;
      }
      if (stream instanceof Float32Array) {
        for (let k = 0; k < stream.length; k++) {
          const v = stream[k];
          if (v - v !== 0)
            throw new RangeError(
              "glTF attribute values must fit finite float32.",
            );
        }
      }
      if (IS_LITTLE_ENDIAN) {
        binaryBytes.set(
          new Uint8Array(stream.buffer, stream.byteOffset, stream.byteLength),
          offset,
        );
        continue;
      }
      /* v8 ignore start */
      for (let k = 0; k < stream.length; k++) {
        if (stream instanceof Float32Array)
          view.setFloat32(offset, stream[k], true);
        else if (stream instanceof Uint16Array)
          view.setUint16(offset, stream[k], true);
        else view.setUint32(offset, stream[k], true);
        offset += stream.BYTES_PER_ELEMENT;
      }
      /* v8 ignore stop */
    }
    return buffer;
  };
}

/** Exports one native unskinned geometry. UVs use glTF's top-origin convention and morph targets use deltas. */
export function exportGeometryGlb(
  geometry: BufferGeometry,
  name?: string,
): ArrayBuffer {
  return exportMeshHierarchyGlb([{ geometry, name }], [0]);
}
