import { Matrix3, Vector2, type Vector3 } from "@fourjs/math";
import { mapTextureUv } from "@fourjs/materials";
import {
  Texture as NativeTexture,
  markTextureUpdateRanges,
} from "@fourjs/render";
import { textureSource } from "../three-texture.js";
import { wraps } from "../three-texture-sampling.js";
import { materialResourceUuid } from "./material-id.js";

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

/** Packed byte samples and their pixel dimensions. */
export interface ByteImage {
  width: number;
  height: number;
  data: Uint8Array | null;
}
type Doc = Record<string, unknown>;
/** Shared serialized texture and image records indexed by UUID. */
export interface TextureMeta {
  images: Record<string, Doc>;
  textures: Record<string, Doc>;
}

/** Shared CPU-side bytes. Texture clones can use distinct native samplers. */
export class TextureSource {
  readonly isTextureSource = true;
  uuid = materialResourceUuid();
  version = 0;
  constructor(public data: ByteImage | null = null) {}
  getSize<V extends Vector2 | Vector3>(out: V): V {
    out.set(this.data?.width ?? 0, this.data?.height ?? 0, 0);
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
      url: source?.data
        ? {
            width: source.width,
            height: source.height,
            type: "Uint8Array",
            data: Array.from(source.data),
          }
        : "",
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
  constructor(
    image: ByteImage | null = null,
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
  set image(image: ByteImage | null) {
    this.source.data = image;
  }
  get width() {
    return this.image?.width ?? 0;
  }
  get height() {
    return this.image?.height ?? 0;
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
  #read() {
    if (this.type !== UnsignedByteType || this.mapping !== UVMapping)
      throw new RangeError("Expected unsigned-byte data and UV mapping.");
    const image = this.image;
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
    const source = textureSource(
      {
        width: data ? image.width : 1,
        height: data ? image.height : 1,
        depth: 1,
        host: false,
        type: UnsignedByteType,
        data: data ?? new Uint8Array(channels),
      },
      this.#properties(),
    );
    return data
      ? source
      : {
          ...source,
          width: image?.width ?? 1,
          height: image?.height ?? 1,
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
  override clone(): DataTexture {
    return new DataTexture().copy(this);
  }
}
