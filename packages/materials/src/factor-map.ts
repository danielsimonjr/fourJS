import type { MaterialTexture } from "./texture.js";

/** A single GPU texture carrying green roughness and blue metalness from two independent data images. */
export class FactorMap implements MaterialTexture {
  readonly id: string;
  #data: Uint8Array | null = null;
  #revision = -1;
  #released = false;
  constructor(
    private readonly rough: MaterialTexture,
    private readonly metal: MaterialTexture,
    id: string,
  ) {
    this.id = id;
    if (!this.#compatible())
      throw new RangeError(
        "Separate roughness and metalness maps require live linear CPU-backed normalized 2D textures with matching dimensions and sampler state, or a 1×1 source.",
      );
  }
  get version() {
    return this.rough.version + this.metal.version;
  }
  get disposed() {
    return this.#released || !this.#compatible();
  }
  get width() {
    return Math.max(this.rough.width, this.metal.width);
  }
  get height() {
    return Math.max(this.rough.height, this.metal.height);
  }
  get #sampler() {
    return this.rough.width * this.rough.height === 1 ? this.metal : this.rough;
  }
  get filter() {
    return this.#sampler.filter;
  }
  get minFilter() {
    return this.#sampler.minFilter;
  }
  get mipmaps() {
    return this.#sampler.mipmaps;
  }
  get wrapS() {
    return this.#sampler.wrapS ?? this.#sampler.wrap;
  }
  get wrapT() {
    return this.#sampler.wrapT ?? this.#sampler.wrap;
  }
  get anisotropy() {
    return this.#sampler.anisotropy;
  }
  get data() {
    if (this.disposed) return null;
    if (this.#data && this.#revision === this.version) return this.#data;
    const count = this.width * this.height;
    const out =
      this.#data?.length === count * 4 ? this.#data : new Uint8Array(count * 4);
    const r = this.rough.data!,
      m = this.metal.data!;
    const rw = components(this.rough),
      mw = components(this.metal);
    const rs = r.length === rw ? 0 : rw,
      ms = m.length === mw ? 0 : mw;
    for (let i = 0; i < count; i++) {
      out[i * 4 + 1] = rw > 1 ? r[i * rs + 1] : 0;
      out[i * 4 + 2] = mw > 2 ? m[i * ms + 2] : 0;
      out[i * 4 + 3] = 255;
    }
    this.#revision = this.version;
    this.#data = out;
    return out;
  }
  dispose() {
    this.#released = true;
    this.#data = null;
  }
  #compatible() {
    const r = this.rough,
      m = this.metal;
    if (!valid(r) || !valid(m)) return false;
    if (r.width * r.height === 1 || m.width * m.height === 1) return true;
    return (
      r.width === m.width &&
      r.height === m.height &&
      (r.filter ?? "linear") === (m.filter ?? "linear") &&
      (r.minFilter ?? r.filter ?? "linear") ===
        (m.minFilter ?? m.filter ?? "linear") &&
      !!r.mipmaps === !!m.mipmaps &&
      (r.wrapS ?? r.wrap ?? "clamp-to-edge") ===
        (m.wrapS ?? m.wrap ?? "clamp-to-edge") &&
      (r.wrapT ?? r.wrap ?? "clamp-to-edge") ===
        (m.wrapT ?? m.wrap ?? "clamp-to-edge") &&
      (r.anisotropy ?? 1) === (m.anisotropy ?? 1)
    );
  }
}
function components(texture: MaterialTexture) {
  return texture.format === "r8unorm"
    ? 1
    : texture.format === "rg8unorm"
      ? 2
      : texture.format === undefined || texture.format === "rgba8unorm"
        ? 4
        : 0;
}
function valid(texture: MaterialTexture) {
  return (
    !texture.disposed &&
    (texture.dimension ?? "2d") === "2d" &&
    (texture.colorSpace ?? "linear") === "linear" &&
    components(texture) > 0 &&
    texture.data?.length ===
      texture.width * texture.height * components(texture)
  );
}
