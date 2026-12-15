import { it, expect, vi } from "vitest";
import {
  AssetManager,
  AssetLoaderRegistry,
  textLoader,
  jsonLoader,
} from "../src/index.js";
function setup() {
  const loaders = new AssetLoaderRegistry()
    .register("txt", textLoader)
    .register("json", jsonLoader);
  const fetch = vi.fn(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve("sample"),
      json: () => Promise.reject(new SyntaxError("invalid JSON")),
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    }),
  );
  return { manager: new AssetManager({ loaders, fetch }), fetch, loaders };
}
it("resolves names in order and releases aliases against the original handlers", async () => {
  const { manager, loaders, fetch } = setup();
  const path = "/a.TXT?q=.json#test";
  const matcher = /special/;
  loaders.addHandler(matcher, textLoader);
  const result = await manager.load({
    first: path,
    second: path,
    custom: "special.json",
  });
  expect(result).toEqual({
    first: "sample",
    second: "sample",
    custom: "sample",
  });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(manager.refCount(path, textLoader)).toBe(2);
  loaders.removeHandler(matcher);
  expect(manager.releaseRecord(result)).toBe(true);
  expect(manager.releaseRecord(result)).toBe(false);
  expect(manager.refCount("special.json", textLoader)).toBe(0);
  expect(manager.refCount(path, textLoader)).toBe(0);
  manager.dispose();
});
it("refuses unknown formats before fetching and rolls back only batch acquisitions", async () => {
  const { manager, fetch } = setup();
  await expect(manager.load({ a: "a.txt", b: "unknown" })).rejects.toThrow(
    /No loader/,
  );
  expect(fetch).not.toHaveBeenCalled();
  await manager.load("a.txt", textLoader);
  await expect(manager.load({ a: "a.txt", b: "b.json" })).rejects.toThrow();
  expect(manager.refCount("a.txt", textLoader)).toBe(1);
  manager.dispose();
  await expect(manager.load({})).rejects.toThrow(/live/);
  await expect(new AssetManager().load({ a: "a.txt" })).rejects.toThrow(
    /registry/,
  );
});

it("refuses pre-aborted records before resolving loaders or touching the cache", async () => {
  const { manager, fetch } = setup();
  const cases: Record<string, string>[] = [
    {},
    { a: "bad.ext" },
    { a: "a.txt" },
  ];
  for (const urls of cases) {
    await expect(
      manager.load(urls, { signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ context: { reason: "aborted" } });
  }
  expect(fetch).not.toHaveBeenCalled();
  manager.dispose();
});

it("releases fulfilled aliases on abort without cancelling another waiter", async () => {
  const { manager, fetch } = setup();
  await manager.load("cached.txt", textLoader);
  let finish!: (value: Awaited<ReturnType<typeof fetch>>) => void;
  const gate = new Promise<Awaited<ReturnType<typeof fetch>>>((resolve) => {
    finish = resolve;
  });
  fetch.mockReturnValueOnce(gate);
  const other = manager.load("pending.txt", textLoader);
  const c = new AbortController();
  const batch = manager.load(
    { one: "cached.txt", two: "cached.txt", three: "pending.txt" },
    { signal: c.signal },
  );
  await Promise.resolve();
  c.abort();
  await expect(batch).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(manager.refCount("cached.txt", textLoader)).toBe(1);
  expect(manager.refCount("pending.txt", textLoader)).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  finish(await setup().fetch());
  await expect(other).resolves.toBe("sample");
  manager.dispose();
});

it("handles abort between cache fulfillment and publishing the record", async () => {
  const { manager } = setup();
  await manager.load("a.txt", textLoader);
  const c = new AbortController();
  const batch = manager.load({ a: "a.txt" }, { signal: c.signal });
  c.abort();
  await expect(batch).rejects.toMatchObject({ context: { reason: "aborted" } });
  expect(manager.refCount("a.txt", textLoader)).toBe(1);
  manager.dispose();
});

it("does not release a fresh slot when releasing a record acquired before clear", async () => {
  const { manager } = setup();
  const record = await manager.load({ name: "a.txt" });
  manager.clear();
  await manager.load("a.txt", textLoader);
  expect(manager.releaseRecord(record)).toBe(true);
  expect(manager.refCount("a.txt", textLoader)).toBe(1);
  manager.dispose();
});
