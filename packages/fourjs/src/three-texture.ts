import { type AssetLoader, jsonLoader } from "@fourjs/assets";
import type { MaterialTexture } from "@fourjs/materials";
import { Matrix3 } from "@fourjs/math";
import { Texture, encodeFloat16, type TextureSource } from "@fourjs/render";

type RecordData = Readonly<Record<string, unknown>>;
type Pixels = Uint8Array | Uint16Array;
/** Host decoders return tightly packed RGBA8 rows in the source image's top-to-bottom order. */
export interface ThreeHostImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}
/** Host callbacks for resolving externally stored images or borrowing native texture resources. */
export interface ThreeTextureImportOptions {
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
  data: Pixels;
  host: boolean;
  type: number;
}
function readImage(
  source: RecordData,
  id: string,
  options: ThreeTextureImportOptions,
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
      data: new Uint8Array(raster.data),
      host,
      type: 1009,
    };
  }
  const src = record(source.url, "DataTexture image");
  const width = integer(src.width, 1, 0x7fffffff, "width"),
    height = integer(src.height, 1, 0x7fffffff, "height");
  const values = src.data;
  if (
    !Array.isArray(values) ||
    !values.length ||
    values.length > width * height * 4 ||
    values.length < width * height
  )
    bad("image data length");
  if (src.type === "Float32Array") {
    const data = Uint16Array.from(values, (v: unknown) => {
      if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 65504)
        bad("Float32 component outside finite binary16 range");
      return encodeFloat16(v);
    });
    return { width, height, data, host, type: 1015 };
  }
  const half = src.type === "Uint16Array";
  if (!half && src.type !== "Uint8Array" && src.type !== "Uint8ClampedArray")
    bad("image component type");
  const read = (v: unknown) => integer(v, 0, half ? 65535 : 255, "component");
  return {
    width,
    height,
    data: half ? Uint16Array.from(values, read) : Uint8Array.from(values, read),
    host,
    type: half ? 1016 : 1009,
  };
}
const wraps = ["repeat", "clamp-to-edge", "mirrored-repeat"] as const;
const filters = [
  "nearest",
  "nearest-mipmap-nearest",
  "nearest-mipmap-linear",
  "linear",
  "linear-mipmap-nearest",
  "linear-mipmap-linear",
] as const;
function storage(image: ImagePixels, doc: RecordData) {
  const format = doc.format ?? 1023;
  const channels =
    format === 1023
      ? 4
      : format === 1022
        ? 3
        : format === 1030
          ? 2
          : format === 1028
            ? 1
            : bad("pixel format");
  const half = image.data instanceof Uint16Array;
  if (
    (doc.type ?? 1009) !== image.type ||
    image.data.length !== image.width * image.height * channels ||
    (half && channels !== 4) ||
    doc.internalFormat != null ||
    doc.normalized === true ||
    doc.compareFunction != null
  )
    bad("storage");
  if (flag(doc.premultiplyAlpha, false)) bad("premultiplied alpha");
  const flip = flag(doc.flipY, image.host);
  const stride = image.width * channels,
    outChannels = channels === 3 ? 4 : channels;
  let pixels = image.data;
  if (flip || channels === 3) {
    pixels = half
      ? new Uint16Array(image.data.length)
      : new Uint8Array(image.width * image.height * outChannels);
    for (let y = 0; y < image.height; y++) {
      const from = (flip ? image.height - 1 - y : y) * stride,
        to = y * image.width * outChannels;
      if (channels !== 3)
        pixels.set(image.data.subarray(from, from + stride), to);
      else
        for (let x = 0; x < image.width; x++) {
          pixels.set(
            image.data.subarray(from + x * 3, from + x * 3 + 3),
            to + x * 4,
          );
          pixels[to + x * 4 + 3] = 255;
        }
    }
  }
  const nativeFormat = half
    ? "rgba16float"
    : channels === 1
      ? "r8unorm"
      : channels === 2
        ? "rg8unorm"
        : "rgba8unorm";
  return {
    width: image.width,
    height: image.height,
    format: nativeFormat,
    data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
  } as const;
}
function textureSource(image: ImagePixels, doc: RecordData): TextureSource {
  const source = storage(image, doc);
  const [s, t] = pair(doc.wrap, 1001);
  const min = integer(
    doc.minFilter ?? (image.host ? 1008 : 1003),
    1003,
    1008,
    "minFilter",
  );
  const mag = doc.magFilter ?? (image.host ? 1006 : 1003);
  const color = doc.colorSpace ?? "";
  const options: TextureSource = {
    ...source,
    wrapS: wraps[integer(s, 1000, 1002, "wrapS") - 1000],
    wrapT: wraps[integer(t, 1000, 1002, "wrapT") - 1000],
    minFilter: filters[min - 1003],
    filter:
      mag === 1006 ? "linear" : mag === 1003 ? "nearest" : bad("magFilter"),
    mipmaps: flag(doc.generateMipmaps, image.host),
    anisotropy: finite(doc.anisotropy ?? 1),
    colorSpace:
      color === "srgb"
        ? "srgb"
        : color === "" || color === "srgb-linear"
          ? "linear"
          : bad("color space"),
  };
  return options;
}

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
  const first = faces[0],
    size = first.width;
  if (
    faces.some(
      (face) =>
        face.width !== size ||
        face.height !== size ||
        face.format !== first.format,
    )
  )
    bad("cube face shape or format");
  const faceBytes = first.data!.length,
    stride = faceBytes / (size * size),
    data = new Uint8Array(faceBytes * 6);
  for (let f = 0; f < 6; f++) {
    const src = faces[f === 0 ? 1 : f === 1 ? 0 : f].data!;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const from = (y * size + size - 1 - x) * stride;
        const to = f * faceBytes + (y * size + x) * stride;
        for (let byte = 0; byte < stride; byte++)
          data[to + byte] = src[from + byte];
      }
  }
  return new Texture({ ...first, dimension: "cube", data });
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
              readImage({ url }, imageId, options),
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
