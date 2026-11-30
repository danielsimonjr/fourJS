/** Item-level callbacks for native requests. Counters accumulate across batches. */
export interface AssetLoadingCallbacks {
  /** First request in a newly active batch. */
  onStart?(url: string, completed: number, total: number): void;
  /** One request finished, successfully or with an error. */
  onProgress?(url: string, completed: number, total: number): void;
  /** A request failed or was cancelled. Runs before its progress notification. */
  onError?(url: string): void;
  /** Every started request has finished. */
  onLoad?(): void;
}

/** Activity shared across managers or external items using the same lifecycle. */
export class AssetLoadingLifecycle {
  #completed = 0;
  #total = 0;
  #loading = false;
  readonly #callbacks: AssetLoadingCallbacks;

  constructor(callbacks: AssetLoadingCallbacks = {}) {
    this.#callbacks = callbacks;
  }

  /** Starts an item and returns an idempotent completion callback. Pass true on failure. */
  start(url: string): (failed?: boolean) => void {
    this.#total++;
    if (!this.#loading) {
      this.#loading = true;
      try {
        this.#callbacks.onStart?.(url, this.#completed, this.#total);
      } catch {
        /* Isolate application observers from transport ownership. */
      }
    }
    let pending = true;
    return (failed = false) => {
      if (!pending) return;
      pending = false;
      if (failed) {
        try {
          this.#callbacks.onError?.(url);
        } catch {
          /* Progress must still be delivered. */
        }
      }
      this.#completed++;
      try {
        this.#callbacks.onProgress?.(url, this.#completed, this.#total);
      } catch {
        /* Completion must still be delivered. */
      }
      if (this.#completed === this.#total) {
        this.#loading = false;
        try {
          this.#callbacks.onLoad?.();
        } catch {
          /* The batch has already finished. */
        }
      }
    };
  }
}
