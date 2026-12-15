import { expect, it } from "vitest";
import { LoadingManager } from "three";
import {
  AssetLoaderRegistry,
  AssetManager,
  textLoader,
  jsonLoader,
} from "../src/index.js";

it("matches r187 first-match, regular expression state and identity-based removal", () => {
  const native = new AssetLoaderRegistry(),
    upstream = new LoadingManager();
  function exercise(r) {
    const generic = /\.json/g,
      special = /manifest/,
      sticky = /test/y;
    expect(
      r.addHandler(generic, textLoader).addHandler(special, jsonLoader),
    ).toBe(r);
    const query = () => r.getHandler("manifest.json");
    const results = [query(), query(), r.getHandler("no-match")];
    r.addHandler(generic, jsonLoader).removeHandler(/\.json/g);
    results.push(query());
    r.removeHandler(generic);
    results.push(query());
    r.removeHandler(special);
    results.push(query());
    r.addHandler(sticky, textLoader);
    results.push(r.getHandler("test"), r.getHandler("test"));
    return results;
  }
  expect(exercise(native)).toEqual(exercise(upstream));
  const uri = "alias",
    handle = /scene/;
  const manager = new AssetManager();
  const rewrite = (url) => (url === "alias" ? "scene.gltf" : url);
  manager.setURLModifier(rewrite);
  upstream.setURLModifier(rewrite);
  upstream.addHandler(handle, jsonLoader);
  native.addHandler(handle, jsonLoader);
  expect(native.getHandler(manager.resolveURL(uri))).toBe(
    upstream.getHandler(upstream.resolveURL(uri)),
  );
  upstream.removeHandler(handle);
  native.removeHandler(handle);
  expect(native.getHandler("scene.gltf")).toBe(
    upstream.getHandler("scene.gltf"),
  );
  manager.dispose();
});
it("reuses the selected decoder identity for native cache ownership", async () => {
  const registry = new AssetLoaderRegistry().addHandler(/\.txt$/, textLoader);
  let requests = 0;
  const manager = new AssetManager({
    fetch: async () => {
      requests++;
      return new Response("hello");
    },
  });
  const url = "notes.txt",
    loader = registry.getHandler(url);
  const [a, b] = await Promise.all([
    manager.load(url, loader),
    manager.load(url, registry.getHandler(url)),
  ]);
  expect([a, b, requests, manager.refCount(url, loader)]).toEqual([
    "hello",
    "hello",
    1,
    2,
  ]);
  manager.release(url, loader);
  manager.release(url, loader);
  expect(manager.has(url, loader)).toBe(false);
  manager.dispose();
});
