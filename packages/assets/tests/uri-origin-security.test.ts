import { isFourError } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import { isAbsoluteUri, resolveAssetUri } from "../src/asset-uri.js";
import {
  createGltfLoader,
  parseAssetManifest,
  type FetchResponse,
} from "../src/index.js";

/**
 * What a browser's URL parser makes of a reference on a page at `page`:
 * `fetch(reference)` goes to this origin.
 */
function originOf(reference: string, page: string): string {
  return new URL(reference, page).origin;
}

const PAGES = ["http://app.example/viewer/", "https://app.example/viewer/"];

/** References that are not relative to the asset once a URL parser reads them. */
const DISGUISED = [
  "\\\\evil.example/a.bin",
  "/\\evil.example/a.bin",
  "\\/evil.example/a.bin",
  " //evil.example/a.bin",
  "\t//evil.example/a.bin",
  "/\t/evil.example/a.bin",
  " https://evil.example/a.bin",
  "ht\ntps://evil.example/a.bin",
  "\u0001https://evil.example/a.bin",
];

/** Relative references whose lexical resolution must not produce an origin. */
const TRAVERSING = [
  "../../../\\evil.example/a.bin",
  "../../..//evil.example/a.bin",
  "x/../\\\\evil.example/a.bin",
  "../../../\t/\t/evil.example/a.bin",
  "./https://evil.example/a.bin",
  "./http://evil.example/a.bin",
  "x/../https:\\\\evil.example/a.bin",
  "x/../ https://evil.example/a.bin",
  "x/../ //evil.example/a.bin",
];

const BASES = [
  "model.gltf",
  "models/model.gltf",
  "/models/model.gltf",
  "./model.gltf",
  "https://app.example/models/model.gltf",
  "http://app.example/models/model.gltf",
];

describe("asset URI origin confinement", () => {
  it.each(DISGUISED)("reads %j as not relative to the asset", (uri) => {
    expect(isAbsoluteUri(uri)).toBe(true);
  });

  it("keeps every relative reference on the document's origin", () => {
    for (const base of BASES)
      for (const uri of TRAVERSING)
        for (const page of PAGES) {
          if (/^https?:/.test(base) && !base.startsWith(new URL(page).protocol))
            continue;
          const resolved = resolveAssetUri(base, uri);
          expect(
            originOf(resolved, page),
            `${JSON.stringify(uri)} against ${base} gave ${JSON.stringify(resolved)}`,
          ).toBe(originOf(base, page));
        }
  });

  it("leaves ordinary references as they were", () => {
    expect(resolveAssetUri("model.gltf", "textures/a b.png")).toBe(
      "textures/a b.png",
    );
    expect(resolveAssetUri("models/model.gltf", "../tex/a.png?v=1#x")).toBe(
      "tex/a.png?v=1#x",
    );
    expect(resolveAssetUri("/models/model.gltf", "a.bin")).toBe(
      "/models/a.bin",
    );
    expect(resolveAssetUri("model.gltf", "../a.bin")).toBe("../a.bin");
    expect(isAbsoluteUri("textures/a:b.png")).toBe(false);
    expect(isAbsoluteUri("textures\\a.png")).toBe(false);
  });

  it("reads a backslash in a relative path as the separator a browser makes of it", () => {
    expect(resolveAssetUri("models/model.gltf", "textures\\a.png")).toBe(
      "models/textures/a.png",
    );
  });
});

function gltfWithBuffer(uri: string): FetchResponse {
  const text = JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ uri, byteLength: 4 }],
  });
  return {
    ok: true,
    status: 200,
    text: () => Promise.resolve(text),
    json: () => Promise.resolve(JSON.parse(text) as unknown),
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  };
}

describe("glTF subresource origin confinement", () => {
  it.each(
    [...DISGUISED, ...TRAVERSING].flatMap((uri) =>
      ["model.gltf", "/models/model.gltf"].map((base) => [uri, base] as const),
    ),
  )("never fetches %j from another origin (document %s)", async (uri, base) => {
    const fetched: string[] = [];
    const loader = createGltfLoader({
      fetch: (url: string) => {
        fetched.push(url);
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(""),
          json: () => Promise.resolve(null),
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)),
        });
      },
    });
    try {
      await loader.load(gltfWithBuffer(uri), base);
    } catch (error) {
      expect(isFourError(error)).toBe(true);
    }
    for (const url of fetched)
      for (const page of PAGES)
        expect(originOf(url, page), JSON.stringify(url)).toBe(
          new URL(page).origin,
        );
  });
});

describe("asset manifest origin confinement", () => {
  it.each(DISGUISED)("refuses %j as another origin", (url) => {
    expect(() => parseAssetManifest({ robot: { url } }, "m.json")).toThrow(
      /another origin/,
    );
  });

  it("still accepts same-origin shapes", () => {
    expect(
      parseAssetManifest({ a: { url: "/models/a.glb" }, b: { url: "b.glb" } }),
    ).toEqual({ a: { url: "/models/a.glb" }, b: { url: "b.glb" } });
  });
});
