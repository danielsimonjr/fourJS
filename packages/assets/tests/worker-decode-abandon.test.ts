import { expect, it } from "vitest";
import {
  AssetManager,
  type AssetLoader,
  type WorkerLike,
} from "../src/asset-manager.js";

const plain: AssetLoader<string> = {
  name: "plain",
  load: (response) => response.text(),
};

/** A worker that accepts its job and never answers, as one stuck on hostile bytes would. */
function silentWorkers() {
  const state = { started: 0, terminated: 0 };
  const workerFactory = (): WorkerLike => ({
    onmessage: null,
    postMessage() {
      state.started++;
    },
    terminate() {
      state.terminated++;
    },
  });
  return { state, workerFactory };
}

it("terminates a worker whose decode outlives the load deadline", async () => {
  const { state, workerFactory } = silentWorkers();
  let expire = (): void => undefined;
  const manager = new AssetManager({
    fetch: () => Promise.resolve(new Response("abc")),
    workerFactory,
    timeoutSeconds: 5,
    timer: {
      setTimeout(callback) {
        expire = callback;
        return 1;
      },
      clearTimeout() {},
    },
  });
  const load = manager.load("/w.bin", plain, { decodeInWorker: true });
  await expect.poll(() => state.started).toBe(1);
  expect(state.terminated).toBe(0);
  expire();
  await expect(load).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
    context: { limitName: "timeoutSeconds" },
  });
  expect(state.terminated).toBe(1);
  expect(manager.size).toBe(0);
  manager.dispose();
});

it("terminates a worker when the last waiter aborts, and starts none for a load already abandoned", async () => {
  const { state, workerFactory } = silentWorkers();
  let deliver = (): void => undefined;
  const manager = new AssetManager({
    fetch: () =>
      new Promise<Response>((resolve) => {
        deliver = () => resolve(new Response("abc"));
      }),
    workerFactory,
    abortController: () => new AbortController(),
  });
  const first = new AbortController();
  const early = manager.load("/a.bin", plain, {
    decodeInWorker: true,
    signal: first.signal,
  });
  first.abort();
  await expect(early).rejects.toMatchObject({ context: { reason: "aborted" } });
  deliver();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state.started).toBe(0);

  const second = new AbortController();
  const late = manager.load("/b.bin", plain, {
    decodeInWorker: true,
    signal: second.signal,
  });
  deliver();
  await expect.poll(() => state.started).toBe(1);
  second.abort();
  await expect(late).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(state.terminated).toBe(1);
  manager.dispose();
});
