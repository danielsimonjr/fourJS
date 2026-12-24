/**
 * §96: a model file may name resources relative to itself only, unless the
 * loader opts in. A hostile file must not choose the host an image or
 * material library is fetched from.
 */
import { AssetManager } from "@fourjs/assets";
import { isFourError } from "@fourjs/core";
import { expect, it, vi } from "vitest";

import { framedTds } from "../../assets/tests/tds-fixture.js";
import { createNativeObjLoader } from "../src/obj-loader.js";
import { resolveModelResource } from "../src/resource-uri.js";
import { createTdsSceneLoader } from "../src/tds-images.js";

const hostile = [
  "https://attacker.example/x.png",
  "//attacker.example/x.png",
  "\\\\attacker.example\\x.png",
  "/\\attacker.example/x.png",
  "/etc/passwd",
  "file:///etc/passwd",
  "C:\\Windows\\win.ini",
  "data:image/png;base64,AAAA",
  "javascript:alert(1)",
  " https://attacker.example/x.png",
  "\thttps://attacker.example/x.png",
  "ht\ntps://attacker.example/x.png",
  "\u0000//attacker.example/x.png",
];

it("refuses references that leave the document unless the loader opts in", () => {
  for (const uri of hostile) {
    let error: unknown;
    try {
      resolveModelResource("models/a.obj", uri, false, "texture");
    } catch (caught) {
      error = caught;
    }
    expect(isFourError(error), uri).toBe(true);
    expect((error as { code: string }).code).toBe("ASSET_LOAD_FAILED");
  }
  expect(
    resolveModelResource(
      "https://example.org/models/a.obj",
      "https://cdn.example/x.png",
      true,
      "texture",
    ),
  ).toBe("https://cdn.example/x.png");
  expect(
    resolveModelResource(
      "https://example.org/models/a.obj?v=1",
      "../maps/x y.png",
      false,
      "texture",
    ),
  ).toBe("https://example.org/maps/x y.png");
});

it("does not fetch an absolute 3DS texture name", async () => {
  const fetch = vi.fn((_url: string) =>
    Promise.resolve(new Response(Uint8Array.of(1, 2, 3, 255))),
  );
  const manager = new AssetManager({ fetch });
  const images = {
    decode: (buffer: ArrayBuffer) => ({
      width: 1,
      height: 1,
      data: new Uint8Array(buffer),
    }),
  };
  for (const name of [
    "\\\\attacker.example\\x.png",
    "http://attacker.example/x",
  ]) {
    const input = framedTds(false, undefined, name);
    await expect(
      createTdsSceneLoader({ imageManager: manager, images }).load(
        new Response(input),
        "https://example.test/sets/a.3ds",
      ),
    ).rejects.toThrow(/allowAbsoluteUris/);
  }
  expect(fetch).not.toHaveBeenCalled();
  const scene = await createTdsSceneLoader({
    imageManager: manager,
    images,
    allowAbsoluteUris: true,
  }).load(
    new Response(framedTds(false, undefined, "http://cdn.example/x.png")),
    "https://example.test/sets/a.3ds",
  );
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "http://cdn.example/x.png",
  ]);
  scene.dispose();
  manager.dispose();
});

it("does not hand an absolute OBJ library or MTL texture to the transport", async () => {
  const readLibrary = vi.fn((_url: string) =>
    Promise.resolve(
      new Response("newmtl red\nmap_Kd //attacker.example/a.png"),
    ),
  );
  await expect(
    createNativeObjLoader({ readLibrary }).load(
      new Response("mtllib https://attacker.example/a.mtl\nv 0 0 0\np 1"),
      "https://example.org/models/shape.obj",
    ),
  ).rejects.toThrow(/material library/);
  expect(readLibrary).not.toHaveBeenCalled();
  const resolveTexture = vi.fn(() => undefined);
  await expect(
    createNativeObjLoader({ readLibrary, resolveTexture }).load(
      new Response("mtllib a.mtl\nv 0 0 0\nusemtl red\np 1"),
      "https://example.org/models/shape.obj",
    ),
  ).rejects.toThrow(/texture/);
  expect(resolveTexture).not.toHaveBeenCalled();
  const textures: string[] = [];
  const model = await createNativeObjLoader({
    readLibrary,
    allowAbsoluteUris: true,
    resolveTexture: (binding) => {
      textures.push(binding.uri);
      return undefined;
    },
  }).load(
    new Response("mtllib a.mtl\nv 0 0 0\nusemtl red\np 1"),
    "https://example.org/models/shape.obj",
  );
  expect(textures).toEqual(["//attacker.example/a.png"]);
  model.dispose();
});
