/** Minimal worker contract accepted by {@link WorkerPool}. */
export interface CompatPoolWorker {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown, transfer?: unknown[]): void;
  terminate(): void;
}

interface QueuedTask {
  resolve: (event: { data: unknown }) => void;
  msg: unknown;
  transfer?: unknown[];
}

/** Bounded Web Worker task pool matching Three.js r187 WorkerPool. */
export class WorkerPool {
  pool: number;
  queue: QueuedTask[] = [];
  workers: CompatPoolWorker[] = [];
  workersResolve: (((event: { data: unknown }) => void) | undefined)[] = [];
  workerStatus = 0;
  workerCreator?: () => CompatPoolWorker;

  constructor(pool = 4) {
    this.pool = Math.max(1, Math.min(31, Math.floor(pool)));
  }

  setWorkerLimit(pool: number): this {
    this.pool = Math.max(1, Math.min(31, Math.floor(pool)));
    return this;
  }

  setWorkerCreator(workerCreator: () => CompatPoolWorker): this {
    this.workerCreator = workerCreator;
    return this;
  }

  #initWorker(workerId: number): void {
    if (!this.workers[workerId]) {
      if (!this.workerCreator) {
        throw new Error(
          "WorkerPool requires setWorkerCreator(fn) before posting messages.",
        );
      }
      const worker = this.workerCreator();
      worker.onmessage = (event: { data: unknown }) => {
        this.#onMessage(workerId, event);
      };
      this.workers[workerId] = worker;
    }
  }

  #getIdleWorker(): number {
    for (let i = 0; i < this.pool; i++) {
      if (!(this.workerStatus & (1 << i))) return i;
    }
    return -1;
  }

  #onMessage(workerId: number, msg: { data: unknown }): void {
    const resolve = this.workersResolve[workerId];
    this.workersResolve[workerId] = undefined;
    resolve?.(msg);

    if (this.queue.length) {
      const next = this.queue.shift()!;
      this.workersResolve[workerId] = next.resolve;
      this.workers[workerId].postMessage(next.msg, next.transfer);
    } else {
      this.workerStatus ^= 1 << workerId;
    }
  }

  postMessage(msg: unknown, transfer?: unknown[]): Promise<{ data: unknown }> {
    return new Promise((resolve) => {
      const workerId = this.#getIdleWorker();
      if (workerId !== -1) {
        this.#initWorker(workerId);
        this.workerStatus |= 1 << workerId;
        this.workersResolve[workerId] = resolve;
        this.workers[workerId].postMessage(msg, transfer);
      } else {
        this.queue.push({ resolve, msg, transfer });
      }
    });
  }

  dispose(): void {
    for (const worker of this.workers) {
      worker?.terminate();
    }
    this.workers.length = 0;
    this.workersResolve.length = 0;
    this.queue.length = 0;
    this.workerStatus = 0;
  }
}
