import {
  RenderTarget as NativeTarget,
  Texture as NativeTexture,
  encodeFloat16,
  float16Words,
  setRenderTargetDepthTextureEnabled,
  unpackCubeAtlas,
} from "@fourjs/render";
import { WebglRenderer, readWebglPixelsSync } from "@fourjs/render-webgl";
import type { WebgpuRenderer } from "@fourjs/render-webgpu";
import { HalfFloatType } from "./constants.js";
import { checkRaster } from "./image-utils.js";
import { filters } from "../three-texture-sampling.js";
import { panoramaFaces } from "../three-environment.js";
import {
  CubeTexture,
  Texture,
  LinearSRGBColorSpace,
  NoColorSpace,
  CubeReflectionMapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  UnsignedByteType,
  RGBAFormat,
} from "./texture.js";
import { Color } from "./basic.js";
import {
  CubeDepthTexture,
  DepthTexture,
  type DepthAttachment,
  depthOwners,
  depthSize,
  publishDepth,
  resizeDepth,
  resolveDepth,
} from "./depth-texture.js";

import type { LayerColor } from "./layer-color.js";

interface TargetOptions {
  depthTexture?: DepthAttachment | null;
  stencilBuffer?: boolean;
  depthBuffer?: boolean;
  type?: number;
  samples?: number;
}
interface CubeOptions extends TargetOptions {
  generateMipmaps?: boolean;
  minFilter?: number;
  magFilter?: number;
  format?: number;
  colorSpace?: string;
}
/** Color data accepted by compatibility target readback. */
export type PixelBuffer = Uint8Array | Uint16Array;
/** A rectangular, layered or cube color destination. */
export type Target = RenderTarget<Texture>;
/** Private draw path shared by the renderer and the six-view camera. */
export const cubeDraw = Symbol("cubeDraw");
/** Resizable linear RGBA8 or half-float target, with optional depth attachment. */
export class RenderTarget<T extends Texture = never> {
  readonly isRenderTarget = true;
  readonly layers?: LayerColor;
  readonly native: NativeTarget;
  #depthTexture: DepthAttachment | null = null;
  constructor(width = 1, height = 1, options: TargetOptions = {}) {
    this.native = new NativeTarget({
      width,
      height,
      depth: options.depthBuffer ?? true,
      format: options.type === HalfFloatType ? "rgba16float" : "rgba8",
      samples: options.samples || 1,
      stencil: options.stencilBuffer ?? false,
    });
    try {
      if (options.depthTexture != null)
        this.#attach(options.depthTexture, width, height);
    } catch (error) {
      this.native.dispose();
      throw error;
    }
  }
  get depthBuffer() {
    return this.native.depth;
  }
  get depthTexture() {
    return this.#depthTexture;
  }
  set depthTexture(texture: DepthAttachment | null) {
    this.#attach(texture, this.width, this.height);
  }
  #attach(texture: DepthAttachment | null, width: number, height: number) {
    if (texture === this.#depthTexture) return;
    if (texture !== null) {
      if (this.layers)
        throw new TypeError(
          "Layered targets cannot attach 2D or cube depth textures.",
        );
      const cube = this instanceof WebGLCubeRenderTarget;
      if (
        !(texture instanceof DepthTexture) ||
        cube !== texture instanceof CubeDepthTexture
      )
        throw new TypeError(
          "Choose a depth texture matching the render target dimension.",
        );
      if (texture.renderTarget)
        throw new Error("Depth texture is already attached to a target.");
      texture.validate();
      depthSize(width, height, cube);
    }
    setRenderTargetDepthTextureEnabled(this.native, !!texture);
    if (this.#depthTexture) depthOwners.delete(this.#depthTexture);
    if (texture) {
      texture[resizeDepth](width, height);
      depthOwners.set(texture, this);
    }
    this.#depthTexture = texture;
  }
  get width() {
    return this.layers?.texture.width ?? this.native.width;
  }
  get height() {
    return this.layers?.texture.height ?? this.native.height;
  }
  get texture(): NativeTarget["colorTexture"] | T {
    return this.native.colorTexture;
  }
  get depth() {
    return this.layers?.texture.depth ?? 1;
  }
  setSize(width: number, height: number, layers = this.depth) {
    if (this.layers)
      return this.layers.resize(this.native, width, height, layers);
    const depth = this.#depthTexture;
    if (depth) {
      depth.validate();
      depthSize(width, height, depth instanceof CubeDepthTexture);
    }
    this.native.resize(width, height);
    depth?.[resizeDepth](width, height);
  }
  dispose() {
    if (this.#depthTexture) {
      depthOwners.delete(this.#depthTexture);
      this.#depthTexture.dispose();
      this.#depthTexture = null;
    }
    this.layers?.texture.dispose();
    this.native.dispose();
  }
}
/** Resizable color attachment for WebGL rendering and readback. */
export class WebGLRenderTarget<
  T extends Texture = never,
> extends RenderTarget<T> {
  readonly isWebGLRenderTarget = true;
}

function validateSize(size: number, half: boolean) {
  // Bound full-atlas readback (float16 expands to float32) and the
  // published base plus the complete optional mip chain independently.
  checkRaster(size, size, half ? 96 : 32);
  return size;
}

function shape(size: number, options: CubeOptions) {
  if (
    (options.type !== undefined &&
      options.type !== UnsignedByteType &&
      options.type !== HalfFloatType) ||
    (options.format !== undefined && options.format !== RGBAFormat) ||
    (options.colorSpace && options.colorSpace !== LinearSRGBColorSpace) ||
    (options.samples !== undefined && ![0, 1, 4].includes(options.samples)) ||
    (options.magFilter !== undefined &&
      ![LinearFilter, NearestFilter].includes(options.magFilter)) ||
    (options.minFilter !== undefined &&
      (!Number.isInteger(options.minFilter) ||
        !filters[options.minFilter - NearestFilter] ||
        (!options.generateMipmaps &&
          ![LinearFilter, NearestFilter].includes(options.minFilter))))
  )
    throw new RangeError(
      "Expected a linear RGBA8 or RGBA16F cube with nearest or linear filtering and 0, 1 or 4 samples.",
    );
  return validateSize(size, options.type === HalfFloatType);
}

function images(size: number) {
  return Array.from({ length: 6 }, () => ({
    width: size,
    height: size,
    data: null,
  }));
}

function encode(data: Float32Array, half: boolean) {
  if (half) return new Uint8Array(Uint16Array.from(data, encodeFloat16).buffer);
  return Uint8Array.from(data, (value) =>
    Math.round(Math.max(0, Math.min(1, value)) * 255),
  );
}

class CaptureTexture extends CubeTexture {
  readonly isRenderTargetTexture = true;
  readonly #cube: NativeTexture;
  readonly half: boolean;
  constructor(size: number, options: CubeOptions) {
    super(
      images(size),
      CubeReflectionMapping,
      undefined,
      undefined,
      options.magFilter ?? LinearFilter,
      options.minFilter ??
        (options.generateMipmaps ? LinearMipmapLinearFilter : LinearFilter),
      RGBAFormat,
      options.type ?? UnsignedByteType,
      1,
      options.colorSpace ?? NoColorSpace,
    );
    this.half = this.type === HalfFloatType;
    this.generateMipmaps = !!options.generateMipmaps;
    this.#cube = new NativeTexture({
      width: size,
      height: size,
      dimension: "cube",
      format: this.half ? "rgba16float" : "rgba8unorm",
      filter: this.magFilter === NearestFilter ? "nearest" : "linear",
      minFilter: filters[this.minFilter - NearestFilter],
      colorSpace: "linear",
      mipmaps: this.generateMipmaps,
    });
  }
  override get native() {
    return this.#cube;
  }
  override validate() {
    if (this.#cube.disposed || this.disposed)
      throw new Error("Cannot use a disposed cube texture.");
    if (this.mapping !== CubeReflectionMapping)
      throw new TypeError("Expected cube reflection mapping.");
  }
  override toJSON(): never {
    throw new TypeError(
      "A captured cube is a runtime resource. Save its source scene instead.",
    );
  }
  override clone() {
    this.validate();
    const copy = new CaptureTexture(this.width, this);
    copy.native.source = this.native.source;
    return copy;
  }
  override dispose() {
    this.#cube.dispose();
    super.dispose();
  }
  resize(size: number) {
    this.image = images(size);
    this.#cube.source = {
      ...this.#cube.source,
      width: size,
      height: size,
      data: undefined,
      cubeMips: undefined,
      mipmaps: this.generateMipmaps,
    };
    this.needsUpdate = true;
  }
  publish(level: number, face: number | undefined, data: Uint8Array) {
    const texture = this.#cube,
      size = texture.width;
    const empty = (index: number) => {
      const edge = Math.floor(size / 2 ** index);
      return new Uint8Array(6 * edge * edge * (this.half ? 8 : 4));
    };
    const levels = texture.cubeMips ? [...texture.cubeMips] : undefined;
    const base = texture.data;
    if (face !== undefined) {
      const source = level ? levels?.[level - 1] : base;
      const next = source?.slice() ?? empty(level);
      next.set(data, face * data.byteLength);
      data = next;
    }
    const mips = level
      ? (levels ??
        Array.from({ length: Math.floor(Math.log2(size)) }, (_, i) =>
          empty(i + 1),
        ))
      : levels;
    if (mips && level) mips[level - 1] = data;
    texture.source = {
      ...texture.source,
      data: level ? (base ?? empty(0)) : data,
      cubeMips: mips,
      mipmaps: !!mips || this.generateMipmaps,
    };
    this.needsUpdate = true;
  }
}

function checkFace(face: number) {
  if (!Number.isInteger(face) || face < 0 || face > 5)
    throw new RangeError("Cube face must be between 0 and 5.");
}

/** A stable cube color texture with separately addressable faces and mip levels. */
export class WebGLCubeRenderTarget extends WebGLRenderTarget<CaptureTexture> {
  readonly isCubeRenderTarget = true;
  readonly isWebGLCubeRenderTarget = true;
  readonly #cube: CaptureTexture;
  readonly #options: TargetOptions;
  #atlas?: RenderTarget;
  #busy = false;
  constructor(size = 1, options: CubeOptions = {}) {
    super(shape(size, options), size, options);
    this.#options = {
      depthBuffer: options.depthBuffer,
      stencilBuffer: options.stencilBuffer,
      type: options.type,
      samples: options.samples,
    };
    this.#cube = new CaptureTexture(size, options);
  }
  override get texture() {
    return this.#cube;
  }
  override get width() {
    return this.#cube.native.width;
  }
  /** Current face width and height. */
  get size() {
    return this.width;
  }
  override get height() {
    return this.width;
  }
  override setSize(width: number, height = width) {
    this.#cube.validate();
    if (width !== height) throw new RangeError("Cube faces must be square.");
    if (this.width === width) return;
    validateSize(width, this.#cube.half);
    if (this.#busy) throw new Error("Cannot resize a cube during capture.");
    super.setSize(width, width);
    this.#cube.resize(width);
  }
  override dispose() {
    this.#cube.dispose();
    this.#atlas?.dispose();
    super.dispose();
  }
  /** Fill the published color faces. Depth clears to the far plane. */
  clear(
    renderer: { getClearColor(target: Color): Color; getClearAlpha(): number },
    color = true,
    depth = true,
    _stencil = true,
  ) {
    this.#cube.validate();
    if (depth && this.depthTexture instanceof CubeDepthTexture)
      this.depthTexture[publishDepth]();
    if (!color) return;
    const tint = renderer.getClearColor(new Color());
    const rgba = new Float32Array([...tint.native, renderer.getClearAlpha()]);
    if (!rgba.every(Number.isFinite))
      throw new RangeError("Invalid cube clear color.");
    const texel = encode(rgba, this.#cube.half);
    const bytes = new Uint8Array(
      6 * this.width * this.width * texel.byteLength,
    );
    for (let offset = 0; offset < bytes.length; offset += texel.length)
      bytes.set(texel, offset);
    this.#cube.publish(0, undefined, bytes);
  }
  /** Convert a readable local panorama to linear faces without changing the renderer. */
  fromEquirectangularTexture(_renderer: object, texture: Texture): this {
    this.#cube.validate();
    if (
      !(texture instanceof Texture) ||
      texture instanceof CubeTexture ||
      texture.disposed
    )
      throw new TypeError("Expected a live 2D panorama texture.");
    checkRaster(this.width, this.width, 96);
    checkRaster(texture.width, texture.height, 16);
    const faces = panoramaFaces(texture.native, this.width, true);
    this.#cube.publish(0, undefined, encode(faces.data, this.#cube.half));
    return this;
  }
  /** Read bottom-up texels from one published base face. Half float reads return half words. */
  readFace(
    x: number,
    y: number,
    width: number,
    height: number,
    destination?: PixelBuffer,
    face = 0,
  ) {
    this.#cube.validate();
    checkFace(face);
    const size = this.width;
    if (
      ![x, y, width, height].every(Number.isSafeInteger) ||
      x < 0 ||
      y < 0 ||
      width < 1 ||
      height < 1 ||
      x + width > size ||
      y + height > size
    )
      throw new RangeError("Invalid cube readback region.");
    const ArrayType = this.#cube.half ? Uint16Array : Uint8Array;
    const out = destination ?? new ArrayType(width * height * 4);
    if (!(out instanceof ArrayType) || out.length < width * height * 4)
      throw new RangeError("Invalid cube readback buffer.");
    const bytes = this.#cube.native.data;
    if (!bytes) throw new Error("Read a cube after clearing or capturing it.");
    const pixels = this.#cube.half ? float16Words(bytes) : bytes;
    for (let j = 0; j < height; j++) {
      const start = ((face * size + y + j) * size + x) * 4;
      out.set(pixels.subarray(start, start + width * 4), j * width * 4);
    }
    return out;
  }
  /** Validate the address before changing a renderer binding. */
  edge(level: number, face?: number) {
    this.#cube.validate();
    if (face !== undefined) checkFace(face);
    if (level && this.depthTexture)
      throw new RangeError("Depth capture is restricted to base faces.");
    if (
      !Number.isInteger(level) ||
      level < 0 ||
      level > Math.floor(Math.log2(this.width))
    )
      throw new RangeError("Invalid cube mip level.");
    return Math.floor(this.width / 2 ** level);
  }
  /** Render and publish one face, or a full atlas from CubeCamera. */
  [cubeDraw](
    backend: WebglRenderer | WebgpuRenderer,
    level: number,
    face: number | undefined,
    draw: (target: Target) => void,
  ) {
    const edge = this.edge(level, face);
    if (this.#busy) throw new Error("A cube capture is already in progress.");
    const atlas = face === undefined;
    const width = atlas ? 3 * edge : edge,
      height = atlas ? 2 * edge : edge;
    if (width > backend.capabilities.maxTextureSize)
      throw new RangeError("Cube capture exceeds the device texture limit.");
    const depth = this.depthTexture;
    depth?.validate();
    if ((this.#cube.half || depth) && !backend.capabilities.floatRenderTargets)
      throw new Error("Half-float render targets are unavailable.");
    const surface = atlas
      ? (this.#atlas ??= new RenderTarget(width, height, this.#options))
      : this;
    if (atlas) setRenderTargetDepthTextureEnabled(surface.native, !!depth);
    surface.native.resize(width, height);
    const revision = this.native.version,
      depthVersion = depth?.version;
    const cube = this.#cube,
      version = cube.native.version;
    const publish = (buffer: ArrayBuffer, depthBuffer?: ArrayBuffer) => {
      cube.validate();
      if (
        cube.native.version !== version ||
        this.native.version !== revision ||
        depth !== this.depthTexture ||
        depth?.version !== depthVersion
      )
        return;
      const input = cube.half
        ? new Float32Array(buffer)
        : new Uint8Array(buffer);
      if (input.length !== width * height * 4)
        throw new RangeError("Incomplete cube readback.");
      const data = atlas
        ? unpackCubeAtlas(input, edge)
        : input instanceof Float32Array
          ? encode(input, true)
          : input;
      if (depth instanceof CubeDepthTexture)
        depth[publishDepth](face, depthBuffer);
      cube.publish(level, face, data);
    };
    this.#busy = true;
    let pending = false;
    try {
      draw(surface);
      const sample = depth?.[resolveDepth](backend, surface.native);
      if (backend instanceof WebglRenderer)
        return publish(
          readWebglPixelsSync(backend, surface.native),
          sample ? readWebglPixelsSync(backend, sample) : undefined,
        );
      const read = sample
        ? Promise.all([
            backend.readPixels(surface.native),
            backend.readPixels(sample),
          ]).then(([color, z]) => publish(color, z))
        : backend.readPixels(surface.native).then(publish);
      pending = true;
      return read.finally(() => {
        this.#busy = false;
      });
    } finally {
      if (!pending) this.#busy = false;
    }
  }
}
