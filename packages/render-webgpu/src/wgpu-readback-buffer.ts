import { FourError } from "@fourjs/core";
import {
  GPU_BUFFER_USAGE,
  GPU_MAP_MODE,
  type GpuBuffer,
  type GpuDevice,
} from "./webgpu-device.js";

/** Source byte range and destination of a compute-buffer transfer. */
export interface ComputeReadbackOptions {
  /** Four-byte-aligned offset in the source. Defaults to zero. */
  readonly byteOffset?: number;
  /** Byte count, divisible by four. Defaults to all bytes after the offset. */
  readonly byteLength?: number;
  /** Optional CPU destination or reusable device-local staging allocation. */
  readonly target?: ArrayBuffer | WgpuReadbackBuffer;
}

/** Reusable staging allocation. Mapped data is valid until release, disposal or device loss. */
export class WgpuReadbackBuffer {
  #device: GpuDevice | null;
  #staging: GpuBuffer | null = null;
  #mapped: ArrayBuffer | null = null;
  #pending = false;
  #onDispose?: (handle: WgpuReadbackBuffer) => void;

  constructor(
    device: GpuDevice,
    readonly byteLength: number,
    onDispose?: (handle: WgpuReadbackBuffer) => void,
  ) {
    if (
      !Number.isSafeInteger(byteLength) ||
      byteLength < 0 ||
      byteLength % 4 !== 0 ||
      byteLength > (device.limits?.maxBufferSize ?? Number.MAX_SAFE_INTEGER)
    )
      throw new RangeError(
        "Readback capacity must be a non-negative, four-byte-aligned size within the device limit.",
      );
    this.#device = device;
    this.#onDispose = onDispose;
  }

  /** Current borrowed CPU range; null before a completed map or after release. */
  get buffer(): ArrayBuffer | null {
    return this.#mapped;
  }

  /** Whether the handle has released its device. */
  get disposed(): boolean {
    return this.#device === null;
  }

  /** Unmaps the borrowed range so its staging allocation can receive a new copy. */
  release(): void {
    if (this.disposed) return;
    if (this.#pending)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Cannot release a readback while its GPU mapping is pending.",
      );
    if (this.#mapped !== null) {
      this.#staging?.unmap?.();
      this.#mapped = null;
    }
  }

  /** Drops the staging resource and invalidates all borrowed bytes, including pending maps. */
  dispose(): void {
    if (this.#device === null) return;
    this.#device = null;
    this.#mapped = null;
    this.#staging?.destroy();
    this.#staging = null;
    this.#onDispose?.(this);
    this.#onDispose = undefined;
  }

  /**
   * Copies a validated source range into a single outstanding mapping.
   * @internal
   */
  async map(
    device: GpuDevice,
    source: GpuBuffer,
    offset: number,
    size: number,
  ): Promise<ArrayBuffer | null> {
    if (device !== this.#device || this.#pending || this.#mapped !== null)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "A readback handle must be live, released and owned by this device.",
      );
    if (size > this.byteLength)
      throw new RangeError(
        "Readback target is too small for the requested range.",
      );
    const encoder = device.createCommandEncoder({
      label: "fourJS:compute-readback",
    });
    if (!encoder.copyBufferToBuffer) return null;
    this.#pending = true;
    try {
      const staging = (this.#staging ??= device.createBuffer({
        label: "fourJS:compute-readback",
        size: this.byteLength,
        usage: GPU_BUFFER_USAGE.COPY_DST | GPU_BUFFER_USAGE.MAP_READ,
      }));
      if (!staging.mapAsync || !staging.getMappedRange || !staging.unmap) {
        staging.destroy();
        this.#staging = null;
        return null;
      }
      encoder.copyBufferToBuffer(source, offset, staging, 0, size);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPU_MAP_MODE.READ, 0, size);
      if (this.disposed)
        throw new FourError(
          "INVALID_APPLICATION_STATE",
          "Readback handle was disposed during mapping.",
        );
      this.#mapped = staging.getMappedRange(0, size);
      return this.#mapped;
    } catch (error) {
      this.#staging?.destroy();
      this.#staging = null;
      throw error;
    } finally {
      this.#pending = false;
    }
  }
}
