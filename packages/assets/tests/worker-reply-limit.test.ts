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

it("holds a worker's reply to the byte limit of the fetched body", async () => {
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
