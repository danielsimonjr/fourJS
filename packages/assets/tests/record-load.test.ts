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
