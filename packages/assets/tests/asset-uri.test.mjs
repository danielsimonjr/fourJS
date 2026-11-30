import { LoaderUtils } from "three";
import { expect, it } from "vitest";
import { resolveAssetUri } from "../src/asset-uri.js";

it.each([
  "https://cdn.example:8043/models/model.gltf",
  "http://files.example/model.obj",
])(
  "resolves hosted child paths and absolute references as the pinned r187 LoaderUtils does for %s",
  (document) => {
    const directory = LoaderUtils.extractUrlBase(document);
    for (const child of [
      "/textures/albedo.png",
      "/images/a.ktx2?size=2#lod",
      "//other.example/tex.png",
      "https://another.example/a",
      "data:text/plain;base64,QQ==",
      "blob:https://example.test/abc",
      "textures/diffuse.png",
    ])
      expect(resolveAssetUri(document, child)).toBe(
        LoaderUtils.resolveURL(child, directory),
      );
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
