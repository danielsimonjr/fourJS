import { expect, it } from "vitest";
import { createObjLoader, createMtlLoader } from "@fourjs/assets";
import { Group } from "@fourjs/scene";
import { Texture } from "@fourjs/render";
import { instantiateObj } from "../src/obj-import.js";
it("instantiates triangle, line and point ranges using shared linear-light materials", async () => {
  const asset = await createObjLoader().load(
    new Response(
      "o part\ng body\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl red paint\nf 1 2 3\nl 1 2\np 3",
    ),
    "part.obj",
  );
  const materials = await createMtlLoader().load(
    new Response("newmtl red paint\nKd .5 0 0\nNs 30\nd .5"),
    "part.mtl",
  );
  const model = instantiateObj(asset, materials);
  const parent = new Group();
  parent.add(model.scene);
  expect(model.draws.map(({ mesh }) => mesh.geometry.mode)).toEqual([
    "triangles",
    "lines",
    "points",
  ]);
  expect(model.draws[0].range.groups).toEqual(["body"]);
  const material = model.draws[0].mesh.material;
  expect(model.draws.every(({ mesh }) => mesh.material === material)).toBe(
    true,
  );
  expect(material.baseColor[0]).toBeCloseTo(0.214041);
  expect(material.transparent).toBe(true);
  expect(material.roughness).toBe(0.25);
  model.dispose();
  expect(model.scene.parent).toBeNull();
});
it("passes sampler options to the resolver and supplies UVs for a textured face without coordinates", async () => {
  const obj = await createObjLoader().load(
    new Response("v 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl ink\nf 1 2 3"),
    "x.obj",
  );
  const lib = await createMtlLoader().load(
    new Response("newmtl ink\nmap_Kd -o .5 .25 -s 2 3 -clamp on ink.png"),
    "x.mtl",
  );
  const texture = new Texture({ width: 1, height: 1 });
  const model = instantiateObj(obj, lib, (binding, channel) => {
    expect([binding.uri, binding.clamp, channel]).toEqual([
      "ink.png",
      true,
      "diffuse",
    ]);
    return texture;
  });
  expect(model.draws[0].mesh.material.map).toBe(texture);
  expect(model.draws[0].mesh.geometry.uvs).toEqual(new Float32Array(6));
  expect(model.draws[0].mesh.material.textureTransformRows).not.toBeNull();
  model.dispose();
  expect(texture.disposed).toBe(false);
  texture.dispose();
});
it("loads libraries once, preserves declaration precedence and resolves texture paths from the MTL directory", async () => {
  const { createNativeObjLoader } = await import("../src/obj-loader.js");
  const files: string[] = [];
  const textures: string[] = [];
  const loader = createNativeObjLoader({
    readLibrary: (url) => {
      files.push(url);
      return Promise.resolve(
        new Response(
          "newmtl red\nmap_Kd ../maps/" +
            (url.endsWith("a.mtl") ? "a.png" : "b.png"),
        ),
      );
    },
    resolveTexture: (binding) => {
      textures.push(binding.uri);
      return undefined;
    },
  });
  const model = await loader.load(
    new Response(
      "mtllib lib/a.mtl lib/b.mtl lib/a.mtl\nv 0 0 0\np 1\nusemtl red\np 1",
    ),
    "https://example.org/models/shape.obj?v=1",
  );
  expect(files).toEqual([
    "https://example.org/models/lib/a.mtl",
    "https://example.org/models/lib/b.mtl",
  ]);
  expect(textures).toEqual(["https://example.org/models/maps/a.png"]);
  model.dispose();
  await expect(
    createNativeObjLoader({
      readLibrary: () => Promise.resolve(new Response(null, { status: 404 })),
    }).load(new Response("mtllib bad.mtl\nv 0 0 0\np 1"), "x.obj"),
  ).rejects.toThrow(/404/);
});

it("applies external MTL producer conventions to native OBJ draw materials", async () => {
  const { createNativeObjLoader } = await import("../src/obj-loader.js");
  const instance = await createNativeObjLoader({
    normalizeRGB: true,
    invertTrProperty: true,
    readLibrary: () =>
      Promise.resolve(new Response("newmtl ink\nKd 128 0 255\nTr .25")),
  }).load(
    new Response("mtllib paint.mtl\nv 0 0 0\nusemtl ink\np 1"),
    "model.obj",
  );
  const material = instance.draws[0].mesh.material;
  expect(material.baseColor[0]).toBeCloseTo(0.2158605, 6);
  expect(material.baseColor.slice(1)).toEqual([0, 1, 0.25]);
  instance.dispose();
});
