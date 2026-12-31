import {
  AssetLoadingLifecycle,
  type AssetLoadingCallbacks,
} from "@fourjs/assets";
import type { Loader } from "./file-loader.js";

/** Structural lifecycle accepted by existing geometry and object loader clients. */
export interface LoadingHooks {
  resolveURL(url: string): string;
  itemStart(url: string): void;
  itemError(url: string): void;
  itemEnd(url: string): void;
  readonly abortController?: AbortController;
}

type Handler = Loader<unknown, LoadingHooks>;

/** Track logical items through the native cumulative lifecycle, including overlapping URLs. */
export class LoadingManager implements LoadingHooks, AssetLoadingCallbacks {
  onStart?: AssetLoadingCallbacks["onStart"];
  readonly #lifecycle = new AssetLoadingLifecycle(this);
  readonly #pending = new Map<string, Set<() => void>>();
  readonly #handlers: { pattern: RegExp; loader: Handler }[] = [];
  #modifier?: (url: string) => string;
  #controller?: AbortController;

  constructor(
    public onLoad?: AssetLoadingCallbacks["onLoad"],
    public onProgress?: AssetLoadingCallbacks["onProgress"],
    public onError?: AssetLoadingCallbacks["onError"],
  ) {}

  /** Share one cancellation source until the next abort. */
  get abortController(): AbortController {
    return (this.#controller ??= new AbortController());
  }

  /** Begin a transfer, counting repeated requests for the same URL separately. */
  itemStart(url: string): void {
    const end = this.#lifecycle.start(url);
    let pending = this.#pending.get(url);
    if (!pending) this.#pending.set(url, (pending = new Set()));
    pending.add(end);
  }

  /** Finish one matching transfer. A duplicate completion cannot advance the counters. */
  itemEnd(url: string): void {
    const pending = this.#pending.get(url);
    const end = pending?.values().next().value;
    if (!pending || !end) return;
    pending.delete(end);
    if (!pending.size) this.#pending.delete(url);
    end();
  }

  /** Report the failure separately so callers can always finish in a finally block. */
  itemError(url: string): void {
    this.onError?.(url);
  }

  /** Rewrite normalized logical paths before transport and item notifications. */
  resolveURL(url: string): string {
    const normalized = url.normalize("NFC");
    return this.#modifier ? this.#modifier(normalized) : normalized;
  }

  /** Install a URL rewrite function, or clear it with undefined. */
  setURLModifier(modifier?: (url: string) => string): this {
    this.#modifier = modifier;
    return this;
  }

  /** Register an ordered pattern for selecting a format-specific loader. */
  addHandler(pattern: RegExp, loader: Handler): this {
    this.#handlers.push({ pattern, loader });
    return this;
  }

  /** Remove the first registration of this pattern instance. */
  removeHandler(pattern: RegExp): this {
    const at = this.#handlers.findIndex((rule) => rule.pattern === pattern);
    if (at >= 0) this.#handlers.splice(at, 1);
    return this;
  }

  /** Find the first matching handler, restarting global expressions on each call. */
  getHandler(file: string): Handler | null {
    for (const { pattern, loader } of this.#handlers) {
      if (pattern.global) pattern.lastIndex = 0;
      if (pattern.test(file)) return loader;
    }
    return null;
  }

  /** Abort this batch. New requests can use the manager immediately. */
  abort(): this {
    const controller = this.#controller;
    this.#controller = undefined;
    controller?.abort();
    return this;
  }
}

/** Shared manager for compatibility loaders constructed without an explicit manager. */
export const DefaultLoadingManager = new LoadingManager();
