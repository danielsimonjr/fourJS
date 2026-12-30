import {
  createPrefilteredEnvironment,
  pmremCaptureSize,
  pmremLodToRoughness,
  Texture as NativeTexture,
  textureTexelBytes,
} from "@fourjs/render";
import { panoramaFaces } from "../three-environment.js";
import { HalfFloatType } from "./constants.js";
import { checkRaster } from "./image-utils.js";
import type { WebGLRenderer } from "./renderer.js";
import {
  CubeReflectionMapping,
  CubeTexture,
  LinearSRGBColorSpace,
  Texture,
} from "./texture.js";
import type { WebGPURenderer } from "./webgpu.js";

// The native PBR samplers read a linear RGBA16F cube with authored radiance
// mips. Keep that chain intact instead of repacking it as six ordinary images.
class FilteredTexture extends Texture {
  readonly isCubeTexture = true;
  constructor(private readonly cube: NativeTexture) {
    super(
      { width: cube.width, height: cube.height, data: null },
      CubeReflectionMapping,
    );
    this.type = HalfFloatType;
    this.colorSpace = LinearSRGBColorSpace;
    this.flipY = this.generateMipmaps = this.mipmapsAutoUpdate = false;
    this.name = "PMREM";
  }
  override get native() {
    return this.cube;
  }
  override validate() {
    if (this.disposed || this.cube.disposed)
      throw new Error("Cannot reuse a disposed PMREM texture.");
    if (
      this.mapping !== CubeReflectionMapping ||
      this.cube.dimension !== "cube" ||
      this.cube.format !== "rgba16float" ||
      !this.cube.radianceMips
    )
      throw new TypeError("Expected a prefiltered RGBA16F reflection cube.");
  }
  override get nativeCube(): NativeTexture | null {
    if (this.disposed || this.cube.disposed) return null;
    this.validate();
    return this.cube;
  }
  override clone(): Texture {
    this.validate();
    const result = new FilteredTexture(new NativeTexture(this.cube.source));
    try {
      return result.copy(this);
    } catch (error) {
      result.dispose();
      throw error;
    }
  }
  override copy(source: Texture): this {
    if (!(source instanceof FilteredTexture))
      throw new TypeError("Expected a PMREM texture.");
    this.validate();
    source.validate();
    this.cube.source = source.cube.source;
    return super.copy(source);
  }
  override toJSON(): never {
    throw new TypeError(
      "Object JSON cannot preserve PMREM radiance levels. Save the source image instead.",
    );
  }
  override dispose() {
    this.cube.dispose();
    super.dispose();
  }
}

class FilteredTarget {
  readonly texture: FilteredTexture;
  constructor(cube: NativeTexture) {
    this.texture = new FilteredTexture(cube);
  }
  get width() {
    return this.texture.width;
  }
  get height() {
    return this.texture.height;
  }
  get disposed() {
    return this.texture.disposed || this.texture.native.disposed;
  }
  dispose() {
    this.texture.dispose();
  }
}

/** Caller-owned PMREM result. Width and height describe a single native cube face. */
export type PMREMTarget = FilteredTarget;
type CubeInput = CubeTexture | NativeTexture;
type PanoramaInput = Texture | NativeTexture;

function readable(input: PanoramaInput, cube: boolean): NativeTexture {
  if (
    !(input instanceof Texture || input instanceof NativeTexture) ||
    input.disposed
  )
    throw new TypeError("Expected a live texture for PMREM generation.");
  // Check the float32 expansion before browser readback, cube face packing
  // or panorama conversion. The renderer's decoded raster budget is 64 MiB.
  const stride = 16 * (cube ? 6 : 1);
  if (input instanceof Texture) {
    if (!input.source.dataReady || input instanceof CubeTexture !== cube)
      throw new TypeError(
        "Expected a ready texture of the requested dimension.",
      );
    checkRaster(input.width, input.height, stride);
  }
  const source = input instanceof NativeTexture ? input : input.native;
  checkRaster(source.width, source.height, stride);
  if (
    source.disposed ||
    source.dimension !== (cube ? "cube" : "2d") ||
    (source.format !== "rgba8unorm" &&
      source.format !== "rgba16float" &&
      (cube || source.format !== "rgba32float")) ||
    !source.data ||
    source.data.byteLength !==
      source.width *
        source.height *
        (cube ? 6 : 1) *
        textureTexelBytes(source.format)
  )
    throw new TypeError(
      "Expected readable RGBA8 or RGBA16F pixels, or an RGBA32F panorama.",
    );
  return source;
}

/** CPU GGX prefilter for the native standard and physical environment samplers. */
export class PMREMGenerator<
  R extends WebGLRenderer | WebGPURenderer = WebGLRenderer,
> {
  #disposed = false;
  constructor(readonly renderer: R) {}

  /** r187 mip conversion. Native PBR samplers use evenly spaced roughness levels. */
  static lodToRoughness(lod: number, maxLod: number): number {
    return pmremLodToRoughness(lod, maxLod);
  }
  protected checkLive() {
    if (this.#disposed)
      throw new Error("Cannot use a disposed PMREM generator.");
  }
  #filter(
    input: PanoramaInput,
    cube: boolean,
    target?: PMREMTarget | null,
  ): PMREMTarget {
    this.checkLive();
    if (target != null) {
      if (!(target instanceof FilteredTarget))
        throw new TypeError("Reuse a target returned by the PMREM generator.");
      target.texture.validate();
    }
    const source = readable(input, cube);
    // Cap both convolution work and the output chain. A 512-square chain
    // occupies just under 16 MiB, including the six faces at every level.
    const size = Math.min(512, pmremCaptureSize(source.width / (cube ? 1 : 4)));
    if (
      target &&
      (source === target.texture.native || target.texture.native.width !== size)
    )
      throw new RangeError(
        "Expected a distinct PMREM target of matching face size.",
      );
    const filtered = createPrefilteredEnvironment(
      cube ? source : panoramaFaces(source, size),
      {
        faceSize: size,
        samples: size === 512 ? 16 : 32,
        target: target?.texture.native,
      },
    );
    if (!target) return new FilteredTarget(filtered);
    target.texture.needsUpdate = true;
    return target;
  }
  /** Project south-first linear or encoded panorama pixels into a filtered cube. */
  fromEquirectangular(
    input: PanoramaInput,
    target?: PMREMTarget | null,
  ): PMREMTarget {
    return this.#filter(input, false, target);
  }
  /** Prefilter the decoded six-face source, respecting its cube orientation and transfer. */
  fromCubemap(input: CubeInput, target?: PMREMTarget | null): PMREMTarget {
    return this.#filter(input, true, target);
  }
  /** Stop generation. Previously returned targets remain the caller's property. */
  dispose() {
    this.#disposed = true;
  }
}

/** WebGPU and TSL share the renderer-ready asynchronous entry points. */
export class WebGPUPMREMGenerator extends PMREMGenerator<WebGPURenderer> {
  async fromEquirectangularAsync(
    input: PanoramaInput,
    target?: PMREMTarget | null,
  ) {
    this.checkLive();
    await this.renderer.init();
    return this.fromEquirectangular(input, target);
  }
  async fromCubemapAsync(input: CubeInput, target?: PMREMTarget | null) {
    this.checkLive();
    await this.renderer.init();
    return this.fromCubemap(input, target);
  }
}
