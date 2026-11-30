import { expect, it, vi } from "vitest";
import { LoadingManager } from "three";
import { AssetManager, textLoader } from "../src/index.js";
function gate() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
it("renews cancellation after abort like the r187 manager's controller", async () => {
  const reference = new LoadingManager(),
    old = reference.abortController.signal;
  expect(reference.abort()).toBe(reference);
  expect(old.aborted).toBe(true);
  expect(reference.abortController.signal.aborted).toBe(false);
  const requests = [],
    wait = gate();
  const manager = new AssetManager({
    fetch: (url, init) => {
      requests.push(init.signal);
      return url === "cached" || requests.length > 2
        ? Promise.resolve(new Response(url))
        : wait.promise;
    },
    abortController: () => new AbortController(),
  });
  await manager.load("cached", textLoader);
  const a = manager.load("pending", textLoader),
    b = manager.load("pending", textLoader);
  expect(manager.abort()).toBe(manager);
  expect(manager.refCount("pending", textLoader)).toBe(0);
  const retry = manager.load("pending", textLoader);
  for (const load of [a, b])
    await expect(load).rejects.toMatchObject({
      context: { reason: "aborted" },
    });
  expect(await retry).toBe("pending");
  expect(requests.map((s) => s.aborted)).toEqual([false, true, false]);
  expect(manager.get("cached", textLoader)).toBe("cached");
  expect(manager.refCount("pending", textLoader)).toBe(1);
  wait.resolve(new Response("old"));
  manager.dispose();
});
it("disposes a late decode exactly once without transport abort support", async () => {
  const reading = gate(),
    decoded = gate(),
    dispose = vi.fn();
  const manager = new AssetManager({ fetch: async () => new Response("body") });
  const decoder = {
    name: "late",
    load: () => {
      reading.resolve();
      return decoded.promise;
    },
  };
  const raw = manager.load("asset", decoder);
  await reading.promise;
  manager.abort();
  manager.abort();
  await expect(raw).rejects.toMatchObject({ context: { reason: "aborted" } });
  decoded.resolve({ dispose });
  await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
  expect(manager.size).toBe(0);
  manager.dispose();
});
it("interrupts a stalled stream body read and releases the reader", async () => {
  const began = gate(),
    read = gate(),
    cancel = vi.fn(),
    releaseLock = vi.fn();
  const manager = new AssetManager({
    fetch: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: () => {
            began.resolve();
            return read.promise;
          },
          cancel,
          releaseLock,
        }),
      },
    }),
  });
  const next = manager.stream("raw")[Symbol.asyncIterator]().next();
  await began.promise;
  manager.abort();
  await expect(next).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(cancel).toHaveBeenCalledOnce();
  expect(releaseLock).toHaveBeenCalledOnce();
  manager.dispose();
});
it("releases an idle reader when its consumer stops requesting chunks", async () => {
  const releaseLock = vi.fn(),
    cancel = vi.fn();
  const manager = new AssetManager({
    fetch: async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => ({ value: new Uint8Array([1]), done: false }),
          cancel,
          releaseLock,
        }),
      },
    }),
  });
  const stream = manager.stream("raw")[Symbol.asyncIterator]();
  expect((await stream.next()).value).toEqual(new Uint8Array([1]));
  manager.abort();
  await vi.waitFor(() => expect(releaseLock).toHaveBeenCalledOnce());
  expect(cancel).toHaveBeenCalledOnce();
  await expect(stream.next()).rejects.toMatchObject({
    context: { reason: "aborted" },
  });
  manager.dispose();
});
