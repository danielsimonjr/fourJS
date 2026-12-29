/**
 * Per-device store of uploaded geometry (§61, §64 stage 7) — the WebGPU twin of
 * `gl-geometry.ts`'s `GeometryCache`.
 *
 * The pattern is §61's recorded design and is not re-argued here: `Texture` and
 * `BufferGeometry` are **CPU-side descriptors carrying an id and a version**,
 * GPU residency is a backend-owned cache keyed by that id, and a device loss is
 * handled by dropping the cache. That design is the reason a second backend is
 * cheap, and this class is the smallest possible demonstration of it.
 *
 * ## What differs from the GL twin, and what does not
 *
 * *Does not*: the id/version contract, the eviction rule, the refusal to throw,
 * the fixed allocation order.
 *
 * *Does*: there is **no vertex array object**. WebGL 2 records attribute
 * bindings into a VAO so a draw is one `bindVertexArray`; WebGPU records them
 * into the *pipeline* (`wgpu-pipeline-cache.ts`) and binds raw buffers per
 * draw. So a record here is buffers and counts, and the attribute layout it
 * would have carried lives in the pipeline descriptor instead. That is the
 * structural difference between the two APIs, and it is why this file is half
 * the length of the one it ports.
 *
 * Uploads use `queue.writeBuffer`, which copies immediately from the caller's
 * typed array — so a geometry mutated after the call is not read back, and the
 * `version` bump is what re-uploads it.
 *
 * This cache uploads **positions, optional normals, optional uvs, optional
 * colours, optional joints/weights and optional indices**: exactly the streams
 * this package's pipelines draw. Uvs joined in WP-R1.2, with the textured
 * variant that reads them. Normals joined in WP-R1.5 with the lit and
 * standard pipelines — and joined **per acquisition, not per geometry**: the
 * caller states whether the draw at hand shades (`acquire`'s second
 * parameter), and the stream uploads on the first acquisition that says so.
 * Joints and weights joined with RFC 0003's skinned colour pair, on the
 * same per-acquisition terms (`acquire`'s third parameter): a skinned draw
 * asks, an unlit acquire of the same geometry does not, and a skinless
 * scene records the byte-identical upload sequence it always did. The rule
 * stands — a stream is uploaded when a pipeline can read it, never before —
 * and it is applied per *draw kind* rather than per package on purpose: a
 * normal-carrying geometry drawn only unlit (`planeGeometry` under an
 * `UnlitMaterial`, every §55 sprite quad) would otherwise upload a buffer
 * nothing ever binds, and every landed pre-WP-R1.5 transcript would move.
 * (The GL cache uploads normals and joints unconditionally because its VAO
 * records all streams at once; here a record is loose buffers, so the honest
 * unit of need is the draw.)
 */

import { countDraw } from "@fourjs/render";
import type { RenderItem, RenderStatistics } from "@fourjs/render";
import { warnDisposedInUse } from "@fourjs/render";

import {
  GPU_BUFFER_USAGE,
  type GpuBuffer,
  type GpuDevice,
  type GpuRenderPassEncoder,
} from "./webgpu-device.js";
import type { WgpuComputeBuffer } from "./wgpu-compute.js";
import { WgpuStagingRing } from "./wgpu-staging.js";

/** What this cache needs of a geometry: exactly `RenderItem["geometry"]`. */
export type CacheableGeometry = RenderItem["geometry"];

/** WebGPU topology for the geometry's primitive assembly mode. */
export function geometryTopology(
  mode: CacheableGeometry["mode"],
): WgpuGeometryRecord["topology"] {
  return mode === "points"
    ? "point-list"
    : mode === "lines"
      ? "line-list"
      : "triangle-list";
}

interface IndirectCommand {
  readonly commandCount: number;
  readonly buffer: WgpuComputeBuffer;
  readonly offset: number;
  readonly indexed: boolean;
}

/** Submits the native draw and counts only statistics known without reading the GPU back. */
export function submitMeshDraw(
  pass: GpuRenderPassEncoder,
  record: WgpuGeometryRecord,
  statistics: RenderStatistics | null = null,
  instances?: number,
  range?: { drawStart?: number; drawCount?: number },
): boolean {
  const indexed = record.indexBuffer !== null && record.indexFormat !== null;
  const command = range?.drawCount === undefined ? record.indirect : undefined;
  if (command && (command.buffer.disposed || command.indexed !== indexed))
    return false;
  if (indexed) pass.setIndexBuffer(record.indexBuffer, record.indexFormat);
  if (command) {
    const stride = indexed ? 20 : 16;
    for (let i = 0; i < command.commandCount; i++) {
      const offset = command.offset + i * stride;
      if (indexed) pass.drawIndexedIndirect(command.buffer.buffer, offset);
      else pass.drawIndirect(command.buffer.buffer, offset);
    }
    if (statistics) statistics.drawCalls += command.commandCount;
    return command.commandCount > 0;
  }
  if (range?.drawCount !== undefined) {
    if (indexed)
      pass.drawIndexed(range.drawCount, instances ?? 1, range.drawStart);
    else pass.draw(range.drawCount, instances ?? 1, range.drawStart);
  } else if (indexed) {
    if (instances === undefined) pass.drawIndexed(record.count);
    else pass.drawIndexed(record.count, instances);
  } else if (instances === undefined) pass.draw(record.count);
  else pass.draw(record.count, instances);
  if (statistics)
    countDraw(
      statistics,
      record.topology === "triangle-list",
      range?.drawCount ?? record.count,
      instances ?? 1,
    );
  return true;
}

/** Everything one cached geometry needs at draw time. */
export interface WgpuGeometryRecord {
  /** Optional device-resident draw arguments shared by color, shadow and picking. */
  indirect?: IndirectCommand;
  /** Buffer backing the position attribute (slot 0). */
  readonly positionBuffer: GpuBuffer;
  /**
   * Buffer backing the optional per-vertex normal attribute (§53, §68), or
   * `null` — for a geometry that carries none, **and** for one whose normals
   * have not been asked for yet (see `acquire`'s `normals` parameter): the
   * shaded draw paths read this member to pick the variant, so `null` means
   * "shade without normals" in both cases, which is exactly GL's default-
   * attribute behaviour for the first and the pre-upload state for the second.
   *
   * The one **mutable** member: an upgrade writes the buffer into the live
   * record rather than re-uploading four streams that have not changed.
   */
  normalBuffer: GpuBuffer | null;
  /** Buffer backing the optional per-vertex colour attribute, or `null`. */
  readonly colorBuffer: GpuBuffer | null;
  /**
   * Buffer backing the optional per-vertex uv attribute (§53, §77), or `null`.
   *
   * No slot number here, and none on `colorBuffer` any more: a slot index is
   * *positional* in the variant's vertex layout (`wgpu-unlit.ts`), so a record
   * cannot name one — a coloured, textured draw binds uvs to slot 2 and an
   * uncoloured, textured one binds them to slot 1.
   */
  readonly uvBuffer: GpuBuffer | null;
  readonly tangentBuffer?: GpuBuffer | null;
  readonly uv1Buffer?: GpuBuffer | null;
  /**
   * Buffer backing the optional per-vertex joint-index attribute (§54,
   * RFC 0003: four `uint16` influences, shader location 4), or `null` —
   * for a geometry that carries none, **and** for one whose joints have
   * not been asked for yet (`acquire`'s `skinning` parameter). Mutable
   * for the same upgrade `normalBuffer` uses: a record first acquired
   * unskinned meets its first skinned draw and uploads one stream.
   */
  jointBuffer: GpuBuffer | null;
  /**
   * Buffer backing the optional per-vertex influence-weight attribute
   * (§54: four `f32` weights, shader location 5), or `null`. Paired with
   * {@link WgpuGeometryRecord.jointBuffer}; the two upgrade together.
   */
  weightBuffer: GpuBuffer | null;
  /**
   * Buffer backing the first morph target's positions (`positions1`, shader
   * location 6), or `null` — absent, or not asked for (`acquire`'s `morph`
   * parameter). Mutable for the upgrade the other optional streams use.
   */
  position1Buffer: GpuBuffer | null;
  /**
   * Buffer backing the first morph target's normals (`normals1`, shader
   * location 7), or `null`. Uploaded only for a morph acquisition that also
   * shades (`normals`), since only the lit family reads it.
   */
  normal1Buffer: GpuBuffer | null;
  /**
   * Buffers for morph targets 2..4, flattened `[p2, n2, p3, n3, p4, n4]` and
   * filled lazily like the other optional streams (a slot is `null` until a
   * morph draw asks; normals only for shading draws). Locations 10..15.
   * The array is shared between a record and its in-place-rewrite copies.
   */
  readonly extraMorphBuffers: (GpuBuffer | null)[];
  /** Index buffer, or `null` for a non-indexed geometry. */
  readonly indexBuffer: GpuBuffer | null;
  /** `"uint16"` or `"uint32"`, or `null` when there are no indices. */
  readonly indexFormat: "uint16" | "uint32" | null;
  /** `BufferGeometry.version` this record was uploaded from. */
  readonly version: number;
  /** Vertices or indices to draw (§53's `drawCount`). */
  readonly count: number;
  /** WebGPU topology for §53's draw mode. */
  readonly topology: "triangle-list" | "line-list" | "point-list";
}

/** Mutable view of a record, for the in-place refresh. */
type MutableRecord = {
  -readonly [Key in keyof WgpuGeometryRecord]: WgpuGeometryRecord[Key];
};

/** Fixed streams walked by `#rewriteInPlace`; extra morph buffers follow. */
const STREAM_COUNT = 11;

/** Record buffer for stream `k` (extra morph buffers from `STREAM_COUNT`). */
function bufferAt(record: WgpuGeometryRecord, k: number): GpuBuffer | null {
  switch (k) {
    case 0:
      return record.positionBuffer;
    case 1:
      return record.normalBuffer;
    case 2:
      return record.colorBuffer;
    case 3:
      return record.uvBuffer;
    case 4:
      return record.jointBuffer;
    case 5:
      return record.weightBuffer;
    case 6:
      return record.position1Buffer;
    case 7:
      return record.normal1Buffer;
    case 8:
      return record.indexBuffer;
    case 9:
      return record.uv1Buffer ?? null;
    case 10:
      return record.tangentBuffer ?? null;
    default:
      return record.extraMorphBuffers[k - STREAM_COUNT];
  }
}

/** Geometry source for stream `k`, matching {@link bufferAt}. */
function dataAt(
  geometry: CacheableGeometry,
  k: number,
): ArrayBufferView | undefined {
  switch (k) {
    case 0:
      return geometry.positions;
    case 1:
      return geometry.normals;
    case 2:
      return geometry.colors;
    case 3:
      return geometry.uvs;
    case 4:
      return geometry.joints;
    case 5:
      return geometry.weights;
    case 6:
      return geometry.positions1;
    case 7:
      return geometry.normals1;
    case 8:
      return geometry.indices;
    case 9:
      return geometry.uvs1;
    case 10:
      return geometry.tangents;
    default: {
      const j = k - STREAM_COUNT;
      const target = geometry.extraMorphTargets?.[j >> 1];
      return target === undefined
        ? undefined
        : (j & 1) === 0
          ? target.positions
          : target.normals;
    }
  }
}

/**
 * Rounds a byte length up to a multiple of four.
 *
 * `createBuffer` requires a size that `writeBuffer` can fill, and
 * `writeBuffer`'s size must be a multiple of 4. A `Uint16Array` of odd length
 * — a line-list index buffer with an odd index count — is the case that hits
 * this, and padding it is correct: the pad bytes sit past `count` and are never
 * indexed.
 */
function alignedSize(byteLength: number): number {
  return (byteLength + 3) & ~3;
}

/**
 * Per-device store of uploaded geometry, keyed by `BufferGeometry.id`.
 *
 * ```ts
 * const record = geometries.acquire(item.geometry);
 * if (record !== null) {
 *   pass.setVertexBuffer(0, record.positionBuffer);
 *   pass.draw(record.count);
 * }
 * ```
 */
export class WgpuGeometryCache {
  readonly #device: GpuDevice;

  readonly #records = new Map<string, WgpuGeometryRecord>();

  /** Fast-path lookup by geometry object identity to avoid per-draw string hashing. */
  readonly #recordsByObject = new Map<CacheableGeometry, WgpuGeometryRecord>();
  /** Tracks which geometry object owns each record in `#recordsByObject`. */
  readonly #ownerByRecord = new WeakMap<WgpuGeometryRecord, CacheableGeometry>();
  /** One-entry MRU cache for consecutive draws sharing the same geometry. */
  #lastGeometry: CacheableGeometry | null = null;
  #lastRecord: WgpuGeometryRecord | null = null;
  #lastVersion = -1;

  readonly #commands = new Map<CacheableGeometry, IndirectCommand>();

  /** Whether a proposed merged draw would lose an authored indirect command. */
  hasIndirectRun(
    items: readonly RenderItem[],
    start: number,
    count: number,
  ): boolean {
    if (this.#commands.size === 0) return false;
    for (let i = start; i < start + count; i++)
      if (this.#commands.has(items[i].geometry)) return true;
    return false;
  }

  /** Attaches or clears a command. Offsets are bytes and must fit the geometry’s argument layout. */
  setIndirectDraw(
    geometry: CacheableGeometry,
    buffer: WgpuComputeBuffer | null,
    offset: number,
    commandCount = 1,
  ): void {
    const indexed = geometry.indices !== undefined;
    if (
      buffer &&
      (!buffer.supportsIndirectDraw(this.#device) ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset % 4 !== 0 ||
        !Number.isSafeInteger(commandCount) ||
        commandCount < 1 ||
        commandCount >
          Math.floor((buffer.byteLength - offset) / (indexed ? 20 : 16)))
    )
      throw new RangeError(
        "Indirect draw needs a live indirect buffer from this device and a complete aligned command.",
      );
    const command = buffer
      ? { buffer, offset, indexed, commandCount }
      : undefined;
    if (command) this.#commands.set(geometry, command);
    else this.#commands.delete(geometry);
    const record = this.#records.get(geometry.id);
    if (record) record.indirect = command;
  }

  #disposed = false;

  /** §65 staging ring for in-place rewrites of dynamic geometry. */
  readonly #staging: WgpuStagingRing;

  /** Aligned byte size each owned buffer was created with. */
  readonly #sizes = new WeakMap<GpuBuffer, number>();

  constructor(device: GpuDevice) {
    this.#device = device;
    this.#staging = new WgpuStagingRing(device);
  }

  /** Staging-ring bytes held on top of the geometry buffers (§65 accounting). */
  get stagingBytes(): number {
    return this.#staging.bytes;
  }

  /** Staging buffers created so far; constant once warm. */
  get stagingAllocations(): number {
    return this.#staging.allocations;
  }

  /** Number of geometries currently uploaded. Diagnostics and tests (§83). */
  get size(): number {
    return this.#records.size;
  }

  /** Whether {@link WgpuGeometryCache.dispose} has run. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /**
   * Returns the buffers for `geometry`, uploading them on first use and
   * re-uploading whenever `geometry.version` has advanced.
   *
   * `normals` says whether the draw at hand shades (WP-R1.5): `true` uploads
   * the geometry's normal stream — with the initial upload, or as a one-buffer
   * upgrade of a record first acquired by an unshaded draw — and `false` (the
   * default, and every pre-WP-R1.5 call site verbatim) never touches it, so a
   * scene with no lit materials records the byte-identical upload sequence it
   * always did. `skinning` is the same flag for §54's joints and weights
   * (RFC 0003): `true` uploads them on a skinned colour draw, `false` (the
   * default, every pre-skinning call site verbatim) never touches them, so a
   * skinless scene — and an unregistered skinned skip, which never asks —
   * records the byte-identical upload sequence it always did. See the module
   * header for why the flags are per acquisition.
   *
   * Returns `null` — and creates no entry — when there is nothing to draw
   * (`drawCount === 0`, which includes every disposed geometry) or once the
   * cache is disposed. **Never throws**: this runs inside `Renderer.render`,
   * and §61 forbids throwing there.
   */
  acquire(
    geometry: CacheableGeometry,
    normals = false,
    skinning = false,
    morph = false,
  ): WgpuGeometryRecord | null {
    if (this.#disposed) {
      return null;
    }
    if (
      geometry === this.#lastGeometry &&
      geometry.version === this.#lastVersion
    ) {
      const cached = this.#lastRecord!;
      if (
        (normals && cached.normalBuffer === null) ||
        skinning ||
        morph
      ) {
        this.#upgrade(cached, geometry, normals, skinning, morph);
      }
      return cached;
    }
    let existing = this.#recordsByObject.get(geometry);
    if (existing !== undefined) {
      if (existing.version === geometry.version) {
        if (
          (normals && existing.normalBuffer === null) ||
          skinning ||
          morph
        ) {
          this.#upgrade(existing, geometry, normals, skinning, morph);
        }
        this.#lastGeometry = geometry;
        this.#lastRecord = existing;
        this.#lastVersion = existing.version;
        return existing;
      }
    } else {
      existing = this.#records.get(geometry.id);
    }
    if (existing !== undefined) {
      if (existing.version === geometry.version) {
        if (
          (normals && existing.normalBuffer === null) ||
          skinning ||
          morph
        ) {
          this.#upgrade(existing, geometry, normals, skinning, morph);
        }
        this.#lastGeometry = geometry;
        this.#lastRecord = existing;
        this.#lastVersion = existing.version;
        return existing;
      }
      if (
        geometry.drawCount !== 0 &&
        this.#rewriteInPlace(existing, geometry)
      ) {
        // Mutate the cached record (§7b: no per-refresh record allocation);
        // streams the geometry gained since the last upload (or that were
        // never asked for) upgrade exactly as on the same-version path.
        const live: MutableRecord = existing;
        live.version = geometry.version;
        live.count = geometry.drawCount;
        live.topology = geometryTopology(geometry.mode);
        if (
          (normals && existing.normalBuffer === null) ||
          skinning ||
          morph
        ) {
          this.#upgrade(existing, geometry, normals, skinning, morph);
        }
        const prevOwner = this.#ownerByRecord.get(existing);
        if (prevOwner !== geometry) {
          if (prevOwner !== undefined) this.#recordsByObject.delete(prevOwner);
          this.#recordsByObject.set(geometry, existing);
          this.#ownerByRecord.set(existing, geometry);
        }
        this.#lastGeometry = geometry;
        this.#lastRecord = existing;
        this.#lastVersion = existing.version;
        return existing;
      }
      this.#destroyRecord(existing);
      this.#records.delete(geometry.id);
      const prevOwner = this.#ownerByRecord.get(existing);
      if (prevOwner !== undefined) this.#recordsByObject.delete(prevOwner);
      this.#recordsByObject.delete(geometry);
      if (this.#lastRecord === existing) {
        this.#lastGeometry = null;
        this.#lastRecord = null;
        this.#lastVersion = -1;
      }
    }

    if (geometry.drawCount === 0) {
      if (geometry.disposed) {
        warnDisposedInUse("geometry", geometry.id);
      }
      return null;
    }

    const record = this.#upload(geometry, normals, skinning, morph);
    record.indirect = this.#commands.get(geometry);
    this.#records.set(geometry.id, record);
    this.#recordsByObject.set(geometry, record);
    this.#ownerByRecord.set(record, geometry);
    this.#lastGeometry = geometry;
    this.#lastRecord = record;
    this.#lastVersion = record.version;
    return record;
  }

  /**
   * Drops every record **without destroying anything** — the device-loss path
   * (§61). The allocations belong to a device that no longer exists; calling
   * `destroy()` on them would be a call against a lost device for no benefit.
   */
  forget(): void {
    this.#commands.clear();
    this.#records.clear();
    this.#recordsByObject.clear();
    this.#lastGeometry = null;
    this.#lastRecord = null;
    this.#lastVersion = -1;
  }

  /** Destroys every allocation and marks the cache disposed (§83). Idempotent. */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const record of this.#records.values()) {
      this.#destroyRecord(record);
    }
    this.#commands.clear();
    this.#records.clear();
    this.#recordsByObject.clear();
    this.#lastGeometry = null;
    this.#lastRecord = null;
    this.#lastVersion = -1;
    this.#staging.dispose();
  }

  /**
   * Rewrites a stale record's buffers in place when the layout is unchanged:
   * every buffer the record owns has a source stream of the same aligned
   * size, and no stream newly appeared or vanished. Returns `false` (touching
   * nothing) otherwise, and the caller reallocates. No `GPUBuffer` is created
   * or destroyed on this path; large writes go through the §65 staging ring.
   */
  #rewriteInPlace(
    record: WgpuGeometryRecord,
    geometry: CacheableGeometry,
  ): boolean {
    const sizes = this.#sizes;
    const pos = geometry.positions;
    if (
      pos === undefined ||
      sizes.get(record.positionBuffer) !== ((pos.byteLength + 3) & ~3)
    ) {
      return false;
    }
    const nBuf = record.normalBuffer;
    const nData = geometry.normals;
    if (
      nBuf !== null &&
      (nData === undefined ||
        sizes.get(nBuf) !== ((nData.byteLength + 3) & ~3))
    ) {
      return false;
    }
    const cBuf = record.colorBuffer;
    const cData = geometry.colors;
    if (cBuf === null) {
      if (cData !== undefined) return false;
    } else if (
      cData === undefined ||
      sizes.get(cBuf) !== ((cData.byteLength + 3) & ~3)
    ) {
      return false;
    }
    const uvBuf = record.uvBuffer;
    const uvData = geometry.uvs;
    if (uvBuf === null) {
      if (uvData !== undefined) return false;
    } else if (
      uvData === undefined ||
      sizes.get(uvBuf) !== ((uvData.byteLength + 3) & ~3)
    ) {
      return false;
    }
    const jBuf = record.jointBuffer;
    const jData = geometry.joints;
    if (
      jBuf !== null &&
      (jData === undefined ||
        sizes.get(jBuf) !== ((jData.byteLength + 3) & ~3))
    ) {
      return false;
    }
    const wBuf = record.weightBuffer;
    const wData = geometry.weights;
    if (
      wBuf !== null &&
      (wData === undefined ||
        sizes.get(wBuf) !== ((wData.byteLength + 3) & ~3))
    ) {
      return false;
    }
    const p1Buf = record.position1Buffer;
    const p1Data = geometry.positions1;
    if (
      p1Buf !== null &&
      (p1Data === undefined ||
        sizes.get(p1Buf) !== ((p1Data.byteLength + 3) & ~3))
    ) {
      return false;
    }
    const n1Buf = record.normal1Buffer;
    const n1Data = geometry.normals1;
    if (
      n1Buf !== null &&
      (n1Data === undefined ||
        sizes.get(n1Buf) !== ((n1Data.byteLength + 3) & ~3))
    ) {
      return false;
    }
    const iBuf = record.indexBuffer;
    const iData = geometry.indices;
    if (iBuf === null) {
      if (iData !== undefined) return false;
    } else if (
      iData === undefined ||
      sizes.get(iBuf) !== ((iData.byteLength + 3) & ~3) ||
      (record.indexFormat === "uint16") !== (iData instanceof Uint16Array)
    ) {
      return false;
    }
    const uv1Buf = record.uv1Buffer ?? null;
    const uv1Data = geometry.uvs1;
    if (uv1Buf === null) {
      if (uv1Data !== undefined) return false;
    } else if (
      uv1Data === undefined ||
      sizes.get(uv1Buf) !== ((uv1Data.byteLength + 3) & ~3)
    ) {
      return false;
    }
    const tBuf = record.tangentBuffer ?? null;
    const tData = geometry.tangents;
    if (tBuf === null) {
      if (tData !== undefined) return false;
    } else if (
      tData === undefined ||
      sizes.get(tBuf) !== ((tData.byteLength + 3) & ~3)
    ) {
      return false;
    }
    const extraCount = record.extraMorphBuffers.length;
    if (extraCount > 0) {
      for (let k = STREAM_COUNT; k < STREAM_COUNT + extraCount; k += 1) {
        const buffer = bufferAt(record, k);
        const data = dataAt(geometry, k);
        if (buffer === null) continue;
        if (
          data === undefined ||
          sizes.get(buffer) !== ((data.byteLength + 3) & ~3)
        ) {
          return false;
        }
      }
    }
    const staging = this.#staging;
    staging.write(record.positionBuffer, pos);
    if (nBuf !== null && nData !== undefined) staging.write(nBuf, nData);
    if (cBuf !== null && cData !== undefined) staging.write(cBuf, cData);
    if (uvBuf !== null && uvData !== undefined) staging.write(uvBuf, uvData);
    if (jBuf !== null && jData !== undefined) staging.write(jBuf, jData);
    if (wBuf !== null && wData !== undefined) staging.write(wBuf, wData);
    if (p1Buf !== null && p1Data !== undefined) staging.write(p1Buf, p1Data);
    if (n1Buf !== null && n1Data !== undefined) staging.write(n1Buf, n1Data);
    if (iBuf !== null && iData !== undefined) staging.write(iBuf, iData);
    if (uv1Buf !== null && uv1Data !== undefined)
      staging.write(uv1Buf, uv1Data);
    if (tBuf !== null && tData !== undefined) staging.write(tBuf, tData);
    if (extraCount > 0) {
      for (let k = STREAM_COUNT; k < STREAM_COUNT + extraCount; k += 1) {
        const buffer = bufferAt(record, k);
        const data = dataAt(geometry, k);
        if (buffer !== null && data !== undefined) {
          staging.write(buffer, data);
        }
      }
    }
    return true;
  }

  #upgrade(
    record: WgpuGeometryRecord,
    geometry: CacheableGeometry,
    normals: boolean,
    skinning: boolean,
    morph: boolean,
  ): void {
    if (
      normals &&
      record.normalBuffer === null &&
      geometry.normals !== undefined
    ) {
      // A record first acquired by an unshaded draw meets its first lit one.
      // One buffer uploads; the other streams are current.
      record.normalBuffer = this.#uploadBuffer(
        geometry.normals,
        GPU_BUFFER_USAGE.VERTEX,
        `fourJS:normals:${geometry.id}`,
      );
    }
    if (skinning) {
      this.#upgradeSkinning(record, geometry);
    }
    if (morph) {
      this.#upgradeMorph(record, geometry, normals);
    }
  }

  #upgradeSkinning(
    record: WgpuGeometryRecord,
    geometry: CacheableGeometry,
  ): void {
    if (record.jointBuffer === null && geometry.joints !== undefined) {
      record.jointBuffer = this.#uploadBuffer(
        geometry.joints,
        GPU_BUFFER_USAGE.VERTEX,
        `fourJS:joints:${geometry.id}`,
      );
    }
    if (record.weightBuffer === null && geometry.weights !== undefined) {
      record.weightBuffer = this.#uploadBuffer(
        geometry.weights,
        GPU_BUFFER_USAGE.VERTEX,
        `fourJS:weights:${geometry.id}`,
      );
    }
  }

  #upgradeMorph(
    record: WgpuGeometryRecord,
    geometry: CacheableGeometry,
    normals: boolean,
  ): void {
    const extra = geometry.extraMorphTargets;
    if (extra !== undefined) {
      const buffers = record.extraMorphBuffers;
      for (let j = 0; j < extra.length; j += 1) {
        const target = extra[j];
        for (let half = 0; half < 2; half += 1) {
          const data = half === 0 ? target.positions : target.normals;
          const at = 2 * j + half;
          if (buffers[at] === undefined) {
            buffers[at] = null;
          }
          if (
            buffers[at] === null &&
            data !== undefined &&
            (half === 0 || normals)
          ) {
            buffers[at] = this.#uploadBuffer(
              data,
              GPU_BUFFER_USAGE.VERTEX,
              `fourJS:${half === 0 ? "positions" : "normals"}${String(j + 2)}:${geometry.id}`,
            );
          }
        }
      }
    }
    if (record.position1Buffer === null && geometry.positions1 !== undefined) {
      record.position1Buffer = this.#uploadBuffer(
        geometry.positions1,
        GPU_BUFFER_USAGE.VERTEX,
        `fourJS:positions1:${geometry.id}`,
      );
    }
    if (
      normals &&
      record.normal1Buffer === null &&
      geometry.normals1 !== undefined
    ) {
      record.normal1Buffer = this.#uploadBuffer(
        geometry.normals1,
        GPU_BUFFER_USAGE.VERTEX,
        `fourJS:normals1:${geometry.id}`,
      );
    }
  }

  #upload(
    geometry: CacheableGeometry,
    normals: boolean,
    skinning: boolean,
    morph: boolean,
  ): WgpuGeometryRecord {
    const positionBuffer = this.#uploadBuffer(
      geometry.positions,
      GPU_BUFFER_USAGE.VERTEX,
      `fourJS:positions:${geometry.id}`,
    );

    // Allocation order is positions → normals → uvs → colours → joints →
    // weights → indices, the order `gl-geometry.ts` allocates in, so the
    // two backends' upload transcripts stay readable side by side. Normals
    // only when the acquiring draw shades; joints/weights only when it skins
    // (see the module header).
    const normalData = normals ? geometry.normals : undefined;
    const normalBuffer =
      normalData === undefined
        ? null
        : this.#uploadBuffer(
            normalData,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:normals:${geometry.id}`,
          );

    const uvs = geometry.uvs;
    const uvBuffer =
      uvs === undefined
        ? null
        : this.#uploadBuffer(
            uvs,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:uvs:${geometry.id}`,
          );

    const colors = geometry.colors;
    const colorBuffer =
      colors === undefined
        ? null
        : this.#uploadBuffer(
            colors,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:colors:${geometry.id}`,
          );

    const jointData = skinning ? geometry.joints : undefined;
    const jointBuffer =
      jointData === undefined
        ? null
        : this.#uploadBuffer(
            jointData,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:joints:${geometry.id}`,
          );

    const weightData = skinning ? geometry.weights : undefined;
    const weightBuffer =
      weightData === undefined
        ? null
        : this.#uploadBuffer(
            weightData,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:weights:${geometry.id}`,
          );

    const position1Data = morph ? geometry.positions1 : undefined;
    const position1Buffer =
      position1Data === undefined
        ? null
        : this.#uploadBuffer(
            position1Data,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:positions1:${geometry.id}`,
          );

    const normal1Data = morph && normals ? geometry.normals1 : undefined;
    const normal1Buffer =
      normal1Data === undefined
        ? null
        : this.#uploadBuffer(
            normal1Data,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:normals1:${geometry.id}`,
          );

    const indices = geometry.indices;
    const indexBuffer =
      indices === undefined
        ? null
        : this.#uploadBuffer(
            indices,
            GPU_BUFFER_USAGE.INDEX,
            `fourJS:indices:${geometry.id}`,
          );

    const record: WgpuGeometryRecord = {
      positionBuffer,
      normalBuffer,
      colorBuffer,
      uvBuffer,
      tangentBuffer: geometry.tangents
        ? this.#uploadBuffer(
            geometry.tangents,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:tangents:${geometry.id}`,
          )
        : null,
      uv1Buffer: geometry.uvs1
        ? this.#uploadBuffer(
            geometry.uvs1,
            GPU_BUFFER_USAGE.VERTEX,
            `fourJS:uvs1:${geometry.id}`,
          )
        : null,
      jointBuffer,
      weightBuffer,
      position1Buffer,
      normal1Buffer,
      extraMorphBuffers: [],
      indexBuffer,
      indexFormat:
        indices === undefined
          ? null
          : indices instanceof Uint16Array
            ? "uint16"
            : "uint32",
      version: geometry.version,
      count: geometry.drawCount,
      topology: geometryTopology(geometry.mode),
    };
    if (morph) {
      this.#upgradeMorph(record, geometry, normals);
    }
    return record;
  }

  #uploadBuffer(
    data: ArrayBufferView,
    usage: number,
    label: string,
  ): GpuBuffer {
    const buffer = this.#device.createBuffer({
      label,
      size: alignedSize(data.byteLength),
      usage: usage | GPU_BUFFER_USAGE.COPY_DST,
    });
    this.#staging.writeDirect(buffer, data);
    this.#sizes.set(buffer, alignedSize(data.byteLength));
    return buffer;
  }

  #destroyRecord(record: WgpuGeometryRecord): void {
    record.positionBuffer.destroy();
    record.normalBuffer?.destroy();
    record.colorBuffer?.destroy();
    record.uvBuffer?.destroy();
    record.uv1Buffer?.destroy();
    record.tangentBuffer?.destroy();
    record.jointBuffer?.destroy();
    record.weightBuffer?.destroy();
    record.position1Buffer?.destroy();
    record.normal1Buffer?.destroy();
    for (const buffer of record.extraMorphBuffers) {
      buffer?.destroy();
    }
    record.indexBuffer?.destroy();
  }
}
