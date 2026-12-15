import { expect, it, vi } from "vitest";
import * as T from "three";
import { AssetManager, textLoader } from "../src/index.js";

it("distinguishes an empty base load from a real request and leaves later loads usable after idle abort", async () => {
  const url = "https://assets.test/contract";
  const queue = new T.LoadingManager();
  const loader = new T.Loader(queue);
  const signal = queue.abortController.signal;
  const transport = vi.fn(async () => new Response("ready"));
  const fetchReference = vi.fn(async () => ({
    status: 200,
    text: async () => "ready",
  }));
  const native = new AssetManager({ fetch: transport });
  const progress = vi.fn(),
    done = vi.fn(),
    failed = vi.fn();
  const started = vi.spyOn(queue, "itemStart");
  vi.stubGlobal("fetch", fetchReference);
  try {
    // Loader.load is an extension hook. It starts no transport and settles no callback.
    expect(loader.load(url, done, progress, failed)).toBeUndefined();
    expect(loader.abort()).toBe(loader);
    expect(native.abort()).toBe(native);
    await Promise.resolve();
    expect(signal.aborted).toBe(false);
    expect(queue.abortController.signal).toBe(signal);
    for (const callback of [
      started,
      transport,
      fetchReference,
      progress,
      done,
      failed,
    ])
      expect(callback).not.toHaveBeenCalled();
    expect(native.has(url, textLoader)).toBe(false);
    const file = new T.FileLoader(queue);
    const expected = await file.loadAsync(url);
    const actual = await native.load(url, textLoader);
    expect(actual).toBe("ready");
    expect(actual).toBe(expected);
    expect(transport).toHaveBeenCalledOnce();
    expect(fetchReference).toHaveBeenCalledOnce();
    expect(started).toHaveBeenCalledOnce();
  } finally {
    native.dispose();
    started.mockRestore();
    vi.unstubAllGlobals();
  }
});
