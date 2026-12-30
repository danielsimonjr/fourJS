import { Matrix3, Vector2, type Vector3 } from "@fourjs/math";
import { mapTextureUv } from "@fourjs/materials";
import {
  Texture as NativeTexture,
  VideoTexture as NativeVideo,
  VideoFrameTexture as NativeFrame,
  type VideoTextureSource,
  DEFAULT_RASTER_MAXIMUM_BYTES,
  markTextureUpdateRanges,
} from "@fourjs/render";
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
  type ByteImage,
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

let nextSource = 0;
function serializeImage(source: TextureImage | null) {
  if (!source) return "";
  if ("data" in source && source.data instanceof Uint8Array) {
    checkRaster(source.width, source.height, 1);
    if (
      source.data.length >
      Math.min(DEFAULT_RASTER_MAXIMUM_BYTES, source.width * source.height * 4)
    )
      throw new RangeError("Invalid image byte count.");
    return {
      width: source.width,
      height: source.height,
      type: "Uint8Array",
      data: Array.from(source.data),
    };
  }
  if (
    ("data" in source && source.data === null) ||
    "videoWidth" in source ||
    "displayWidth" in source
  )
    return "";
  if (!source.width || !source.height) return "";
  return ImageUtils.getDataURL(source);
}

/** Shared image or byte storage. Texture clones can use distinct native samplers. */
export class TextureSource {
  readonly isTextureSource = true;
  readonly isSource = true;
  readonly id = nextSource++;
  dataReady = true;
  uuid = materialResourceUuid();
  version = 0;
  constructor(public data: TextureImage | null = null) {}
  getSize<V extends Vector2 | Vector3>(out: V): V {
    const { width, height } = imageSize(this.data);
    out.set(width, height, 0);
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
      url: serializeImage(source),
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

/** 2D unsigned-byte texture. Configure the sampler before binding and set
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
  version = 0;
  readonly updateRanges: { start: number; count: number }[] = [];
  #native?: NativeTexture;
  #disposed = false;
  protected get disposed() {
    return this.#disposed;
  }
  constructor(
    image: TextureImage | null = null,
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
  set image(image: TextureImage | null) {
    this.source.data = image;
  }
  get width() {
    return imageSize(this.image).width;
  }
  get height() {
    return imageSize(this.image).height;
  }
  get depth() {
    return 0;
  }
  #properties() {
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
    return imagePixels(this.image);
  }
  #read() {
    if (this.type !== UnsignedByteType || this.mapping !== UVMapping)
      throw new RangeError("Expected unsigned-byte data and UV mapping.");
    const image = this.source.dataReady
      ? this.pixels()
      : { ...imageSize(this.image), data: null };
    const data = image?.data;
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
        ...this.#properties(),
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
    this.#read();
  }
  get native(): NativeTexture {
    if (this.#disposed && !this.#native)
      throw new Error("Cannot bind a disposed texture.");
    return (this.#native ??= new NativeTexture(this.#read()));
  }
  set needsUpdate(value: boolean) {
    if (!value) return;
    const texture = this.#native;
    if (texture && !this.#disposed) {
      const next = this.#read();
      const old = texture.source;
      // Only unconverted views of the same byte layout permit partial uploads.
      const changed =
        old.name !== next.name ||
        Object.keys(next).some(
          (key) =>
            key !== "data" && Reflect.get(old, key) !== Reflect.get(next, key),
        );
      if (
        !changed &&
        next.data &&
        old.data &&
        next.data.buffer === old.data.buffer &&
        next.data.byteOffset === old.data.byteOffset
      )
        markTextureUpdateRanges(texture, this.updateRanges);
      else texture.source = next;
    }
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
      ...this.#properties(),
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
    this.#native?.dispose();
  }
}

/** Texture backed by caller-supplied packed byte samples. */
export class DataTexture extends Texture {
  readonly isDataTexture = true;
  constructor(
    data: Uint8Array | null = null,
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
  override get image(): ByteImage | null {
    return super.image as ByteImage | null;
  }
  override set image(value: ByteImage | null) {
    super.image = value;
  }
  protected override pixels() {
    return this.image;
  }
  override clone(): DataTexture {
    return new DataTexture().copy(this);
  }
}

type SamplerArgs =
  ConstructorParameters<typeof Texture> extends [unknown?, ...infer Args]
    ? Args
    : never;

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
