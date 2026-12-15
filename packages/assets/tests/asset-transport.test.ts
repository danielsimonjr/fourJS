import { expect, it, vi } from "vitest";
import {
  AssetLoadingLifecycle,
  AssetManager,
  binaryLoader,
  type FetchResponse,
  type ByteReaderLike,
} from "../src/index.js";

function response(overrides: Partial<FetchResponse> = {}): FetchResponse {
  return {
    ok: true,
    status: 200,
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(3)),
    text: () => Promise.resolve("abc"),
    json: () => Promise.resolve(null),
    ...overrides,
  };
}

it.each(["binary", "stream"])(
  "validates %s responses using logical URL and loader context",
  async (loader) => {
    const common = {
      code: "ASSET_LOAD_FAILED",
      context: { url: "asset", loader },
    };
    const cases: [unknown, Record<string, unknown>][] = [
      [null, {}],
      [{ ok: "true", status: 200 }, {}],
      [{ ok: true, status: NaN }, {}],
      [response({ ok: false, status: 503 }), { status: 503 }],
      [
        response({ headers: { get: () => "3" } }),
        { limitName: "maximumBytes", observed: 3 },
      ],
      [
        response({ headers: { get: () => " " }, contentLength: 4 }),
        { limitName: "maximumBytes", observed: 4 },
      ],
      [
        response({ contentLength: 1 }),
        { limitName: "maximumBytes", observed: 3 },
      ],
      [
        response({
          arrayBuffer: () => Promise.reject(new Error("read failed")),
        }),
        {},
      ],
    ];
    for (const [source, extra] of cases) {
      const fetch = vi.fn(() => Promise.resolve(source as FetchResponse));
      const manager = new AssetManager({ fetch, maximumBytes: 2 });
      manager.setURLModifier((url) => "cdn/" + url);
      const work =
        loader === "binary"
          ? manager.load("asset", binaryLoader)
          : manager.stream("asset")[Symbol.asyncIterator]().next();
      await expect(work).rejects.toMatchObject({
        ...common,
        context: { ...common.context, ...extra },
      });
      expect(fetch).toHaveBeenCalledWith("cdn/asset");
      expect(manager.size).toBe(0);
      manager.dispose();
    }
  },
);

function request(source: FetchResponse, unlimited = false) {
  const onError = vi.fn(),
    onProgress = vi.fn(),
    onLoad = vi.fn();
  const abort = vi.fn();
  const signal = new AbortController().signal;
  const remove = vi.spyOn(signal, "removeEventListener");
  const callbacks = new Set<() => void>();
  const manager = new AssetManager({
    fetch: () => Promise.resolve(source),
    timeoutSeconds: unlimited ? Infinity : 2,
    maximumBytes: unlimited ? Infinity : 4,
    timer: {
      setTimeout(callback) {
        callbacks.add(callback);
        return callback;
      },
      clearTimeout(handle) {
        callbacks.delete(handle as () => void);
      },
    },
    abortController: () => ({ signal: {}, abort }),
    lifecycle: new AssetLoadingLifecycle({ onError, onProgress, onLoad }),
  });
  const stream = manager.stream("asset", { signal })[Symbol.asyncIterator]();
  const expire = () => {
    expect(callbacks.size).toBe(1);
    for (const cb of callbacks) cb();
  };
  const checkFinished = (failed: boolean) => {
    expect(callbacks.size).toBe(0);
    expect(remove).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledTimes(failed ? 1 : 0);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith("asset", 1, 1);
    expect(onLoad).toHaveBeenCalledOnce();
    expect(abort).toHaveBeenCalledTimes(failed ? 1 : 0);
  };
  return { manager, stream, expire, checkFinished };
}

function stalledReader() {
  let began!: () => void;
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  const cancel = vi.fn(() => new Promise<void>(() => undefined));
  const releaseLock = vi.fn();
  const reader: ByteReaderLike = {
    read: () => {
      began();
      return new Promise(() => undefined);
    },
    cancel,
    releaseLock,
  };
  return { reader, started, cancel, releaseLock };
}

const timeout = {
  code: "ASSET_LOAD_FAILED",
  context: { url: "asset", limitName: "timeoutSeconds", limit: 2 },
};

it.each(["stream", "binary", "loadStream", "unlimited loadStream"])(
  "cancels a stalled %s reader after headers even if cancel never resolves",
  async (mode) => {
    const { reader, started, cancel, releaseLock } = stalledReader();
    const { manager, stream, expire, checkFinished } = request(
      response({ body: { getReader: () => reader } }),
      mode === "unlimited loadStream",
    );
    const streaming = {
      ...binaryLoader,
      async loadStream(chunks: AsyncIterable<Uint8Array>) {
        await chunks[Symbol.asyncIterator]().next();
        return new ArrayBuffer(0);
      },
    };
    const work =
      mode === "stream"
        ? stream.next()
        : manager.load("asset", mode === "binary" ? binaryLoader : streaming);
    await started;
    if (mode === "unlimited loadStream") {
      manager.abort();
      await expect(work).rejects.toMatchObject({
        context: { reason: "aborted" },
      });
    } else {
      expire();
      await expect(work).rejects.toMatchObject(timeout);
    }
    manager.abort();
    expect(cancel).toHaveBeenCalledOnce();
    expect(releaseLock).toHaveBeenCalledOnce();
    expect(manager.size).toBe(0);
    if (mode === "stream") checkFinished(true);
    manager.dispose();
  },
);

it("keeps a deadline on the one-shot stream fallback", async () => {
  let began!: () => void;
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  const { manager, stream, expire, checkFinished } = request(
    response({
      arrayBuffer: () => {
        began();
        return new Promise(() => undefined);
      },
    }),
  );
  const work = stream.next();
  await started;
  expire();
  await expect(work).rejects.toMatchObject(timeout);
  checkFinished(true);
  manager.dispose();
});

it.each(["timeout", "dispose", "return", "done", "unlimited"])(
  "releases a paused reader and listeners on %s",
  async (mode) => {
    let sent = false;
    const { reader, cancel, releaseLock } = stalledReader();
    reader.read = () => {
      if (sent) return Promise.resolve({ done: true });
      sent = true;
      return Promise.resolve({ done: false, value: Uint8Array.of(1) });
    };
    const { manager, stream, expire, checkFinished } = request(
      response({ body: { getReader: () => reader } }),
      mode === "unlimited",
    );
    expect((await stream.next()).value).toEqual(Uint8Array.of(1));
    if (mode === "timeout" || mode === "dispose") {
      if (mode === "timeout") expire();
      else manager.dispose();
      checkFinished(true);
      await expect(stream.next()).rejects.toMatchObject(
        mode === "timeout" ? timeout : { context: { reason: "aborted" } },
      );
    } else {
      if (mode === "return") await stream.return?.();
      else expect((await stream.next()).done).toBe(true);
      manager.abort();
      checkFinished(false);
    }
    expect(cancel).toHaveBeenCalledTimes(
      mode === "done" || mode === "unlimited" ? 0 : 1,
    );
    expect(releaseLock).toHaveBeenCalledOnce();
    manager.dispose();
  },
);

it("disposes late decoded values once and leaves a successful retry cached", async () => {
  const { manager, expire } = request(response());
  let result!: (value: { dispose(): void }) => void;
  const late = new Promise<{ dispose(): void }>((resolve) => {
    result = resolve;
  });
  const dispose = vi.fn();
  const loader = { name: "delayed", load: vi.fn(() => late) };
  const work = manager.load("asset", loader);
  await vi.waitFor(() => expect(loader.load).toHaveBeenCalledOnce());
  expire();
  await expect(work).rejects.toMatchObject(timeout);
  const fresh = { dispose: vi.fn() };
  loader.load.mockResolvedValueOnce(fresh);
  await manager.load("asset", loader);
  result({ dispose });
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce());
  expect(manager.get("asset", loader)).toBe(fresh);
  manager.dispose();
  expect(fresh.dispose).toHaveBeenCalledOnce();
});
