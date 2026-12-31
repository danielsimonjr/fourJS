import { filters, wraps } from "./three-texture-sampling.js";
import { type AssetLoader, jsonLoader } from "@fourjs/assets";
import type { MaterialTexture } from "@fourjs/materials";
import { packThreeCubeFaces } from "./three-cube-faces.js";
import { Matrix3 } from "@fourjs/math";
import {
  Texture,
  encodeFloat16,
  float16Words,
  type TextureSource,
} from "@fourjs/render";

type RecordData = Readonly<Record<string, unknown>>;
type Pixels = Uint8Array | Uint16Array | Uint32Array | Float32Array;
/** Host decoders return tightly packed RGBA8 rows in the source image's top-to-bottom order. */
export interface ThreeHostImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}
/** Host callbacks for resolving externally stored images or borrowing native texture resources. */
export interface ThreeTextureImportOptions {
  /** Keep unmarked 2D FloatType RGBA images at binary32 precision. Defaults to binary16. */
  readonly preserveFloat32?: boolean;
  resolveImage?(url: string, uuid: string): ThreeHostImage | null | undefined;
  /** A caller-resolved material texture takes precedence over serialized source storage and remains caller-owned. */
  resolveTexture?(
    uuid: string,
    definition?: RecordData,
  ): MaterialTexture | null | undefined;
}
/** Serialized texture coordinates and source identity associated with a material-map UUID. */
export interface ThreeTextureBinding {
  readonly definition: RecordData;
  readonly image?: string;
  readonly mapping: number;
  readonly channel: number;
  /** Three's centered affine UV transform, before wrapping and image orientation. */
  readonly matrix: Matrix3;
}
/** UUID-indexed images, material maps and bindings, with ownership of generated native textures. */
export interface ThreeTextureResources {
  readonly images: ReadonlyMap<string, RecordData>;
  readonly textures: ReadonlyMap<string, MaterialTexture>;
  readonly bindings: ReadonlyMap<string, ThreeTextureBinding>;
  resolveTexture(
    this: void,
    uuid: string,
    definition?: RecordData,
  ): MaterialTexture | undefined;
  dispose(): void;
}
function bad(field: string): never {
  throw new RangeError("Unsupported or invalid Three texture " + field);
}
function record(value: unknown, field: string): RecordData {
  if (!value || typeof value !== "object" || Array.isArray(value)) bad(field);
  return value as RecordData;
}
function integer(
  value: unknown,
  min: number,
  max: number,
  field: string,
): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : bad(field);
}
function finite(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : bad("transform");
}
function pair(value: unknown, fallback: number): [number, number] {
  if (value === undefined) return [fallback, fallback];
  if (!Array.isArray(value) || value.length !== 2) bad("pair");
  return [finite(value[0]), finite(value[1])];
}
function index(input: unknown, field: string) {
  const result = new Map<string, RecordData>();
  if (input === undefined) return result;
  if (!Array.isArray(input)) bad(field);
  for (const entry of input) {
    const doc = record(entry, field);
    if (typeof doc.uuid !== "string" || !doc.uuid || result.has(doc.uuid))
      bad(field + " UUID");
    result.set(doc.uuid, doc);
  }
  return result;
}
function flag(value: unknown, fallback: boolean) {
  return value === undefined
    ? fallback
    : typeof value === "boolean"
      ? value
      : bad("flag");
}

interface ImagePixels {
  width: number;
  height: number;
  depth: number;
  dimension?: "array" | "3d";
  data: Pixels;
  host: boolean;
  type: number;
}
function readImage(
  source: RecordData,
  id: string,
  options: ThreeTextureImportOptions,
  cubeFace = false,
): ImagePixels {
  const host = typeof source.url === "string";
  if (host) {
    const raster = options.resolveImage?.(source.url as string, id);
    if (!raster) bad("unresolved image " + id);
    const width = integer(raster.width, 1, 0x7fffffff, "width"),
      height = integer(raster.height, 1, 0x7fffffff, "height");
    if (
      !(
        raster.data instanceof Uint8Array ||
        raster.data instanceof Uint8ClampedArray
      ) ||
      raster.data.length !== width * height * 4
    )
      bad("host RGBA8 image");
    return {
      width,
      height,
      depth: 1,
      data: new Uint8Array(raster.data),
      host,
      type: 1009,
    };
  }
  const src = record(source.url, "DataTexture image");
  const width = integer(src.width, 1, 0x7fffffff, "width"),
    height = integer(src.height, 1, 0x7fffffff, "height");
  const depth =
    src.depth === undefined ? 1 : integer(src.depth, 1, 0x7fffffff, "depth");
  const dimension =
    src.dimension === "array" || src.dimension === "3d"
      ? src.dimension
      : undefined;
  const values = src.data;
  const maxBytes = width * height * depth * 4;
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > maxBytes ||
    values.length < width * height
  )
    bad("image data length");
  const marked = src.fourJSFormat === "rgba32float";
  if (marked && src.type !== "Float32Array") bad("RGBA32F component type");
  if (src.type === "Float32Array") {
    if (
      marked ||
      (options.preserveFloat32 && !cubeFace && !dimension && depth === 1)
    ) {
      if (cubeFace || dimension || depth !== 1) bad("RGBA32F dimensions");
      const data = Float32Array.from(values, (v: unknown) => {
        if (
          typeof v !== "number" ||
          Math.fround(v) !== v ||
          !Number.isFinite(v)
        )
          bad("component outside exact finite binary32 range");
        return v;
      });
      return { width, height, depth, data, host, type: 1015 };
    }
    const data = Uint16Array.from(values, (v: unknown) => {
      if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 65504)
        bad("Float32 component outside finite binary16 range");
      return encodeFloat16(v);
    });
    return {
      width,
      height,
      depth,
      dimension,
      data,
      host,
      type: 1015,
    };
  }
  if (src.type === "Uint32Array") {
    if (values.length !== width * height * depth) bad("packed RGB word count");
    const data = Uint32Array.from(values, (v: unknown) =>
      integer(v, 0, 0xffffffff, "packed RGB word"),
    );
    // The same image may be referenced with different packed texture types.
    return { width, height, depth, dimension, data, host, type: 1014 };
  }
  const signed = src.type === "Int8Array";
  const half = src.type === "Uint16Array";
  if (
    !signed &&
    !half &&
    src.type !== "Uint8Array" &&
    src.type !== "Uint8ClampedArray"
  )
    bad("image component type");
  const read = (v: unknown) =>
    signed
      ? integer(v, -128, 127, "component")
      : integer(v, 0, half ? 65535 : 255, "component");
  return {
    width,
    height,
    depth,
    dimension,
    data: half ? Uint16Array.from(values, read) : Uint8Array.from(values, read),
    host,
    type: half ? 1016 : signed ? 1010 : 1009,
  };
}
/** Expand r187 UNSIGNED_SHORT_4_4_4_4 / 5_5_5_1 words in high-to-low RGBA order. */
function unpackRgba16(image: ImagePixels, type: 1017 | 1018): ImagePixels {
  const words = image.data;
  if (
    !(words instanceof Uint16Array) ||
    words.length !== image.width * image.height * image.depth
  )
    bad("packed RGBA storage");
  const data = new Uint8Array(words.length * 4);
  const rgb = (v: number) => Math.round(((v & 31) * 255) / 31);
  for (let i = 0; i < words.length; i++) {
    const word = words[i],
      start = 4 * i;
    if (type === 1017) {
      data[start] = (word >>> 12) * 17;
      data[start + 1] = ((word >>> 8) & 15) * 17;
      data[start + 2] = ((word >>> 4) & 15) * 17;
      data[start + 3] = (word & 15) * 17;
    } else {
      data[start] = rgb(word >>> 11);
      data[start + 1] = rgb(word >>> 6);
      data[start + 2] = rgb(word >>> 1);
      data[start + 3] = (word & 1) * 255;
    }
  }
  return { ...image, type, data };
}

/** Both unsigned packed RGB layouts fit exactly in binary16, including subnormals. */
function unpackRgb32(words: Uint32Array, type: 35902 | 35899): Uint16Array {
  const data = new Uint16Array(words.length * 4);
  for (let i = 0; i < words.length; i++) {
    const word = words[i],
      start = i * 4;
    if (type === 35902) {
      // RGB9_E5 shares a biased exponent across three nine-bit integers.
      const scale = 2 ** ((word >>> 27) - 24);
      data[start] = encodeFloat16((word & 511) * scale);
      data[start + 1] = encodeFloat16(((word >>> 9) & 511) * scale);
      data[start + 2] = encodeFloat16(((word >>> 18) & 511) * scale);
    } else {
      // R11F_G11F_B10F uses the binary16 exponent and fewer mantissa bits.
      const r = word & 2047,
        g = (word >>> 11) & 2047,
        b = word >>> 22;
      if (r >= 31 * 64 || g >= 31 * 64 || b >= 31 * 32)
        bad("non-finite packed RGB");
      data[start] = r << 4;
      data[start + 1] = g << 4;
      data[start + 2] = b << 5;
    }
    data[start + 3] = 0x3c00;
  }
  return data;
}

/** The definition fields that decide how an image's pixels are stored. */
function storageKey(doc: RecordData): string {
  return JSON.stringify([
    doc.format ?? null,
    doc.type ?? null,
    doc.flipY ?? null,
    doc.internalFormat ?? null,
    doc.compareFunction ?? null,
  ]);
}

const converted = /* @__PURE__ */ new WeakMap<
  ImagePixels,
  Map<string, ReturnType<typeof convert>>
>();
/** Texture definitions that store one image the same way share its converted pixels. */
function storage(image: ImagePixels, doc: RecordData) {
  let variants = converted.get(image);
  if (!variants)
    converted.set(
      image,
      (variants = new Map<string, ReturnType<typeof convert>>()),
    );
  const key = storageKey(doc);
  let result = variants.get(key);
  if (!result) variants.set(key, (result = convert(image, doc)));
  return result;
}

function convert(image: ImagePixels, doc: RecordData) {
  let format = doc.format ?? 1023;
  if (image.data instanceof Uint32Array) {
    if (format !== 1022 || (doc.type !== 35902 && doc.type !== 35899))
      bad("packed RGB storage");
    image = {
      ...image,
      data: unpackRgb32(image.data, doc.type),
      type: doc.type,
    };
    format = 1023;
  }
  if (format === 1021) {
    if (
      image.type !== 1009 ||
      image.data.length !== image.width * image.height * image.depth
    )
      bad("alpha storage");
    const data = new Uint8Array(image.data.length * 4);
    for (let i = 0; i < image.data.length; i++) data[i * 4 + 3] = image.data[i];
    image = { ...image, data };
    format = 1023;
  }
  if (format === 1023 && (doc.type === 1017 || doc.type === 1018))
    image = unpackRgba16(image, doc.type);
  const integerFormat =
    format === 1029 || format === 1031 || format === 1032 || format === 1033;
  if (
    integerFormat
      ? image.host || (image.type !== 1009 && image.type !== 1010)
      : image.type === 1010
  )
    bad("integer storage");
  const channels =
    format === 1023 || format === 1033
      ? 4
      : format === 1022 || format === 1032
        ? 3
        : format === 1030 || format === 1031
          ? 2
          : format === 1028 || format === 1029
            ? 1
            : bad("pixel format");
  const half = image.data instanceof Uint16Array;
  const full = image.data instanceof Float32Array;
  const texels = image.width * image.height * image.depth;
  if (
    (doc.type ?? 1009) !== image.type ||
    image.data.length !== texels * channels ||
    ((half || full) && channels !== 4) ||
    doc.internalFormat != null ||
    doc.compareFunction != null
  )
    bad("storage");
  const flip = flag(doc.flipY, image.host);
  const stride = image.width * channels,
    outChannels = integerFormat || channels === 3 ? 4 : channels,
    layerStride = image.width * image.height * outChannels;
  let pixels = image.data;
  if (flip || channels !== outChannels) {
    pixels = full
      ? new Float32Array(texels * outChannels)
      : half
        ? new Uint16Array(texels * outChannels)
        : new Uint8Array(texels * outChannels);
    for (let layer = 0; layer < image.depth; layer++) {
      const layerFrom = layer * image.width * image.height * channels,
        layerTo = layer * layerStride;
      for (let y = 0; y < image.height; y++) {
        const from = layerFrom + (flip ? image.height - 1 - y : y) * stride,
          to = layerTo + y * image.width * outChannels;
        if (channels === outChannels)
          pixels.set(image.data.subarray(from, from + stride), to);
        else
          for (let x = 0; x < image.width; x++) {
            const offset = from + x * channels;
            pixels.set(
              image.data.subarray(offset, offset + channels),
              to + x * 4,
            );
            // Missing colors stay zero. Integer one and unorm one have distinct encodings.
            pixels[to + x * 4 + 3] = integerFormat ? 1 : 255;
          }
      }
    }
  }
  const nativeFormat = integerFormat
    ? image.type === 1010
      ? "rgba8sint"
      : "rgba8uint"
    : full
      ? "rgba32float"
      : half
        ? "rgba16float"
        : channels === 1
          ? "r8unorm"
          : channels === 2
            ? "rg8unorm"
            : "rgba8unorm";
  return {
    width: image.width,
    height: image.height,
    ...(image.depth > 1 ? { depth: image.depth } : {}),
    ...(image.dimension ? { dimension: image.dimension } : {}),
    format: nativeFormat,
    data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
  } as const;
}
/** Convert decoded pixels and serialized sampling options into a native texture source. */
export function textureSource(
  image: ImagePixels,
  doc: RecordData,
): TextureSource {
  return sampledSource(storage(image, doc), doc, image.host);
}

/** Apply the same validated sampler to decoded pixels and authored block levels. */
export function sampledSource(
  source: TextureSource,
  doc: RecordData,
  host = false,
): TextureSource {
  const [s, t] = pair(doc.wrap, 1001);
  const min = integer(
    doc.minFilter ?? (host ? 1008 : 1003),
    1003,
    1008,
    "minFilter",
  );
  const mag = doc.magFilter ?? (host ? 1006 : 1003);
  const color = doc.colorSpace;
  const options: TextureSource = {
    ...source,
    ...(typeof doc.name === "string" && doc.name ? { name: doc.name } : {}),
    wrapS: wraps[integer(s, 1000, 1002, "wrapS") - 1000],
    wrapT: wraps[integer(t, 1000, 1002, "wrapT") - 1000],
    minFilter: filters[min - 1003],
    filter:
      mag === 1006 ? "linear" : mag === 1003 ? "nearest" : bad("magFilter"),
    mipmaps: flag(doc.generateMipmaps, host),
    anisotropy: finite(doc.anisotropy ?? 1),
    premultiplyAlpha: flag(doc.premultiplyAlpha, false),
    mipmapsAutoUpdate: flag(doc.mipmapsAutoUpdate, true),
    normalized: flag(doc.normalized, false),
    colorSpace:
      color === "srgb"
        ? "srgb"
        : color === "srgb-linear" || color === undefined
          ? "linear"
          : color === ""
            ? undefined
            : bad("color space"),
    // Only an explicit r187 `""` (NoColorSpace) is preserved for re-export.
    // An omitted key keeps the historical working-space `linear` tag.
    colorSpaceJson: color === "" ? "" : undefined,
  };
  return options;
}

const packedCubes = /* @__PURE__ */ new WeakMap<
  ImagePixels[],
  Map<string, Uint8Array>
>();

/** Three samples serialized cube images in a left-handed frame. Convert faces to native cube coordinates once. */
function createResource(
  image: ImagePixels | ImagePixels[],
  doc: RecordData,
  mapping: number,
): Texture {
  if (!Array.isArray(image)) {
    if (![300, 303, 304].includes(mapping)) bad("2D texture mapping");
    return new Texture(textureSource(image, doc));
  }
  if (![301, 302].includes(mapping) || image.length !== 6)
    bad("cube mapping or face count");
  // ObjectLoader constructs a CubeTexture for face arrays even when individual faces are DataTextures.
  const cubeOptions = {
    magFilter: 1006,
    minFilter: 1008,
    generateMipmaps: true,
    flipY: false,
    ...doc,
  };
  const faces = image.map((face) => textureSource(face, cubeOptions));
  let variants = packedCubes.get(image);
  if (!variants)
    packedCubes.set(image, (variants = new Map<string, Uint8Array>()));
  const key = storageKey(cubeOptions);
  let data = variants.get(key);
  if (!data) variants.set(key, (data = packThreeCubeFaces(faces)));
  return new Texture({ ...faces[0], dimension: "cube", data });
}

type Fields = Record<string, unknown>;

/**
 * r187 mints a `TextureSource` UUID at construction, so a source's identity
 * outlives any one document. fourJS sources are anonymous structural objects,
 * so the writer assigns a UUID the first time a source is exported and keeps
 * it for the object's lifetime — two textures sharing one source write one
 * image record, in this document and the next, exactly as r187 does.
 */
const sourceIds = /* @__PURE__ */ new WeakMap<object, string>();
let nextSourceId = 0;
function sourceId(source: TextureSource): string {
  let id = sourceIds.get(source);
  if (id === undefined)
    sourceIds.set(source, (id = "source-" + nextSourceId++));
  return id;
}

/** Stable image-table UUID for a shared {@link TextureSource}, as r187's `TextureSource` UUID. */
export function threeImageSourceUuid(source: TextureSource): string {
  return sourceId(source);
}

/** Typed array views require aligned offsets, but texture byte slices need not be aligned. */
function imageComponents(format: Texture["format"], bytes: Uint8Array) {
  if (format === "rgba16float") return float16Words(bytes);
  if (format === "rgba8sint")
    return new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format !== "rgba32float") return bytes;
  const aligned = bytes.byteOffset % 4 === 0 ? bytes : Uint8Array.from(bytes);
  const floats = new Float32Array(
    aligned.buffer,
    aligned.byteOffset,
    aligned.byteLength / 4,
  );
  // JSON.stringify converts non-finite values to null and negative zero to positive zero.
  if (floats.some((value) => !Number.isFinite(value) || Object.is(value, -0)))
    throw new RangeError(
      "RGBA32F image component cannot round-trip through JSON.",
    );
  return floats;
}

/**
 * Serialises a native texture's CPU texels as r187 `TextureSource.toJSON`'s
 * `url`: one data-texture pixel table (`data` as a plain array, `width`,
 * `height` and the typed-array name), or six of them for a cube, in three's
 * face order and orientation — the same records
 * {@link parseThreeTextureResources} and r187's `ObjectLoader` read back.
 *
 * Shared by `writeThreeTexture` and the environment writer so scene
 * backdrops and standalone records embed sources the same way.
 *
 * @param texture native texture whose current texels are embedded
 * @returns the r187 `url` value for the texture's source
 * @throws when the texture carries no CPU-side texels, has authored or
 * compressed mip levels, or its format has no image-table layout both
 * readers restore — supply external texture and image records instead.
 */
export function threeImageURL(texture: Texture): Fields | Fields[] {
  const source = texture.source,
    { width, height, data } = source;
  if (
    !data ||
    !jsonFormats.has(texture.format) ||
    source.levels ||
    source.cubeMips?.length ||
    source.radianceMips?.length ||
    texture.cubeMips?.length
  )
    throw new RangeError(
      "Supply an external Three texture for this image format or storage.",
    );
  const depth = texture.dimension === "cube" ? 1 : texture.depth;
  const image = (bytes: Uint8Array, perFace = false) => {
    const pixels = imageComponents(texture.format, bytes);
    const table: Fields = {
      data: Array.from(pixels),
      width,
      height,
      type: pixels.constructor.name,
    };
    if (texture.format === "rgba32float") table.fourJSFormat = texture.format;
    if (!perFace && depth > 1) table.depth = depth;
    if (
      !perFace &&
      (texture.dimension === "array" || texture.dimension === "3d")
    )
      table.dimension = texture.dimension;
    return table;
  };
  if (texture.dimension !== "cube") return image(data);
  const stride = data.length / 6;
  // The face swap and pixel reflection are their own inverse.
  const faces = Array.from({ length: 6 }, (_, i) => ({
    width,
    height,
    data: data.subarray(i * stride, (i + 1) * stride),
  }));
  const packed = packThreeCubeFaces(faces);
  return faces.map((_, i) =>
    image(packed.subarray(i * stride, (i + 1) * stride), true),
  );
}

/**
 * r187 `Texture.toJSON` storage constants by native {@link Texture.format}:
 * `format` (RGBA/RG/R/Red and the packed integer form) and `type`.
 */
const jsonFormats = /* @__PURE__ */ new Map<
  string,
  { format: number; type: number }
>([
  ["rgba8unorm", { format: 1023, type: 1009 }],
  ["r8unorm", { format: 1028, type: 1009 }],
  ["rg8unorm", { format: 1030, type: 1009 }],
  ["rgba8uint", { format: 1033, type: 1009 }],
  ["rgba8sint", { format: 1033, type: 1010 }],
  ["rgba16float", { format: 1023, type: 1016 }],
  ["rgba32float", { format: 1023, type: 1015 }],
]);

/**
 * r187's `offset`, `repeat` and `rotation` for one texture binding.
 *
 * fourJS keeps a material slot's UVs as an affine matrix
 * ({@link ThreeTextureBinding.matrix}), while r187 keeps the parameters the
 * centered transform was built from. The parameters are the authoritative
 * form here: a signed or zero `repeat` cannot be recovered from the matrix
 * (`setUvTransform` folds the magnitudes into `repeat` and the sign into the
 * rotation), so a caller passes the authored triple and the writer stores it
 * unchanged.
 */
export interface ThreeTextureUv {
  /** Texel-space translation, r187 `offset`. */
  readonly offset: readonly [number, number];
  /** Signed scale, r187 `repeat`. */
  readonly repeat: readonly [number, number];
  /** Counterclockwise angle in **radians**, r187 `rotation`. */
  readonly rotation: number;
  /** Pivot the scale and rotation act about, r187 `center`. Defaults to the origin. */
  readonly center?: readonly [number, number];
}

/** r187 `Texture.toJSON` fields fourJS holds outside the texture: mapping, UV set, binding transform and user data. */
export interface ThreeTextureWriteOptions {
  /** r187 mapping constant. Defaults to 301 (`CubeReflectionMapping`) for a cube and 300 (`UVMapping`) otherwise. */
  mapping?: number;
  /** UV attribute index. Defaults to 0. */
  channel?: number;
  /** The binding's authored UV parameters. Defaults to no offset, unit repeat and no rotation. */
  uv?: ThreeTextureUv;
  /**
   * r187 `Texture.userData`, written only when non-empty, as r187 does.
   * fourJS textures carry no user data of their own, so an importing caller
   * replays the `userData` a Three document carried here.
   */
  userData?: Record<string, unknown>;
}

/** The document cache r187 `Texture.toJSON` shares across one export, keyed by UUID. */
export interface ThreeTextureJSONMeta {
  /** Texture records already written for this document, keyed by texture UUID. */
  textures: Record<string, Fields>;
  /** Image source records already written for this document, keyed by source UUID — r187's `meta.images`. */
  images: Record<string, Fields>;
}

/**
 * Writes an r187 `Texture.toJSON` record for a native texture.
 *
 * A **root call** — `meta` omitted or a string, matching r187's
 * `meta === undefined || typeof meta === "string"` test — writes the
 * `metadata` header (version 4.7, type `"Texture"`, generator
 * `"Texture.toJSON"`) and the texture's `image` source UUID, but no image
 * table. A document call records the result in `meta.textures` and the
 * texture's source in `meta.images` — one record per shared source — and
 * returns that same texture object on a second call for the same texture, so
 * one texture shared by several materials is one record and callers that
 * compare identity agree with r187.
 *
 * The embedded `url` carries the texture's current CPU texels. The writer
 * rejects formats and mip layouts that {@link parseThreeTextureResources}
 * cannot restore without changing the pixels.
 *
 * @param texture native texture to describe
 * @param meta document cache, or a string/path for a root call
 * @param options mapping constant, UV channel, the binding's UV parameters and texture user data
 */
export function writeThreeTexture(
  texture: Texture,
  meta?: ThreeTextureJSONMeta | string,
  options: ThreeTextureWriteOptions = {},
): Fields {
  if (typeof meta === "object") {
    if (!meta.images)
      throw new TypeError(
        "Three texture JSON meta requires an images table alongside textures.",
      );
    const cached = meta.textures[texture.id];
    if (cached !== undefined) return cached;
  }
  // r187 writes the header on every call, root or not; the cache is what keeps
  // a shared texture to one object, not a branch on the header.
  const { uuid, name, ...fields } = writeThreeTextureRecord(texture, options);
  const image = sourceId(texture.source);
  const record: Fields = {
    metadata: { version: 4.7, type: "Texture", generator: "Texture.toJSON" },
    uuid,
    name,
    image,
    ...fields,
  };
  if (typeof meta === "object") {
    // r187 evaluates `this.source.toJSON(meta)` before caching the texture
    // record, so a source the readers cannot restore leaves the document
    // untouched rather than half-written.
    if (meta.images[image] === undefined)
      meta.images[image] = { uuid: image, url: threeImageURL(texture) };
    meta.textures[texture.id] = record;
  }
  return record;
}

/**
 * r187's `colorSpace` string for a native texture.
 *
 * fourJS spells the working space `"linear"`; r187 spells it `"srgb-linear"`.
 * Use {@link Texture.colorSpace}'s resolution (and `role`) so an untagged
 * working-space texture serialises the same way `three-environment-writer.ts`
 * did on `main`, not r187's empty `NoColorSpace` default. A `"data"` map with
 * no authored tag still serialises as `""`, matching r187 data textures.
 */
function colorSpaceTag(texture: Texture): string {
  const json = texture.source.colorSpaceJson;
  if (json !== undefined) return json;
  if (texture.source.colorSpace !== undefined) {
    return texture.source.colorSpace === "srgb" ? "srgb" : "srgb-linear";
  }
  if (texture.role === "color") return "srgb";
  if (texture.role === "data") return "";
  return "srgb-linear";
}

/**
 * An r187 `Texture.toJSON` record without the `metadata` header and `image`
 * UUID: the sampler and format half plus `userData` when non-empty.
 *
 * Every field r187 writes for these concerns is present and shaped the way
 * r187 shapes it: `wrap` is the two-element `[wrapS, wrapT]` array rather than
 * two keys, `rotation` is radians, and `internalFormat` is written as `null`
 * (fourJS names no GL internal format) instead of being dropped — `ObjectLoader`
 * reads a missing key and `null` the same, but a field comparison does not.
 * `userData` is written only when the caller supplies a non-empty object,
 * matching r187's `Object.keys(this.userData).length > 0` guard.
 *
 * Exported for `three-environment-writer.ts` only (it splices its own `image`
 * UUID into r187's key order); it is not part of the package's public surface.
 * Prefer {@link writeThreeTexture}.
 *
 * @param texture native texture to describe
 * @param options mapping constant, UV channel, the binding's UV parameters and texture user data
 */
export function writeThreeTextureRecord(
  texture: Texture,
  options: ThreeTextureWriteOptions = {},
): Fields {
  const storage = jsonFormats.get(texture.format);
  if (!storage)
    throw new RangeError(
      "Three texture JSON cannot represent " +
        texture.format +
        " storage; supply the record and its compressed image.",
    );
  const uv = options.uv;
  return {
    uuid: texture.id,
    name: texture.name,
    mapping: options.mapping ?? (texture.dimension === "cube" ? 301 : 300),
    channel: options.channel ?? 0,
    repeat: uv ? [...uv.repeat] : [1, 1],
    offset: uv ? [...uv.offset] : [0, 0],
    center: uv?.center ? [...uv.center] : [0, 0],
    rotation: uv?.rotation ?? 0,
    wrap: [
      1000 + wraps.indexOf(texture.wrapS),
      1000 + wraps.indexOf(texture.wrapT),
    ],
    format: storage.format,
    internalFormat: null,
    type: storage.type,
    normalized: texture.normalized,
    colorSpace: colorSpaceTag(texture),
    minFilter: 1003 + filters.indexOf(texture.minFilter),
    magFilter: texture.filter === "linear" ? 1006 : 1003,
    anisotropy: texture.anisotropy,
    flipY: false,
    generateMipmaps: texture.mipmaps,
    mipmapsAutoUpdate: texture.mipmapsAutoUpdate,
    premultiplyAlpha: texture.premultiplyAlpha,
    // r187's `CubeTexture` overrides only `flipY`; `unpackAlignment` keeps the
    // base `Texture` default of 4, where a `DataTexture` sets 1. A fourJS cube
    // is always RGBA8 or RGBA16F, so its row bytes are a multiple of 4 and the
    // aligned value describes it exactly.
    unpackAlignment: texture.dimension === "cube" ? 4 : 1,
    ...(options.userData && Object.keys(options.userData).length > 0
      ? { userData: structuredClone(options.userData) }
      : {}),
  };
}

/** Reads Object3D or material JSON texture/image tables. Host image decoding is supplied explicitly. */
export function parseThreeTextureResources(
  input: unknown,
  options: ThreeTextureImportOptions = {},
): ThreeTextureResources {
  const root = record(input, "document"),
    images = index(root.images, "image"),
    defs = index(root.textures, "texture");
  const textures = new Map<string, MaterialTexture>(),
    bindings = new Map<string, ThreeTextureBinding>(),
    decoded = new Map<string, ImagePixels | ImagePixels[]>(),
    owned: Texture[] = [];
  let disposed = false;
  function dispose() {
    disposed = true;
    for (const texture of owned) texture.dispose();
    owned.length = 0;
    textures.clear();
    bindings.clear();
    images.clear();
    decoded.clear();
  }
  function resolveTexture(id: string, definition?: RecordData) {
    if (disposed) return undefined;
    const texture =
      textures.get(id) ?? options.resolveTexture?.(id, definition);
    if (texture) textures.set(id, texture);
    return texture ?? undefined;
  }
  try {
    for (const [id, doc] of defs) {
      let texture = options.resolveTexture?.(id, doc);
      const imageId = doc.image;
      if (imageId !== undefined && (typeof imageId !== "string" || !imageId))
        bad("image UUID");
      const mapping = integer(
        doc.mapping ?? 300,
        0,
        Number.MAX_SAFE_INTEGER,
        "mapping",
      );
      const channel = integer(doc.channel ?? 0, 0, 3, "channel");
      const matrix = new Matrix3().setUvTransform(
        ...pair(doc.offset, 0),
        ...pair(doc.repeat, 1),
        finite(doc.rotation ?? 0),
        ...pair(doc.center, 0),
      );
      bindings.set(id, {
        definition: doc,
        image: imageId,
        mapping,
        channel,
        matrix,
      });
      if (!texture) {
        if (!imageId) bad("image UUID");
        let image = decoded.get(imageId);
        if (!image) {
          const src = images.get(imageId);
          if (!src) bad("missing image " + imageId);
          if (Array.isArray(src.url)) {
            if (src.url.length !== 6) bad("cube face count");
            image = src.url.map((url: unknown) =>
              readImage({ url }, imageId, options, true),
            );
          } else image = readImage(src, imageId, options);
          decoded.set(imageId, image);
        }
        const created = createResource(image, doc, mapping);
        owned.push(created);
        texture = created;
      }
      textures.set(id, texture);
    }
    return { images, textures, bindings, resolveTexture, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

/** AssetManager loader for a document containing Three.js texture and image resources. */
export function createThreeTextureLoader(
  options: ThreeTextureImportOptions = {},
): AssetLoader<ThreeTextureResources> {
  return {
    name: "three-textures",
    async load(response, url, context) {
      return parseThreeTextureResources(
        await jsonLoader.load(response, url, context),
        options,
      );
    },
  };
}
