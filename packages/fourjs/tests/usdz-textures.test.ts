import { inflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { boxGeometry } from "@fourjs/geometry";
import {
  LitMaterial,
  StandardMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Group } from "@fourjs/scene";
import { Mesh, Texture } from "@fourjs/render";
import { exportMeshSceneUsdz, exportMeshSceneUsdzAsync } from "../src/usdz.js";
import { packageUsdz } from "../src/usdz-package.js";

function unzip(bytes: Uint8Array<ArrayBuffer>) {
  const v = new DataView(bytes.buffer),
    decoder = new TextDecoder();
  const end = bytes.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let central = v.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(central, true)).toBe(0x02014b50);
    const local = v.getUint32(central + 42, true),
      nameLength = v.getUint16(central + 28, true);
    const name = decoder.decode(
      bytes.subarray(central + 46, central + 46 + nameLength),
    );
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    expect(v.getUint16(local + 8, true)).toBe(0);
    expect(v.getUint32(local + 14, true)).toBe(v.getUint32(central + 16, true));
    const offset =
      local +
      30 +
      v.getUint16(local + 26, true) +
      v.getUint16(local + 28, true);
    expect(offset % 64).toBe(0);
    files.set(
      name,
      bytes.subarray(offset, offset + v.getUint32(local + 18, true)),
    );
    central += 46 + nameLength;
  }
  expect(central).toBe(end);
  return files;
}
function scanlines(file: Uint8Array) {
  const length = new DataView(file.buffer, file.byteOffset).getUint32(33);
  return Array.from(inflateSync(file.subarray(41, 41 + length)));
}

it("embeds reusable images and material networks with native rows, channels, wraps and signed normals", () => {
  const color = new Texture({
    width: 1,
    height: 2,
    colorSpace: "srgb",
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    data: Uint8Array.of(255, 0, 0, 64, 0, 0, 255, 128),
  });
  const packed = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(255, 0, 128, 255),
  });
  const material = new StandardMaterial({
    baseColor: [0.25, 0.5, 0.75, 0.5],
    opacity: 0.8,
    map: color,
    metalRoughnessMap: packed,
    normalMap: packed,
    occlusionMap: packed,
    emissiveMap: color,
    clearcoatMap: packed,
    clearcoatRoughnessMap: packed,
    roughness: 0.3,
    metalness: 0.6,
    occlusionStrength: 0.2,
    normalScale: 0.5,
    normalScaleY: 2,
    normalMapFlipY: true,
    alphaCutoff: 0.45,
    clearcoat: 0.8,
    clearcoatRoughness: 0.4,
    emissive: [1, 2, 3],
    textureTransforms: {
      map: {
        texCoord: 1,
        repeat: [2, -3],
        rotation: Math.PI / 2,
        offset: [0.25, -0.5],
      },
    },
  });
  const g = boxGeometry();
  g.uvs1 = g.uvs!.map((v) => 1 - v);
  const root = new Group();
  root.add(
    new Mesh(g, material),
    new Mesh(g, material),
    new Mesh(g, new UnlitMaterial({ map: color, transparent: true })),
  );
  const data = exportMeshSceneUsdz(root),
    files = unzip(data);
  expect([...files.keys()]).toEqual([
    "scene.usda",
    "textures/image0.png",
    "textures/image1.png",
    "textures/image2.png",
  ]);
  expect(scanlines(files.get("textures/image0.png")!)).toEqual([
    0, 0, 0, 255, 128, 0, 255, 0, 0, 64,
  ]);
  expect(scanlines(files.get("textures/image2.png")!)).toEqual([
    0, 159, 255, 128, 255,
  ]);
  const text = new TextDecoder().decode(files.get("scene.usda"));
  expect(text.match(/def Material "Material"/g)).toHaveLength(2);
  expect(
    text.match(/rel material:binding = <\/Scene\/N0_\/N1_\/Material>/g),
  ).toHaveLength(2);
  for (const expected of [
    "texCoord2f[] primvars:st1",
    'string inputs:varname = "st1"',
    'uniform token info:id = "UsdTransform2d"',
    "float2 inputs:translation = (0.25, -0.5)",
    "float inputs:rotation = 90",
    "float2 inputs:scale = (2, -3)",
    'token inputs:wrapS = "repeat"',
    'token inputs:wrapT = "mirror"',
    'token inputs:sourceColorSpace = "sRGB"',
    "BaseColor.outputs:a>",
    "MetalRoughness.outputs:g>",
    "MetalRoughness.outputs:b>",
    "Emission.outputs:rgb>",
    "Normal.outputs:rgb>",
    "Clearcoat.outputs:r>",
    "CoatRoughness.outputs:g>",
    "float inputs:opacityThreshold = 0.45",
    'token inputs:opacityMode = "presence"',
    "float4 inputs:scale = (0.25, 0.5, 0.75, 0.4)",
    "float4 inputs:bias = (0.8, 0, 0, 0)",
    "float4 inputs:bias = (-1, -1, -1, 0)",
    "color3f inputs:emissiveColor.connect = </Scene/N0_/N3_/Material/BaseColor.outputs:rgb>",
  ])
    expect(text).toContain(expected);
  expect(exportMeshSceneUsdz(root)).toEqual(data);
});

it("shares unmodified raw normal images, caches converted variants and ignores unused unlit maps", () => {
  const tex = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(32, 128, 255, 255),
  });
  const g = boxGeometry(),
    root = new Group();
  function add(m: StandardMaterial) {
    root.add(new Mesh(g, m));
  }
  add(
    new StandardMaterial({
      map: tex,
      normalMap: tex,
      textureTransforms: { normalMap: { repeat: [0, 2] } },
    }),
  );
  add(new StandardMaterial({ normalMap: tex, normalMapFlipY: true }));
  add(new StandardMaterial({ normalMap: tex, normalMapFlipY: true }));
  const srgb = new Texture({
    width: 1,
    height: 1,
    colorSpace: "srgb",
    data: Uint8Array.of(128, 128, 255, 255),
  });
  add(new StandardMaterial({ normalMap: srgb }));
  const disposed = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array(4),
  });
  disposed.dispose();
  add(new StandardMaterial({ unlit: true, map: tex, normalMap: disposed }));
  const files = unzip(exportMeshSceneUsdz(root));
  expect(files.size).toBe(4);
  expect(scanlines(files.get("textures/image1.png")!)).toEqual([
    0, 32, 127, 255, 255,
  ]);
  expect(scanlines(files.get("textures/image2.png")!)).toEqual([
    0, 55, 55, 255, 255,
  ]);
  add(new StandardMaterial({ normalMap: disposed }));
  expect(() => exportMeshSceneUsdz(root)).toThrow(/live CPU-backed/);
});

it("aligns entries when the next header needs no padding or fewer than four bytes", () => {
  for (let length = 0; length < 64; length++) {
    const payload = Uint8Array.from({ length }, (_, i) => i);
    const files = unzip(
      packageUsdz([
        { name: "scene.usda", data: payload },
        { name: "textures/image0.png", data: Uint8Array.of(42) },
      ]),
    );
    expect(files.get("scene.usda")).toEqual(payload);
    expect(files.get("textures/image0.png")).toEqual(Uint8Array.of(42));
  }
  expect(() => packageUsdz(new Array(65536))).toThrow(/ZIP32/);
});

it("binds Lambert colors and maps to lit diffuse surfaces", () => {
  const g = boxGeometry(),
    root = new Group();
  const flat = new LitMaterial({ color: [0.4, 0.5, 0.6, 0.7], opacity: 0.5 });
  const texture = new Texture({
    width: 1,
    height: 1,
    data: Uint8Array.of(50, 100, 150, 200),
  });
  const mapped = new LitMaterial({
    color: [0.4, 0.5, 0.6, 0.7],
    opacity: 0.5,
    map: texture,
  });
  root.add(new Mesh(g, flat), new Mesh(g, mapped));
  const files = unzip(exportMeshSceneUsdz(root));
  const text = new TextDecoder().decode(files.get("scene.usda"));
  expect(text).toContain("color3f inputs:diffuseColor = (0.4, 0.5, 0.6)");
  expect(text).toContain(
    "color3f inputs:diffuseColor.connect = </Scene/N0_/N2_/Material/BaseColor.outputs:rgb>",
  );
  expect(text).toContain("float4 inputs:scale = (0.4, 0.5, 0.6, 0.35)");
  expect(
    text.match(/color3f inputs:emissiveColor = \(0, 0, 0\)/g),
  ).toHaveLength(2);
  expect(text.match(/float inputs:ior = 1\n/g)).toHaveLength(2);
});

it("ships a single-channel image with opaque alpha and zero green/blue", () => {
  const texture = new Texture({
    width: 1,
    height: 1,
    format: "r8unorm",
    data: Uint8Array.of(91),
  });
  const material = new StandardMaterial({ occlusionMap: texture });
  const root = new Group(),
    geometry = boxGeometry();
  root.add(new Mesh(geometry, material));
  const files = unzip(exportMeshSceneUsdz(root));
  expect(scanlines(files.get("textures/image0.png")!)).toEqual([
    0, 91, 0, 0, 255,
  ]);
  material.dispose();
  texture.dispose();
  geometry.dispose();
});

it("caps packaged PNG dimensions and preserves texel channels in narrow images", () => {
  for (const [width, height] of [
    [6, 2],
    [2, 6],
    [6, 1],
    [1, 6],
    [2, 2],
  ]) {
    const data = Uint8Array.from({ length: width * height * 4 }, (_, i) => i);
    const map = new Texture({ width, height, data });
    const mesh = new Mesh(boxGeometry(), new StandardMaterial({ map }));
    const bytes = unzip(exportMeshSceneUsdz(mesh, { maxTextureSize: 2 })).get(
      "textures/image0.png",
    )!;
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    const w = view.getUint32(16),
      h = view.getUint32(20);
    expect([w, h]).toEqual([width >= height ? 2 : 1, height >= width ? 2 : 1]);
    const expected: number[] = [];
    for (let y = 0; y < h; y++) {
      expected.push(0);
      for (let x = 0; x < w; x++) {
        const offset =
          4 *
          (Math.floor(((h - y - 0.5) * height) / h) * width +
            Math.floor(((x + 0.5) * width) / w));
        expected.push(...data.subarray(offset, offset + 4));
      }
    }
    expect(scanlines(bytes)).toEqual(expected);
  }
  for (const maxTextureSize of [0, 1.5, Infinity])
    expect(() => exportMeshSceneUsdz(new Group(), { maxTextureSize })).toThrow(
      /maxTextureSize/,
    );
});

it("keeps collapsed UV axes finite with Quick Look compensation enabled", () => {
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const material = new StandardMaterial({
    map: texture,
    textureTransforms: { map: { repeat: [0, 2], offset: [0.25, 1] } },
  });
  const geometry = boxGeometry();
  try {
    const archive = unzip(
      exportMeshSceneUsdz(new Mesh(geometry, material), {
        quickLookCompatible: true,
      }),
    );
    const stage = new TextDecoder().decode(archive.get("scene.usda"));
    expect(stage).toContain("float2 inputs:translation = (0.25, 0.5)");
  } finally {
    geometry.dispose();
    material.dispose();
    texture.dispose();
  }
});

it("converts only emitted compressed textures and reuses pixels for all normal variants", async () => {
  const map = new Texture({
    width: 4,
    height: 4,
    format: "bc7-rgba-unorm",
    levels: [new Uint8Array(16)],
  });
  const hiddenMap = new Texture({
    width: 4,
    height: 4,
    format: "bc7-rgba-unorm",
    levels: [new Uint8Array(16)],
  });
  const material = new StandardMaterial({
    map,
    normalMap: map,
    normalMapFlipY: true,
  });
  const hiddenMaterial = new StandardMaterial({ map: hiddenMap });
  const geometry = boxGeometry();
  const root = new Group();
  const hidden = new Mesh(geometry, hiddenMaterial);
  hidden.visible = false;
  root.add(new Mesh(geometry, material), new Mesh(geometry, material), hidden);
  let calls = 0;
  const pixels = {
    width: 1,
    height: 2,
    data: Uint8Array.of(20, 128, 255, 255, 30, 127, 255, 255),
  };
  try {
    expect(() => exportMeshSceneUsdz(root)).toThrow(/async converter/);
    await expect(exportMeshSceneUsdzAsync(root)).rejects.toThrow(
      /async converter/,
    );
    await expect(
      exportMeshSceneUsdzAsync(root, {
        onlyVisible: true,
        decompressTexture: () => ({ ...pixels, height: 1 }),
      }),
    ).rejects.toThrow(/tightly packed RGBA8/);
    await expect(
      exportMeshSceneUsdzAsync(root, {
        onlyVisible: true,
        decompressTexture: () => Promise.reject(new Error("decoder failed")),
      }),
    ).rejects.toThrow("decoder failed");
    for (let run = 1; run <= 2; run++) {
      const files = unzip(
        await exportMeshSceneUsdzAsync(root, {
          onlyVisible: true,
          decompressTexture(source, limit) {
            expect(source).toBe(map);
            expect(limit).toBe(Infinity);
            calls++;
            return Promise.resolve(pixels);
          },
        }),
      );
      expect(calls).toBe(run);
      expect(files.size).toBe(3);
      expect(scanlines(files.get("textures/image0.png")!)).toEqual([
        0, 30, 127, 255, 255, 0, 20, 128, 255, 255,
      ]);
      expect(scanlines(files.get("textures/image1.png")!)).toEqual([
        0, 30, 128, 255, 255, 0, 20, 127, 255, 255,
      ]);
    }
    expect(map.disposed).toBe(false);
    await expect(
      exportMeshSceneUsdzAsync(root, {
        onlyVisible: true,
        decompressTexture: async () => {
          await Promise.resolve();
          map.dispose();
          return pixels;
        },
      }),
    ).rejects.toThrow(/live source/);
  } finally {
    map.dispose();
    hiddenMap.dispose();
    material.dispose();
    hiddenMaterial.dispose();
    geometry.dispose();
  }
});
