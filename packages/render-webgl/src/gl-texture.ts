import { integerSampleType } from "@fourjs/render";
import { textureBlockLayouts, type TextureBlockFormat } from "@fourjs/core";
import { float16Words, textureTexelBytes } from "@fourjs/render";
/**
 * GPU-side textures for the WebGL 2 backend: one `WebGLTexture` per
 * `@fourjs/render` `Texture`, cached and invalidated by version (§77, §61, §55).
 *
 * The twin of `gl-geometry.ts`, and deliberately so — same key (`id`), same
 * validator (`version`), same lazy eviction, same loss-aware
 * {@link TextureCache.forget}. Reading one module tells you how the other
 * behaves, and both back the same claim: **GPU residency is a backend cache, not
 * an application concern.**
 *
 * ## Why there is no `Renderer.createTexture` (decision, WP-3a.3)
 *
 * §61's interface declares `createTexture(source: TextureSource): Texture`, and
 * `@fourjs/render`'s `renderer.ts` records it as a typed TODO. This packet leaves
 * it deferred and discovers textures from the render list instead: every sprite
 * item carries a `SpriteMaterial`, every sprite material names a texture, and
 * this cache uploads it the first time it is drawn.
 *
 * The alternative — a renderer-owned texture — would mean an application cannot
 * build a texture before it has a renderer, must build one per renderer, and
 * must re-create all of them by hand after a §61 context loss. None of that is
 * true of geometry today, and the geometry cache is the proof that it need not
 * be true of textures either. `createTexture` remains the right entry point for
 * the tier that has no CPU-side source to discover — render targets (§63),
 * compressed and GPU-only formats — and it lands with that tier. The deferral is
 * documented in `@fourjs/render`'s `texture.ts` as well, on the class it concerns.
 *
 * ## What one entry holds
 *
 * A texture object and the version it was uploaded from. Sampler state — filter
 * and wrap — is set on the texture object at upload time and never changed, so
 * the per-draw cost in `webgl-renderer.ts` is one `bindTexture` and nothing
 * else. Mipmaps and anisotropy (R-30b, below) are more of the same state, set
 * in the same place, read by nothing on the draw path.
 *
 * ## Filter and wrap became the texture's own (R-30, 2026-08-13)
 *
 * This module fixed the pair at **`LINEAR` + `CLAMP_TO_EDGE`** until
 * 2026-08-13, and the note that stood here called that "the only combination
 * that is correct for a sprite or a glyph atlas". It is the right *default* and
 * it is not the only correct choice: a bitmap glyph atlas drawn at or above 1:1
 * wants `NEAREST`, because a 5 × 7 letterform blurred across its neighbours is
 * exactly the soft, dirty look bitmap text is accused of, and a tiling ground
 * texture wants `REPEAT`. So the four `texParameteri` arguments are now read off
 * `texture.filter` / `texture.wrap` (§77, `@fourjs/render`'s `Texture`).
 *
 * **Byte-identity is structural, not numerical**: both fields resolve to the
 * previously hard-coded value when a source names neither, so a texture written
 * against any earlier build issues the same four calls with the same four
 * arguments in the same order. Nothing was added to the draw path — sampler
 * state is upload-time state, and the upload path is the one that grew two
 * table lookups.
 *
 * Because the state is written **at upload**, changing `filter` or `wrap` on a
 * texture already resident needs a version bump (`markDirty()`, or a new
 * `source`); the eviction rule below then re-uploads it with the new sampler
 * state, which is the same path an in-place texel edit takes.
 *
 * ## Mipmaps and anisotropy (R-30b, 2026-08-21)
 *
 * Three more upload-time decisions, and the same byte-identity claim, made
 * structurally rather than numerically:
 *
 * - `texture.mipmaps` adds **one** `generateMipmap` between the `texImage2D`
 *   and the sampler state — nothing for a texture that does not ask;
 * - the min filter is now `texture.minFilter` (which resolves to `filter` with
 *   no chain, so the two `texParameteri` calls stay the pair they were) while
 *   the mag filter is `texture.filter`, because magnification has no mip levels
 *   to choose between;
 * - `texture.anisotropy` above 1 adds **one** `texParameteri` after the wrap
 *   pair, and only after the device's ceiling has been resolved once
 *   ({@link TextureCache}'s private `#resolveAnisotropy`).
 *
 * So a texture naming none of the three issues the identical five calls in the
 * identical order it did on 2026-08-13, and a context that cannot generate
 * mipmaps at all degrades to a one-level upload with an in-level min filter
 * instead of leaving GL a texture it would sample as black.
 *
 * ## Eviction policy
 *
 * Disposed cube uploads are retired before the next render, including
 * environments omitted from later render lists. Otherwise:
 *
 * - a **version bump** (an in-place texel edit plus `markDirty()`, or a new
 *   `source`) is detected on the next `acquire`, which deletes the stale texture
 *   and uploads a fresh one for a full update. A retained regional history
 *   with unchanged storage/sampler metadata instead uses texSubImage2D and
 *   refreshes the mip chain without replacing the allocation;
 * - **`texture.dispose()`** bumps the version and marks the texture disposed, so
 *   the next `acquire` deletes the GL object and returns `null` — the sprite is
 *   then skipped rather than drawn with undefined content (§83's "disposed
 *   resources still in use"). A non-cube disposed and never submitted again keeps
 *   its GL object until the renderer is disposed: the same documented leak
 *   window, with the same alternatives rejected for the same reasons;
 * - **context loss** is not eviction: {@link TextureCache.forget} drops the
 *   records without calling `deleteTexture`, because every handle is already
 *   invalid and the context must not be touched (§61).
 */

import { DEV, FourError, devWarnOnce } from "@fourjs/core";
import type { SpriteRenderItem } from "@fourjs/render";
import { textureDisposalCount, warnDisposedInUse } from "@fourjs/render";

import { GL, type GlTexture, type WebglContext } from "./gl-program.js";

/**
 * The texture type this cache stores, taken from `@fourjs/render`'s sprite render
 * item rather than imported by name.
 *
 * `@fourjs/render-webgl`'s dependencies are `core`, `math`, and `render` (plan
 * §3.1, frozen), so `@fourjs/render`'s `Texture` *could* be imported directly.
 * Deriving it from `SpriteRenderItem["material"]["texture"]` instead is the
 * choice `CacheableGeometry` already makes in `gl-geometry.ts`: it types the
 * cache against **what the render list actually hands it**, which is
 * `@fourjs/materials`' `SpriteTexture` read contract — so this module keeps
 * working unchanged if a second texture implementation ever satisfies that
 * contract, and it cannot accidentally reach for state a render item does not
 * carry.
 */
export type CacheableTexture = SpriteRenderItem["material"]["texture"];

/**
 * `texture.filter` (§77, R-30) as a GL enum.
 *
 * A function of one comparison rather than a `Record` lookup, for the reason
 * §33 gives everywhere in this backend: no object-key iteration, no `Map`, and
 * an unknown value cannot reach here — `Texture` refuses one (§85) — so the
 * fallback arm is the *default*, which is the value this tier hard-coded before
 * the field existed.
 */
export function glFilter(filter: string | undefined): number {
  return filter === "nearest" ? GL.NEAREST : GL.LINEAR;
}

/** `texture.wrap` (§77, R-30) as a GL enum; see {@link glFilter}. */
function glWrap(wrap: string | undefined): number {
  if (wrap === "repeat") return GL.REPEAT;
  if (wrap === "mirrored-repeat") return GL.MIRRORED_REPEAT;
  return GL.CLAMP_TO_EDGE;
}

/**
 * `texture.minFilter` (§77, R-30b) as a GL enum, given whether this upload
 * actually built a mip chain.
 *
 * `hasMipmaps` is not a formality: `Texture` refuses a mip-choosing minFilter
 * without `mipmaps: true` (§85), but a *context* can still be one that cannot
 * generate a chain (`generateMipmap` is optional on `WebglContext`), and
 * writing `LINEAR_MIPMAP_LINEAR` on a one-level texture leaves it **incomplete
 * — sampled as opaque black**. So the mip-choosing values collapse to their
 * in-level halves exactly when no chain exists, which degrades the *quality* of
 * a frame that would otherwise have failed outright.
 *
 * The fallback arm is `LINEAR`, this tier's pre-R-30 default, so a texture that
 * names no minFilter and no mipmaps reaches the identical enum it always did.
 */
function glMinFilter(
  minFilter: string | undefined,
  filter: string | undefined,
  hasMipmaps: boolean,
): number {
  const nearestTexel = (minFilter ?? filter ?? "linear").startsWith("nearest");
  if (!hasMipmaps || minFilter === "linear" || minFilter === "nearest")
    return nearestTexel ? GL.NEAREST : GL.LINEAR;
  const nearestLevel =
    minFilter === undefined ? nearestTexel : minFilter.endsWith("nearest");
  // The four GL mip filters are consecutive. Bit 0 selects linear texel
  // filtering and bit 1 selects linear interpolation between levels.
  return (
    GL.NEAREST_MIPMAP_NEAREST +
    Number(!nearestTexel) +
    2 * Number(!nearestLevel)
  );
}

/** Everything one cached texture needs at draw time. */
export interface TextureRecord {
  /** The GL texture object to bind. */
  readonly texture: GlTexture;

  /** `Texture.version` this record was uploaded from. */
  readonly version: number;

  /** The GL bind target: `TEXTURE_2D`, `TEXTURE_CUBE_MAP`, `TEXTURE_2D_ARRAY` or `TEXTURE_3D`. */
  readonly target: number;
  /** GL internal format for partial updates on an authored compressed array. */
  readonly blockFormat?: number;
}

/** Cache identity and upload metadata shared by the object and ID indexes. */
interface CachedTexture extends TextureRecord {
  readonly state: string;
  readonly sourceTexture: CacheableTexture;
  readonly is2dFloat: boolean;
}

/** Uploads a painted DOM snapshot without altering the host canvas. */
function uploadDrawable(gl: WebglContext, texture: CacheableTexture): void {
  const drawable = texture.drawable!;
  try {
    if (gl.canvas !== drawable.canvas || !gl.texElementSubImage2D) {
      if (drawable.readPixels && gl.texSubImage2D) {
        gl.texSubImage2D(
          GL.TEXTURE_2D,
          0,
          0,
          0,
          texture.width,
          texture.height,
          GL.RGBA,
          GL.UNSIGNED_BYTE,
          drawable.readPixels(),
        );
        return;
      }
      throw new Error(
        "HTMLTexture requires native uploads on its own WebGL canvas or a readbackContext.",
      );
    }
    const flip = 0x9240;
    const previous = Number(gl.getParameter(flip)),
      premultiply = 0x9241,
      priorAlpha = Number(gl.getParameter(premultiply));
    gl.pixelStorei!(premultiply, texture.premultiplyAlpha === true ? 1 : 0);
    gl.pixelStorei!(flip, 1);
    try {
      gl.texElementSubImage2D(GL.TEXTURE_2D, 0, 0, 0, drawable.image);
    } finally {
      gl.pixelStorei!(premultiply, priorAlpha);
      gl.pixelStorei!(flip, previous);
    }
  } catch (error) {
    drawable.failed(error);
  }
}

/** The GL bind target for a texture's §77 dimension. */
function glTarget(dimension: string | undefined): number {
  if (dimension === "cube") return GL.TEXTURE_CUBE_MAP;
  if (dimension === "array") return GL.TEXTURE_2D_ARRAY;
  if (dimension === "3d") return GL.TEXTURE_3D;
  return GL.TEXTURE_2D;
}

/**
 * Per-context store of uploaded textures (§77, §61).
 *
 * One cache belongs to one GL context: the renderer builds it during
 * `initialize` and builds a *new* one on context restore, since every handle the
 * old one held died with the context.
 *
 * ```ts
 * const cache = new TextureCache(gl);
 * const record = cache.acquire(item.material.texture);
 * if (record !== null) {
 *   gl.bindTexture(GL.TEXTURE_2D, record.texture);
 *   // draw…
 * }
 * ```
 */
export class TextureCache {
  readonly #gl: WebglContext;

  /** Records by `Texture.id`; see the module header for eviction. */
  readonly #records = new Map<string, CachedTexture>();
  /** Fast-path lookup by texture object identity to avoid per-draw string hashing. */
  readonly #recordsByObject = new Map<CacheableTexture, CachedTexture>();
  /** One-entry MRU cache for consecutive draws sharing the same texture. */
  #lastTexture: CacheableTexture | null = null;
  #lastRecord: CachedTexture | null = null;
  #lastVersion = -1;
  #lastAny = false;

  #disposed = false;

  /**
   * The device's anisotropy ceiling (§62, §77; R-30b), or `0` while it has
   * never been asked for.
   *
   * `0` is the "not yet queried" state rather than a separate boolean: every
   * legal ceiling is ≥ 1, so one number carries both facts and the query runs
   * at most once per cache. A device without
   * `EXT_texture_filter_anisotropic` resolves to `1`, which is GL's isotropic
   * default and therefore writes nothing at all.
   */
  #maxAnisotropy = 0;
  #floatLinear?: boolean;

  #generation = 0;
  readonly #pending = new WeakMap<TextureRecord, number>();

  constructor(gl: WebglContext) {
    this.#gl = gl;
  }

  /** Number of textures currently uploaded. Diagnostics and tests (§83, §84). */
  get size(): number {
    return this.#records.size;
  }

  /** Whether {@link TextureCache.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /**
   * Returns the GL texture for `texture`, uploading it on first use and
   * re-uploading it whenever `texture.version` has advanced.
   *
   * Returns `null` — and creates no entry — when the texture has been disposed
   * or when GL refuses to allocate an object. **Never throws**: this runs inside
   * `Renderer.render`, and §61 forbids throwing there for a lost context; a
   * failed allocation is the same class of asynchronous, driver-scheduled event,
   * so it skips the object rather than unwinding the frame.
   */
  acquire(texture: CacheableTexture): TextureRecord | null {
    return this.#acquire(texture, false);
  }

  /**
   * Like {@link TextureCache.acquire}, but also uploads `"cube"`, `"array"`
   * and `"3d"` textures (§77, R-30c); the record's `target` says what to bind.
   * `acquire` stays 2D-only because its callers bind `TEXTURE_2D` and a cube
   * bound there would be a GL error. Returns `null` when the context lacks
   * `texImage3D` for an array or volume.
   */
  acquireResource(texture: CacheableTexture): TextureRecord | null {
    return this.#acquire(texture, true);
  }

  #evict(texture: CacheableTexture, existing: CachedTexture): void {
    this.#gl.deleteTexture(existing.texture);
    this.#records.delete(texture.id);
    this.#recordsByObject.delete(existing.sourceTexture);
    if (this.#lastRecord === existing) {
      this.#lastTexture = null;
      this.#lastRecord = null;
      this.#lastVersion = -1;
    }
  }

  #disposals = textureDisposalCount();

  /** Retire disposed cube uploads even when scene fallback skips reacquiring them. */
  releaseDisposedCubes(): void {
    const count = textureDisposalCount();
    if (this.#disposals === count) return;
    this.#disposals = count;
    for (const [texture, record] of this.#recordsByObject)
      if (texture.disposed && record.target === GL.TEXTURE_CUBE_MAP)
        this.#evict(texture, record);
  }

  #acquire(texture: CacheableTexture, any: boolean): TextureRecord | null {
    if (this.#disposed) return null;
    if (
      texture === this.#lastTexture &&
      texture.version === this.#lastVersion &&
      !texture.disposed &&
      (any || !this.#lastAny)
    ) {
      return this.#lastRecord;
    }
    let existing = this.#recordsByObject.get(texture);
    if (existing !== undefined) {
      if (!texture.disposed && existing.version === texture.version) {
        if (!any && !existing.is2dFloat) return null;
        this.#lastTexture = texture;
        this.#lastRecord = existing;
        this.#lastVersion = existing.version;
        this.#lastAny = any;
        return existing;
      }
    }
    if (
      !any &&
      (glTarget(texture.dimension) !== GL.TEXTURE_2D ||
        integerSampleType(texture.format))
    )
      return null;
    const gl = this.#gl;
    if (texture.externalRecord)
      return texture.externalRecord(this.#gl) as TextureRecord | null;
    if (existing === undefined) {
      existing = this.#records.get(texture.id);
    }
    if (existing !== undefined) {
      if (!texture.disposed && existing.version === texture.version) {
        this.#lastTexture = texture;
        this.#lastRecord = existing;
        this.#lastVersion = existing.version;
        this.#lastAny = any;
        return existing;
      }
      if (
        !texture.disposed &&
        existing.state === textureState(texture) &&
        this.#patch(texture, existing)
      ) {
        const updated = {
          ...existing,
          version: texture.version,
          sourceTexture: texture,
        };
        if (existing.sourceTexture !== texture) {
          this.#recordsByObject.delete(existing.sourceTexture);
        }
        this.#records.set(texture.id, updated);
        this.#recordsByObject.set(texture, updated);
        this.#lastTexture = texture;
        this.#lastRecord = updated;
        this.#lastVersion = updated.version;
        this.#lastAny = any;
        return updated;
      }
      this.#evict(texture, existing);
    }

    if (texture.disposed) {
      warnDisposedInUse("texture", texture.id);
      return null;
    }

    if (
      texture.format === "rgba32float" &&
      (texture.filter === "linear" ||
        texture.minFilter?.includes("linear") ||
        texture.mipmaps) &&
      !(this.#floatLinear ??= !!gl.getExtension?.("OES_texture_float_linear"))
    ) {
      devWarnOnce(
        "webgl-float32-filtering",
        "Linear RGBA32F texture filtering requires OES_texture_float_linear. Use nearest sampling on this device.",
      );
      return null;
    }
    if (
      texture.format === "rgba32float" &&
      texture.mipmaps &&
      !gl.getExtension?.("EXT_color_buffer_float")
    ) {
      devWarnOnce(
        "webgl-float32-mips",
        "Generating RGBA32F mipmaps requires EXT_color_buffer_float.",
      );
      return null;
    }
    const record = this.#upload(texture);
    if (record === null) {
      return null;
    }
    const stored = {
      ...record,
      sourceTexture: texture,
      is2dFloat:
        record.target === GL.TEXTURE_2D && !integerSampleType(texture.format),
    };
    this.#records.set(texture.id, stored);
    this.#recordsByObject.set(texture, stored);
    this.#lastTexture = texture;
    this.#lastRecord = stored;
    this.#lastVersion = stored.version;
    this.#lastAny = any;
    return stored;
  }

  /** Updates resident texels without replacing a compatible allocation. */
  #patch(texture: CacheableTexture, existing: TextureRecord): boolean {
    const gl = this.#gl,
      target = existing.target;
    gl.bindTexture(target, existing.texture);
    try {
      if (texture.drawable) {
        uploadDrawable(gl, texture);
        if (shouldGenerateMipmaps(texture)) gl.generateMipmap?.(target);
        return true;
      }
      const ctx = gl as CompressedUpload;
      if (existing.blockFormat && ctx.compressedTexSubImage3D) {
        return (
          texture.visitDirtyBlocks?.(
            existing.version,
            (mip, layer, w, h, _rowBytes, _rows, bytes) =>
              ctx.compressedTexSubImage3D!(
                target,
                mip,
                0,
                0,
                layer,
                w,
                h,
                1,
                existing.blockFormat!,
                bytes,
              ),
          ) ?? false
        );
      }
      const region = texture.getDirtyRegion?.(existing.version);
      const layers = texture.getDirtyLayers?.(existing.version);
      if (
        texture.data !== null &&
        ((region && gl.texSubImage2D) || (layers && gl.texSubImage3D))
      ) {
        const integer = integerSampleType(texture.format);
        const bytesPerTexel = textureTexelBytes(texture.format);
        const format = integer ? 0x8d99 : externalFormat(bytesPerTexel),
          type = uploadType(texture.format);
        const data = texture.data;
        const premultiply = texture.premultiplyAlpha === true;
        const tightRows = bytesPerTexel < 4;
        let priorPremultiply = 0;
        let priorAlignment = 0;
        if (premultiply) {
          priorPremultiply = Number(gl.getParameter(UNPACK_PREMULTIPLY_ALPHA));
          gl.pixelStorei!(UNPACK_PREMULTIPLY_ALPHA, 1);
        }
        if (tightRows) {
          priorAlignment = Number(gl.getParameter(UNPACK_ALIGNMENT));
          gl.pixelStorei!(UNPACK_ALIGNMENT, 1);
        }
        try {
          if (layers) {
            for (const [layer, bytes] of layers)
              gl.texSubImage3D!(
                target,
                0,
                0,
                0,
                layer,
                texture.width,
                texture.height,
                1,
                format,
                type,
                uploadPixels(bytes, type),
              );
          } else {
            const { x, y, width, height } = region!;
            const rowBytes = width * bytesPerTexel;
            let regionBytes: Uint8Array;
            if (x === 0 && width === texture.width) {
              const offset = y * rowBytes;
              regionBytes = data.subarray(offset, offset + rowBytes * height);
            } else {
              const packed = new Uint8Array(rowBytes * height);
              const fullRowBytes = texture.width * bytesPerTexel;
              const xBytes = x * bytesPerTexel;
              for (let row = 0; row < height; row++) {
                const start = (y + row) * fullRowBytes + xBytes;
                packed.set(
                  data.subarray(start, start + rowBytes),
                  row * rowBytes,
                );
              }
              regionBytes = packed;
            }
            gl.texSubImage2D!(
              target,
              0,
              x,
              y,
              width,
              height,
              format,
              type,
              uploadPixels(regionBytes, type),
            );
          }
        } finally {
          if (tightRows) gl.pixelStorei!(UNPACK_ALIGNMENT, priorAlignment);
          if (premultiply)
            gl.pixelStorei!(UNPACK_PREMULTIPLY_ALPHA, priorPremultiply);
        }
        if (shouldGenerateMipmaps(texture)) gl.generateMipmap?.(target);
        return true;
      }
      return false;
    } finally {
      gl.bindTexture(target, null);
    }
  }

  /** Residency of the submitted version; async preparation exposes in-flight work. */
  residency(
    texture: CacheableTexture,
  ): "absent" | "stale" | "uploading" | "resident" {
    if (texture.externalRecord)
      return !this.#disposed && texture.externalRecord(this.#gl)
        ? "resident"
        : "absent";
    const record = this.#records.get(texture.id);
    if (record === undefined || texture.disposed) return "absent";
    if (record.version !== texture.version) return "stale";
    return this.#pending.has(record) ? "uploading" : "resident";
  }

  /** Upload and wait for GPU completion without a blocking client wait. */
  async acquireAsync(
    texture: CacheableTexture,
    poll: () => Promise<void> = textureUploadTick,
    maximumPolls = 4096,
  ): Promise<TextureRecord | null> {
    const gl = this.#gl;
    if (this.#disposed) return null;
    if (texture.disposed) {
      // Let the same eviction path used by synchronous draws release stale uploads.
      if (!texture.externalRecord) this.#acquire(texture, true);
      return null;
    }
    if (texture.externalRecord) return this.acquire(texture);
    if (!Number.isSafeInteger(maximumPolls) || maximumPolls < 1)
      throw new RangeError("maximumPolls must be a positive safe integer.");
    if (!gl.fenceSync || !gl.clientWaitSync || !gl.deleteSync)
      throw new FourError(
        "NOT_IMPLEMENTED",
        "Asynchronous texture preparation requires WebGL sync objects.",
      );
    const record = this.#acquire(texture, true);
    if (record === null) return null;
    const sync = gl.fenceSync(0x9117, 0);
    if (sync === null)
      throw new FourError(
        "CONTEXT_LOST",
        "Could not allocate a texture upload fence.",
      );
    const generation = this.#generation;
    this.#pending.set(record, (this.#pending.get(record) ?? 0) + 1);
    try {
      for (let attempt = 0; attempt < maximumPolls; attempt++) {
        if (
          this.#disposed ||
          texture.disposed ||
          texture.version !== record.version ||
          this.#records.get(texture.id) !== record
        )
          return null;
        const status = gl.clientWaitSync(sync, attempt === 0 ? 1 : 0, 0);
        if (status === 0x911a || status === 0x911c) return record;
        if (status !== 0x911b)
          throw new FourError("CONTEXT_LOST", "Texture upload fence failed.");
        await poll();
      }
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Texture upload fence polling limit exceeded.",
      );
    } catch (error) {
      const owner = this.#records.get(texture.id);
      if (generation === this.#generation && owner === record) {
        this.#records.delete(texture.id);
        this.#recordsByObject.delete(owner.sourceTexture);
        if (this.#lastRecord === record) {
          this.#lastTexture = null;
          this.#lastRecord = null;
          this.#lastVersion = -1;
        }
        gl.deleteTexture(record.texture);
      }
      throw error;
    } finally {
      if (generation === this.#generation) gl.deleteSync(sync);
      const count = this.#pending.get(record) ?? 1;
      if (count <= 1) this.#pending.delete(record);
      else this.#pending.set(record, count - 1);
    }
  }

  /**
   * Drops every record **without touching the context** — the context-loss path
   * (§61). The handles are already invalid; calling `deleteTexture` on them
   * would be a GL call against a lost context for no benefit.
   */
  forget(): void {
    this.#floatLinear = undefined;
    this.#maxAnisotropy = 0;
    this.#generation += 1;
    this.#records.clear();
    this.#recordsByObject.clear();
    this.#lastTexture = null;
    this.#lastRecord = null;
    this.#lastVersion = -1;
  }

  /**
   * Deletes every texture this cache created (§83). Idempotent.
   *
   * Only valid on a live context — the renderer calls
   * {@link TextureCache.forget} instead when the context is lost. The
   * *application's* `Texture` objects are untouched: the renderer did not create
   * them, so it does not dispose them.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const record of this.#records.values()) {
      this.#gl.deleteTexture(record.texture);
    }
    this.#records.clear();
    this.#recordsByObject.clear();
    this.#lastTexture = null;
    this.#lastRecord = null;
    this.#lastVersion = -1;
  }

  /**
   * Clamps a texture's anisotropy request to what this device offers (§62,
   * §77; R-30b, 2026-08-21).
   *
   * ## Why the query is lazy, and why the answer is a clamp
   *
   * **Lazy** because a texture that asks for nothing must cost nothing: the
   * extension is fetched on the first request above 1, so a context that never
   * meets one issues no `getExtension` and no `getParameter`, and every GL
   * transcript recorded before this packet is byte-for-byte what it was. That
   * is this repository's pipeline-cost rule applied to a capability query.
   *
   * **A clamp, not a refusal**, because `EXT_texture_filter_anisotropic` is an
   * *extension*: `anisotropy: 16` is a correct request that a conformant device
   * may be unable to fill, which is §62's capability tiering and not §85's
   * invalid value. The frame draws with the sharpness the device has. §85 still
   * refuses a request that no device could fill — a non-integer, or one below 1
   * — and it does so in `@fourjs/render`'s `Texture`, at authoring time.
   *
   * `getExtension` itself is optional on `WebglContext`, so a double that does
   * not declare it reports a ceiling of 1 and every anisotropy request is
   * silently dropped, exactly as on a device without the extension.
   */
  #resolveAnisotropy(requested: number): number {
    if (requested <= 1) {
      return 1;
    }
    if (this.#maxAnisotropy === 0)
      this.#maxAnisotropy = queryMaxAnisotropy(this.#gl);
    return Math.min(requested, this.#maxAnisotropy);
  }

  /**
   * Uploads `texture` into a fresh GL texture object, or returns `null` if GL
   * would not allocate one.
   *
   * `data === null` uploads `null` pixels, which allocates zero-filled storage
   * of the requested size (WebGL initializes it): the sampler stays valid and
   * the sprite draws as transparent black, which is a defined outcome rather
   * than the undefined content an unallocated texture would sample.
   *
   * The binding is cleared afterwards so an upload triggered mid-frame cannot
   * leave a texture other than the one being drawn bound to unit 0.
   *
   * ## Colour space (§60a, R-15, 2026-08-08)
   *
   * A texture tagged `colorSpace: "srgb"` is allocated `SRGB8_ALPHA8` instead of
   * `RGBA8`, so the GPU decodes every sample to linear-light before filtering
   * and before the fragment stage sees it — which is what makes §60a's
   * "lighting and blending run in linear space" true for a textured surface and
   * not only for an untextured one. The tag is read defensively
   * (`?? "linear"`): `MaterialTexture.colorSpace` is optional, so every texture
   * written before the field existed, and every test double, keeps uploading
   * `RGBA8` and issuing the byte-identical call it always did.
   */
  #upload(
    texture: CacheableTexture,
  ): (TextureRecord & { state: string }) | null {
    const gl = this.#gl;
    const handle = gl.createTexture();
    if (handle === null) {
      return null;
    }

    const target = glTarget(texture.dimension);
    if (
      (target === GL.TEXTURE_2D_ARRAY || target === GL.TEXTURE_3D) &&
      gl.texImage3D === undefined
    ) {
      gl.deleteTexture(handle);
      return null;
    }

    const carried = texture as typeof texture & {
      readonly format?: string;
      readonly levels?: readonly Uint8Array[] | null;
      readonly radianceMips?: readonly Uint8Array[];
      readonly cubeMips?: readonly Uint8Array[];
    };
    const cubeMips = carried.cubeMips ?? carried.radianceMips;
    const compressedEntry =
      carried.levels != null
        ? textureBlockLayouts[carried.format as TextureBlockFormat]
        : undefined;
    const compressedLevels =
      compressedEntry !== undefined &&
      (target !== GL.TEXTURE_2D_ARRAY ||
        (gl as CompressedUpload).compressedTexImage3D) &&
      queryCompressedFormats(gl).includes(carried.format!)
        ? carried.levels!
        : null;
    if (compressedEntry !== undefined && compressedLevels === null && DEV) {
      devWarnOnce(
        `gl-compressed-missing:${carried.format!}`,
        `§77: compressed texture format "${carried.format!}" needs the ` +
          `${compressedEntry[5]} extension, which this context lacks; ` +
          "the texture uploads as empty RGBA8 (black).",
      );
    }
    // A compressed chain is authored, never generated.
    const mipmaps =
      compressedLevels === null
        ? texture.mipmaps === true &&
          (cubeMips !== undefined || gl.generateMipmap !== undefined)
        : compressedLevels.length > 1;

    gl.bindTexture(target, handle);
    const half = texture.format === "rgba16float";
    const integer = integerSampleType(texture.format);
    const type = uploadType(texture.format);
    const data = texture.data && uploadPixels(texture.data, type);
    const stride = textureTexelBytes(texture.format);
    const external = integer ? 0x8d99 : externalFormat(stride);
    const internal =
      integer === "sint"
        ? 0x8d8e
        : integer === "uint"
          ? 0x8d7c
          : stride === 1
            ? 0x8229
            : stride === 2
              ? 0x822b
              : texture.format === "rgba32float"
                ? GL.RGBA32F
                : half
                  ? GL.RGBA16F
                  : (texture.colorSpace ?? "linear") === "srgb"
                    ? GL.SRGB8_ALPHA8
                    : GL.RGBA8;
    let blockFormat: number | undefined;
    const premultiply = texture.premultiplyAlpha === true;
    const tightRows = stride < 4;
    let priorPremultiply = 0;
    let priorAlignment = 0;
    if (premultiply) {
      priorPremultiply = Number(gl.getParameter(UNPACK_PREMULTIPLY_ALPHA));
      gl.pixelStorei!(UNPACK_PREMULTIPLY_ALPHA, 1);
    }
    if (tightRows) {
      priorAlignment = Number(gl.getParameter(UNPACK_ALIGNMENT));
      gl.pixelStorei!(UNPACK_ALIGNMENT, 1);
    }
    try {
      if (compressedLevels !== null) {
        // An authored chain can stop before 1x1. Clamp mip selection to its final level.
        gl.texParameteri(
          target,
          0x813d /* TEXTURE_MAX_LEVEL */,
          compressedLevels.length - 1,
        );
        const code =
          texture.colorSpace === "srgb"
            ? compressedEntry![4]
            : compressedEntry![3];
        if (target === GL.TEXTURE_2D_ARRAY) blockFormat = code;
        compressedLevels.forEach((bytes, level) => {
          const ctx = gl as CompressedUpload;
          const width = Math.max(1, texture.width >> level),
            height = Math.max(1, texture.height >> level);
          if (target === GL.TEXTURE_2D_ARRAY) {
            ctx.compressedTexImage3D!(
              target,
              level,
              code,
              width,
              height,
              texture.depth!,
              0,
              bytes,
            );
            return;
          }
          const cube = target === GL.TEXTURE_CUBE_MAP;
          const faces = cube ? 6 : 1,
            faceBytes = bytes.length / faces;
          for (let face = 0; face < faces; face++)
            ctx.compressedTexImage2D!(
              cube ? GL.TEXTURE_CUBE_MAP_POSITIVE_X + face : target,
              level,
              code,
              width,
              height,
              0,
              cube
                ? bytes.subarray(face * faceBytes, (face + 1) * faceBytes)
                : bytes,
            );
        });
      } else if (target === GL.TEXTURE_2D) {
        gl.texImage2D(
          GL.TEXTURE_2D,
          0,
          internal,
          texture.width,
          texture.height,
          0,
          external,
          type,
          data,
        );
        if (texture.drawable) uploadDrawable(gl, texture);
      } else if (target === GL.TEXTURE_CUBE_MAP) {
        // Six faces, +X -X +Y -Y +Z -Z, each a `width * height * 4` slice.
        const mips = cubeMips;
        for (let level = 0; level <= (mips?.length ?? 0); level++) {
          const edge = Math.max(1, texture.width >> level),
            faceComponents = edge * edge * (half ? 4 : stride);
          const values =
            level === 0
              ? data
              : half
                ? float16Words(mips![level - 1])
                : mips![level - 1];
          for (let face = 0; face < 6; face++) {
            gl.texImage2D(
              GL.TEXTURE_CUBE_MAP_POSITIVE_X + face,
              level,
              internal,
              edge,
              edge,
              0,
              external,
              type,
              values?.subarray(
                face * faceComponents,
                (face + 1) * faceComponents,
              ) ?? null,
            );
          }
        }
      } else {
        gl.texImage3D?.(
          target,
          0,
          internal,
          texture.width,
          texture.height,
          texture.depth ?? 1,
          0,
          external,
          type,
          data,
        );
      }
    } finally {
      if (tightRows) gl.pixelStorei!(UNPACK_ALIGNMENT, priorAlignment);
      if (premultiply)
        gl.pixelStorei!(UNPACK_PREMULTIPLY_ALPHA, priorPremultiply);
    }
    // R-30: the arguments are the texture's own, defaulting to the pair this
    // module hard-coded before 2026-08-13 — the same four calls in the same
    // order with the same enums for every texture that names neither.
    if (
      shouldGenerateMipmaps(texture) &&
      compressedLevels === null &&
      cubeMips === undefined
    ) {
      // R-30b: before the sampler state, because the chain has to exist by the
      // time a mip-choosing min filter is written — and because `generateMipmap`
      // reads the level-0 image this call just uploaded.
      gl.generateMipmap?.(target);
    }
    gl.texParameteri(
      target,
      GL.TEXTURE_MIN_FILTER,
      glMinFilter(texture.minFilter, texture.filter, mipmaps),
    );
    gl.texParameteri(target, GL.TEXTURE_MAG_FILTER, glFilter(texture.filter));
    gl.texParameteri(
      target,
      GL.TEXTURE_WRAP_S,
      glWrap(texture.wrapS ?? texture.wrap),
    );
    gl.texParameteri(
      target,
      GL.TEXTURE_WRAP_T,
      glWrap(texture.wrapT ?? texture.wrap),
    );
    if (target === GL.TEXTURE_CUBE_MAP || target === GL.TEXTURE_3D) {
      gl.texParameteri(
        target,
        GL.TEXTURE_WRAP_R,
        glWrap(texture.wrapR ?? texture.wrap),
      );
    }
    const anisotropy = this.#resolveAnisotropy(texture.anisotropy ?? 1);
    if (anisotropy > 1) {
      gl.texParameteri(target, GL.TEXTURE_MAX_ANISOTROPY_EXT, anisotropy);
    }
    gl.bindTexture(target, null);

    return {
      texture: handle,
      version: texture.version,
      target,
      blockFormat,
      state: textureState(texture),
    };
  }
}

/** `compressedTexImage2D` is optional on the context double, like `texImage3D`. */
interface CompressedUpload {
  compressedTexSubImage3D?(
    target: number,
    level: number,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    format: number,
    bytes: Uint8Array,
  ): void;
  compressedTexImage3D?(
    target: number,
    level: number,
    format: number,
    width: number,
    height: number,
    depth: number,
    border: number,
    data: ArrayBufferView,
  ): void;
  compressedTexImage2D?(
    target: number,
    level: number,
    internalFormat: number,
    width: number,
    height: number,
    border: number,
    data: ArrayBufferView,
  ): void;
}

const compressedCache = new WeakMap<
  WebglContext,
  { count: number; formats: readonly string[] }
>();
/**
 * Engine names of the compressed formats this context can upload, probed by
 * enabling the WEBGL_compressed_texture_* / EXT_texture_compression_bptc
 * extensions (R-30c). Lazy: nothing is queried until a caller asks.
 */
export function queryCompressedFormats(gl: WebglContext): readonly string[] {
  if ((gl as CompressedUpload).compressedTexImage2D === undefined) {
    return [];
  }
  const entries = Object.entries(textureBlockLayouts),
    cached = compressedCache.get(gl);
  if (cached?.count === entries.length) return cached.formats;
  const formats = entries
    .filter(
      ([, [, , , , , ext, extra]]) =>
        gl.getExtension?.(ext) && (!extra || gl.getExtension?.(extra)),
    )
    .map(([name]) => name);
  compressedCache.set(gl, { count: entries.length, formats });
  return formats;
}

/** Reads the device anisotropy ceiling, using the isotropic floor when the extension is absent. */
export function queryMaxAnisotropy(gl: WebglContext): number {
  const limit =
    gl.getExtension?.("EXT_texture_filter_anisotropic") &&
    gl.getParameter(GL.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
  return typeof limit === "number" && limit >= 1 ? Math.floor(limit) : 1;
}

/** Storage and sampler identity; a metadata edit requires a full upload. */
function textureState(texture: CacheableTexture): string {
  return `${texture.width}|${texture.height}|${texture.dimension ?? ""}|${texture.format ?? ""}|${texture.depth ?? ""}|${texture.colorSpace ?? ""}|${texture.filter ?? ""}|${texture.minFilter ?? ""}|${texture.wrapS ?? texture.wrap ?? ""}|${texture.wrapT ?? texture.wrap ?? ""}|${texture.wrapR ?? texture.wrap ?? ""}|${texture.mipmaps ?? ""}|${texture.anisotropy ?? ""}|${texture.premultiplyAlpha === true}|${texture.mipmapsAutoUpdate !== false}`;
}

/** Let the browser process GPU work between zero-timeout fence polls. */
function textureUploadTick(): Promise<void> {
  const host = globalThis as {
    setTimeout?: (callback: () => void, delay: number) => unknown;
  };
  return new Promise((resolve) => {
    if (host.setTimeout) host.setTimeout(resolve, 0);
    else resolve();
  });
}

function externalFormat(stride: number): number {
  return stride === 1 ? 0x1903 : stride === 2 ? 0x8227 : GL.RGBA;
}

const UNPACK_PREMULTIPLY_ALPHA = 0x9241;
const UNPACK_ALIGNMENT = 0x0cf5;

function shouldGenerateMipmaps(texture: CacheableTexture): boolean {
  return texture.mipmaps === true && texture.mipmapsAutoUpdate !== false;
}

function uploadType(format?: string): number {
  if (format === "rgba32float") return GL.FLOAT;
  return format === "rgba8sint"
    ? 0x1400
    : format === "rgba16float"
      ? GL.HALF_FLOAT
      : GL.UNSIGNED_BYTE;
}

function uploadPixels(bytes: Uint8Array, type: number) {
  if (type === GL.FLOAT) {
    const aligned = bytes.byteOffset % 4 === 0 ? bytes : Uint8Array.from(bytes);
    return new Float32Array(
      aligned.buffer,
      aligned.byteOffset,
      aligned.byteLength / 4,
    );
  }
  return type === 0x1400
    ? new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : type === GL.HALF_FLOAT
      ? float16Words(bytes)
      : bytes;
}
