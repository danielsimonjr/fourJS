import { expect, it } from "vitest";
import {
  AssetManager,
  type AssetLoader,
  type WorkerLike,
} from "../src/index.js";

const manager = (options = {}) =>
  new AssetManager({
    fetch: () => Promise.resolve(new Response("abc")),
    ...options,
  });

const replying = (bytes: number) => (): WorkerLike => {
  const worker: WorkerLike = {
    onmessage: null,
    postMessage() {
      queueMicrotask(() =>
        worker.onmessage?.({ data: new ArrayBuffer(bytes) }),
      );
    },
  };
  return worker;
};
const sized: AssetLoader<number> = {
  name: "sized",
  load: async (response) => (await response.arrayBuffer()).byteLength,
};

it("holds a worker's reply to the byte limit of the fetched body", async () => {
  let decoded = 0;
  const counting: AssetLoader<number> = {
    name: "counting",
    load: (response, url, context) => {
      decoded++;
      return sized.load(response, url, context);
    },
  };
  await expect(
    manager({ maximumBytes: 64, workerFactory: replying(64) }).load(
      "/w.bin",
      counting,
      { decodeInWorker: true },
    ),
  ).resolves.toBe(64);
  await expect(
    manager({ maximumBytes: 64, workerFactory: replying(4096) }).load(
      "/w.bin",
      counting,
      { decodeInWorker: true },
    ),
  ).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
    context: { limitName: "maximumBytes", limit: 64, observed: 4096 },
  });
  expect(decoded).toBe(1);
});

it("allows expanded replies up to the configured limit without raising the fetch limit", async () => {
  const assets = manager({
    maximumBytes: 3,
    maximumWorkerReplyBytes: 16,
    workerFactory: replying(16),
  });
  expect(assets.maximumWorkerReplyBytes).toBe(16);
  await expect(
    assets.load("/w.bin", sized, { decodeInWorker: true }),
  ).resolves.toBe(16);
  assets.dispose();

  const small = manager({
    maximumBytes: 2,
    maximumWorkerReplyBytes: 16,
    workerFactory: replying(16),
  });
  await expect(
    small.load("/w.bin", sized, { decodeInWorker: true }),
  ).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
    context: { limitName: "maximumBytes", limit: 2, observed: 3 },
  });
  small.dispose();
});

it("can restrict replies below the fetch limit and retry after refusal", async () => {
  let length = 3;
  const assets = manager({
    maximumBytes: 64,
    maximumWorkerReplyBytes: 2,
    workerFactory: () => replying(length)(),
  });
  await expect(
    assets.load("/w.bin", sized, { decodeInWorker: true }),
  ).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
    context: { limitName: "maximumWorkerReplyBytes", limit: 2, observed: 3 },
  });
  length = 2;
  await expect(
    assets.load("/w.bin", sized, { decodeInWorker: true }),
  ).resolves.toBe(2);
  await expect(assets.load("/local.bin", sized)).resolves.toBe(3);
  assets.dispose();
});

it.each([0, -1, Number.NaN])(
  "rejects invalid worker reply limit %s",
  (maximumWorkerReplyBytes) => {
    expect(() => manager({ maximumWorkerReplyBytes })).toThrow(
      /maximumWorkerReplyBytes/,
    );
  },
);
