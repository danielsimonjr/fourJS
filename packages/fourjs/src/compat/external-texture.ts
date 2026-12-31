import {
  Texture as NativeTexture,
  type ExternalTexture as ImportedTexture,
} from "@fourjs/render";
import { importWebglTexture } from "@fourjs/render-webgl";
import { importWebgpuTexture } from "@fourjs/render-webgpu";
import {
  Texture,
  LinearFilter,
  NearestFilter,
  UVMapping,
  type TextureMeta,
} from "./texture.js";

type GpuImport = Parameters<typeof importWebgpuTexture>;

/** A stable material binding. Dropping this view never deletes the host allocation. */
class BorrowedSampler extends NativeTexture {
  handle: object | null = null;
  imported?: ImportedTexture;
  externalRecord(owner: object) {
    if (this.disposed || !this.handle) return null;
    if (!this.imported) {
      if (!("isTexture" in owner) || typeof owner.isTexture !== "function")
        throw new TypeError(
          "Import a WebGPU texture with ExternalTexture.fromWebGPU first.",
        );
      this.imported = importWebglTexture(
        owner as { isTexture(input: object): boolean },
        this.handle,
        this.width,
        this.height,
      );
    }
    return this.imported.externalRecord(owner);
  }
  replace(handle: object | null, imported?: ImportedTexture) {
    this.imported?.dispose();
    this.imported = imported;
    this.handle = handle;
    this.markDirty();
  }
  override dispose() {
    this.imported?.dispose();
    this.imported = undefined;
    this.handle = null;
    super.dispose();
  }
}

/** Use an application-owned 2D GPU texture as a material input. */
export class ExternalTexture extends Texture {
  readonly isExternalTexture = true;
  #view?: BorrowedSampler;
  #handle: object | null = null;
  constructor(sourceTexture: object | null = null, width = 1, height = 1) {
    super({ width, height, data: null });
    if (
      ![width, height].every(
        (value) => Number.isSafeInteger(value) && value > 0,
      )
    )
      throw new RangeError("Expected positive external texture dimensions.");
    this.minFilter = LinearFilter;
    this.generateMipmaps = false;
    this.flipY = false;
    this.#handle = sourceTexture;
  }
  /** Validate a single-layer GPUTexture on its device before publishing the sampler. */
  static async fromWebGPU(
    device: GpuImport[0],
    handle: GpuImport[1],
    filter?: GpuImport[2],
  ) {
    const imported = await importWebgpuTexture(device, handle, filter);
    const map = new ExternalTexture(handle, imported.width, imported.height);
    if (filter === "nearest") map.minFilter = map.magFilter = NearestFilter;
    map.#binding().imported = imported;
    return map;
  }
  get sourceTexture() {
    return this.#handle;
  }
  set sourceTexture(value: object | null) {
    if (this.disposed) throw new Error("Cannot replace a disposed texture.");
    if (this.#handle === value) return;
    this.#view?.replace(value);
    this.#handle = value;
    this.needsUpdate = true;
  }
  #binding() {
    if (this.disposed) throw new Error("Cannot bind a disposed texture.");
    if (!this.#view) {
      this.#view = new BorrowedSampler({
        width: this.width,
        height: this.height,
      });
      this.#view.handle = this.#handle;
    }
    return this.#view;
  }
  override get native(): NativeTexture {
    return this.#binding();
  }
  override get nativeCube() {
    return null;
  }
  override validate() {
    if (this.mapping !== UVMapping || !this.#handle || this.disposed)
      throw new TypeError("Expected a live 2D external texture.");
  }
  override copy(source: Texture) {
    if (
      !(source instanceof ExternalTexture) ||
      source.disposed ||
      this.disposed
    )
      throw new TypeError("Expected live external textures.");
    if (this === source) return this;
    super.copy(source);
    this.#handle = source.#handle;
    if (this.#view || source.#view?.imported) {
      const binding = this.#binding();
      if (binding.width !== this.width || binding.height !== this.height)
        binding.source = { width: this.width, height: this.height };
      binding.replace(this.#handle, source.#view?.imported?.clone());
    }
    return this;
  }
  override clone() {
    return new ExternalTexture().copy(this);
  }
  override toJSON(_meta?: TextureMeta | string): Record<string, unknown> {
    throw new TypeError(
      "Rebind the application-owned texture after loading the scene.",
    );
  }
  override dispose() {
    if (this.disposed) return;
    this.#view?.dispose();
    this.#handle = null;
    super.dispose();
  }
}
