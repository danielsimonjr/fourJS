import { expect, it, vi } from "vitest";
import {
  AssetManager,
  createExrLoader,
  type FetchResponse,
  type AssetLoader,
} from "../src/index.js";

function chunked() {
  const read = vi.fn(() =>
    Promise.resolve({ done: false, value: Uint8Array.of(1, 2) }),
  );
  const cancel = vi.fn(() => Promise.reject(new Error("transport closed")));
  const releaseLock = vi.fn();
  const response: FetchResponse = {
    ok: true,
    status: 200,
    body: { getReader: () => ({ read, cancel, releaseLock }) },
    arrayBuffer: () =>
      Promise.reject(new Error("unexpected one-shot accessor")),
    text: () => Promise.resolve(""),
    json: () => Promise.resolve(null),
  };
  return { read, cancel, releaseLock, response };
}

it.each(["bytes", "progress", "hash", "worker", "raw", "loadStream"])(
  "limits streamed %s loads before delivering an over-limit chunk",
  async (mode) => {
    const source = chunked();
    const digest = vi.fn(() => "hash");
    const workerFactory = vi.fn(() => {
      throw new Error("worker started");
    });
    const manager = new AssetManager({
      fetch: () => Promise.resolve(source.response),
      maximumBytes: 3,
      workerFactory,
      digest,
    });
    const observed: number[] = [];
    const loader: AssetLoader<unknown> = {
      name: "bounded",
      async load(response) {
        if (mode === "raw") {
          const reader = response.body!.getReader();
          await reader.read();
          return reader.read();
        }
        return response.arrayBuffer();
      },
      ...(mode === "loadStream"
        ? {
            async loadStream(chunks: AsyncIterable<Uint8Array>) {
              for await (const chunk of chunks) observed.push(chunk.length);
            },
          }
        : {}),
    };
    await expect(
      manager.load("scene", loader, {
        ...(mode === "progress"
          ? { onProgress: ({ loaded }) => observed.push(loaded) }
          : {}),
        ...(mode === "hash" ? { expectedHash: "hash" } : {}),
        decodeInWorker: mode === "worker",
      }),
    ).rejects.toMatchObject({
      code: "ASSET_LOAD_FAILED",
      context: { limitName: "maximumBytes", observed: 4 },
    });
    expect(source.read).toHaveBeenCalledTimes(2);
    expect(source.cancel).toHaveBeenCalledOnce();
    expect(source.releaseLock).toHaveBeenCalledOnce();
    expect(digest).not.toHaveBeenCalled();
    expect(workerFactory).not.toHaveBeenCalled();
    if (mode === "loadStream") expect(observed).toEqual([2]);
    if (mode === "progress") expect(observed).toEqual([0, 2]);
    manager.dispose();
  },
);

it("rejects oversized streamed EXR data with the decoder's own error", async () => {
  const source = chunked();
  await expect(
    createExrLoader({ maximumBytes: 3 }).load(source.response, "scene.exr"),
  ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
  expect(source.cancel).toHaveBeenCalledOnce();
  expect(source.releaseLock).toHaveBeenCalledOnce();
});

it("counts UTF-8 bytes for a transport exposing only decoded text", async () => {
  const response = {
    ...chunked().response,
    body: null,
    text: () => Promise.resolve("€"),
  };
  const manager = new AssetManager({
    fetch: () => Promise.resolve(response),
    maximumBytes: 2,
  });
  await expect(
    manager.load("text", { name: "text", load: (r) => r.text() }),
  ).rejects.toMatchObject({ context: { observed: 3 } });
  manager.dispose();
});

it("cancels the public stream and preserves its limit error if transport cleanup fails", async () => {
  const source = chunked();
  const manager = new AssetManager({
    fetch: () => Promise.resolve(source.response),
    maximumBytes: 3,
  });
  const iter = manager.stream("scene")[Symbol.asyncIterator]();
  expect((await iter.next()).value).toEqual(Uint8Array.of(1, 2));
  await expect(iter.next()).rejects.toMatchObject({ context: { observed: 4 } });
  expect(source.releaseLock).toHaveBeenCalledOnce();
  manager.dispose();
});
