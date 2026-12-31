import type { AttributeArray, AttributeSize } from "@fourjs/geometry";
import { ClippingGroup as NativeClippingGroup } from "@fourjs/render";
import { BundleGroup as NativeBundleGroup } from "@fourjs/scene";
import {
  BufferAttribute,
  Float32BufferAttribute,
  InstancedBufferAttribute,
} from "./attributes.js";
import { OrthographicCamera } from "./cameras.js";
import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  CineonToneMapping,
  LinearToneMapping,
  NeutralToneMapping,
  ReinhardToneMapping,
} from "./constants.js";
import { BufferGeometry } from "./geometry.js";
import type { Material } from "./material.js";
import type { Plane } from "./math.js";
import { Mesh } from "./mesh.js";
import { NodeMaterial } from "./node-material.js";
import { Group } from "./object3d.js";
import {
  Data3DTexture,
  DataArrayTexture,
  LinearFilter,
  SRGBColorSpace,
  Texture,
} from "./texture.js";
import { toneMapping, workingToColorSpace } from "./tsl-color.js";
import { vec4, type TslNode } from "./tsl-core.js";

function createFullscreenTriangleGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3),
  );
  geometry.setAttribute(
    "uv",
    new Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2),
  );
  return geometry;
}

/** Renderer interface accepted by QuadMesh and PostProcessing. */
export interface QuadRenderHost {
  toneMapping?: number;
  toneMappingExposure?: number;
  outputColorSpace?: string;
  render(
    scene: Mesh<BufferGeometry, Material>,
    camera: OrthographicCamera,
  ): void;
  renderAsync?(
    scene: Mesh<BufferGeometry, Material>,
    camera: OrthographicCamera,
  ): Promise<void>;
}

/** Fullscreen triangle mesh for post-processing and screen-space node materials. */
export class QuadMesh extends Mesh<BufferGeometry, Material> {
  readonly isQuadMesh = true;
  override type = "QuadMesh";
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(material?: Material | null) {
    super(createFullscreenTriangleGeometry(), material ?? new NodeMaterial());
    this.frustumCulled = false;
  }

  render(renderer: QuadRenderHost): void {
    renderer.render(this, this.camera);
  }

  async renderAsync(renderer: QuadRenderHost): Promise<void> {
    if (renderer.renderAsync) await renderer.renderAsync(this, this.camera);
    else renderer.render(this, this.camera);
  }

  override dispose(): void {
    this.geometry.dispose();
    this.camera.dispose();
    super.dispose();
  }
}

type ToneMappingMode = Parameters<typeof toneMapping>[0];

function supportedToneMapping(
  mode: number | undefined,
): ToneMappingMode | null {
  switch (mode) {
    case LinearToneMapping:
    case ReinhardToneMapping:
    case CineonToneMapping:
    case ACESFilmicToneMapping:
    case AgXToneMapping:
    case NeutralToneMapping:
      return mode;
    default:
      return null;
  }
}

/** Node-based post-processing entry point drawing `outputNode` through a QuadMesh. */
export class PostProcessing {
  readonly renderer: QuadRenderHost;
  outputNode: TslNode | null;
  outputColorTransform = true;
  needsUpdate = true;
  readonly #material = new NodeMaterial();
  readonly #quad: QuadMesh;

  constructor(renderer: QuadRenderHost, outputNode: TslNode | null = null) {
    this.renderer = renderer;
    this.outputNode = outputNode;
    this.#quad = new QuadMesh(this.#material);
  }

  #sync(): void {
    if (!this.needsUpdate) return;
    let output = this.outputNode ? vec4(this.outputNode) : vec4(0, 0, 0, 1);
    if (this.outputColorTransform) {
      const op = supportedToneMapping(this.renderer.toneMapping);
      if (op !== null) {
        output = toneMapping(
          op,
          this.renderer.toneMappingExposure ?? 1,
          output,
        );
      }
      if (this.renderer.outputColorSpace === SRGBColorSpace) {
        output = workingToColorSpace(output, SRGBColorSpace);
      }
    }
    this.#material.fragmentNode = output;
    this.#material.needsUpdate = true;
    this.needsUpdate = false;
  }

  render(): void {
    this.#sync();
    this.#quad.render(this.renderer);
  }

  async renderAsync(): Promise<void> {
    this.#sync();
    await this.#quad.renderAsync(this.renderer);
  }

  dispose(): void {
    this.#quad.dispose();
    this.#material.dispose();
  }
}

/** r187 RenderPipeline class aliasing node-based PostProcessing. */
export class RenderPipeline extends PostProcessing {
  readonly isRenderPipeline = true;
}

/** Group carrying scoped clipping planes backed by native ClippingGroup. */
export class ClippingGroup extends Group {
  readonly isClippingGroup = true;
  override type = "ClippingGroup";
  declare readonly native: NativeClippingGroup;

  constructor() {
    super(new NativeClippingGroup());
  }

  get clippingPlanes(): Plane[] {
    return this.native.clippingPlanes;
  }
  set clippingPlanes(planes: Plane[]) {
    this.native.clippingPlanes = planes;
  }
  get enabled(): boolean {
    return this.native.clippingEnabled;
  }
  set enabled(value: boolean) {
    this.native.clippingEnabled = value;
  }
  get clipIntersection(): boolean {
    return this.native.clipIntersection;
  }
  set clipIntersection(value: boolean) {
    this.native.clipIntersection = value;
  }
  get clipShadows(): boolean {
    return this.native.clipShadows;
  }
  set clipShadows(value: boolean) {
    this.native.clipShadows = value;
  }

  override copy(source: this, recursive = true): this {
    super.copy(source, recursive);
    this.clippingPlanes = source.clippingPlanes.map((p) => p.clone());
    this.enabled = source.enabled;
    this.clipIntersection = source.clipIntersection;
    this.clipShadows = source.clipShadows;
    return this;
  }

  override clone(recursive = true): this {
    return new ClippingGroup().copy(this, recursive) as this;
  }

  override dispose(): void {
    this.native.dispose();
    super.dispose();
  }
}

/** Group signaling static render-bundle caching backed by native BundleGroup. */
export class BundleGroup extends Group {
  readonly isBundleGroup = true;
  override type = "BundleGroup";
  declare readonly native: NativeBundleGroup;

  constructor() {
    super(new NativeBundleGroup());
    Object.defineProperty(this, "static", {
      enumerable: true,
      configurable: true,
      get: () => this.native.static,
      set: (value: boolean) => {
        this.native.static = value;
      },
    });
  }

  get version(): number {
    return this.native.version;
  }
  set needsUpdate(value: boolean) {
    this.native.needsUpdate = value;
  }
}

type StorageArrayConstructor<T extends AttributeArray> = new (
  length: number,
) => T;

function resolveStorageArray<T extends AttributeArray>(
  countOrArray: number | T,
  itemSize: AttributeSize,
  TypeClass: StorageArrayConstructor<T>,
): T {
  if (typeof countOrArray === "number") {
    if (!Number.isSafeInteger(countOrArray) || countOrArray < 0)
      throw new RangeError("Expected a nonnegative integer attribute count.");
    return new TypeClass(countOrArray * itemSize);
  }
  return countOrArray;
}

/** Storage-backed vertex buffer attribute for WebGPU/TSL pipelines. */
export class StorageBufferAttribute<
  T extends AttributeArray = Float32Array,
> extends BufferAttribute<T> {
  readonly isStorageBufferAttribute = true;

  constructor(
    count: number | T,
    itemSize: AttributeSize,
    typeClass: StorageArrayConstructor<T> = Float32Array as unknown as StorageArrayConstructor<T>,
  ) {
    super(resolveStorageArray(count, itemSize, typeClass), itemSize);
  }
}

/** Storage-backed instanced buffer attribute for WebGPU/TSL pipelines. */
export class StorageInstancedBufferAttribute<
  T extends AttributeArray = Float32Array,
> extends InstancedBufferAttribute<T> {
  readonly isStorageInstancedBufferAttribute = true;
  readonly isStorageBufferAttribute = true;

  constructor(
    count: number | T,
    itemSize: AttributeSize,
    typeClass: StorageArrayConstructor<T> = Float32Array as unknown as StorageArrayConstructor<T>,
  ) {
    super(resolveStorageArray(count, itemSize, typeClass), itemSize);
  }
}

/** Storage buffer attribute holding indirect draw/dispatch arguments. */
export class IndirectStorageBufferAttribute<
  T extends AttributeArray = Uint32Array,
> extends StorageBufferAttribute<T> {
  readonly isIndirectStorageBufferAttribute = true;

  constructor(
    count: number | T,
    itemSize: AttributeSize,
    typeClass: StorageArrayConstructor<T> = Uint32Array as unknown as StorageArrayConstructor<T>,
  ) {
    super(count, itemSize, typeClass);
  }
}

/** 2D storage texture for WebGPU compute and node pipelines. */
export class StorageTexture extends Texture {
  readonly isStorageTexture = true;

  constructor(width = 1, height = 1) {
    super({ width, height, data: null });
    this.magFilter = LinearFilter;
    this.minFilter = LinearFilter;
    this.generateMipmaps = false;
  }

  setSize(width: number, height: number): void {
    const img = this.image as { width: number; height: number; data: null };
    if (img.width !== width || img.height !== height) {
      this.image = { width, height, data: null };
      this.needsUpdate = true;
    }
  }
}

/** 3D volume storage texture for WebGPU compute and node pipelines. */
export class Storage3DTexture extends Data3DTexture {
  readonly isStorageTexture = true;
  readonly isStorage3DTexture = true;

  constructor(width = 1, height = 1, depth = 1) {
    super(null, width, height, depth);
    this.magFilter = LinearFilter;
    this.minFilter = LinearFilter;
    this.generateMipmaps = false;
  }

  setSize(width: number, height: number, depth: number): void {
    const img = this.image as {
      width: number;
      height: number;
      depth: number;
      data: null;
    };
    if (img.width !== width || img.height !== height || img.depth !== depth) {
      this.image = { width, height, depth, data: null };
      this.needsUpdate = true;
    }
  }
}

/** 2D texture array storage texture for WebGPU compute and node pipelines. */
export class StorageArrayTexture extends DataArrayTexture {
  readonly isStorageTexture = true;
  readonly isStorageArrayTexture = true;

  constructor(width = 1, height = 1, depth = 1) {
    super(null, width, height, depth);
    this.magFilter = LinearFilter;
    this.minFilter = LinearFilter;
    this.generateMipmaps = false;
  }

  setSize(width: number, height: number, depth: number): void {
    const img = this.image as {
      width: number;
      height: number;
      depth: number;
      data: null;
    };
    if (img.width !== width || img.height !== height || img.depth !== depth) {
      this.image = { width, height, depth, data: null };
      this.needsUpdate = true;
    }
  }
}
