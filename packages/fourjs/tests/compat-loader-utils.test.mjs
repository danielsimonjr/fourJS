import { afterEach, expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { Cache, LoaderUtils } from "../src/compat/loader-utils.js";
const recording = recorded(
  new URL("../../assets/tests/asset-uri.test.mjs", import.meta.url),
);

it("matches recorded r187 directory extraction and empty references", () => {
  const r = recording.inOrder("extracts containing directories");
  for (const source of [
    "model.gltf",
    "models/model.gltf",
    "/assets/",
    "https://cdn.example/models/robot.gltf",
  ]) {
    const directory = LoaderUtils.extractUrlBase(source);
    expect(directory).toBe(r("extractUrlBase"));
    expect(LoaderUtils.resolveURL("", directory)).toBe(r("resolveURL"));
  }
});

it.each([
  "https://cdn.example:8043/models/model.gltf",
  "http://files.example/model.obj",
])("matches recorded hosted, root and absolute references for %s", (source) => {
  const r = recording.inOrder(
    `resolves hosted child paths and absolute ${source}`,
  );
  const path = LoaderUtils.extractUrlBase(source);
  for (const child of [
    "/textures/albedo.png",
    "/images/a.ktx2?size=2#lod",
    "//other.example/tex.png",
    "https://another.example/a",
    "data:text/plain;base64,QQ==",
    "blob:https://example.test/abc",
    "textures/diffuse.png",
  ])
    expect(LoaderUtils.resolveURL(child, path)).toBe(r("resolveURL"));
});

it("retains significant separators and lexical prefixes passed to the loading manager", () => {
  const r = recording.inOrder("preserves significant empty segments");
  const path = LoaderUtils.extractUrlBase(
    "https://cdn.example/a//models/scene.json?token=42",
  );
  for (const file of ["maps//a.png?x=1#layer", "maps//", "img.png"])
    expect(LoaderUtils.resolveURL(file, path)).toBe(r("resolveURL"));
  expect(LoaderUtils.extractUrlBase("./scenes/world.gltf#map/mesh")).toBe(
    "./scenes/",
  );
  expect(LoaderUtils.resolveURL("../map.png", "./scenes/")).toBe(
    "./scenes/../map.png",
  );
  expect(LoaderUtils.resolveURL("image.png")).toBe("image.png");
  expect(LoaderUtils.resolveURL(undefined, "ignore")).toBe("");
});

afterEach(() => {
  Cache.clear();
  Cache.enabled = false;
});

it("retains entries by identity only when enabled, and removes or clears while disabled", () => {
  expect(Cache.enabled).toBe(false);
  const asset = { id: "chair" };
  Cache.add("a", asset);
  Cache.enabled = true;
  expect(Cache.get("a")).toBeUndefined();
  Cache.add("a", asset);
  expect(Cache.get("a")).toBe(asset);
  Cache.enabled = false;
  expect(Cache.get("a")).toBeUndefined();
  Cache.add("a", "ignored");
  Cache.enabled = true;
  expect(Cache.get("a")).toBe(asset);
  Cache.enabled = false;
  Cache.remove("a");
  Cache.enabled = true;
  expect(Cache.get("a")).toBeUndefined();
  Cache.add("b", 0);
  Cache.add("c", false);
  expect(Cache.get("b")).toBe(0);
  expect(Cache.get("c")).toBe(false);
  Cache.enabled = false;
  Cache.clear();
  Cache.enabled = true;
  expect(Cache.get("b")).toBeUndefined();
  expect(Cache.get("c")).toBeUndefined();
});

it("handles reserved object names as ordinary cache keys", () => {
  Cache.enabled = true;
  for (const key of ["__proto__", "toString", "constructor"]) {
    expect(Cache.get(key)).toBeUndefined();
    Cache.add(key, { marker: 1 });
    expect(Cache.get(key)).toEqual({ marker: 1 });
    Cache.add(key, { marker: 2 });
    expect(Cache.get(key)).toEqual({ marker: 2 });
    Cache.remove(key);
    expect(Cache.get(key)).toBeUndefined();
  }
  expect(Object.getPrototypeOf(Cache.files)).toBeNull();
});
