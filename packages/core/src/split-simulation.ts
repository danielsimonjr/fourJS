import { WorkerPool, type PoolWorker } from "./worker-pool.js";

/** One §88 worker request. Write the complete state and post back the same array. */
export interface SimulationStep<Input> {
  readonly input: Input;
  readonly state: Float64Array;
}

/**
 * One stateful simulation worker, one writer at a time. The worker owns the
 * simulation clock and the host supplies inputs. Await each step before the next.
 * The reply is a snapshot the renderer can retain across subsequent frames.
 * A failed step terminates the stream instead of resetting worker state silently.
 */
export class SplitSimulation<Input> {
  readonly #worker: WorkerPool<SimulationStep<Input>, Float64Array>;
  readonly #length: number;
  #state: Float64Array;
  #busy = false;
  #disposed = false;

  /**
   * Create a dedicated worker lazily. The third argument lets a host opt out of
   * shared storage. A non-isolated browser always uses transferable storage.
   */
  constructor(
    create: () => PoolWorker<SimulationStep<Input>, Float64Array>,
    length: number,
    allowShared = true,
  ) {
    if (!Number.isSafeInteger(length) || length < 1)
      throw new RangeError("Expected a positive simulation state length");
    this.#length = length;
    const host: typeof globalThis & { crossOriginIsolated?: boolean } =
      globalThis;
    const isolated = host.crossOriginIsolated !== false;
    this.#state =
      allowShared && isolated && typeof SharedArrayBuffer === "function"
        ? new Float64Array(
            new SharedArrayBuffer(length * Float64Array.BYTES_PER_ELEMENT),
          )
        : new Float64Array(length);
    this.#worker = new WorkerPool(create, 1);
  }
  /** Whether the state buffer stays shared across the message boundary. */
  get shared(): boolean {
    return !(this.#state.buffer instanceof ArrayBuffer);
  }
  /** Advance once. Completion of the reply message hands the buffer back to the host. */
  async step(input: Input): Promise<Float64Array<ArrayBuffer>> {
    if (this.#disposed) throw new Error("Simulation disposed");
    if (this.#busy) throw new Error("Await the previous simulation step");
    this.#busy = true;
    try {
      const state = this.#state;
      const result = await this.#worker.run(
        { input, state },
        state.buffer instanceof ArrayBuffer ? [state.buffer] : [],
      );
      if (
        !(result instanceof Float64Array) ||
        result.length !== this.#length ||
        result.buffer instanceof ArrayBuffer === this.shared
      )
        throw new TypeError("Invalid simulation worker reply");
      this.#state = result;
      return result.slice();
    } catch (error) {
      this.dispose();
      throw error;
    } finally {
      this.#busy = false;
    }
  }
  /** Terminate the worker and reject a pending step. */
  dispose(): void {
    this.#disposed = true;
    this.#worker.dispose();
  }
}
