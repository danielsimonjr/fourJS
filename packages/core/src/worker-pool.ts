/** Browser worker operations used by the request/reply pool. */
export interface PoolWorker<Input, Output, Transfer = ArrayBuffer> {
  postMessage(message: Input, transfer: Transfer[]): void;
  addEventListener(
    type: "message",
    listener: (event: { data: Output }) => void,
  ): void;
  addEventListener(
    type: "error" | "messageerror",
    listener: (event: unknown) => void,
  ): void;
  terminate(): void;
}

interface Job<I, O, T> {
  input: I;
  transfer: T[];
  resolve: (value: O) => void;
  reject: (reason: unknown) => void;
}

/** Runs one request per worker at a time and dispatches queued requests in submission order. */
export class WorkerPool<Input, Output, Transfer = ArrayBuffer> {
  #create?: () => PoolWorker<Input, Output, Transfer>;
  readonly #workers = new Map<
    PoolWorker<Input, Output, Transfer>,
    Job<Input, Output, Transfer> | null
  >();
  readonly #queue: Job<Input, Output, Transfer>[] = [];
  #limit = 4;
  #disposed = false;

  /** Lazily creates workers from the supplied factory as concurrent requests arrive. */
  constructor(create?: () => PoolWorker<Input, Output, Transfer>, limit = 4) {
    this.#create = create;
    this.limit = limit;
  }

  /** Set the factory for future workers. Existing workers finish their jobs and remain available for reuse. */
  setWorkerCreator(create: () => PoolWorker<Input, Output, Transfer>): void {
    this.#create = create;
  }

  /** Maximum concurrent workers. Running requests finish when the limit is lowered. */
  get limit(): number {
    return this.#limit;
  }
  set limit(limit: number) {
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new RangeError("Worker limit must be a positive integer.");
    this.#limit = limit;
    this.#drain();
  }

  /** Resolves with the worker's first reply. Transfer ownership changes when dispatch begins. */
  run(input: Input, transfer: Transfer[] = []): Promise<Output> {
    return new Promise((resolve, reject) => {
      if (this.#disposed) {
        reject(new Error("Worker pool disposed."));
        return;
      }
      this.#queue.push({ input, transfer, resolve, reject });
      this.#drain();
    });
  }

  /** Terminates workers and rejects pending and queued requests. */
  dispose(): void {
    this.#disposed = true;
    const error = new Error("Worker pool disposed.");
    for (const [worker, job] of this.#workers) {
      worker.terminate();
      job?.reject(error);
    }
    this.#workers.clear();
    for (const job of this.#queue.splice(0)) job.reject(error);
  }

  #drain(): void {
    for (const [worker, job] of this.#workers) {
      if (this.#workers.size <= this.#limit) break;
      if (!job) {
        this.#workers.delete(worker);
        worker.terminate();
      }
    }
    while (this.#queue.length) {
      let idle: PoolWorker<Input, Output, Transfer> | undefined;
      for (const [worker, job] of this.#workers) {
        if (!job) {
          idle = worker;
          break;
        }
      }
      if (!idle && this.#workers.size >= this.#limit) return;
      const job = this.#queue.shift()!;
      try {
        const worker = idle ?? this.#attach();
        this.#workers.set(worker, job);
        try {
          worker.postMessage(job.input, job.transfer);
        } catch (error) {
          this.#workers.set(worker, null);
          throw error;
        }
      } catch (error) {
        job.reject(error);
      }
    }
  }

  #attach(): PoolWorker<Input, Output, Transfer> {
    if (!this.#create)
      throw new Error("Set a worker creator before submitting requests.");
    const worker = this.#create();
    if (this.#workers.has(worker))
      throw new Error("Worker creator must return a new worker.");

    worker.addEventListener("message", ({ data }) => {
      const job = this.#workers.get(worker);
      if (!job) return;
      this.#workers.set(worker, null);
      job.resolve(data);
      this.#drain();
    });
    const fail = (event: unknown) => {
      const job = this.#workers.get(worker);
      if (!this.#workers.delete(worker)) return;
      worker.terminate();
      const message =
        event &&
        typeof event === "object" &&
        "message" in event &&
        typeof event.message === "string"
          ? event.message
          : "Worker request failed.";
      job?.reject(new Error(message, { cause: event }));
      this.#drain();
    };
    worker.addEventListener("error", fail);
    worker.addEventListener("messageerror", fail);
    return worker;
  }
}
