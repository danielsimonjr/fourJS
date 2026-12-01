import { expect, it } from "vitest";
import { LoadingManager } from "three";
import { AssetManager, textLoader } from "../src/index.js";
it("matches reference modifier installation, replacement, removal and empty URLs", () => {
  const run = (m) => {
    const values = [m.resolveURL("a")];
    expect(m.setURLModifier((s) => "v1/" + s)).toBe(m);
    values.push(
      m.resolveURL("a"),
      m.setURLModifier(() => "").resolveURL("a"),
      m.setURLModifier(undefined).resolveURL("a"),
    );
    return values;
  };
  expect(run(new AssetManager())).toEqual(run(new LoadingManager()));
});
it("deduplicates logical requests across URL changes and keeps decoder dependencies relative to the logical source", async () => {
  const requests = [],
    decoded = [];
  const manager = new AssetManager({
    fetch: async (url) => {
      requests.push(url);
      return new Response(url);
    },
  });
  const decoder = {
    name: "fixture",
    load: async (body, url) => {
      decoded.push(url);
      return body.text();
    },
  };
  manager.setURLModifier(() => "https://cdn.test/shared");
  const first = manager.load("models/a", decoder);
  manager.setURLModifier(() => "https://cdn.test/new");
  const joined = manager.load("models/a", decoder);
  const second = manager.load("models/b", decoder);
  expect(await Promise.all([first, joined, second])).toEqual([
    "https://cdn.test/shared",
    "https://cdn.test/shared",
    "https://cdn.test/new",
  ]);
  expect(decoded).toHaveLength(2);
  expect(new Set(decoded)).toEqual(new Set(["models/a", "models/b"]));
  expect(manager.refCount("models/a", decoder)).toBe(2);
  manager.release("models/a", decoder);
  manager.release("models/a", decoder);
  manager.release("models/b", decoder);
  expect(await manager.load("models/a", decoder)).toBe("https://cdn.test/new");
  const chunks = [];
  for await (const chunk of manager.stream("models/stream"))
    chunks.push(new TextDecoder().decode(chunk));
  expect(chunks.join("")).toBe("https://cdn.test/new");
  expect(requests).toEqual([
    "https://cdn.test/shared",
    "https://cdn.test/new",
    "https://cdn.test/new",
    "https://cdn.test/new",
  ]);
  manager.dispose();
});
it("allows retry after a throwing URL modifier", async () => {
  const manager = new AssetManager({ fetch: async () => new Response("ok") });
  manager.setURLModifier(() => {
    throw new Error("unmapped");
  });
  await expect(manager.load("a", textLoader)).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
  });
  expect(manager.size).toBe(0);
  expect(await manager.setURLModifier().load("a", textLoader)).toBe("ok");
  manager.dispose();
});
