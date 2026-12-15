/**
 * The subset of a WHATWG `ReadableStream<Uint8Array>` this package reads.
 *
 * Named rather than inlined so a test can satisfy it with `{ getReader }`
 * and a real `Response.body` still needs no adapter.
 */
export interface ReadableBodyLike {
  /** Locks the stream and returns a reader. */
  getReader(): ByteReaderLike;
}

/**
 * One pull from a {@link ReadableBodyLike}. `releaseLock` is optional
 * because a hand-rolled test reader has nothing to unlock.
 */
export interface ByteReaderLike {
  /** The next chunk, or `{ done: true }` when the body is exhausted. */
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  /** Stops the upstream transport after early termination. */
  cancel?(reason?: unknown): Promise<void> | void;
  /** Unlocks the stream; a no-op on a fake that was never locked. */
  releaseLock?(): void;
}

/** Start cancellation without letting a faulty transport hide the error or block unlocking. */
export function cancelReader(reader: ByteReaderLike, reason?: unknown): void {
  try {
    void reader.cancel?.(reason)?.catch(() => undefined);
  } catch {
    // A synchronous cancellation failure is also best-effort.
  }
}

/** Counts bytes across readers of a single response before delivering each chunk. */
export function boundBody(
  source: ReadableBodyLike,
  validate: (size: number) => void,
  openReaders?: Set<ByteReaderLike>,
): ReadableBodyLike {
  let size = 0;
  return {
    getReader() {
      const reader = source.getReader();
      let released = false;
      const releaseLock = (): void => {
        if (!released) {
          released = true;
          openReaders?.delete(checked);
          reader.releaseLock?.();
        }
      };
      const checked: ByteReaderLike = {
        async read() {
          const result = await reader.read();
          if (!result.done && result.value) {
            size += result.value.byteLength;
            try {
              validate(size);
            } catch (error) {
              cancelReader(reader, error);
              releaseLock();
              throw error;
            }
          }
          return result;
        },
        async cancel(reason) {
          if (!released) await reader.cancel?.(reason);
        },
        releaseLock,
      };
      openReaders?.add(checked);
      return checked;
    },
  };
}

/** Materializes a checked body for one-shot decoders. */
export async function collectBody(
  body: ReadableBodyLike,
): Promise<ArrayBuffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) return concatChunks(chunks);
      if (result.value?.byteLength) chunks.push(result.value);
    }
  } finally {
    reader.releaseLock?.();
  }
}

/** Reads encoded bytes with the owning decoder's limit and error contract. */
export async function readBoundedBytes(
  response: {
    readonly body?: ReadableBodyLike | null;
    arrayBuffer(): Promise<ArrayBuffer>;
  },
  maximum: number,
  refuse: (observed: number) => never,
): Promise<ArrayBuffer> {
  const validate = (size: number): void => {
    if (size > maximum) refuse(size);
  };
  if (response.body && Number.isFinite(maximum))
    return collectBody(boundBody(response.body, validate));
  const data = await response.arrayBuffer();
  validate(data.byteLength);
  return data;
}

/** Concatenate streamed chunks into one buffer (hashing / worker / fallback). */
export function concatChunks(chunks: readonly Uint8Array[]): ArrayBuffer {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out.buffer;
}
