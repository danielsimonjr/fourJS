import {
  createPrefilteredEnvironment,
  pmremCaptureSize,
  pmremLodToRoughness,
  Texture as NativeTexture,
  textureTexelBytes,
} from "@fourjs/render";
import { panoramaFaces } from "../three-environment.js";
import { Color } from "./basic.js";
import { HalfFloatType } from "./constants.js";
import { CubeCamera } from "./cube-camera.js";
import { checkRaster } from "./image-utils.js";
import { Object3D } from "./object3d.js";
import { WebGLCubeRenderTarget } from "./render-target.js";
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

/** Options accepted by PMREMGenerator.fromScene and WebGPUPMREMGenerator.fromSceneAsync. */
export interface PMREMFromSceneOptions {
  /** Power-of-two cube face edge in texels (8–512). Defaults to 256. */
  readonly size?: number;
  /** World-space capture origin. Defaults to the origin. */
  readonly position?:
    | { readonly x: number; readonly y: number; readonly z: number }
    | readonly [number, number, number];
  /** Optional existing PMREMTarget of matching face size to overwrite in place. */
  readonly renderTarget?: PMREMTarget | null;
}

type CubeInput = CubeTexture | NativeTexture;
type PanoramaInput = Texture | NativeTexture;

function parseSceneCapture(
  scene: Object3D,
  sigma: number,
  near: number,
  far: number,
  options: PMREMFromSceneOptions,
): {
  readonly size: number;
  readonly position: readonly [number, number, number];
  readonly target: PMREMTarget | undefined;
} {
  if (!(scene instanceof Object3D))
    throw new TypeError("Expected a Scene or Object3D for PMREM capture.");
  if (!Number.isFinite(sigma) || sigma < 0)
    throw new RangeError(
      "PMREM sigma must be a finite nonnegative angle in radians.",
    );
  if (!(near > 0 && near < far && Number.isFinite(far)))
    throw new RangeError(
      "PMREM clipping distances must satisfy 0 < near < far.",
    );
  const size = options.size ?? 256;
  if (
    !Number.isSafeInteger(size) ||
    size < 8 ||
    size > 512 ||
    (size & (size - 1)) !== 0
  )
    throw new RangeError(
      "PMREM scene capture size must be a power of two between 8 and 512.",
    );
  let position: readonly [number, number, number] = [0, 0, 0];
  if (options.position !== undefined) {
    const raw =
      "x" in options.position
        ? [options.position.x, options.position.y, options.position.z]
        : options.position;
    if (
      raw.length !== 3 ||
      !raw.every((value) => typeof value === "number" && Number.isFinite(value))
    )
      throw new RangeError(
        "PMREM capture position must have finite XYZ coordinates.",
      );
    position = [raw[0], raw[1], raw[2]];
  }
  const target = options.renderTarget ?? undefined;
  if (target !== undefined) {
    if (!(target instanceof FilteredTarget))
      throw new TypeError("Reuse a target returned by the PMREM generator.");
    target.texture.validate();
    if (target.texture.native.width !== size)
      throw new RangeError(
        "Expected a distinct PMREM target of matching face size.",
      );
  }
  return { size, position, target };
}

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
  /** Capture a scene into a linear HDR cube through WebGLRenderer and prefilter it. */
  fromScene(
    scene: Object3D,
    sigma = 0,
    near = 0.1,
    far = 100,
    options: PMREMFromSceneOptions = {},
  ): PMREMTarget {
    this.checkLive();
    const { size, position, target } = parseSceneCapture(
      scene,
      sigma,
      near,
      far,
      options,
    );
    const gpu =
      this instanceof WebGPUPMREMGenerator ||
      (this.renderer as { isWebGPURenderer?: boolean }).isWebGPURenderer ===
        true ||
      this.renderer.native?.capabilities?.backend === "webgpu";
    if (gpu)
      throw new Error(
        "PMREMGenerator.fromScene requires fromSceneAsync on WebGPURenderer because WebGPU cube readback is asynchronous.",
      );
    const captureTarget = new WebGLCubeRenderTarget(size, {
      type: HalfFloatType,
    });
    const camera = new CubeCamera(near, far, captureTarget);
    camera.position.set(position[0], position[1], position[2]);
    const savedClear = this.renderer.getClearColor(new Color());
    const savedAlpha = this.renderer.getClearAlpha();
    const savedAutoClear = this.renderer.autoClear;
    const savedShadows = this.renderer.shadowMap.enabled;
    try {
      this.renderer.autoClear = true;
      this.renderer.shadowMap.enabled = false;
      this.renderer.setClearColor(0x000000, 1);
      camera.update(this.renderer as WebGLRenderer, scene);
      return this.#prefilterCube(
        captureTarget.texture.native,
        size,
        sigma,
        target,
      );
    } finally {
      this.renderer.setClearColor(savedClear, savedAlpha);
      this.renderer.autoClear = savedAutoClear;
      this.renderer.shadowMap.enabled = savedShadows;
      captureTarget.dispose();
    }
  }
  protected prefilterCaptured(
    cube: NativeTexture,
    size: number,
    sigma: number,
    target?: PMREMTarget,
  ): PMREMTarget {
    return this.#prefilterCube(cube, size, sigma, target);
  }
  #prefilterCube(
    cube: NativeTexture,
    size: number,
    sigma: number,
    target?: PMREMTarget,
  ): PMREMTarget {
    const filtered = createPrefilteredEnvironment(cube, {
      faceSize: size,
      samples: size === 512 ? 16 : 32,
      sigma,
      target: target?.texture.native,
    });
    if (!target) return new FilteredTarget(filtered);
    target.texture.needsUpdate = true;
    return target;
  }
  /** Validates generator liveness; native CPU prefiltering compiles no shader program. */
  compileCubemapShader(): void {
    this.checkLive();
  }
  /** Validates generator liveness; native CPU prefiltering compiles no shader program. */
  compileEquirectangularShader(): void {
    this.checkLive();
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
  async fromSceneAsync(
    scene: Object3D,
    sigma = 0,
    near = 0.1,
    far = 100,
    options: PMREMFromSceneOptions = {},
  ): Promise<PMREMTarget> {
    this.checkLive();
    const { size, position, target } = parseSceneCapture(
      scene,
      sigma,
      near,
      far,
      options,
    );
    await this.renderer.init();
    this.checkLive();
    const captureTarget = new WebGLCubeRenderTarget(size, {
      type: HalfFloatType,
    });
    const camera = new CubeCamera(near, far, captureTarget);
    camera.position.set(position[0], position[1], position[2]);
    const savedClear = this.renderer.getClearColor(new Color());
    const savedAlpha = this.renderer.getClearAlpha();
    const savedAutoClear = this.renderer.autoClear;
    const savedShadows = this.renderer.shadowMap.enabled;
    try {
      this.renderer.autoClear = true;
      this.renderer.shadowMap.enabled = false;
      this.renderer.setClearColor(0x000000, 1);
      await camera.update(this.renderer, scene);
      this.checkLive();
      return this.prefilterCaptured(
        captureTarget.texture.native,
        size,
        sigma,
        target,
      );
    } finally {
      this.renderer.setClearColor(savedClear, savedAlpha);
      this.renderer.autoClear = savedAutoClear;
      this.renderer.shadowMap.enabled = savedShadows;
      captureTarget.dispose();
    }
  }
}
