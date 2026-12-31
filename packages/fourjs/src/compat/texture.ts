import { Matrix3, Vector2, type Vector3 } from "@fourjs/math";
import { FloatType, HalfFloatType } from "./constants.js";
import { mapTextureUv } from "@fourjs/materials";
import {
  Texture as NativeTexture,
  ArrayTexture as NativeArrayTexture,
  VideoTexture as NativeVideo,
  VideoFrameTexture as NativeFrame,
  type VideoTextureSource,
  DEFAULT_RASTER_MAXIMUM_BYTES,
  encodeFloat16,
  createPrefilteredEnvironment,
  createRadianceCube,
  markTextureUpdateRanges,
} from "@fourjs/render";
import { packThreeCubeFaces } from "../three-cube-faces.js";
import { panoramaFaces } from "../three-environment.js";
import { textureSource } from "../three-texture.js";
import { wraps } from "../three-texture-sampling.js";
import { materialResourceUuid } from "./material-id.js";
import {
  checkRaster,
  ImageUtils,
  imagePixels,
  imageSize,
  videoSurface,
  type BrowserImage,
  type DataImage,
  type FrameImage,
  type Pixels,
  type TextureImage,
} from "./image-utils.js";
export {
  ImageUtils,
  type BrowserImage,
  type ByteImage,
  type FrameImage,
  type TextureImage,
} from "./image-utils.js";
export { TextureSource as Source };

export const UVMapping = 300;
export const CubeReflectionMapping = 301,
  CubeRefractionMapping = 302,
  EquirectangularReflectionMapping = 303,
  EquirectangularRefractionMapping = 304;
export const RepeatWrapping = 1000,
  ClampToEdgeWrapping = 1001,
  MirroredRepeatWrapping = 1002;
export const NearestFilter = 1003,
  NearestMipmapNearestFilter = 1004,
  NearestMipmapLinearFilter = 1005;
export const LinearFilter = 1006,
  LinearMipmapNearestFilter = 1007,
  LinearMipmapLinearFilter = 1008;
export const UnsignedByteType = 1009,
  RGBFormat = 1022,
  RGBAFormat = 1023,
  RedFormat = 1028,
  RGFormat = 1030;
export const NoColorSpace = "",
  SRGBColorSpace = "srgb",
  LinearSRGBColorSpace = "srgb-linear";

type Doc = Record<string, unknown>;
/** Shared serialized texture and image records indexed by UUID. */
export interface TextureMeta {
  images: Record<string, Doc>;
  textures: Record<string, Doc>;
}

/** One level of compressed blocks, including every layer of an array. */
export interface BlockMip {
  width: number;
  height: number;
  data: Uint8Array;
}
/** A cube face with a separate chain of authored block levels. */
export interface BlockFace {
  width: number;
  height: number;
  mipmaps: readonly BlockMip[];
}
/** One cubemap face with a shared cube-wide sampler. */
export type CubeImage = BrowserImage | DataImage | DataTexture | BlockFace;
type Storage = TextureImage | CubeImage[] | null;

function faceImage(face: CubeImage) {
  if (face && "mipmaps" in face)
    return { width: face.width, height: face.height, data: null };
  return face instanceof DataTexture ? face.image : face;
}
function sizeOf(image: Storage) {
  return imageSize(Array.isArray(image) ? faceImage(image[0]) : image);
}

// Validate all six dimensions and the total expanded byte budget before
// allocating a canvas, converting any pixels or serializing large arrays.
function checkFaces(images: CubeImage[]) {
  if (images.length !== 6)
    throw new RangeError("A cube texture requires six faces.");
  const { width } = sizeOf(images);
  checkRaster(width, width, 6 * 4);
  for (const face of images) {
    const size = imageSize(faceImage(face));
    if (size.width !== width || size.height !== width)
      throw new RangeError("Cube faces must be equally sized squares.");
  }
}

function serializeStorage(source: Storage) {
  if (!Array.isArray(source)) return serializeImage(source);
  if (source.length) checkFaces(source);
  return source.map((face) => serializeImage(faceImage(face)));
}

let nextSource = 0;
function serializeImage(source: TextureImage | null) {
  if (!source) return "";
  if (
    "data" in source &&
    (source.data instanceof Uint8Array ||
      source.data instanceof Uint16Array ||
      source.data instanceof Float32Array)
  ) {
    const depth = "depth" in source ? source.depth : 1;
    if (typeof depth !== "number" || !Number.isSafeInteger(depth) || depth < 1)
      throw new RangeError("Invalid image depth.");
    checkRaster(
      source.width,
      source.height,
      depth * source.data.BYTES_PER_ELEMENT,
    );
    if (
      source.data.length >
      Math.min(
        DEFAULT_RASTER_MAXIMUM_BYTES / source.data.BYTES_PER_ELEMENT,
        source.width * source.height * depth * 4,
      )
    )
      throw new RangeError("Invalid image byte count.");
    return {
      width: source.width,
      height: source.height,
      ...("depth" in source ? { depth } : {}),
      type: source.data.constructor.name,
      ...(source.data instanceof Float32Array && !("depth" in source)
        ? { fourJSFormat: "rgba32float" }
        : {}),
      data: Array.from(source.data),
    };
  }
  if (
    ("data" in source && source.data === null) ||
    "videoWidth" in source ||
    "displayWidth" in source ||
    !("width" in source)
  )
    return "";
  if (!source.width || !source.height) return "";
  return ImageUtils.getDataURL(source as BrowserImage);
}

/** Shared image or byte storage. Texture clones can use distinct native samplers. */
export class TextureSource {
  readonly isTextureSource = true;
  readonly isSource = true;
  readonly id = nextSource++;
  dataReady = true;
  uuid = materialResourceUuid();
  version = 0;
  constructor(public data: Storage = null) {}
  getSize<V extends Vector2 | Vector3>(out: V): V {
    const { width, height } = sizeOf(this.data);
    const depth = this.data && "depth" in this.data ? this.data.depth : 0;
    out.set(width, height, typeof depth === "number" ? depth : 0);
    return out;
  }
  set needsUpdate(value: boolean) {
    if (value) this.version++;
  }
  toJSON(meta?: TextureMeta | string): Doc {
    const images = typeof meta === "object" ? meta.images : undefined;
    if (images && Object.hasOwn(images, this.uuid)) return images[this.uuid];
    const source = this.data;
    const output = {
      uuid: this.uuid,
      url: serializeStorage(source),
    };
    if (images) images[this.uuid] = output;
    return output;
  }
}

const scalarFields = [
  "name",
  "channel",
  "mapping",
  "wrapS",
  "wrapT",
  "magFilter",
  "minFilter",
  "format",
  "type",
  "anisotropy",
  "colorSpace",
  "generateMipmaps",
  "mipmapsAutoUpdate",
  "premultiplyAlpha",
  "flipY",
  "unpackAlignment",
  "rotation",
  "matrixAutoUpdate",
] as const;
type Parameters = Partial<
  Pick<
    Texture,
    | (typeof scalarFields)[number]
    | "image"
    | "offset"
    | "repeat"
    | "center"
    | "matrix"
    | "userData"
  >
>;

/** 2D unsigned-byte or linear floating-point texture. Configure the sampler before binding and set
 * needsUpdate after subsequent edits to publish them to the native texture. */
export class Texture {
  readonly isTexture = true;
  uuid = materialResourceUuid();
  name = "";
  userData: Doc = {};
  source: TextureSource;
  channel = 0;
  generateMipmaps = true;
  mipmapsAutoUpdate = true;
  premultiplyAlpha = false;
  flipY = true;
  unpackAlignment = 4;
  readonly offset = new Vector2();
  readonly repeat = new Vector2(1, 1);
  readonly center = new Vector2();
  rotation = 0;
  matrixAutoUpdate = true;
  readonly matrix = new Matrix3();
  #version = 0;
  get version() {
    return this.#version;
  }
  set version(value: number) {
    this.#version = value;
  }
  readonly updateRanges: { start: number; count: number }[] = [];
  #native?: NativeTexture;
  #panorama?: { version: number; cube: NativeTexture };
  #disposed = false;
  get disposed() {
    return this.#disposed;
  }
  constructor(
    image: Storage = null,
    public mapping = UVMapping,
    public wrapS = ClampToEdgeWrapping,
    public wrapT = ClampToEdgeWrapping,
    public magFilter = LinearFilter,
    public minFilter = LinearMipmapLinearFilter,
    public format = RGBAFormat,
    public type = UnsignedByteType,
    public anisotropy = 1,
    public colorSpace = NoColorSpace,
  ) {
    this.source = new TextureSource(image);
  }
  get image() {
    return this.source.data;
  }
  set image(image: Storage) {
    this.source.data = image;
  }
  get width() {
    return sizeOf(this.image).width;
  }
  get height() {
    return sizeOf(this.image).height;
  }
  get depth() {
    return 0;
  }
  protected textureSettings() {
    return {
      name: this.name,
      mapping: this.mapping,
      channel: this.channel,
      wrap: [this.wrapS, this.wrapT],
      format: this.format,
      type: this.type,
      internalFormat: null,
      normalized: false,
      colorSpace: this.colorSpace,
      minFilter: this.minFilter,
      magFilter: this.magFilter,
      anisotropy: this.anisotropy,
      flipY: this.flipY,
      generateMipmaps: this.generateMipmaps,
      mipmapsAutoUpdate: this.mipmapsAutoUpdate,
      premultiplyAlpha: this.premultiplyAlpha,
      unpackAlignment: this.unpackAlignment,
    };
  }
  protected pixels(): Pixels | null {
    if (Array.isArray(this.image))
      throw new TypeError("Face arrays require a CubeTexture.");
    return imagePixels(this.image);
  }
  protected readSource(): NativeTexture["source"] {
    if (
      this.type !== UnsignedByteType &&
      this.type !== FloatType &&
      this.type !== HalfFloatType
    )
      throw new RangeError(
        "Expected unsigned-byte or floating-point texture data.",
      );
    if (this instanceof CubeTexture) {
      if (
        this.mapping !== CubeReflectionMapping &&
        this.mapping !== CubeRefractionMapping
      )
        throw new RangeError(
          "Expected a cube reflection or refraction mapping.",
        );
      const images = this.images;
      if (!images.length || !this.source.dataReady)
        return {
          ...this.#source(null),
          ...(this.type === FloatType
            ? { format: "rgba16float" as const }
            : {}),
          dimension: "cube",
        };
      checkFaces(images);
      const faces = images.map((face) =>
        this.#source(imagePixels(faceImage(face))),
      );
      if (this.type === HalfFloatType || this.type === FloatType) {
        // The cube packer consumes homogeneous numeric views to apply the
        // bottom-up radiance transform before reducing to native RGBA16F.
        const View: new (
          buffer: ArrayBufferLike,
          offset: number,
          length: number,
        ) => Uint16Array | Float32Array =
          this.type === HalfFloatType ? Uint16Array : Float32Array;
        const numeric = faces.map(({ width, height, data }) => ({
          width,
          height,
          data:
            data &&
            new View(
              data.buffer,
              data.byteOffset,
              data.byteLength / (this.type === HalfFloatType ? 2 : 4),
            ),
        }));
        return {
          ...faces[0],
          format: "rgba16float",
          dimension: "cube",
          data: packThreeCubeFaces(numeric, DEFAULT_RASTER_MAXIMUM_BYTES),
        };
      }
      return {
        ...faces[0],
        dimension: "cube",
        data: packThreeCubeFaces(faces, DEFAULT_RASTER_MAXIMUM_BYTES),
      };
    }
    if (
      this.mapping !== UVMapping &&
      this.mapping !== EquirectangularReflectionMapping &&
      this.mapping !== EquirectangularRefractionMapping
    )
      throw new RangeError("Expected UV or equirectangular mapping.");
    return this.#source(
      this.source.dataReady
        ? this.pixels()
        : { ...sizeOf(this.image), data: null },
    );
  }
  #source(image: Pixels | null) {
    const data = image?.data;
    if (this.type === HalfFloatType || this.type === FloatType) {
      const half = this.type === HalfFloatType;
      const StorageType = half ? Uint16Array : Float32Array;
      const channels =
        this.format === RedFormat
          ? 1
          : this.format === RGFormat
            ? 2
            : this.format === RGBAFormat
              ? 4
              : 0;
      const width = image?.width ?? 1,
        height = image?.height ?? 1;
      const count = width * height;
      if (
        !channels ||
        this.colorSpace === SRGBColorSpace ||
        (data &&
          (!(data instanceof StorageType) || data.length !== count * channels))
      )
        throw new RangeError(
          "Expected linear floating-point data matching the texture type, byte width and layout.",
        );
      checkRaster(
        width,
        height,
        (this instanceof CubeTexture ? 6 : 1) *
          4 *
          StorageType.BYTES_PER_ELEMENT,
      );
      let pixels = data;
      if (pixels && channels !== 4) {
        const rgba = new StorageType(count * 4);
        for (let i = 0; i < count; i++) {
          rgba[4 * i] = pixels[i * channels];
          if (channels === 2) rgba[4 * i + 1] = pixels[2 * i + 1];
          rgba[4 * i + 3] = half ? 0x3c00 : 1;
        }
        pixels = rgba;
      }
      const source = textureSource(
        {
          width: pixels ? width : 1,
          height: pixels ? height : 1,
          depth: 1,
          data: pixels ?? new StorageType(4),
          host: false,
          type: this.type,
        },
        { ...this.textureSettings(), format: RGBAFormat },
      );
      return pixels ? source : { ...source, width, height, data: undefined };
    }
    if (data && !(data instanceof Uint8Array))
      throw new TypeError("Expected Uint8Array texture data.");
    const channels =
      this.format === RedFormat
        ? 1
        : this.format === RGFormat
          ? 2
          : this.format === RGBFormat
            ? 3
            : 4;
    if (image && (this.source.dataReady || image.width || image.height))
      checkRaster(image.width, image.height, channels === 3 ? 4 : channels);
    const source = textureSource(
      {
        width: data ? image.width : 1,
        height: data ? image.height : 1,
        depth: 1,
        host: !!image?.bottomFirst,
        type: UnsignedByteType,
        data: data ?? new Uint8Array(channels),
      },
      {
        ...this.textureSettings(),
        flipY: image?.bottomFirst ? !this.flipY : this.flipY,
      },
    );
    return data
      ? source
      : {
          ...source,
          width: image?.width || 1,
          height: image?.height || 1,
          data: undefined,
        };
  }
  /** Validate byte storage and sampling without allocating a native texture. */
  validate(): void {
    this.readSource();
  }
  get native(): NativeTexture {
    if (this.#disposed && !this.#native)
      throw new Error("Cannot bind a disposed texture.");
    if (!this.#native) {
      const source = this.readSource();
      this.#native =
        source.dimension === "array"
          ? new NativeArrayTexture({ ...source, depth: source.depth ?? 1 })
          : new NativeTexture(source);
    }
    return this.#native;
  }
  /** Borrow a native environment image. Generated panorama cubes belong to this texture. */
  get nativeCube(): NativeTexture | null {
    if (this.#disposed) return null;
    if (this.mapping === UVMapping)
      throw new RangeError(
        "An environment requires cube or equirectangular mapping.",
      );
    const texture = this.native;
    if (texture.disposed || !texture.data) return null;
    if (texture.dimension === "cube") return texture;
    if (!this.#panorama || this.#panorama.version !== texture.version) {
      // WebGL cannot always generate mipmaps for half floats. Author the
      // full chain once, with native roughness filtering and bounded work.
      const faces = panoramaFaces(texture, 384);
      const cube = texture.mipmaps
        ? createPrefilteredEnvironment(faces, {
            faceSize: faces.width,
            samples: 16,
          })
        : createRadianceCube(faces, { filter: texture.filter });
      this.#panorama?.cube.dispose();
      this.#panorama = { version: texture.version, cube };
    }
    return this.#panorama.cube;
  }
  protected checkLayer(layer: number) {
    if (!Number.isSafeInteger(layer) || layer < 0 || layer >= this.depth)
      throw new RangeError("Invalid array texture layer.");
  }
  protected updatedLayers(): ReadonlySet<number> | undefined {
    return undefined;
  }
  set needsUpdate(value: boolean) {
    if (!value) return;
    const updates = this.updatedLayers();
    if (updates) for (const layer of updates) this.checkLayer(layer);
    const texture = this.#native;
    if (texture && !this.#disposed) {
      const next = this.readSource();
      const old = texture.source;
      // Only unconverted views of the same byte layout permit partial uploads.
      const changed =
        old.name !== next.name ||
        Object.keys(next).some(
          (key) =>
            key !== "data" &&
            key !== "levels" &&
            Reflect.get(old, key) !== Reflect.get(next, key),
        );
      if (
        !changed &&
        ((next.data &&
          old.data &&
          next.data.buffer === old.data.buffer &&
          next.data.byteOffset === old.data.byteOffset) ||
          (next.levels &&
            old.levels &&
            next.levels.length === old.levels.length &&
            next.levels.every((level, i) => level === old.levels?.[i])))
      ) {
        if (texture instanceof NativeArrayTexture && updates?.size) {
          for (const layer of updates) texture.addLayerUpdate(layer);
        } else if (
          next.levels ||
          texture.dimension === "array" ||
          texture.dimension === "3d"
        )
          texture.markDirty();
        else markTextureUpdateRanges(texture, this.updateRanges);
      } else texture.source = next;
    }
    this.#panorama?.cube.dispose();
    this.#panorama = undefined;
    this.version++;
    this.source.needsUpdate = true;
  }
  addUpdateRange(start: number, count: number): void {
    this.updateRanges.push({ start, count });
  }
  clearUpdateRanges(): void {
    this.updateRanges.length = 0;
  }
  updateMatrix(): void {
    this.matrix.setUvTransform(
      this.offset.x,
      this.offset.y,
      this.repeat.x,
      this.repeat.y,
      this.rotation,
      this.center.x,
      this.center.y,
    );
  }
  transformUv<V extends Vector2>(uv: V): V {
    if (this.mapping !== UVMapping) return uv;
    uv.applyMatrix3(this.matrix);
    const x = uv.x,
      y = uv.y;
    mapTextureUv(
      { wrapS: wraps[this.wrapS - 1000], wrapT: wraps[this.wrapT - 1000] },
      uv,
      uv,
    );
    // r187's picked-UV method selects the low edge exactly on odd mirrored
    // tiles, even though hardware filtering uses the opposite edge.
    if (
      this.wrapS === MirroredRepeatWrapping &&
      x !== 1 &&
      Math.abs(x % 2) === 1
    )
      uv.x = 0;
    if (
      this.wrapT === MirroredRepeatWrapping &&
      y !== 1 &&
      Math.abs(y % 2) === 1
    )
      uv.y = 0;
    if (this.flipY) uv.y = 1 - uv.y;
    return uv;
  }
  setValues(options: Parameters): void {
    for (const key of scalarFields)
      if (options[key] !== undefined) Reflect.set(this, key, options[key]);
    if (options.image !== undefined) this.image = options.image;
    if (options.userData !== undefined)
      this.userData = structuredClone(options.userData);
    if (options.matrix) this.matrix.copy(options.matrix);
    for (const key of ["offset", "repeat", "center"] as const)
      if (options[key]) this[key].copy(options[key]);
  }
  copy(source: Texture): this {
    this.source = source.source;
    this.setValues(source);
    this.needsUpdate = true;
    return this;
  }
  clone(): Texture {
    return new Texture().copy(this);
  }
  toJSON(meta?: TextureMeta | string): Doc {
    const textures = typeof meta === "object" ? meta.textures : undefined;
    if (textures && Object.hasOwn(textures, this.uuid))
      return textures[this.uuid];
    const output = {
      metadata: { version: 4.7, type: "Texture", generator: "Texture.toJSON" },
      uuid: this.uuid,
      image: this.source.toJSON(meta).uuid,
      ...this.textureSettings(),
      repeat: this.repeat.toArray(),
      offset: this.offset.toArray(),
      center: this.center.toArray(),
      rotation: this.rotation,
      ...(Object.keys(this.userData).length && { userData: this.userData }),
    };
    if (textures) textures[this.uuid] = output;
    return output;
  }
  dispose(): void {
    this.#disposed = true;
    this.#panorama?.cube.dispose();
    this.#native?.dispose();
  }
}

/** Texture backed by caller-supplied packed byte samples. */
export class DataTexture extends Texture {
  readonly isDataTexture = true;
  constructor(
    data: DataImage["data"] = null,
    width = 1,
    height = 1,
    format = RGBAFormat,
    type = UnsignedByteType,
    mapping = UVMapping,
    wrapS = ClampToEdgeWrapping,
    wrapT = ClampToEdgeWrapping,
    magFilter = NearestFilter,
    minFilter = NearestFilter,
    anisotropy = 1,
    colorSpace = NoColorSpace,
  ) {
    super(
      { data, width, height },
      mapping,
      wrapS,
      wrapT,
      magFilter,
      minFilter,
      format,
      type,
      anisotropy,
      colorSpace,
    );
    this.flipY = false;
    this.generateMipmaps = false;
    this.unpackAlignment = 1;
  }
  override get image(): DataImage | null {
    return super.image as DataImage | null;
  }
  override set image(value: DataImage | null) {
    super.image = value;
  }
  protected override pixels() {
    return this.image;
  }
  override clone(): DataTexture {
    return new DataTexture().copy(this);
  }
}

/** Layers are contiguous, with the first image starting at byte zero. */
export interface LayerImage extends DataImage {
  depth: number;
}

abstract class LayeredTexture extends Texture {
  wrapR = ClampToEdgeWrapping;
  protected abstract readonly dimension: "array" | "3d";
  constructor(
    data: LayerImage["data"] = null,
    width = 1,
    height = 1,
    depth = 1,
  ) {
    const image: LayerImage = { data, width, height, depth };
    super(image);
    this.magFilter = this.minFilter = NearestFilter;
    this.generateMipmaps = false;
    this.flipY = false;
    this.unpackAlignment = 1;
  }
  override get image() {
    return super.image as LayerImage;
  }
  override set image(image: LayerImage) {
    super.image = image;
  }
  override get depth() {
    return this.image.depth;
  }
  override get nativeCube() {
    return null;
  }
  override copy(source: Texture) {
    if (
      !(source instanceof LayeredTexture) ||
      source.dimension !== this.dimension
    )
      throw new TypeError("Expected matching layer dimensions.");
    this.wrapR = source.wrapR;
    return super.copy(source);
  }
  /** Convert each layer independently and validate the entire decoded allocation before upload. */
  protected override readSource(): NativeTexture["source"] {
    const floating = this.type === FloatType || this.type === HalfFloatType;
    if (this.type !== UnsignedByteType && !floating)
      throw new RangeError("Expected unsigned-byte or floating-point layers.");
    const settings = this.textureSettings();
    const { width, height, depth, data } = this.image;
    if (!Number.isSafeInteger(depth) || depth < 1)
      throw new RangeError("Invalid texture depth.");
    if (this.mapping !== UVMapping)
      throw new TypeError("Layered textures require UV mapping.");
    if (!Number.isInteger(this.wrapR) || this.wrapR < 1000 || this.wrapR > 1002)
      throw new RangeError("Invalid layer wrap.");
    const channels =
      this.format === RedFormat
        ? 1
        : this.format === RGFormat
          ? 2
          : this.format === RGBFormat
            ? 3
            : this.format === RGBAFormat
              ? 4
              : 0;
    if (!channels) throw new RangeError("Expected a normalized byte format.");
    if (floating && (channels !== 4 || this.colorSpace === SRGBColorSpace))
      throw new RangeError("Floating-point layers require linear RGBA.");
    const elementBytes = this.type === FloatType ? 4 : floating ? 2 : 1;
    checkRaster(
      width,
      height,
      depth * (channels === 3 ? 4 : channels) * elementBytes,
    );
    const Input =
      this.type === FloatType
        ? Float32Array
        : floating
          ? Uint16Array
          : Uint8Array;
    if (data !== null && !(data instanceof Input))
      throw new TypeError(
        "Expected layer samples of the selected type (Uint8Array, Uint16Array or Float32Array).",
      );
    if (data && data.length !== width * height * depth * channels)
      throw new RangeError("Invalid layer storage length.");
    const ready = this.source.dataReady && data !== null;
    const source = textureSource(
      {
        width: ready ? width : 1,
        height: ready ? height : 1,
        depth: ready ? depth : 1,
        dimension: this.dimension,
        host: false,
        type: this.type,
        // The native volume sampler uses half precision, even for float CPU tables.
        data: ready
          ? data instanceof Float32Array
            ? Uint16Array.from(data, encodeFloat16)
            : data
          : floating
            ? new Uint16Array(4)
            : new Uint8Array(channels),
      },
      settings,
    );
    return {
      ...source,
      width,
      height,
      depth,
      wrapR: wraps[this.wrapR - 1000],
      data: ready ? source.data : undefined,
    };
  }
  override toJSON(meta?: TextureMeta | string) {
    this.validate();
    const record = super.toJSON(meta);
    record.wrapR = this.wrapR;
    return record;
  }
}

/** Byte volume using a true depth coordinate and a three-dimensional sampler. */
export class Data3DTexture extends LayeredTexture {
  readonly isData3DTexture = true;
  protected override readonly dimension = "3d";
  override clone() {
    return new Data3DTexture().copy(this);
  }
}

/** Image array with discrete layer selection and independent dirty-layer notifications. */
export class DataArrayTexture extends LayeredTexture {
  readonly isDataArrayTexture = true;
  protected override readonly dimension = "array";
  readonly layerUpdates = new Set<number>();
  protected override updatedLayers() {
    return this.layerUpdates;
  }
  addLayerUpdate(layer: number) {
    this.checkLayer(layer);
    this.layerUpdates.add(layer);
  }
  clearLayerUpdates() {
    this.layerUpdates.clear();
  }
  override copy(source: Texture) {
    if (!(source instanceof DataArrayTexture))
      throw new TypeError("Expected a data array texture.");
    this.clearLayerUpdates();
    return super.copy(source);
  }
  override clone() {
    return new DataArrayTexture().copy(this);
  }
}

type SamplerArgs =
  ConstructorParameters<typeof Texture> extends [unknown?, ...infer Args]
    ? Args
    : never;

/** A single cube sampler, authored in +X, -X, +Y, -Y, +Z, -Z order. */
export class CubeTexture extends Texture {
  readonly isCubeTexture = true;
  constructor(
    images: CubeImage[] = [],
    mapping = CubeReflectionMapping,
    wrapS = ClampToEdgeWrapping,
    wrapT = ClampToEdgeWrapping,
    magFilter = LinearFilter,
    minFilter = LinearMipmapLinearFilter,
    format = RGBAFormat,
    type = UnsignedByteType,
    anisotropy = 1,
    colorSpace = NoColorSpace,
  ) {
    super(
      images,
      mapping,
      wrapS,
      wrapT,
      magFilter,
      minFilter,
      format,
      type,
      anisotropy,
      colorSpace,
    );
    this.flipY = false;
  }
  override get image(): CubeImage[] {
    const faces = super.image;
    if (!Array.isArray(faces))
      throw new TypeError("Expected a cube face array.");
    return faces;
  }
  override set image(faces: CubeImage[]) {
    super.image = faces;
  }
  get images() {
    return this.image;
  }
  set images(faces: CubeImage[]) {
    this.image = faces;
  }
  override clone(): CubeTexture {
    return new CubeTexture().copy(this);
  }
}

/** Capture the canvas on first use and again on each explicit needsUpdate. */
export class CanvasTexture extends Texture {
  readonly isCanvasTexture = true;
  constructor(canvas: BrowserImage | null = null, ...sampler: SamplerArgs) {
    super(canvas, ...sampler);
    this.needsUpdate = true;
  }
  override clone() {
    return new CanvasTexture().copy(this);
  }
}

function videoPixels(snapshot: NativeTexture): Pixels {
  return {
    data: snapshot.data,
    width: snapshot.width,
    height: snapshot.height,
    bottomFirst: true,
  };
}

/** Browser video frames use the native callback or ready-state polling path. */
export class VideoTexture extends Texture {
  readonly isVideoTexture = true;
  #input?: VideoTextureSource;
  #capture?: NativeVideo;
  constructor(
    video: VideoTextureSource | null = null,
    mapping = UVMapping,
    wrapS = ClampToEdgeWrapping,
    wrapT = ClampToEdgeWrapping,
    magFilter = LinearFilter,
    minFilter = LinearFilter,
    format = RGBAFormat,
    type = UnsignedByteType,
    anisotropy = 1,
    colorSpace = NoColorSpace,
  ) {
    super(
      video,
      mapping,
      wrapS,
      wrapT,
      magFilter,
      minFilter,
      format,
      type,
      anisotropy,
      colorSpace,
    );
    this.generateMipmaps = false;
    if (video) this.#video();
  }
  #video() {
    if (this.disposed)
      throw new Error("Cannot update a disposed video texture.");
    const image = this.image;
    const video = image && "videoWidth" in image ? image : undefined;
    if (this.#input !== video) {
      const capture = video
        ? new NativeVideo(video, { surface: videoSurface() })
        : undefined;
      this.#capture?.dispose();
      this.#capture = capture;
      this.#input = video;
    }
    return this.#capture;
  }
  protected override pixels(): Pixels | null {
    const snapshot = this.#video();
    if (!snapshot) return null;
    if (!snapshot.data) snapshot.update();
    return videoPixels(snapshot);
  }
  /** Publish one new frame when available. The video stays caller-owned. */
  update(): void {
    if (this.#video()?.update()) this.needsUpdate = true;
  }
  override copy(source: Texture): this {
    if (this.disposed || (source instanceof VideoTexture && source.disposed))
      throw new Error("Cannot copy a disposed video texture.");
    super.copy(source);
    // Replace the callback even if the receiving texture has never bound.
    this.#video();
    return this;
  }
  override clone(): VideoTexture {
    return new VideoTexture().copy(this);
  }
  override dispose() {
    this.#capture?.dispose();
    super.dispose();
  }
}

/** A WebCodecs frame sink. Pixels are copied before setFrame returns. */
export class VideoFrameTexture extends VideoTexture {
  readonly isVideoFrameTexture = true;
  #frame?: NativeFrame;
  constructor(
    ...sampler: ConstructorParameters<typeof VideoTexture> extends [
      unknown?,
      ...infer Rest,
    ]
      ? Rest
      : never
  ) {
    super(null, ...sampler);
  }
  /** Supply a decoded frame. The caller may close it immediately afterwards. */
  setFrame(frame: FrameImage) {
    if (this.disposed)
      throw new Error("Cannot update a disposed frame texture.");
    checkRaster(frame.displayWidth, frame.displayHeight);
    const target = (this.#frame ??= new NativeFrame({
      surface: videoSurface(),
    }));
    target.setFrame(frame);
    this.source = new TextureSource(frame);
    this.needsUpdate = true;
  }
  override get width() {
    return this.#frame?.width ?? 0;
  }
  override get height() {
    return this.#frame?.height ?? 0;
  }
  protected override pixels() {
    return this.#frame ? videoPixels(this.#frame) : null;
  }
  override copy(source: Texture): this {
    if (!(source instanceof VideoFrameTexture))
      throw new TypeError("Expected a video frame texture.");
    // Install the snapshot before Texture.copy publishes to an existing
    // binding. No operation here reads the caller's possibly closed frame.
    const previous = this.#frame;
    this.#frame = source.#frame?.clone();
    try {
      super.copy(source);
    } catch (error) {
      this.#frame?.dispose();
      this.#frame = previous;
      throw error;
    }
    previous?.dispose();
    return this;
  }
  override clone(): VideoFrameTexture {
    return new VideoFrameTexture().copy(this);
  }
  override dispose() {
    this.#frame?.dispose();
    super.dispose();
  }
}
