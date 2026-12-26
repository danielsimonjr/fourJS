import {
  AssetDependencies,
  DEFAULT_MAXIMUM_GRAPH_ASSETS,
  type AssetGraph,
} from "./asset-dependencies.js";
export { DEFAULT_MAXIMUM_GRAPH_ASSETS };
export type { AssetGraph } from "./asset-dependencies.js";
import type { AssetLoadingLifecycle } from "./loading-lifecycle.js";
export type { ReadableBodyLike, ByteReaderLike } from "./bounded-body.js";
import {
  abortFailure,
  assetLoadFailure,
  fetchAssetResponse,
  hashingResponse,
  iterateBody,
  PendingAsset,
  progressingResponse,
  readResponse,
  responseFromBytes,
  type AssetProgressEvent,
  type FetchResponse,
  type HashSink,
  type TimerLike,
} from "./asset-transport.js";
export type {
  AssetProgressEvent,
  FetchResponse,
  ResponseHeadersLike,
  TimerLike,
} from "./asset-transport.js";

/**
 * The asset manager (§76) — one cache, one refcount, one fetch per asset.
 *
 * ```ts
 * const assets = new AssetManager();                 // uses globalThis.fetch
 * const level = await assets.load("/levels/1.json", jsonLoader);
 * // …later, when the level is gone:
 * assets.release("/levels/1.json", jsonLoader);
 * ```
 *
 * §76 asks the asset manager for deduplication, caching, reference counting,
 * lazy loading, streaming, dependency graphs, progress reporting, cancellation,
 * retries, worker decoding, hot reload, and content hashing. This module ships
 * all of them. Streaming, graphs, progress, worker decoding, and hot reload
 * are injected seams (2026-09-06, A-18 remainder): none invents a transport,
 * a websocket protocol, or a real `Worker` — each is present when the host
 * passes the matching factory, and degrades without it. The MVP reading is
 * the plan's (P11-2): an asset manager whose caching and lifetime rules are
 * exactly specified and fully tested beats a wider surface whose corners are
 * guesses.
 *
 * ## Everything is injected, including IO
 *
 * The manager never names a browser or Node API. It takes a {@link FetchLike} —
 * a function from a URL to something with `ok`, `status`, `arrayBuffer()`,
 * `text()`, and `json()` — which the platform's `fetch` satisfies structurally,
 * and which a unit test satisfies with a plain object. Loaders are the same:
 * they are values the caller passes in, not a registry the manager owns.
 *
 * **On defaulting to `globalThis.fetch` (WP-11.2 decision, 2026-08-02).** §1
 * rule 5 bans wall clocks and `Math.random` from *simulation* code because they
 * destroy determinism. An asset manager is IO, not simulation: it runs before
 * and between frames, its results are content-addressed by URL, and no fixed
 * step depends on it. So the default is allowed here and only here — a
 * constructor with no options resolves `globalThis.fetch` once (bound to
 * `globalThis`, because an extracted `fetch` is an illegal invocation in some
 * browsers). If the runtime has no global `fetch`, construction still succeeds
 * and the first {@link AssetManager.load} throws
 * `INVALID_APPLICATION_STATE` naming the missing dependency, rather than
 * failing at import time in an environment that was only ever going to inject
 * its own.
 *
 * ## Cache identity: `url` **and** loader object identity
 *
 * A cache slot is the pair (`url`, `loader`), where the loader is compared by
 * **object identity** (`===`), not by `loader.name`:
 *
 * - `load("/a.json", jsonLoader)` twice → one fetch, one cached value, refcount
 *   2. `jsonLoader` is a module-level singleton, so this is the common case.
 * - `load("/a.bin", binaryLoader)` and `load("/a.bin", textLoader)` → two
 *   fetches and two independent entries. The same bytes decoded two ways are
 *   two assets with two lifetimes; collapsing them would make `release` ambiguous
 *   and `get` unsound (the two `T`s differ).
 * - `createImageLoader(decodeA)` and `createImageLoader(decodeB)` → two
 *   distinct loader objects, therefore two distinct entries, even though both
 *   are called `"image"`. Factory-built loaders should be hoisted to a constant
 *   by the application if it wants them to share a cache slot.
 *
 * Names are used only for diagnostics (error `context.loader`).
 *
 * ## Coalescing, and what a refcount counts
 *
 * A refcount counts **calls to `load` that were handed the asset**, not
 * consumers that happen to hold it. `load` increments synchronously, before it
 * awaits anything, so two concurrent `load`s of the same key produce one fetch
 * (the second joins the in-flight promise) and a refcount of 2. `get` and `has`
 * are peeks: they never change the count. Every `load` therefore pairs with
 * exactly one {@link AssetManager.release}.
 *
 * On the last release the entry is evicted and, if the asset implements
 * `Disposable` (§83), disposed. Releasing an asset whose load is still in flight
 * is legal: the entry stays until the fetch settles, and is evicted and disposed
 * the moment it does, so a released asset never lingers in the cache.
 *
 * ## Cancellation (§76, 2026-08-09)
 *
 * A caller that may stop wanting an asset passes a signal:
 *
 * ```ts
 * const controller = new AbortController();
 * const level = assets.load("/levels/1.json", jsonLoader, {
 *   signal: controller.signal,
 * });
 * controller.abort();   // `level` rejects; the reference it took is given back
 * ```
 *
 * Three rules, and they are the whole contract:
 *
 * 1. **An aborted load never holds a reference.** A signal that is already
 *    aborted refuses before the cache is even consulted — no entry, no fetch, no
 *    increment. A signal that aborts later hands back the one reference its
 *    `load` took. Either way the caller must **not** call {@link
 *    AssetManager.release} for it, exactly as it would not for a load that
 *    failed.
 * 2. **One waiter's abort is not the others'.** Aborting decrements; the fetch
 *    is abandoned only when the count reaches zero, i.e. when the *last* waiter
 *    on a coalesced load has gone. A second caller awaiting the same key still
 *    gets its asset. This is the only answer consistent with the refcount above:
 *    a coalesced load is shared, so no single sharer may cancel it.
 * 3. **`release` is not `abort`.** Releasing the last reference to a pending load
 *    still lets it settle (rule unchanged since WP-11.2). `release` says "I no
 *    longer need the asset"; it is not permission to reject a promise the caller
 *    is still holding — doing so would turn an orderly teardown into an
 *    unhandled rejection in application code. Cancellation has its own channel
 *    because it is the caller *asking* for that rejection.
 *
 * When the last waiter aborts, the entry is evicted immediately (so the key is
 * retryable at once and no later `load` coalesces onto a load nobody wants), and
 * the transport is aborted **if the manager was given the capability** —
 * {@link AssetManagerOptions.abortController}, reported by
 * {@link AssetManager.canAbortTransport}. Without it the promise semantics are
 * identical and the socket merely drains, exactly as with the §96 deadline. The
 * deadline uses the same handle: a timed-out load now aborts its request instead
 * of leaving it running.
 *
 * The signal itself is structural ({@link AbortSignalLike}) — the DOM's
 * `AbortSignal` satisfies it, and so does `{ aborted: false, addEventListener,
 * removeEventListener }` in a test.
 *
 * ## Untrusted content (§96)
 *
 * §96 opens *"asset loaders and scene deserializers shall treat external
 * content as untrusted"* and names **input-size limits** and **cancellation and
 * timeouts for expensive decoders** among its requirements. Both are enforced
 * here, because this is the only place in the engine that touches a network:
 *
 * - **{@link AssetManagerOptions.maximumBytes}** (default
 *   {@link DEFAULT_MAXIMUM_BYTES}) is checked twice. First against the
 *   response's declared `content-length`, *before* the body is read at all — a
 *   4 GB download is refused while it is still a header. Then against what the
 *   body actually produced, because a `content-length` is a claim by the same
 *   party that sent the bytes: the loader is handed a bounded view of the
 *   response whose `arrayBuffer()`, `text()`, and `json()` refuse an
 *   over-budget body instead of returning it.
 * - **{@link AssetManagerOptions.timeoutSeconds}** (default
 *   {@link DEFAULT_TIMEOUT_SECONDS}) bounds the *whole* load — transport and
 *   decode together, since §96's phrase is "expensive decoders" and a decoder
 *   that never returns is exactly as fatal as a socket that never closes.
 * - **{@link AssetManagerOptions.maximumWorkerReplyBytes}** defaults to
 *   `maximumBytes` and bounds the decoded worker reply before loader dispatch.
 *
 * All defaults are **finite**. A caller can disable a limit explicitly with
 * `Number.POSITIVE_INFINITY`.
 *
 * A refused load rejects with `ASSET_LOAD_FAILED` carrying
 * `context.limitName` (`"maximumBytes"`, `"maximumWorkerReplyBytes"` or
 * `"timeoutSeconds"`), `context.limit`,
 * and — where there is one — `context.observed`. Like every other failure it is
 * not cached, so retrying is calling {@link AssetManager.load} again. An aborted
 * load rejects with the same code and `context.reason = "aborted"`: §89's list
 * has no cancellation code, and inventing one in `@fourjs/core` to say what a
 * discriminating `context` already says would widen the engine's error
 * vocabulary for one caller.
 *
 * ## Failures are never cached
 *
 * A rejected load — transport failure, non-2xx status, or a loader that could
 * not decode the bytes — removes its entry before the rejection reaches the
 * caller. Retrying is therefore just calling `load` again (§76 "retries"), and
 * every waiter on the coalesced promise sees the same error. Failures are
 * reported as {@link FourError} with code `ASSET_LOAD_FAILED` (§89's existing
 * code — the only asset code in the union, and the exact fit), carrying
 * `context = { url, loader, status? }` and the underlying error as `cause`. An
 * error that is *already* a `FourError` is rethrown untouched: a loader that
 * diagnosed its own failure precisely should not have that diagnosis buried
 * under a generic wrapper.
 *
 * ## How the signal crosses the IO seam (measured, 2026-08-07 and 2026-08-09)
 *
 * A signal cannot simply be added to {@link FetchLike} as a concrete structural
 * type: widening it to `(url: string, init?: { signal?: AbortSignalLike }) => …`
 * makes the platform `fetch` **stop** satisfying it, because parameters are
 * contravariant and the DOM's `RequestInit.signal` is `AbortSignal | null` — a
 * structural `AbortSignalLike` "is missing the following properties from type
 * 'AbortSignal': onabort, reason, throwIfAborted, dispatchEvent", and the
 * missing ones cannot be declared without naming DOM types this package
 * refuses to name. `{ fetch }` would then need an adapter, and this module's
 * documented "no adapter needed" property would be gone.
 *
 * The shape that works — recorded here on 2026-08-07 as a design, built on
 * 2026-08-09 — is a *generic* seam: `FetchLike<TSignal = never>` paired with an
 * injected `() => { signal: TSignal; abort(): void }`. `TSignal` is inferred
 * from the browser's own `AbortController`, so `{ fetch, abortController: () =>
 * new AbortController() }` type-checks with no adapter and no DOM type named
 * here, while `{ fetch }` alone still infers `never` and every pre-existing call
 * site keeps compiling.
 *
 * One further measurement decided the *storage*, and it is not obvious: keeping
 * `TSignal` in a field (`#fetch: FetchLike<TSignal>`) makes `AssetManager` vary
 * with it, and `AssetManager<AbortSignal>` is then **not** assignable to
 * `AssetManager` — which would break `new Application({ assets })` for exactly
 * the managers that gained the capability. So the seam is erased at the
 * constructor: `TSignal` appears only in {@link AssetManagerOptions}, where it
 * does its one job of forcing `fetch` and `abortController` to agree, and the
 * fields hold a signal-agnostic closure. Every instantiation of the class is
 * therefore mutually assignable, as it was before.
 *
 * ## Content hashing and verification (§76, §79 — 2026-08-21)
 *
 * ```ts
 * // Record the hash of what was fetched…
 * await assets.load("/models/robot.bin", binaryLoader, { hashContent: true });
 * assets.contentHash("/models/robot.bin", binaryLoader); // "sha256-9f86d0…"
 *
 * // …or declare it up front, which is §79's manifest reloading its asset.
 * await assets.load("/models/robot.bin", binaryLoader, {
 *   expectedHash: manifest.robot.hash,
 * });   // rejects if the bytes are not the bytes the manifest named
 * ```
 *
 * Four rules:
 *
 * 1. **The hash covers the response's bytes**, whatever the loader reads. A
 *    hashed load therefore reads the body once as bytes and derives `text()` and
 *    `json()` from them (through {@link AssetManagerOptions.decodeText}), so the
 *    same URL hashes identically under `binaryLoader` and `jsonLoader`. A hash
 *    that depended on which loader observed it could not be written in a
 *    manifest at all.
 * 2. **Verification is per caller, not per load.** A coalesced load computes one
 *    hash; each waiter compares it against *its own* `expectedHash`. One
 *    caller's wrong expectation rejects that caller and hands back its
 *    reference (`context.reason === "hash-mismatch"`) — exactly as an abort
 *    does, and for the same reason: the other waiters asked for something else.
 *    While every waiter of a load declared a hash, the bytes are compared
 *    before the loader is given them: a file that matches none is refused
 *    without being decoded, and without the requests a loader would make for
 *    what the file names. Each waiter is still told of its own expectation.
 * 3. **A hash that could not be computed is a refusal, never a pass.** Asking
 *    for a hash on a manager with no {@link AssetManagerOptions.digest} throws
 *    `INVALID_APPLICATION_STATE` at the call, naming the injection point;
 *    joining a load that was *not* hashing rejects with
 *    `context.reason === "hash-unavailable"`. Silently skipping the check is the
 *    one behaviour §96 rules out — the check exists to be trusted.
 * 4. **Hashing is opt-in.** It forces the whole body through memory and costs a
 *    digest, so a load that did not ask for it fetches exactly as before.
 *
 * See `content-hash.ts` for why the default algorithm is SHA-256 rather than
 * something synchronous and cheap.
 *
 * ## Progress, streaming, graphs, workers, hot reload (§76, 2026-09-06)
 *
 * Five seams, each optional, each tested with an injected fake:
 *
 * 1. **Progress.** `load(url, loader, { onProgress })` receives
 *    `{ loaded, total, url }`. `total` is the declared `content-length` (or
 *    {@link FetchResponse.contentLength}) when the transport exposes one,
 *    otherwise `null`. Incremental events fire when `body.getReader` exists;
 *    a one-shot body still reports once the loader reads it. One waiter's
 *    callback is not the others' — the same rule as abort.
 * 2. **Streaming.** {@link AssetManager.stream} yields `Uint8Array` chunks
 *    from `body.getReader` when present, or the whole buffer once. A loader
 *    may also declare {@link AssetLoader.loadStream} and `load` will pass
 *    that iterable instead of a `FetchResponse` (not when hashing or worker
 *    decoding already consumed the body).
 * 3. **Dependency graphs.** {@link AssetManager.registerDependency} records
 *    a parent→child edge; {@link AssetManager.loadWithDependencies} loads
 *    registered children first. {@link AssetManager.loadGraph} walks those
 *    edges plus a loader result that carries `{ dependencies: string[] }`.
 *    Cycles refuse with `context.reason === "dependency-cycle"`.
 * 4. **Worker decoding.** `load(..., { decodeInWorker: true })` posts the
 *    response bytes to `{ workerFactory }` when one was injected
 *    ({@link WorkerLike}); without a factory the loader decodes in-process,
 *    as before. Tests inject a fake — no real `Worker` is required.
 * 5. **Hot reload.** {@link AssetManager.watch} exists always and forwards
 *    to `{ watch: (url, cb) => unsub }` when injected (a dev-server file
 *    watcher). Without it, `watch` throws `INVALID_APPLICATION_STATE`
 *    naming the injection point. There is no built-in websocket protocol.
 *
 * Named records use an explicitly supplied loader registry. A handler wins
 * over the file extension. Release the returned record with releaseRecord.
 */

import {
  DEV,
  FourError,
  devWarnOnce,
  disposeAll,
  type Disposable,
} from "@fourjs/core";

import {
  resolveGlobalDigest,
  resolveGlobalTextDecoder,
  type DigestLike,
  type TextDecodeLike,
} from "./content-hash.js";

/**
 * The injected Worker seam for `decodeInWorker` (§76).
 *
 * The DOM's `Worker` satisfies it (`postMessage` / `onmessage` / optional
 * `terminate`). Tests inject a fake that echoes or transforms an
 * `ArrayBuffer` on the same turn or the next microtask — no real worker
 * thread is required, and this package never names `Worker`.
 */
export interface WorkerLike {
  /** Delivers one message to the worker. */
  postMessage(message: unknown): void;
  /** The one handler this package installs; `null` until then. */
  onmessage: ((event: { data: unknown }) => void) | null;
  /** Optional; a failed worker may surface here instead of `onmessage`. */
  onerror?: ((event: { message?: string }) => void) | null;
  /** Optional; called once after the decode settles. */
  terminate?(): void;
}

/**
 * The injected hot-reload seam: subscribe to changes for `url`, get an
 * unsubscriber back. A Vite/webpack dev-server adapter is the expected
 * host; this package does not speak any websocket protocol.
 */
export type AssetWatchLike = (
  url: string,
  listener: (url: string) => void,
) => () => void;

/**
 * A loaded asset that names further URLs to fetch (§76 dependency graphs).
 *
 * Structural: any loader may return `{ dependencies: string[] }` — a glTF
 * document's buffers and images, a manifest's rows — and
 * {@link AssetManager.loadGraph} will walk them. Extra fields are ignored.
 */
export interface AssetWithDependencies {
  /** Child URLs; loaded after the parent unless already registered. */
  readonly dependencies: readonly string[];
}

/** Per-call options for {@link AssetManager.loadWithDependencies} / {@link AssetManager.loadGraph}. */
export interface AssetGraphLoadOptions extends AssetLoadOptions {
  /**
   * Loader used for children. Defaults to the root loader — the common
   * case for a graph of one kind (JSON documents that point at JSON
   * documents). Mixed graphs (glTF + binaries) pass a second loader.
   */
  readonly dependencyLoader?: AssetLoader<unknown>;
  /**
   * The most assets one graph may load, the root included. Defaults to
   * {@link DEFAULT_MAXIMUM_GRAPH_ASSETS}; a graph that names more rejects
   * with `context.reason === "dependency-limit"` and releases what it loaded.
   */
  readonly maximumAssets?: number;
}

/**
 * The default {@link AssetManagerOptions.maximumBytes}: 64 MiB (§96).
 *
 * Larger than any asset the engine's own examples and tests load by three
 * orders of magnitude, and small enough that a runaway or hostile response
 * cannot exhaust a browser tab's heap before anything notices. §96 requires
 * *some* input-size limit; this is the number, written down, rather than an
 * `Infinity` that would satisfy the letter of a default and none of its point.
 */
export const DEFAULT_MAXIMUM_BYTES = 67_108_864;

/**
 * The default {@link AssetManagerOptions.timeoutSeconds}: 30 seconds (§96).
 *
 * Seconds, like every other duration in the engine (§7a). Generous enough for a
 * large asset over a slow link, finite enough that a stalled transport or a
 * decoder that never returns cannot pin a load — and its reference count —
 * forever.
 */
export const DEFAULT_TIMEOUT_SECONDS = 30;

/**
 * The IO seam: a URL in, a {@link FetchResponse} in, a promise out.
 *
 * The platform `fetch` is assignable to this (its first parameter accepts a
 * `string`, `RequestInit.signal` accepts `TSignal = AbortSignal`, and `Response`
 * structurally satisfies `FetchResponse`), so `{ fetch }` needs no adapter in a
 * browser or in Node ≥ 20.
 *
 * `TSignal` defaults to `never`, which makes {@link FetchInit.signal}
 * unconstructible: a manager with no {@link AssetManagerOptions.abortController}
 * never passes an `init`, and a one-parameter `(url) => …` implementation — the
 * shape every call site used before cancellation landed — is still assignable.
 * The type parameter exists to tie the transport and the abort handle together;
 * see the module comment's measurement of why it cannot be a concrete
 * structural type.
 */
export type FetchLike<TSignal = never> = (
  url: string,
  init?: FetchInit<TSignal>,
) => Promise<FetchResponse>;

/**
 * What the manager hands a loader beside the response (2026-09-11): the
 * request's cancellation signal, type-erased the way the manager's own
 * transport call erases it, so a loader that fetches *sub-resources* (glTF's
 * `.bin` and images) can forward it — until then a cancelled glTF load kept
 * its child requests running to completion.
 */
export interface AssetLoadContext {
  /** The erased abort signal of the request that produced `response`, if any. */
  readonly signal?: unknown;
}

/** Transport options applied to one resolved asset URL. */
export interface AssetRequestOptions {
  /** HTTP headers, such as Accept or service-specific authorization. */
  readonly headers?: Record<string, string>;
  /** Browser credentials policy for this resource. */
  readonly credentials?: "omit" | "same-origin" | "include";
  /** Fetch scheduling hint supplied to the transport. */
  readonly priority?: "low" | "high" | "auto";
  /** HTTP cache behavior, independent of decoded asset ownership. */
  readonly cache?:
    "default" | "no-cache" | "no-store" | "reload" | "force-cache";
}

/**
 * The second argument of {@link FetchLike}, combining the URL-specific request
 * options with the manager's transport cancellation signal, when available.
 */
export interface FetchInit<TSignal> extends AssetRequestOptions {
  /** The transport's cancellation signal, when the manager has one to give. */
  readonly signal?: TSignal;
}

/**
 * A cancellation source: a signal to hand the transport and the switch that
 * trips it. The DOM's `AbortController` satisfies it exactly, which is the
 * point — `abortController: () => new AbortController()` is the whole
 * integration.
 */
export interface AbortHandle<TSignal> {
  /** Handed to {@link FetchLike} as `init.signal`. */
  readonly signal: TSignal;
  /** Cancels the request the signal was given to. Called at most once. */
  abort(): void;
}

/**
 * The caller's side of cancellation: the subset of the DOM's `AbortSignal` this
 * package reads, structural for the same reason {@link FetchResponse} is.
 *
 * A real `AbortSignal` is assignable to it (measured), and so is a hand-rolled
 * `{ aborted, addEventListener, removeEventListener }` in a unit test. The
 * manager both **polls** `aborted` (a signal that fired before the call is
 * refused without touching the cache) and **subscribes** (a signal that fires
 * later hands the reference back), so both members are needed;
 * `removeEventListener` is not optional because a listener that outlived its
 * load would keep the entry, the loader, and the asset reachable from the
 * caller's signal.
 */
export interface AbortSignalLike {
  /** Whether cancellation has already been requested. */
  readonly aborted: boolean;
  /** Subscribes to the one-shot `"abort"` notification. */
  addEventListener(type: "abort", listener: () => void): void;
  /** Unsubscribes a listener added with {@link AbortSignalLike.addEventListener}. */
  removeEventListener(type: "abort", listener: () => void): void;
}

/** Per-call options for {@link AssetManager.load}. */
export interface AssetLoadOptions {
  /**
   * Cancels *this* call (§76). See the module comment's three cancellation
   * rules: an aborted load never holds a reference, one waiter's abort is not
   * the others', and `release` is not `abort`.
   */
  readonly signal?: AbortSignalLike;
  /**
   * Compute and record this asset's content hash (§76), readable afterwards
   * through {@link AssetManager.contentHash}.
   *
   * Implied by {@link AssetLoadOptions.expectedHash}. See the module comment's
   * four hashing rules — in particular that the hash covers the response's
   * bytes, so it does not depend on which loader read them.
   */
  readonly hashContent?: boolean;
  /**
   * The content hash this asset is *declared* to have — §79's manifest half.
   *
   * The bytes are hashed and compared; a mismatch rejects **this** call with
   * `ASSET_LOAD_FAILED` and `context.reason === "hash-mismatch"` (plus
   * `context.expectedHash` and `context.observedHash`), and hands back the
   * reference the call took, so an asset that failed verification must not be
   * released. Refusing is the feature: §96 treats external content as
   * untrusted, and bytes that are not the bytes the build named are exactly the
   * case the manifest exists to catch.
   *
   * When every waiter requires verification, the manager buffers the response
   * before calling the loader. Custom loaders must handle an absent `body`
   * stream by using `arrayBuffer()`, `text()` or `json()`.
   */
  readonly expectedHash?: string;
  /**
   * Byte-progress callback for **this** waiter (§76).
   *
   * Fired with `{ loaded, total, url }`. `total` is the declared
   * `content-length` / {@link FetchResponse.contentLength} when the
   * transport exposes one, otherwise `null`. Incremental events require
   * `body.getReader`; a one-shot body reports once it is read. A coalesced
   * waiter gets its own callback — aborting or detaching one does not
   * silence the others.
   */
  readonly onProgress?: (event: AssetProgressEvent) => void;
  /**
   * Decode the response bytes on a Worker when the manager was built with
   * {@link AssetManagerOptions.workerFactory} (§76).
   *
   * Presence of the factory is the capability ({@link
   * AssetManager.canDecodeInWorker}). Without one this flag is a no-op and
   * the loader decodes in-process, exactly as it did before the seam
   * existed. The worker is posted `{ type: "decode", url, buffer }` and
   * must reply with an `ArrayBuffer` (or `{ buffer }` / `{ type: "decoded",
   * buffer }`); `{ type: "error", message }` refuses the load.
   */
  readonly decodeInWorker?: boolean;
}

/**
 * A decoder: bytes in, an asset out.
 *
 * Loaders are values, so the set of formats an application supports is the set
 * of loaders it imports — no registry, no side-effectful registration, no
 * bundle weight for formats nobody loads. `name` is diagnostics only; **cache
 * identity is the loader object**, see the module comment.
 */
export interface AssetLoader<T> {
  /** A short identifier used in error `context` (e.g. `"json"`). */
  readonly name: string;
  /**
   * Decodes one response body.
   *
   * @param response - The response the manager fetched; already checked `ok`.
   * @param url - The URL it came from, for error messages and (once glTF
   *   lands) for resolving relative dependencies.
   */
  load(
    response: FetchResponse,
    url: string,
    context?: AssetLoadContext,
  ): Promise<T>;
  /**
   * Optional chunked decode (§76 streaming).
   *
   * When present, {@link AssetManager.load} passes an async iterable of
   * body chunks instead of a {@link FetchResponse} — but only when the
   * load did not already consume the body for hashing or worker decoding.
   * A loader that only implements {@link AssetLoader.load} is unchanged.
   */
  loadStream?(chunks: AsyncIterable<Uint8Array>, url: string): Promise<T>;
}

/**
 * Construction options for {@link AssetManager}.
 *
 * `TSignal` is inferred from whichever of {@link AssetManagerOptions.fetch} and
 * {@link AssetManagerOptions.abortController} is present, and its only job is to
 * make the two agree: a controller whose signal the transport would refuse is a
 * compile error here rather than a `TypeError` at the first load.
 */
export interface AssetManagerOptions<TSignal = never> {
  /** Optional aggregate request activity. Deduplicated waiters share one item. */
  readonly lifecycle?: AssetLoadingLifecycle;
  /**
   * The IO implementation. Defaults to `globalThis.fetch` bound to
   * `globalThis`; see the module comment for why an IO manager is allowed a
   * platform default.
   */
  readonly fetch?: FetchLike<TSignal>;
  /** Select HTTP options for the final URL of each managed fetch or raw stream. */
  readonly requestOptions?: (
    resolvedURL: string,
  ) => AssetRequestOptions | undefined;
  /**
   * Mints one cancellation source per load — `() => new AbortController()` in
   * any modern runtime (§76).
   *
   * **Presence is the capability.** Without it, cancellation still works at the
   * promise level (an aborted load rejects, gives back its reference, and frees
   * its cache slot) and the request merely drains; with it, the request is
   * cancelled at the transport, and so is a request that outlives
   * {@link AssetManagerOptions.timeoutSeconds}. {@link
   * AssetManager.canAbortTransport} reports which manager this is, so a caller
   * never has to guess.
   *
   * It is a factory, not a controller: a controller is single-use, and every
   * load needs its own.
   */
  readonly abortController?: () => AbortHandle<TSignal>;
  /**
   * §96 input-size limit, in bytes. Defaults to {@link DEFAULT_MAXIMUM_BYTES}.
   *
   * Checked against the declared `content-length` before the body is read, and
   * against encoded bytes as the loader reads them. A text-only transport
   * is measured by the size of its UTF-8 representation.
   *
   * `Number.POSITIVE_INFINITY` disables it; anything else must be greater than
   * zero.
   */
  readonly maximumBytes?: number;
  /**
   * Maximum bytes accepted from a decode worker before calling the loader.
   * Defaults to {@link AssetManagerOptions.maximumBytes}. Set a separate
   * positive limit for compressed inputs that expand during decoding.
   * `Number.POSITIVE_INFINITY` disables the reply check.
   *
   * This check runs after transfer. Bound the worker's own allocations
   * separately. In-process decoding and fetch limits are unaffected.
   */
  readonly maximumWorkerReplyBytes?: number;
  /**
   * §96 deadline for a whole load — transport **and** decode — in seconds
   * (§7a). Defaults to {@link DEFAULT_TIMEOUT_SECONDS}.
   *
   * On expiry the load rejects with `ASSET_LOAD_FAILED` and the entry is
   * evicted, so the caller is released and the key is retryable. The underlying
   * request is aborted too when the manager was given an
   * {@link AssetManagerOptions.abortController}, and left to drain when it was
   * not — the caller's promise settles identically either way.
   *
   * `Number.POSITIVE_INFINITY` disables it — and with it the need for a
   * {@link TimerLike}; anything else must be greater than zero.
   */
  readonly timeoutSeconds?: number;
  /**
   * The timer behind {@link AssetManagerOptions.timeoutSeconds}. Defaults to
   * `globalThis`, which satisfies {@link TimerLike} in every browser and in
   * Node.
   */
  readonly timer?: TimerLike;
  /**
   * The content hash implementation (§76). Defaults to SHA-256 over
   * `globalThis.crypto.subtle`, where the runtime has one.
   *
   * **Presence is the capability**, reported by
   * {@link AssetManager.canHashContent}: a manager without one loads exactly as
   * before, and refuses — loudly, at the call — any load that asked for a hash.
   * See `content-hash.ts` for the algorithm argument.
   */
  readonly digest?: DigestLike;
  /**
   * The UTF-8 decoder used for `text()` and `json()` on hashed responses and
   * worker replies. Defaults to `globalThis.TextDecoder`. Byte reads need none.
   */
  readonly decodeText?: TextDecodeLike;
  /**
   * Mints one Worker per `decodeInWorker` load (§76).
   *
   * **Presence is the capability**, reported by
   * {@link AssetManager.canDecodeInWorker}. Without it,
   * `{ decodeInWorker: true }` decodes in-process. It is a factory, not a
   * Worker: a Worker is single-use from this package's point of view, and
   * every decode gets its own (then `terminate`s it, when the fake has one).
   */
  readonly workerFactory?: () => WorkerLike;
  /** §76 record loads resolve handlers, then lowercase extension names. */
  readonly loaders?: {
    getHandler(url: string): AssetLoader<unknown> | null;
    get(name: string): AssetLoader<unknown> | undefined;
  };
  /**
   * Dev-server file watcher (§76 hot reload).
   *
   * **Presence is the capability**, reported by {@link AssetManager.canWatch}.
   * {@link AssetManager.watch} forwards to this function; without it, `watch`
   * throws `INVALID_APPLICATION_STATE` naming the injection point. The
   * host owns the protocol — this package never opens a socket.
   */
  readonly watch?: AssetWatchLike;
}

/** One cache slot: a pending or settled load, plus its reference count. */
interface CacheEntry {
  /** Shared cancellation while this entry still has a pending transport or decoder. */
  pending?: PendingAsset;
  /** The URL, kept for eviction and diagnostics. */
  readonly url: string;
  /**
   * The coalesced promise every `load` of this key returns. Assigned once,
   * immediately after the entry object is built (the entry has to exist before
   * the promise chain can close over it).
   */
  promise: Promise<unknown>;
  /** Live references: `+1` per `load`, `-1` per `release`. */
  refCount: number;
  /** Whether {@link value} has been assigned (a load may resolve `undefined`). */
  settled: boolean;
  /** The decoded asset, once settled. */
  value: unknown;
  /** Set when the entry was dropped from the cache before it settled. */
  evicted: boolean;
  /**
   * The content hash of the bytes this entry was built from, once computed
   * (§76). `undefined` when no caller asked for one — which is what makes a
   * later `expectedHash` on the same key a loud refusal rather than a silent
   * pass; see the module comment's rule 3.
   */
  hash: string | undefined;
  /**
   * Per-waiter progress callbacks for this load. A waiter that provided
   * {@link AssetLoadOptions.onProgress} is added here and removed when its
   * own promise settles, so a detached waiter cannot be called after abort.
   */
  readonly progress: Set<(event: AssetProgressEvent) => void>;
  /**
   * The most recent progress event, replayed to a waiter that joins mid-flight
   * or hits a settled slot. `undefined` until the first report.
   */
  lastProgress: AssetProgressEvent | undefined;
  /**
   * The hashes this load's waiters declared. While every waiter declared one,
   * bytes that match none of them are refused before the loader sees them.
   */
  readonly expectedHashes: Set<string>;
  /** Set once a waiter joins that takes the asset whatever it hashes to. */
  acceptsAnyHash: boolean;
}

/** Refusals raised before decoding, which each waiter restates for its own hash. */
const refusedBeforeDecoding = new WeakSet<object>();

function hashMismatch(
  url: string,
  loader: string,
  expectedHash: string,
  observedHash: string,
): FourError {
  return new FourError(
    "ASSET_LOAD_FAILED",
    `"${url}" hashes to ${observedHash}, not the declared ${expectedHash} (§79, §96).`,
    {
      context: {
        url,
        loader,
        reason: "hash-mismatch",
        expectedHash,
        observedHash,
      },
    },
  );
}

/**
 * The transport, with its signal type erased.
 *
 * The manager stores this rather than a `FetchLike<TSignal>` so that `TSignal`
 * stays out of the class's instance type; see the module comment's variance
 * measurement. `signal` is `unknown` here and is only ever the very value the
 * caller's own {@link AbortHandle} produced.
 */
type ErasedFetch = (url: string, signal: unknown) => Promise<FetchResponse>;

/** As {@link ErasedFetch}: an abort source with its signal type erased. */
type ErasedAbortController = () => AbortHandle<unknown>;

/** Whether `value` opts into explicit disposal (§83). */
function isDisposable(value: unknown): value is Disposable {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { dispose?: unknown }).dispose === "function"
  );
}

/**
 * Resolves the platform `fetch`, bound to the global object.
 *
 * Returns `undefined` — rather than throwing — when there is none, so a
 * manager constructed in a bare runtime is still usable via injection and only
 * complains if someone actually asks it to fetch.
 */
/**
 * Exported for `gltf.ts`, which needs the SAME default this manager already
 * makes (WP-11.2). Package-internal: it is not re-exported from `index.ts`,
 * because a consumer wanting a transport should pass one, not reach for our
 * resolver. Two copies of this decision would be the drift defect.
 */
export function resolveGlobalFetch<TSignal>(): FetchLike<TSignal> | undefined {
  const scope = globalThis as Partial<{ fetch: FetchLike<TSignal> }>;
  const globalFetch = scope.fetch;
  if (typeof globalFetch !== "function") {
    return undefined;
  }
  return (url: string, init?: FetchInit<TSignal>) =>
    globalFetch.call(scope, url, init);
}

/**
 * Wraps a caller's transport so the manager can call it without naming
 * `TSignal` — the erasure the module comment's variance measurement forces.
 *
 * A bare transport keeps its one-argument call when no options or signal are supplied.
 */
function eraseFetch<TSignal>(
  fetchImpl: FetchLike<TSignal>,
  requestOptions?: AssetManagerOptions<TSignal>["requestOptions"],
): ErasedFetch {
  return (url, signal) => {
    const options = requestOptions?.(url);
    if (signal !== undefined)
      return fetchImpl(url, { ...options, signal: signal as TSignal });
    return options ? fetchImpl(url, options) : fetchImpl(url);
  };
}

/**
 * Resolves the platform timer, bound to the global object.
 *
 * `undefined` — rather than a throw — when the host has no `setTimeout`, for
 * the same reason {@link resolveGlobalFetch} is lenient: a manager built in a
 * bare runtime stays constructible, and only a load that actually needs a
 * deadline complains.
 */
function resolveGlobalTimer(): TimerLike | undefined {
  const scope = globalThis as Partial<TimerLike>;
  const set = scope.setTimeout;
  const clear = scope.clearTimeout;
  if (typeof set !== "function" || typeof clear !== "function") {
    return undefined;
  }
  return {
    setTimeout: (callback: () => void, delayMilliseconds: number): unknown =>
      set.call(scope, callback, delayMilliseconds),
    clearTimeout: (handle: unknown): void => {
      clear.call(scope, handle);
    },
  };
}

/**
 * Validates a §96 limit as a positive number, `Infinity` included.
 *
 * `!(value > 0)` rather than `value <= 0`, so `NaN` — which compares false
 * against everything — is refused by the same branch as zero and negatives. A
 * bad limit is a programming error, so it is reported at construction, where
 * the mistake is, rather than at the first load.
 */
function positiveLimit(
  value: number | undefined,
  fallback: number,
  name: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (!(value > 0)) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `AssetManagerOptions.${name} must be greater than zero (or Number.POSITIVE_INFINITY to disable the limit); got ${String(value)}.`,
      { context: { limitName: name, found: value } },
    );
  }
  return value;
}

/**
 * Reads the worker's reply as bytes. Accepts an `ArrayBuffer`,
 * `{ buffer }`, `{ type: "decoded", buffer }`, or an echo of the outbound
 * `{ type: "decode", buffer }` so a test fake can post the message back
 * unchanged. `{ type: "error", message }` / `{ error }` refuse.
 */
function extractDecodedBuffer(data: unknown): ArrayBuffer {
  if (data instanceof ArrayBuffer) {
    return data;
  }
  if (typeof data === "object" && data !== null) {
    const rec = data as {
      type?: unknown;
      buffer?: unknown;
      error?: unknown;
      message?: unknown;
    };
    if (rec.type === "error" || typeof rec.error === "string") {
      const message =
        typeof rec.message === "string"
          ? rec.message
          : typeof rec.error === "string"
            ? rec.error
            : "worker decode failed";
      throw new Error(message);
    }
    if (rec.buffer instanceof ArrayBuffer) {
      return rec.buffer;
    }
  }
  throw new Error("worker posted an unrecognised decode result");
}

/**
 * Posts `buffer` to a freshly minted {@link WorkerLike} and waits for the
 * decoded bytes. `terminate`s the worker (when it has one) in every
 * outcome so a fake that counts lives can assert cleanup.
 */
function asError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

function decodeWithWorker(
  factory: () => WorkerLike,
  url: string,
  buffer: ArrayBuffer,
  pending: PendingAsset,
): Promise<ArrayBuffer> {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    let settled = false;
    let worker: WorkerLike;
    // A load that was abandoned while its bytes arrived starts no worker.
    if (pending.failure) {
      reject(pending.failure);
      return;
    }
    try {
      worker = factory();
    } catch (error) {
      reject(asError(error));
      return;
    }
    const finish = (fn: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      forget();
      try {
        worker.terminate?.();
      } catch {
        // A terminate that throws must not hide the decode outcome.
      }
      fn();
    };
    // A deadline or an abort ends the load without a message from the worker,
    // so the worker is stopped with it rather than left decoding.
    const forget = pending.defer(() => {
      finish(() => {
        reject(pending.failure ?? new Error("worker decode was abandoned"));
      });
    });
    worker.onmessage = (event: { data: unknown }): void => {
      try {
        const decoded = extractDecodedBuffer(event.data);
        finish(() => {
          resolve(decoded);
        });
      } catch (error) {
        finish(() => {
          reject(asError(error));
        });
      }
    };
    worker.onerror = (event: { message?: string }): void => {
      finish(() => {
        reject(new Error(event.message ?? "worker decode failed"));
      });
    };
    try {
      worker.postMessage({ type: "decode", url, buffer });
    } catch (error) {
      finish(() => {
        reject(asError(error));
      });
    }
  });
}

/**
 * Deduplicating, reference-counted asset cache (§76).
 *
 * See the module comment for cache identity, coalescing, failure, and disposal
 * semantics — they are the contract, not implementation detail.
 */
export class AssetManager<TSignal = never> implements Disposable {
  /**
   * Loader → URL → entry.
   *
   * Two levels because a cache key is an object *and* a string, which no single
   * `Map` expresses. Both levels are insertion-ordered (§1 rule 5), so
   * {@link clear} and {@link dispose} tear down in a defined order: entries in
   * reverse insertion order within a loader, loader groups in reverse
   * first-use order.
   */
  readonly #lifecycle?: AssetLoadingLifecycle;
  readonly #pending = new Set<PendingAsset>();
  readonly #streams = new Set<PendingAsset>();
  readonly #entries = new Map<AssetLoader<unknown>, Map<string, CacheEntry>>();

  readonly #fetch: ErasedFetch | undefined;
  #urlModifier?: (logicalUrl: string) => string;

  /** Mints one cancellation source per load; `undefined` disables the capability. */
  readonly #abortController: ErasedAbortController | undefined;

  /** §96 input-size limit in bytes; `Infinity` when the caller disabled it. */
  readonly #maximumBytes: number;
  readonly #maximumWorkerReplyBytes: number;
  readonly #workerReplyLimitName: "maximumBytes" | "maximumWorkerReplyBytes";

  /** §96 whole-load deadline in seconds; `Infinity` when disabled. */
  readonly #timeoutSeconds: number;

  /** Resolved once, so a host without `setTimeout` is diagnosed at load time. */
  readonly #timer: TimerLike | undefined;

  /** §76 content hashing; `undefined` on a runtime with no `crypto.subtle`. */
  readonly #digest: DigestLike | undefined;

  /** UTF-8 decoding for hashed text loads; resolved for the same reason. */
  readonly #decodeText: TextDecodeLike | undefined;

  /** Worker seam for `decodeInWorker`; `undefined` decodes in-process. */
  readonly #workerFactory: (() => WorkerLike) | undefined;

  /** Hot-reload seam; `undefined` makes {@link AssetManager.watch} throw. */
  readonly #watch: AssetWatchLike | undefined;
  readonly #loaders: AssetManagerOptions<TSignal>["loaders"];
  readonly #records = new WeakMap<object, readonly Disposable[]>();

  /**
   * Parent URL → child URLs, insertion-ordered (§76 dependency graphs).
   * Independent of the cache: an edge survives eviction so a later
   * {@link AssetManager.loadWithDependencies} still knows the children.
   */
  readonly #dependencies = new AssetDependencies();

  #disposed = false;

  constructor(options?: AssetManagerOptions<TSignal>) {
    this.#lifecycle = options?.lifecycle;
    const transport = options?.fetch ?? resolveGlobalFetch<TSignal>();
    this.#fetch =
      transport === undefined
        ? undefined
        : eraseFetch(transport, options?.requestOptions);
    // Assignable without a cast: `signal` is a covariant position, so an
    // `AbortHandle<TSignal>` is an `AbortHandle<unknown>`.
    this.#abortController = options?.abortController;
    this.#maximumBytes = positiveLimit(
      options?.maximumBytes,
      DEFAULT_MAXIMUM_BYTES,
      "maximumBytes",
    );
    this.#maximumWorkerReplyBytes = positiveLimit(
      options?.maximumWorkerReplyBytes,
      this.#maximumBytes,
      "maximumWorkerReplyBytes",
    );
    // Existing callers use limitName to identify which setting to adjust.
    this.#workerReplyLimitName =
      options?.maximumWorkerReplyBytes === undefined
        ? "maximumBytes"
        : "maximumWorkerReplyBytes";
    this.#timeoutSeconds = positiveLimit(
      options?.timeoutSeconds,
      DEFAULT_TIMEOUT_SECONDS,
      "timeoutSeconds",
    );
    this.#timer = options?.timer ?? resolveGlobalTimer();
    this.#digest = options?.digest ?? resolveGlobalDigest();
    this.#decodeText = options?.decodeText ?? resolveGlobalTextDecoder();
    this.#workerFactory = options?.workerFactory;
    this.#watch = options?.watch;
    this.#loaders = options?.loaders;
  }

  /** The effective §96 input-size limit in bytes (diagnostics and tests). */
  get maximumBytes(): number {
    return this.#maximumBytes;
  }

  /** The effective §96 worker reply limit in bytes. */
  get maximumWorkerReplyBytes(): number {
    return this.#maximumWorkerReplyBytes;
  }

  /** The effective §96 load deadline in seconds (diagnostics and tests). */
  get timeoutSeconds(): number {
    return this.#timeoutSeconds;
  }

  /**
   * Whether cancelling a load also cancels its request — that is, whether an
   * {@link AssetManagerOptions.abortController} was injected (§76).
   *
   * Presence is the capability: {@link AssetManager.load}'s `signal` behaves the
   * same either way, so this is the honest answer to "did the socket actually
   * close?", not a switch that changes the API.
   */
  get canAbortTransport(): boolean {
    return this.#abortController !== undefined;
  }

  /**
   * Whether this manager can compute content hashes (§76) — that is, whether an
   * {@link AssetManagerOptions.digest} was injected or the runtime supplied one
   * (`crypto.subtle`, absent in an insecure browser context).
   *
   * Presence is the capability, exactly as {@link canAbortTransport} is. The
   * difference is what a missing one does: cancellation degrades quietly to
   * promise-level semantics, while a hash that cannot be computed **refuses**,
   * because a verification that silently passes is worse than none.
   */
  get canHashContent(): boolean {
    return this.#digest !== undefined;
  }

  /**
   * Whether `{ decodeInWorker: true }` will post bytes to a Worker — that
   * is, whether an {@link AssetManagerOptions.workerFactory} was injected.
   */
  get canDecodeInWorker(): boolean {
    return this.#workerFactory !== undefined;
  }

  /**
   * Whether {@link AssetManager.watch} will subscribe — that is, whether
   * an {@link AssetManagerOptions.watch} was injected.
   */
  get canWatch(): boolean {
    return this.#watch !== undefined;
  }

  /** Number of cache slots, pending loads included. */
  get size(): number {
    let total = 0;
    for (const byUrl of this.#entries.values()) {
      total += byUrl.size;
    }
    return total;
  }

  /** Whether {@link dispose} has been called. */
  get isDisposed(): boolean {
    return this.#disposed;
  }

  /** Resolves a logical asset URL for a new transport request. */
  resolveURL(logicalUrl: string): string {
    return this.#urlModifier ? this.#urlModifier(logicalUrl) : logicalUrl;
  }

  /** Rewrites future fetches and raw streams. Cache ownership remains keyed by the logical URL and loader. */
  setURLModifier(modifier?: (logicalUrl: string) => string): this {
    this.#urlModifier = modifier;
    return this;
  }

  /** Cancels current pending loads and active raw streams. Settled references and future requests remain usable. */
  abort(): this {
    const pending = [...this.#pending, ...this.#streams];
    this.#pending.clear();
    // A host's abort handle that throws must not leave the other loads running.
    const failures: unknown[] = [];
    for (const operation of pending) {
      try {
        operation.abort();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw failures[0];
    return this;
  }

  /**
   * Loads `url` through `loader`, or joins the load already in flight for that
   * pair, or returns the cached asset.
   *
   * Increments the reference count by one in all three cases; pair every call
   * with one {@link release}. A rejection leaves nothing cached, so the same
   * call retries.
   *
   * `options.signal` cancels **this** call (§76): the promise rejects, the
   * reference it took is handed back — so an aborted load must not be released —
   * and the request is abandoned once no waiter is left. See the module
   * comment's three cancellation rules.
   *
   * @throws FourError `INVALID_APPLICATION_STATE` if the manager is disposed,
   *   or if it has no `fetch` (none injected and no global one) and would have
   *   had to perform IO.
   * @throws FourError `ASSET_LOAD_FAILED` (asynchronously) on transport
   *   failure, a non-`ok` response, a loader that could not decode, or
   *   cancellation (`context.reason === "aborted"`).
   */
  load<T>(
    url: string,
    loader: AssetLoader<T>,
    options?: AssetLoadOptions,
  ): Promise<T>;

  /**
   * Load named URLs with an optional shared cancellation signal. An abort
   * releases this batch's acquisitions, including aliases, without disturbing
   * independent waiters. Release a successful result once with releaseRecord.
   */
  load<K extends string>(
    urls: Readonly<Record<K, string>>,
    options?: Pick<AssetLoadOptions, "signal">,
  ): Promise<Readonly<Record<K, unknown>>>;
  load<T>(
    url: string | Readonly<Record<string, string>>,
    loader?: AssetLoader<T> | Pick<AssetLoadOptions, "signal">,
    options?: AssetLoadOptions,
  ): Promise<T | Readonly<Record<string, unknown>>> {
    if (typeof url !== "string")
      return this.#loadRecord(
        url,
        loader && "signal" in loader ? loader.signal : undefined,
      );
    if (!loader || !("load" in loader))
      throw new TypeError("Loading a single URL requires a loader.");
    return this.#load(url, loader, options);
  }

  /** Capture the exact slot before any application callback can clear or replace it. */
  async #acquire<T>(
    url: string,
    loader: AssetLoader<T>,
    options?: AssetLoadOptions,
  ): Promise<Disposable & { value: T }> {
    let slot: CacheEntry | undefined;
    const value = await this.#load(url, loader, options, (entry) => {
      slot = entry;
    });
    return {
      value,
      dispose: () => {
        if (slot && this.#entries.get(loader)?.get(url) === slot)
          this.release(url, loader);
      },
    };
  }

  #load<T>(
    url: string,
    loader: AssetLoader<T>,
    options?: AssetLoadOptions,
    acquired?: (entry: CacheEntry) => void,
  ): Promise<T> {
    if (this.#disposed) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot load "${url}": this AssetManager has been disposed.`,
        { context: { url, loader: loader.name } },
      );
    }

    // A signal that has already fired is answered before the cache is even
    // consulted: no entry, no fetch, no reference to give back. Asynchronously,
    // because "the caller changed its mind" is an outcome of the load, not a
    // programming error like a disposed manager.
    const signal = options?.signal;
    if (signal?.aborted === true) {
      return Promise.reject(abortFailure(url, loader.name));
    }

    // Hashing is a capability, and asking for one this manager cannot compute is
    // a programming error about *wiring*, so it is diagnosed exactly as a
    // missing `fetch` is: synchronously, at the call, naming the way out.
    const expectedHash = options?.expectedHash;
    const wantHash =
      options?.hashContent === true || expectedHash !== undefined;
    const digest = this.#digest;
    if (wantHash && digest === undefined) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot hash "${url}": this AssetManager has no digest. Pass ` +
          `{ digest } to the constructor — this runtime has no crypto.subtle ` +
          `(an insecure browser context, or Node older than 19).`,
        { context: { url, loader: loader.name } },
      );
    }

    const byUrl = this.#groupFor(loader);
    const existing = byUrl.get(url);
    if (existing !== undefined) {
      // In-flight coalescing is the API. A second load of a *settled* slot
      // is §83's "duplicate asset loads": another reference on an asset
      // that already decoded. Once per (url, loader name).
      if (DEV && existing.settled) {
        devWarnOnce(
          `asset-dup:${url}:${loader.name}`,
          `Asset "${url}" (${loader.name}) is already cached; this load takes another reference (§83). Pair every load with one release.`,
        );
      }
      existing.refCount += 1;
      if (expectedHash === undefined) existing.acceptsAnyHash = true;
      else existing.expectedHashes.add(expectedHash);
      acquired?.(existing);
      const joined = existing.promise as Promise<T>;
      const guarded =
        signal === undefined
          ? joined
          : this.#withAbort(joined, existing, url, loader, signal);
      // Verification wraps *outside* the abort guard on purpose: an aborted
      // waiter has already handed its reference back, and a verification that
      // ran afterwards would hand back a second one.
      const verified = wantHash
        ? this.#verified(guarded, existing, url, loader, expectedHash)
        : guarded;
      return this.#withProgress(verified, existing, options?.onProgress);
    }

    const fetchImpl = this.#requireTransport(url, loader.name, "load");

    // The entry must exist before the first `await` inside `#run`, so that a
    // second synchronous `load` of the same key coalesces onto this promise.
    // `promise` is patched in below: the handlers close over `entry`, so the
    // object has to be built first. It is never observable unset — nothing can
    // read the cache between these two statements, because `byUrl.set` is last.
    const handle = this.#abortController?.();
    const sink: HashSink = { hash: undefined };
    const entry: CacheEntry = {
      url,
      promise: Promise.resolve(),
      refCount: 1,
      settled: false,
      value: undefined,
      evicted: false,
      hash: undefined,
      progress: new Set(),
      lastProgress: undefined,
      expectedHashes: new Set(expectedHash === undefined ? [] : [expectedHash]),
      acceptsAnyHash: expectedHash === undefined,
    };
    const pending = new PendingAsset(url, loader.name, () => {
      entry.evicted = true;
      this.#evict(loader, url, entry);
      handle?.abort();
    });
    acquired?.(entry);
    entry.pending = pending;
    this.#pending.add(pending);
    pending.start(this.#timer, this.#timeoutSeconds);
    const work = pending
      .wait(
        this.#run(
          fetchImpl,
          url,
          loader,
          handle?.signal,
          wantHash ? digest : undefined,
          sink,
          entry,
          options?.decodeInWorker === true,
          pending,
        ),
        disposeValue,
      )
      .then(
        (value): T => {
          pending.finish();
          entry.pending = undefined;
          this.#pending.delete(pending);
          if (pending.failure) {
            disposeValue(value);
            throw pending.failure;
          }
          entry.settled = true;
          entry.value = value;
          entry.hash = sink.hash;
          // Released (or cleared) while the fetch was in flight: honour the
          // release now that there is something to dispose.
          if (entry.refCount <= 0 || entry.evicted) {
            this.#evict(loader, url, entry);
            disposeValue(value);
          }
          return value;
        },
        (error: unknown): never => {
          pending.finish();
          entry.pending = undefined;
          this.#pending.delete(pending);
          // Failures are never cached (§76 "retries").
          this.#evict(loader, url, entry);
          throw error;
        },
      );
    const promise = this.#lifecycle
      ? work.then(
          (value) => {
            finish?.();
            return value;
          },
          (error) => {
            finish?.(true);
            throw error;
          },
        )
      : work;
    entry.promise = promise;
    if (!entry.evicted) byUrl.set(url, entry);
    const guarded =
      signal === undefined
        ? promise
        : this.#withAbort(promise, entry, url, loader, signal);
    const verified = wantHash
      ? this.#verified(guarded, entry, url, loader, expectedHash)
      : guarded;
    const result = this.#withProgress(verified, entry, options?.onProgress);
    const finish = this.#lifecycle?.start(url);
    return result;
  }

  /**
   * The cached asset for (`url`, `loader`), or `undefined` if it is absent or
   * still loading. Does **not** change the reference count.
   */
  get<T>(url: string, loader: AssetLoader<T>): T | undefined {
    const entry = this.#entries.get(loader)?.get(url);
    return entry?.settled === true ? (entry.value as T) : undefined;
  }

  /**
   * Whether a *settled* asset is cached for (`url`, `loader`). A load still in
   * flight is `false` here — it coalesces, but there is nothing to hand out.
   */
  has(url: string, loader: AssetLoader<unknown>): boolean {
    const entry = this.#entries.get(loader)?.get(url);
    return entry?.settled === true;
  }

  /**
   * The live reference count for (`url`, `loader`), or `0` when there is no
   * entry. Diagnostics and tests; the manager never needs it.
   */
  refCount(url: string, loader: AssetLoader<unknown>): number {
    return this.#entries.get(loader)?.get(url)?.refCount ?? 0;
  }

  /**
   * The content hash recorded for (`url`, `loader`) (§76), or `undefined` when
   * the entry is absent, still loading, or was loaded without
   * {@link AssetLoadOptions.hashContent}.
   *
   * This is the value §79's manifest records beside the URL. Like {@link get} it
   * is a peek: it never changes the reference count and never triggers a load.
   */
  contentHash(url: string, loader: AssetLoader<unknown>): string | undefined {
    const entry = this.#entries.get(loader)?.get(url);
    return entry?.settled === true ? entry.hash : undefined;
  }

  /**
   * Records a parent→child edge for {@link loadWithDependencies} /
   * {@link loadGraph} (§76). Duplicate edges are ignored. A self-edge is
   * a programming error and throws `INVALID_APPLICATION_STATE`.
   */
  registerDependency(parentUrl: string, childUrl: string): void {
    this.#assertUsable("register a dependency");
    this.#dependencies.register(parentUrl, childUrl);
  }

  /**
   * Drops one recorded edge. Unknown pairs are a no-op.
   *
   * @returns `true` if an edge was removed.
   */
  unregisterDependency(parentUrl: string, childUrl: string): boolean {
    return this.#dependencies.unregister(parentUrl, childUrl);
  }

  /**
   * The recorded children of `url`, in registration order. A URL with no
   * edges returns an empty array — never `undefined`.
   */
  dependenciesOf(url: string): readonly string[] {
    return this.#dependencies.children(url);
  }

  /**
   * Loads registered children first, then `url` (§76).
   *
   * Children use {@link AssetGraphLoadOptions.dependencyLoader} when one is
   * given, otherwise `loader`. After the parent settles, any
   * `{ dependencies: string[] }` on the result are registered and loaded
   * too. Cycles refuse with `ASSET_LOAD_FAILED` /
   * `context.reason === "dependency-cycle"`.
   *
   * Each URL takes one `load` reference; the caller releases the parent
   * (and any child it intends to drop) itself.
   */
  loadWithDependencies<T>(
    url: string,
    loader: AssetLoader<T>,
    options?: AssetGraphLoadOptions,
  ): Promise<T> {
    return this.loadGraph(url, loader, options).then((graph) => graph.root);
  }

  /**
   * Loads `rootUrl` and walks declared + registered dependencies (§76).
   *
   * @returns The root asset and a map of every URL the walk loaded (root
   *   included). Each map entry holds one reference. A failed walk releases
   *   its acquisitions and discards newly discovered edges.
   */
  async loadGraph<T>(
    rootUrl: string,
    loader: AssetLoader<T>,
    options?: AssetGraphLoadOptions,
  ): Promise<AssetGraph<T>> {
    this.#assertUsable("load a dependency graph");
    const childLoader = options?.dependencyLoader ?? loader;
    return this.#dependencies.load(
      rootUrl,
      () => this.#acquire(rootUrl, loader, options),
      (url) => this.#acquire(url, childLoader, options),
      () => {
        this.#assertUsable("load a dependency graph");
        if (options?.signal?.aborted) throw abortFailure(rootUrl, loader.name);
      },
      options?.maximumAssets,
    );
  }

  /**
   * Yields the response body as `Uint8Array` chunks (§76 streaming).
   *
   * Uses `body.getReader` when the transport exposes one; otherwise yields
   * the whole `arrayBuffer()` once. Does **not** touch the cache or take a
   * reference — it is a raw read, and the caller is the only consumer.
   *
   * Honours {@link AssetManagerOptions.maximumBytes}, the §96 deadline, and
   * `options.signal` with the same codes as {@link load}.
   */
  stream(
    url: string,
    options?: Pick<AssetLoadOptions, "signal">,
  ): AsyncIterable<Uint8Array> {
    this.#assertUsable("stream");
    return this.#stream(
      url,
      options,
      this.#requireTransport(url, "stream", "stream"),
    );
  }

  #requireTransport(
    url: string,
    loader: string,
    action: "load" | "stream",
  ): ErasedFetch {
    const fetchImpl = this.#fetch;
    if (fetchImpl === undefined) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot ${action} "${url}": no fetch implementation. Pass { fetch } to the ` +
          `AssetManager constructor — this runtime has no global fetch.`,
        { context: { url, loader } },
      );
    }

    // §96's deadline needs a timer. Missing one is diagnosed exactly like a
    // missing fetch — loudly, at the first load that would have needed it,
    // naming both ways out — rather than by silently dropping the limit.
    const timer = this.#timer;
    if (timer === undefined && Number.isFinite(this.#timeoutSeconds)) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot ${action} "${url}": timeoutSeconds is ${String(this.#timeoutSeconds)} ` +
          `but this runtime has no setTimeout. Pass { timer } to the AssetManager ` +
          `constructor, or { timeoutSeconds: Number.POSITIVE_INFINITY } to drop the §96 deadline.`,
        { context: { url, loader, limitName: "timeoutSeconds" } },
      );
    }

    return fetchImpl;
  }

  /**
   * Subscribes to changes for `url` through the injected
   * {@link AssetManagerOptions.watch} (§76 hot reload).
   *
   * @returns An unsubscriber. Calling it twice is a no-op.
   * @throws FourError `INVALID_APPLICATION_STATE` if no `watch` was
   *   injected, or if the manager is disposed.
   */
  watch(url: string, listener: (url: string) => void): () => void {
    this.#assertUsable("watch");
    const injected = this.#watch;
    if (injected === undefined) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot watch "${url}": this AssetManager has no watch. Pass ` +
          `{ watch } to the constructor — a dev-server file watcher. ` +
          `There is no built-in websocket protocol.`,
        { context: { url } },
      );
    }
    return injected(url, listener);
  }

  /**
   * Drops one reference. On the last one the entry is evicted and a
   * `Disposable` asset is disposed (§83).
   *
   * @returns `true` if this call released the last reference (for a load still
   *   in flight, disposal then happens when it settles), `false` if references
   *   remain or there was no entry.
   */
  release(url: string, loader: AssetLoader<unknown>): boolean {
    const entry = this.#entries.get(loader)?.get(url);
    if (entry === undefined) {
      return false;
    }
    entry.refCount -= 1;
    if (entry.refCount > 0) {
      return false;
    }
    if (entry.settled) {
      this.#evict(loader, url, entry);
      disposeValue(entry.value);
    }
    // Otherwise the load is still running: `load`'s success handler evicts and
    // disposes it, because there is nothing to dispose yet. The request is
    // deliberately *not* aborted here — see the module comment's rule 3,
    // "`release` is not `abort`".
    return true;
  }

  /** Release each acquired reference, even when handlers have since changed. */
  releaseRecord(record: object): boolean {
    const refs = this.#records.get(record);
    if (!refs) return false;
    this.#records.delete(record);
    disposeAll(refs);
    return true;
  }

  async #loadRecord(
    urls: Readonly<Record<string, string>>,
    signal?: AbortSignalLike,
  ): Promise<Readonly<Record<string, unknown>>> {
    if (this.#disposed || !this.#loaders)
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Named loads require a live AssetManager with a loader registry.",
      );
    if (signal?.aborted) throw abortFailure("record", "record");
    const registry = this.#loaders;
    // Resolve the entire plan before starting I/O. Never derive an import from a URL.
    const plan = Object.entries(urls).map(([name, url]) => {
      const extension = /\.([^./]+)$/
        .exec(url.split(/[?#]/, 1)[0] ?? "")?.[1]
        ?.toLowerCase();
      const loader =
        registry.getHandler(url) ?? (extension && registry.get(extension));
      if (!loader)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          `No loader registered for ${url}.`,
        );
      return { name, url, loader };
    });
    const results = await Promise.allSettled(
      plan.map(({ url, loader }) =>
        this.#acquire(url, loader, signal ? { signal } : undefined),
      ),
    );
    const refs: Disposable[] = [];
    const values: [string, unknown][] = [];
    for (const [index, result] of results.entries()) {
      if (result.status === "fulfilled") {
        const entry = plan[index];
        if (!entry) continue;
        values.push([entry.name, result.value.value]);
        refs.push(result.value);
      }
    }
    const failure = results.find((result) => result.status === "rejected");
    // Even cache hits may have fulfilled before an abort in the same turn.
    if (failure || this.#disposed || signal?.aborted) {
      disposeAll(refs);
      if (failure) throw failure.reason;
      if (signal?.aborted) throw abortFailure("record", "record");
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        "Manager disposed during named load.",
      );
    }
    const record = Object.freeze(Object.fromEntries(values));
    this.#records.set(record, refs);
    return record;
  }

  /**
   * Evicts every entry regardless of reference count, disposing the disposable
   * ones in reverse insertion order (`disposeAll`, §83). Pending loads are
   * marked so they dispose on settle instead of re-entering the cache.
   *
   * If any `dispose()` throws, every remaining asset is still disposed and the
   * first failure is rethrown — `disposeAll`'s contract.
   */
  clear(): void {
    const disposables: Disposable[] = [];
    for (const byUrl of this.#entries.values()) {
      for (const entry of byUrl.values()) {
        if (entry.settled) {
          if (isDisposable(entry.value)) {
            disposables.push(entry.value);
          }
        } else {
          entry.evicted = true;
        }
      }
    }
    this.#entries.clear();
    disposeAll(disposables);
  }

  /**
   * Aborts active raw streams, clears the cache and refuses further loads.
   * Pending cache entries retain the disposal behavior of {@link clear}. Queries
   * ({@link get}, {@link has}, {@link refCount}, {@link release}) stay callable
   * and answer as they would for an empty cache, so teardown order between an
   * owner and its assets cannot turn into a crash.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const stream of this.#streams) stream.abort();
    this.#dependencies.clear();
    this.clear();
  }

  #assertUsable(action: string): void {
    if (this.#disposed) {
      throw new FourError(
        "INVALID_APPLICATION_STATE",
        `Cannot ${action}: this AssetManager has been disposed.`,
      );
    }
  }

  /**
   * Attaches one waiter's `onProgress` to `entry` for the life of `work`.
   *
   * A late joiner is replayed `lastProgress` so it does not start from a
   * silent zero after the first bytes have already been read. The listener
   * is removed when `work` settles so an aborted waiter cannot be called
   * after it has handed its reference back.
   */
  #withProgress<T>(
    work: Promise<T>,
    entry: CacheEntry,
    onProgress: ((event: AssetProgressEvent) => void) | undefined,
  ): Promise<T> {
    if (onProgress === undefined) {
      return work;
    }
    entry.progress.add(onProgress);
    if (entry.lastProgress !== undefined) {
      try {
        onProgress(entry.lastProgress);
      } catch {
        // A throwing listener is isolated from the load and from siblings.
      }
    }
    return work.finally(() => {
      entry.progress.delete(onProgress);
    });
  }

  /** Fan-out one event to every waiter still subscribed on `entry`. */
  #emitProgress(entry: CacheEntry, event: AssetProgressEvent): void {
    entry.lastProgress = event;
    for (const listener of entry.progress) {
      try {
        listener(event);
      } catch {
        // Isolated: one bad callback must not fail the load or silence others.
      }
    }
  }

  async *#stream(
    url: string,
    options: Pick<AssetLoadOptions, "signal"> | undefined,
    fetchImpl: ErasedFetch,
  ): AsyncGenerator<Uint8Array> {
    const signal = options?.signal;
    this.#assertUsable("stream");
    if (signal?.aborted) throw abortFailure(url, "stream");
    const handle = this.#abortController?.();
    let body: AsyncGenerator<Uint8Array> | undefined;
    let finish: ((failed?: boolean) => void) | undefined;
    const cleanup = (failed: boolean): void => {
      if (this.#streams.delete(pending)) {
        pending.finish();
        signal?.removeEventListener("abort", onAbort);
      }
      finish?.(failed);
    };
    const pending = new PendingAsset(url, "stream", () => {
      // A consumer can stop requesting chunks without returning the iterator.
      void body?.return(undefined).catch(() => undefined);
      cleanup(true);
      handle?.abort();
    });
    const onAbort = () => pending.abort();
    this.#streams.add(pending);
    let failed = false;
    try {
      signal?.addEventListener("abort", onAbort);
      finish = this.#lifecycle?.start(url);
      pending.throwIfAborted();
      pending.start(this.#timer, this.#timeoutSeconds);
      const { response } = await pending.wait(
        fetchAssetResponse(
          () => fetchImpl(this.resolveURL(url), handle?.signal),
          pending,
          this.#maximumBytes,
          true,
        ),
      );
      pending.throwIfAborted();
      body = iterateBody(response, pending);
      for await (const chunk of body) {
        pending.throwIfAborted();
        yield chunk;
        pending.throwIfAborted();
      }
      pending.throwIfAborted();
    } catch (error) {
      failed = true;
      throw assetLoadFailure(
        `Reading "${url}" failed.`,
        { url, loader: "stream" },
        error,
      );
    } finally {
      cleanup(failed);
    }
  }

  #groupFor(loader: AssetLoader<unknown>): Map<string, CacheEntry> {
    const existing = this.#entries.get(loader);
    if (existing !== undefined) {
      return existing;
    }
    const created = new Map<string, CacheEntry>();
    this.#entries.set(loader, created);
    return created;
  }

  /**
   * Removes (`url`, `loader`) **only if** the cached entry is still `entry`.
   *
   * The identity check is not paranoia: a `clear()` during an in-flight load,
   * followed by a fresh `load` of the same key, puts a *different* entry in
   * that slot before the first one's handlers run. Without the check the old
   * load's completion would evict the new load.
   */
  #evict(loader: AssetLoader<unknown>, url: string, entry: CacheEntry): void {
    const byUrl = this.#entries.get(loader);
    if (byUrl === undefined || byUrl.get(url) !== entry) {
      return;
    }
    byUrl.delete(url);
    if (byUrl.size === 0) {
      this.#entries.delete(loader);
    }
  }

  /**
   * One waiter's view of `shared`, cancellable by its own signal (§76).
   *
   * A separate promise per waiter is what makes rule 2 possible: rejecting the
   * caller that aborted must not disturb the callers that did not, and they all
   * hold the one coalesced `shared`. The `done` latch makes the two outcomes
   * exclusive in both orders — including the genuine race where a signal fires
   * synchronously after the load resolved but before this waiter's microtask
   * runs, which resolves as an abort because that is the order the caller
   * observed.
   *
   * `shared`'s own rejection is consumed by the handler installed here, so a
   * waiter that aborts first never leaves an unhandled rejection behind.
   */
  #withAbort<T>(
    shared: Promise<T>,
    entry: CacheEntry,
    url: string,
    loader: AssetLoader<unknown>,
    signal: AbortSignalLike,
  ): Promise<T> {
    let done = false;
    // Definite assignment: the executor below runs synchronously, before
    // anything can call `onAbort`.
    let rejectAborted!: (reason: FourError) => void;
    const finish = (): boolean => {
      if (done) {
        return false;
      }
      done = true;
      signal.removeEventListener("abort", onAbort);
      return true;
    };
    const onAbort = (): void => {
      if (!finish()) {
        return;
      }
      this.#detach(entry, url, loader);
      rejectAborted(abortFailure(url, loader.name));
    };
    const aborted = new Promise<never>((_resolve, reject) => {
      rejectAborted = reject;
    });
    signal.addEventListener("abort", onAbort);
    // A race, exactly as the deadline is: this promise can only ever reject
    // with the abort above, and `shared`'s own outcome passes through
    // untouched — including its error, which is rethrown rather than
    // reclassified.
    return Promise.race([
      shared.then(
        (value): T => {
          finish();
          return value;
        },
        (error: unknown): never => {
          finish();
          throw error;
        },
      ),
      aborted,
    ]);
  }

  /**
   * One waiter's content-hash check over a shared load (§76, §79).
   *
   * Per waiter, not per load — see the module comment's rule 2: the load
   * computes one hash, and each caller compares it with the expectation it
   * brought. A failed check rejects only this caller and hands its reference
   * back through {@link #detach}, exactly as an abort does, because a caller
   * that refused the bytes is not holding the asset.
   *
   * Two failures, and both are refusals rather than passes (rule 3): the hash
   * differs from `expectedHash`, or there is no hash at all — which happens when
   * this call joined a load that nobody asked to hash, and is reported as such
   * rather than being silently accepted.
   */
  #verified<T>(
    shared: Promise<T>,
    entry: CacheEntry,
    url: string,
    loader: AssetLoader<unknown>,
    expectedHash: string | undefined,
  ): Promise<T> {
    return shared.then(
      (value: T): T => {
        const observedHash = entry.hash;
        if (observedHash === undefined) {
          this.#detach(entry, url, loader);
          throw new FourError(
            "ASSET_LOAD_FAILED",
            `Cannot verify "${url}": no content hash was computed — the load this ` +
              `call joined was not hashing, or loader "${loader.name}" never read ` +
              `the body. Load a key with { hashContent: true } consistently, or ` +
              `release it before verifying it.`,
            {
              context: {
                url,
                loader: loader.name,
                reason: "hash-unavailable",
                expectedHash,
              },
            },
          );
        }
        if (expectedHash !== undefined && observedHash !== expectedHash) {
          this.#detach(entry, url, loader);
          throw hashMismatch(url, loader.name, expectedHash, observedHash);
        }
        return value;
      },
      (error: unknown): never => {
        // The load was refused for every waiter at once; each is told of the
        // hash it declared itself.
        if (
          expectedHash !== undefined &&
          error instanceof FourError &&
          refusedBeforeDecoding.has(error)
        )
          throw hashMismatch(
            url,
            loader.name,
            expectedHash,
            String(error.context?.["observedHash"]),
          );
        throw error;
      },
    );
  }

  /**
   * Hands back the one reference an aborted `load` took (§76 rule 1).
   *
   * Deliberately not {@link AssetManager.release}: that resolves the key through
   * the cache, and this waiter's reference belongs to `entry` — which a `clear()`
   * plus a fresh `load` may already have replaced in that slot. The refcount it
   * decrements is therefore always the one it incremented.
   *
   * Reaching zero on a **pending** entry is the only case that differs from
   * `release`, and it is rule 3's other half: nobody is waiting for these bytes
   * any more, so the slot is freed at once — leaving it would let the next
   * `load` coalesce onto a load that is about to be abandoned — and the request
   * is aborted when the manager can. `evicted` is still set, so a response that
   * beats the abort is disposed rather than cached.
   */
  #detach(entry: CacheEntry, url: string, loader: AssetLoader<unknown>): void {
    entry.refCount -= 1;
    if (entry.refCount > 0) {
      return;
    }
    if (entry.settled) {
      this.#evict(loader, url, entry);
      disposeValue(entry.value);
      return;
    }
    entry.evicted = true;
    this.#evict(loader, url, entry);
    entry.pending?.abort();
  }

  /** Fetch, status-check, decode — every failure normalized to `FourError`. */
  async #run<T>(
    fetchImpl: ErasedFetch,
    url: string,
    loader: AssetLoader<T>,
    signal: unknown,
    digest: DigestLike | undefined,
    sink: HashSink,
    entry: CacheEntry,
    decodeInWorker: boolean,
    pending: PendingAsset,
  ): Promise<T> {
    const factory = this.#workerFactory;
    const useWorker = decodeInWorker && factory !== undefined;
    // Hashing and worker decoding consume the body before calling the loader.
    const loadStream =
      !useWorker && !digest ? loader.loadStream?.bind(loader) : undefined;
    const fetched = await fetchAssetResponse(
      () => fetchImpl(this.resolveURL(url), signal),
      pending,
      this.#maximumBytes,
      loadStream !== undefined,
    );
    const { total } = fetched;
    let response = fetched.response;
    const report = (event: AssetProgressEvent): void => {
      this.#emitProgress(entry, event);
    };
    // Progress wraps *before* hashing so a hashed load still reports as
    // the (single) body read happens. The waiter is subscribed before this
    // await returns — `load` attaches `onProgress` in the same turn.
    if (entry.progress.size > 0 && !loadStream) {
      response = progressingResponse(response, url, total, report);
    }

    // Hashing wraps *inside* the §96 bound: the bytes hashed are the bytes the
    // loader is allowed to see, so an over-budget body is refused before a
    // digest is ever computed over it.
    if (digest !== undefined) {
      response = hashingResponse(
        response,
        digest,
        this.#decodeText,
        sink,
        () =>
          new FourError(
            "ASSET_LOAD_FAILED",
            `Cannot hash "${url}": loader "${loader.name}" reads the body as ` +
              `text and this runtime has no TextDecoder. Pass { decodeText } to ` +
              `the AssetManager constructor.`,
            {
              context: { url, loader: loader.name, reason: "hash-unavailable" },
            },
          ),
      );
    }

    // While every waiter declared a hash, the bytes are read and compared
    // here: a file that matches none of them reaches neither the loader nor
    // the requests a loader makes for what the file names.
    if (digest !== undefined && !entry.acceptsAnyHash) {
      try {
        await response.arrayBuffer();
      } catch (error) {
        throw assetLoadFailure(
          `Loader "${loader.name}" failed to decode "${url}".`,
          { url, loader: loader.name, status: response.status },
          error,
        );
      }
      const observed = sink.hash;
      if (
        observed !== undefined &&
        !entry.acceptsAnyHash &&
        !entry.expectedHashes.has(observed)
      ) {
        const [declared] = entry.expectedHashes;
        const refusal = hashMismatch(url, loader.name, declared, observed);
        refusedBeforeDecoding.add(refusal);
        throw refusal;
      }
      response = readResponse(response);
    }

    // Worker decoding consumes the (already hashed, already bounded) body
    // and hands the loader a synthetic response over the decoded bytes.
    // No factory → in-process, exactly as before this seam existed.
    if (useWorker) {
      try {
        const bytes = await response.arrayBuffer();
        const decoded = await decodeWithWorker(factory, url, bytes, pending);
        const limit = this.#maximumWorkerReplyBytes;
        if (decoded.byteLength > limit)
          throw new FourError(
            "ASSET_LOAD_FAILED",
            `The worker's reply for "${url}" is ${String(decoded.byteLength)} bytes, over the ${String(limit)}-byte limit (§96).`,
            {
              context: {
                url,
                loader: loader.name,
                status: response.status,
                limitName: this.#workerReplyLimitName,
                limit,
                observed: decoded.byteLength,
              },
            },
          );
        response = responseFromBytes(decoded, response, this.#decodeText);
      } catch (error) {
        throw assetLoadFailure(
          `Worker decode failed for "${url}".`,
          { url, loader: loader.name, status: response.status },
          error,
        );
      }
    }

    try {
      if (loadStream) {
        const chunks = this.#progressingChunks(response, url, total, report);
        return await loadStream(chunks, url);
      }
      const value = await loader.load(
        response,
        url,
        signal === undefined ? undefined : { signal },
      );
      if (entry.lastProgress === undefined) {
        report({ loaded: total ?? 0, total, url });
      }
      return value;
    } catch (error) {
      throw assetLoadFailure(
        `Loader "${loader.name}" failed to decode "${url}".`,
        { url, loader: loader.name, status: response.status },
        error,
      );
    }
  }

  /**
   * An async iterable over `response`'s body that reports each chunk.
   * Used only for {@link AssetLoader.loadStream}.
   */
  async *#progressingChunks(
    response: FetchResponse,
    url: string,
    total: number | null,
    report: (event: AssetProgressEvent) => void,
  ): AsyncGenerator<Uint8Array> {
    let loaded = 0;
    report({ loaded, total, url });
    for await (const chunk of iterateBody(response)) {
      loaded += chunk.byteLength;
      report({ loaded, total, url });
      yield chunk;
    }
  }
}

/** Disposes `value` if it is `Disposable`; a plain asset is simply dropped. */
function disposeValue(value: unknown): void {
  if (isDisposable(value)) {
    value.dispose();
  }
}
