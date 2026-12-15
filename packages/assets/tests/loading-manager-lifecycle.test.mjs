import { expect, it, vi } from "vitest";
import { LoadingManager } from "three";
import {
  AssetLoadingLifecycle,
  AssetManager,
  textLoader,
} from "../src/index.js";
function record() {
  const events = [];
  return {
    events,
    callbacks: Object.fromEntries(
      ["Start", "Progress", "Load", "Error"].map((name) => [
        "on" + name,
        (...args) => events.push([name, ...args]),
      ]),
    ),
  };
}
it("matches item counts and callback ordering across overlap, error and consecutive batches", () => {
  const a = record(),
    b = record(),
    native = new AssetLoadingLifecycle(a.callbacks),
    ref = new LoadingManager();
  Object.assign(ref, b.callbacks);
  const run = (start) => {
    const done = start("a"),
      fail = start("b");
    fail(true);
    done();
    start("c")();
  };
  run((url) => native.start(url));
  run((url) => {
    ref.itemStart(url);
    return (error) => {
      if (error) ref.itemError(url);
      ref.itemEnd(url);
    };
  });
  expect(a.events).toEqual(b.events);
});
it("counts one logical transport per cache miss, reports cancellation and retries, and observes raw streams", async () => {
  const { events, callbacks } = record();
  let first = true;
  const manager = new AssetManager({
    lifecycle: new AssetLoadingLifecycle(callbacks),
    fetch: async () => {
      if (first) {
        first = false;
        return new Promise(() => {});
      }
      return new Response("ok");
    },
  });
  manager.setURLModifier((url) => "cdn/" + url);
  const a = manager.load("doc", textLoader),
    b = manager.load("doc", textLoader);
  manager.abort();
  await Promise.allSettled([a, b]);
  await manager.load("doc", textLoader);
  await manager.load("doc", textLoader);
  for await (const chunk of manager.stream("raw")) expect(chunk.length).toBe(2);
  expect(events).toEqual([
    ["Start", "doc", 0, 1],
    ["Error", "doc"],
    ["Progress", "doc", 1, 1],
    ["Load"],
    ["Start", "doc", 1, 2],
    ["Progress", "doc", 2, 2],
    ["Load"],
    ["Start", "raw", 2, 3],
    ["Progress", "raw", 3, 3],
    ["Load"],
  ]);
  expect(manager.refCount("doc", textLoader)).toBe(2);
  manager.release("doc", textLoader);
  manager.release("doc", textLoader);
  manager.dispose();
});
it("isolates observer exceptions and permits completion to start the next batch", () => {
  const records = [];
  let next;
  const lifecycle = new AssetLoadingLifecycle({
    onStart() {
      throw new Error("start");
    },
    onProgress(url) {
      records.push(url);
      throw new Error("progress");
    },
    onError() {
      throw new Error("error");
    },
    onLoad() {
      if (!next) next = lifecycle.start("b");
      throw new Error("done");
    },
  });
  const done = lifecycle.start("a");
  done(true);
  done();
  next();
  expect(records).toEqual(["a", "b"]);
});
it("leaves a joined request running until the last waiter aborts", async () => {
  const { events, callbacks } = record();
  const a = new AbortController(),
    b = new AbortController();
  const manager = new AssetManager({
    lifecycle: new AssetLoadingLifecycle(callbacks),
    fetch: () => new Promise(() => {}),
  });
  const left = manager.load("shared", textLoader, { signal: a.signal }),
    right = manager.load("shared", textLoader, { signal: b.signal });
  a.abort();
  await expect(left).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(events).toEqual([["Start", "shared", 0, 1]]);
  expect(manager.refCount("shared", textLoader)).toBe(1);
  b.abort();
  await expect(right).rejects.toMatchObject({ context: { reason: "aborted" } });
  await vi.waitFor(() =>
    expect(events).toEqual([
      ["Start", "shared", 0, 1],
      ["Error", "shared"],
      ["Progress", "shared", 1, 1],
      ["Load"],
    ]),
  );
  manager.dispose();
});
