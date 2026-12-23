import { expect, it } from "vitest";
import { assetDirectory, resolveAssetUri } from "../src/asset-uri.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it.each([
  "https://cdn.example:8043/models/model.gltf",
  "http://files.example/model.obj",
])(
  "resolves hosted child paths and absolute references as the r187 LoaderUtils does for %s",
  (document) => {
    const r187 = recording.inOrder(
      `resolves hosted child paths and absolute ${document}`,
    );

    for (const child of [
      "/textures/albedo.png",
      "/images/a.ktx2?size=2#lod",
      "//other.example/tex.png",
      "https://another.example/a",
      "data:text/plain;base64,QQ==",
      "blob:https://example.test/abc",
      "textures/diffuse.png",
    ])
      expect(resolveAssetUri(document, child)).toBe(r187("resolveURL"));
  },
);
it("keeps file-relative roots lexical and retains protocol-relative document authorities", () => {
  expect(resolveAssetUri("model.gltf", "/assets/bin")).toBe("/assets/bin");
  expect(resolveAssetUri("//cdn.example/models/robot", "/assets/bin")).toBe(
    "//cdn.example/assets/bin",
  );
  expect(resolveAssetUri("https://cdn.example?path=/other", "/asset")).toBe(
    "https://cdn.example/asset",
  );
});

it("extracts containing directories and preserves empty child references", () => {
  const r187 = recording.inOrder("extracts containing directories");

  for (const url of [
    "model.gltf",
    "models/model.gltf",
    "/assets/",
    "https://cdn.example/models/robot.gltf",
  ]) {
    expect(assetDirectory(url)).toBe(r187("extractUrlBase"));
    expect(resolveAssetUri(url, "")).toBe(r187("resolveURL"));
  }
  expect(assetDirectory("https://cdn.example?next=/other/file")).toBe(
    "https://cdn.example/",
  );
  expect(assetDirectory("models/../meshes/robot.glb#part/1")).toBe("meshes/");
});

it("preserves significant empty segments in hosted asset paths without changing authority", () => {
  const r187 = recording.inOrder("preserves significant empty segments");

  const base = "https://cdn.example/a//models/scene.json?token=42";
  expect(assetDirectory(base)).toBe("https://cdn.example/a//models/");
  for (const child of ["maps//a.png?x=1#layer", "maps//", "img.png"]) {
    expect(resolveAssetUri(base, child)).toBe(r187("resolveURL"));
  }
  expect(resolveAssetUri(base, "../maps//../a.png")).toBe(
    new URL("../maps//../a.png", base).href,
  );
  expect(resolveAssetUri("/a/scene.json", "..//elsewhere.example/img")).toBe(
    "/elsewhere.example/img",
  );
});
