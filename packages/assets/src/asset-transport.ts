/** Shared request deadlines, error normalization, byte limits and response views. */
import { FourError, isFourError } from "@fourjs/core";
import {
  boundBody,
  cancelReader,
  collectBody,
  concatChunks,
  type ByteReaderLike,
  type ReadableBodyLike,
} from "./bounded-body.js";
import type { DigestLike, TextDecodeLike } from "./content-hash.js";

/**
 * The subset of a `fetch` response this package reads.
 *
 * Structural on purpose, exactly as `@fourjs/input` declares its pointer events:
 * the DOM/undici `Response` satisfies it, and so does `{ ok: true, status: 200,
 * … }` in a test. Naming `Response` would drag a DOM lib into a package that
 * must build under plain `lib.es2022`.
 */
export interface FetchResponse {
  /** Whether the status is in the 2xx range. */
  readonly ok: boolean;
  /** The HTTP status code; `0` is acceptable for non-HTTP transports. */
  readonly status: number;
  /**
   * The response headers, if the transport has any (§96).
   *
   * Optional because a non-HTTP transport — or a unit test's fake — has none,
   * and because it was added after the interface shipped; the DOM's `Headers`
   * satisfies it structurally, so a real `Response` still needs no adapter.
   * The manager reads exactly one header from it, `content-length`, to refuse
   * an over-budget body before downloading it.
   */
  readonly headers?: ResponseHeadersLike;
  /**
   * Declared body size in bytes when the transport has no header map.
   *
   * Optional: a real `Response` already exposes this via
   * `headers.get("content-length")`, which the manager reads first. A test
   * fake — or a non-HTTP transport — may set the field instead. Either
   * source is the same number: an early bound, never the whole §96 check.
   */
  readonly contentLength?: number;
  /**
   * A chunked body, when the transport can yield one (§76 streaming).
   *
   * Structural: the DOM's `ReadableStream` satisfies {@link ReadableBodyLike}
   * (`getReader()` → `{ read(), releaseLock? }`). Absent on a one-shot fake,
   * in which case {@link AssetManager.stream} yields the whole
   * {@link FetchResponse.arrayBuffer} once.
   */
  readonly body?: ReadableBodyLike | null;
  /** The body as bytes. */
  arrayBuffer(): Promise<ArrayBuffer>;
  /** The body decoded as UTF-8 text. */
  text(): Promise<string>;
  /** The body parsed as JSON. */
  json(): Promise<unknown>;
}

/**
 * One progress notification from {@link AssetManager.load} (§76).
 *
 * `total` is `null` when the transport did not declare a size — a missing
 * `content-length`, a non-HTTP body, a fake with neither headers nor
 * {@link FetchResponse.contentLength}. `loaded` is bytes observed so far.
 */
export interface AssetProgressEvent {
  /** Bytes read (or reported) so far. */
  readonly loaded: number;
  /** Declared size, or `null` when unknown. */
  readonly total: number | null;
  /** The URL this event belongs to. */
  readonly url: string;
}

/**
 * The one thing this package needs from a header collection: a case-insensitive
 * lookup returning the value or `null`.
 *
 * Structural, exactly as {@link FetchResponse} is: the DOM's `Headers` has this
 * `get`, and a test satisfies it with `{ get: () => "1024" }`.
 */
export interface ResponseHeadersLike {
  /** The header's value, or `null` when it is absent. */
  get(name: string): string | null;
}

/**
 * The timer seam behind {@link AssetManagerOptions.timeoutSeconds}.
 *
 * Injected rather than reached for, like every other IO in this module, so a
 * unit test can expire a deadline without a wall clock and without fake global
 * timers. `globalThis` satisfies it structurally and is the default.
 *
 * **Milliseconds appear here and nowhere else.** Every fourJS API is in
 * seconds (§7a) — {@link AssetManagerOptions.timeoutSeconds} included — but
 * `setTimeout` is a platform primitive whose unit is fixed, so the conversion
 * happens at this boundary and the boundary says so in the parameter name.
 */
export interface TimerLike {
  /**
   * Schedules `callback` after `delayMilliseconds`, returning a handle for
   * {@link TimerLike.clearTimeout}.
   */
  setTimeout(callback: () => void, delayMilliseconds: number): unknown;
  /** Cancels a pending callback; a stale handle is a no-op. */
  clearTimeout(handle: unknown): void;
}

/** A single cancellable fetch/decode or sequential raw stream read. */
export class PendingAsset {
  #stopTimer?: () => void;
  #readers?: Set<ByteReaderLike>;
  #cleanups?: Set<() => void>;

  /** Reader locks still held by a decoder that stalls or exits early. */
  get readers(): Set<ByteReaderLike> {
    return (this.#readers ??= new Set());
  }

  failure?: FourError;
  #reject?: (reason: FourError) => void;
  constructor(
    readonly url: string,
    readonly loader: string,
    readonly cancel: () => void,
  ) {}

  /** Arm once per request. The timer stays live across every body read and decode. */
  start(timer: TimerLike | undefined, seconds: number): void {
    if (!timer || !Number.isFinite(seconds)) return;
    const { url, loader } = this;
    const handle = timer.setTimeout(() => {
      this.abort(
        new FourError(
          "ASSET_LOAD_FAILED",
          `Loading "${url}" exceeded the ${String(seconds)} s limit (§96).`,
          {
            context: {
              url,
              loader,
              limitName: "timeoutSeconds",
              limit: seconds,
            },
          },
        ),
      );
    }, seconds * 1000);
    this.#stopTimer = () => timer.clearTimeout(handle);
  }

  /**
   * Registers work to undo when this load finishes or is aborted. Calling the
   * returned function first withdraws it.
   */
  defer(cleanup: () => void): () => void {
    const cleanups = (this.#cleanups ??= new Set());
    cleanups.add(cleanup);
    return () => {
      cleanups.delete(cleanup);
    };
  }

  finish(): void {
    this.#stopTimer?.();
    this.#stopTimer = undefined;
    if (this.#cleanups) {
      const cleanups = [...this.#cleanups];
      this.#cleanups.clear();
      for (const cleanup of cleanups) {
        try {
          cleanup();
        } catch {
          // One failed cleanup must not keep the others from running.
        }
      }
    }
    if (this.#readers) {
      for (const reader of this.#readers) {
        cancelReader(reader, this.failure);
        reader.releaseLock?.();
      }
    }
  }

  abort(reason?: FourError): void {
    if (this.failure) return;
    this.failure = reason ?? abortFailure(this.url, this.loader);
    this.#reject?.(this.failure);
    this.finish();
    this.cancel();
  }

  throwIfAborted(): void {
    if (this.failure) throw this.failure;
  }

  wait<T>(work: Promise<T>, discard?: (value: T) => void): Promise<T> {
    const cancelled = new Promise<never>((_resolve, reject) => {
      this.#reject = reject;
      if (this.failure) reject(this.failure);
    });
    return Promise.race([
      cancelled,
      work.then((value) => {
        if (this.failure) {
          discard?.(value);
          throw this.failure;
        }
        return value;
      }),
    ]).finally(() => {
      this.#reject = undefined;
    });
  }
}

/** Resolve the request once and enforce the same response contract for every consumer. */
export async function fetchAssetResponse(
  request: () => Promise<FetchResponse>,
  pending: PendingAsset,
  maximumBytes: number,
  streaming: boolean,
): Promise<{ response: FetchResponse; total: number | null }> {
  const { url, loader } = pending;
  try {
    const response = await request();
    pending.throwIfAborted();
    if (
      typeof response?.ok !== "boolean" ||
      !Number.isFinite(response.status)
    ) {
      throw new TypeError("Expected a fetch response with ok and status.");
    }
    const { status } = response;
    if (!response.ok) {
      throw new FourError(
        "ASSET_LOAD_FAILED",
        `Fetch failed for "${url}": HTTP ${String(status)}.`,
        { context: { url, loader, status } },
      );
    }
    const total = declaredContentLength(response) ?? null;
    // Unlimited loads retain the original response. Chunk iterators still
    // need to register reader locks for cancellation during a stalled pull.
    if (!Number.isFinite(maximumBytes) && !(streaming && response.body)) {
      return { response, total };
    }
    const refuse = (observed: number): FourError =>
      new FourError(
        "ASSET_LOAD_FAILED",
        `"${url}" is ${String(observed)} bytes, over the ${String(maximumBytes)}-byte limit (§96).`,
        {
          context: {
            url,
            loader,
            status,
            limitName: "maximumBytes",
            limit: maximumBytes,
            observed,
          },
        },
      );
    if (total !== null && total > maximumBytes) throw refuse(total);
    return {
      response: boundedResponse(response, maximumBytes, refuse, pending),
      total,
    };
  } catch (error) {
    throw assetLoadFailure(
      `Fetch failed for "${url}".`,
      { url, loader },
      error,
    );
  }
}

/**
 * The declared body size from a response's `content-length`, or `undefined`
 * when there is no usable one (§96).
 *
 * A missing header, a non-HTTP transport with no headers at all, and a header
 * that is not a non-negative number all read the same way — "unknown" — and
 * fall through to the post-read bound. A `content-length` is a claim by the
 * party that sent the bytes, so it can only ever be a cheap *early* refusal,
 * never the whole check.
 */
function declaredContentLength(response: FetchResponse): number | undefined {
  const header = response.headers?.get("content-length");
  if (typeof header === "string" && /^\d+$/.test(header.trim())) {
    const declared = Number(header);
    if (Number.isFinite(declared)) {
      return declared;
    }
    // An unusable header is "unknown", same as a missing one — fall through
    // to the optional field so a non-HTTP transport can still declare a size.
  }
  const field = response.contentLength;
  if (typeof field === "number" && Number.isFinite(field) && field >= 0) {
    return field;
  }
  return undefined;
}

/**
 * Copies the identity fields of a response onto a view that replaces the
 * body accessors — so a bounded / hashed / progress wrapper still looks
 * like the transport's response to a loader that reads `ok` / `headers`.
 */
function viewResponse(
  response: FetchResponse,
  accessors: Pick<FetchResponse, "arrayBuffer" | "text" | "json">,
  body: ReadableBodyLike | null | undefined = response.body,
): FetchResponse {
  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    contentLength: response.contentLength,
    body,
    arrayBuffer: accessors.arrayBuffer,
    text: accessors.text,
    json: accessors.json,
  };
}

/**
 * The same response with no body stream: what a loader is given once the
 * bytes have been read through `response`'s own accessors, which go on
 * answering from that one read.
 */
export function readResponse(response: FetchResponse): FetchResponse {
  return viewResponse(
    response,
    {
      arrayBuffer: () => response.arrayBuffer(),
      text: () => response.text(),
      json: () => response.json(),
    },
    null,
  );
}

/**
 * Pulls the body as chunks: `body.getReader` when present, otherwise one
 * `arrayBuffer()` yield. Shared by {@link AssetManager.stream} and a
 * loader's {@link AssetLoader.loadStream}.
 */
export async function* iterateBody(
  response: FetchResponse,
  pending?: PendingAsset,
): AsyncGenerator<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader !== undefined) {
    let complete = false;
    try {
      for (;;) {
        if (pending?.failure) throw pending.failure;
        const work = reader.read();
        const result = await (pending ? pending.wait(work) : work);
        if (result.done) {
          complete = true;
          return;
        }
        const value = result.value;
        if (value !== undefined && value.byteLength > 0) {
          yield value;
        }
      }
    } finally {
      if (!complete) cancelReader(reader, pending?.failure);
      reader.releaseLock?.();
    }
    return;
  }
  const work = response.arrayBuffer();
  yield new Uint8Array(await (pending ? pending.wait(work) : work));
}

/**
 * A {@link FetchResponse} over already-decoded bytes — what the loader
 * sees after a worker transform, so `arrayBuffer` / `text` / `json` stay
 * consistent with each other.
 */
export function responseFromBytes(
  bytes: ArrayBuffer,
  template: FetchResponse,
  decodeText: TextDecodeLike | undefined,
): FetchResponse {
  const textOf = (): string => {
    if (decodeText === undefined) {
      throw new FourError(
        "ASSET_LOAD_FAILED",
        "Reading a worker reply as text requires TextDecoder. Pass { decodeText } to the AssetManager constructor.",
      );
    }
    return decodeText(bytes);
  };
  return {
    ok: template.ok,
    status: template.status,
    headers: template.headers,
    contentLength: bytes.byteLength,
    arrayBuffer: () => Promise.resolve(bytes),
    text: () => Promise.resolve(textOf()),
    json: () => Promise.resolve(JSON.parse(textOf()) as unknown),
  };
}

/** Observes direct reader consumption without bypassing a response view's instrumentation. */
function observeBody(
  source: ReadableBodyLike | null | undefined,
  onStart: () => (chunk?: Uint8Array) => void | Promise<void>,
): ReadableBodyLike | null | undefined {
  if (!source) return source;
  return {
    getReader() {
      const reader = source.getReader();
      const observe = onStart();
      let finished = false;
      return {
        async read() {
          const result = await reader.read();
          if (!finished && (result.done || result.value?.byteLength)) {
            finished = result.done;
            await observe(result.done ? undefined : result.value);
          }
          return result;
        },
        cancel: (reason) => reader.cancel?.(reason),
        releaseLock: () => reader.releaseLock?.(),
      };
    },
  };
}
/**
 * Wraps a response so body reads report {@link AssetProgressEvent}s.
 *
 * When `body.getReader` exists, `arrayBuffer` / `text` / `json` consume
 * that reader so a streaming transport produces incremental events. A
 * one-shot body reports once, after the matching accessor resolves.
 */
export function progressingResponse(
  response: FetchResponse,
  url: string,
  total: number | null,
  report: (event: AssetProgressEvent) => void,
): FetchResponse {
  let loaded = 0;
  let bytes: Promise<ArrayBuffer> | undefined;
  const emit = (next: number): void => {
    loaded = next;
    report({ loaded, total, url });
  };
  const body = observeBody(response.body, () => {
    emit(0);
    return (chunk) => {
      if (chunk) emit(loaded + chunk.byteLength);
    };
  });
  const read = async (): Promise<ArrayBuffer> => {
    if (body) return collectBody(body);
    emit(0);
    const data = await response.arrayBuffer();
    emit(data.byteLength);
    return data;
  };
  const once = (): Promise<ArrayBuffer> => (bytes ??= read());
  const progressing: FetchResponse = viewResponse(
    response,
    {
      arrayBuffer: once,
      async text(): Promise<string> {
        return new TextDecoder().decode(await once());
      },
      async json(): Promise<unknown> {
        return JSON.parse(await progressing.text()) as unknown;
      },
    },
    body,
  );
  return progressing;
}

/**
 * Wraps a response so its body accessors refuse an over-budget payload (§96).
 *
 * The wrapper is what the *loader* sees, so a decoder is never handed bytes the
 * application declined to accept. Stream chunks are checked before delivery.
 * Text-only transports measure the UTF-8 representation of their payload.
 * `json()` is routed through the bounded `text()` rather than the underlying
 * `json()`, because a parsed value has no size to measure once it exists.
 *
 * @param response the response to bound
 * @param maximumBytes the caller's byte limit, possibly infinite for a stream
 * @param refuse builds the `ASSET_LOAD_FAILED` for an observed size
 * @param pending owns any open reader until cancellation or release
 * @returns a {@link FetchResponse} view over the same response
 */
function boundedResponse(
  response: FetchResponse,
  maximumBytes: number,
  refuse: (observed: number) => FourError,
  pending: PendingAsset,
): FetchResponse {
  const validate = (size: number): void => {
    if (size > maximumBytes) throw refuse(size);
  };
  const body =
    response.body && boundBody(response.body, validate, pending.readers);
  const bounded: FetchResponse = viewResponse(
    response,
    {
      async arrayBuffer(): Promise<ArrayBuffer> {
        if (body) return collectBody(body);
        const data = await response.arrayBuffer();
        validate(data.byteLength);
        return data;
      },
      async text(): Promise<string> {
        if (body) return new TextDecoder().decode(await collectBody(body));
        const text = await response.text();
        validate(new TextEncoder().encode(text).byteLength);
        return text;
      },
      async json(): Promise<unknown> {
        return JSON.parse(await bounded.text()) as unknown;
      },
    },
    body,
  );
  return bounded;
}

/** Where a hashed load's digest is deposited on its way to the cache entry. */
export interface HashSink {
  /** Assigned once, by the first (and only) read of the body. */
  hash: string | undefined;
}

/**
 * Wraps a response so the bytes a loader reads are hashed on the way through
 * (§76, §79).
 *
 * The body is read **once**, as bytes, and every accessor is derived from that
 * one read: that is what makes the hash a property of the URL rather than of
 * the loader that happened to observe it, which is the only form a manifest can
 * record. `json()` goes through the decoded text for the same reason the
 * bounded view does — a parsed value has no bytes left to hash.
 *
 * @param response the response to hash (already bounded by §96's limit)
 * @param digest the caller's hash implementation
 * @param decodeText the UTF-8 decoder, absent on a runtime that has none
 * @param sink receives the hash; the manager reads it after the loader returns
 * @param refuseText builds the failure for a text read with no decoder
 * @returns a {@link FetchResponse} view over the same response
 */
export function hashingResponse(
  response: FetchResponse,
  digest: DigestLike,
  decodeText: TextDecodeLike | undefined,
  sink: HashSink,
  refuseText: () => FourError,
): FetchResponse {
  let bytes: Promise<ArrayBuffer> | undefined;
  const read = async (): Promise<ArrayBuffer> => {
    const data = await response.arrayBuffer();
    sink.hash = await digest(data);
    return data;
  };
  const once = (): Promise<ArrayBuffer> => (bytes ??= read());
  const hashed: FetchResponse = viewResponse(
    response,
    {
      arrayBuffer: once,
      async text(): Promise<string> {
        if (decodeText === undefined) {
          throw refuseText();
        }
        return decodeText(await once());
      },
      async json(): Promise<unknown> {
        return JSON.parse(await hashed.text()) as unknown;
      },
    },
    observeBody(response.body, () => {
      const chunks: Uint8Array[] = [];
      return async (chunk) => {
        if (chunk) chunks.push(chunk.slice());
        else sink.hash = await digest(concatChunks(chunks));
      };
    }),
  );
  return hashed;
}

/**
 * Wraps `cause` as `ASSET_LOAD_FAILED`, unless it already is a `FourError` — a
 * loader that diagnosed its own failure keeps its code and message.
 */
export function assetLoadFailure(
  message: string,
  context: Record<string, unknown>,
  cause: unknown,
): unknown {
  if (isFourError(cause)) {
    return cause;
  }
  return new FourError("ASSET_LOAD_FAILED", message, { context, cause });
}

/**
 * The rejection a cancelled load produces (§76).
 *
 * `context.reason` discriminates it from every other `ASSET_LOAD_FAILED` — a
 * caller that retries on failure but not on cancellation needs that distinction,
 * and §89's code list has no cancellation member to give it one.
 */
export function abortFailure(url: string, loaderName: string): FourError {
  return new FourError(
    "ASSET_LOAD_FAILED",
    `Loading "${url}" was aborted by the caller.`,
    { context: { url, loader: loaderName, reason: "aborted" } },
  );
}
