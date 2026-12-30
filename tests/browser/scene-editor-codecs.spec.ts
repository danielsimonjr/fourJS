import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Original 8×8 image, four red rows over four blue rows. Encoded with basisu 1.16.4
// using -ktx2 and -ktx2 -uastc respectively. No codec or external files needed for test inputs.
const samples = [
  "q0tUWCAyMLsNChoKAAAAAAEAAAAIAAAACAAAAAAAAAAAAAAAAQAAAAEAAAABAAAAaAAAACwAAACUAAAAJAAAALgAAAAAAAAAggAAAAAAAAA6AQAAAAAAAAEAAAAAAAAAAAAAAAAAAAAsAAAAAAAAAAIAKACjAQIAAwMAAAAAAAAAAAAAAAA/AAAAAAAAAAAA/////x8AAABLVFh3cml0ZXIAQmFzaXMgVW5pdmVyc2FsIDEuMTYAAAIAAQAqAAAABQAAACsAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAgwEQAAAAAAADiRAQwEQAAAAAAgCQgAEwACAAAAAAgBgATAAAAAAAACCasqqqqAjTARAAAAAAAABJFAJgAEAAAAABAFAImAgAAAAAAkDYCwASAAAAAAAAiEAAA",
  "q0tUWCAyMLsNChoKAAAAAAEAAAAIAAAACAAAAAAAAAAAAAAAAQAAAAEAAAACAAAAaAAAACwAAACUAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAC4AAAAAAAAACIAAAAAAAAAQAAAAAAAAAAsAAAAAAAAAAIAKACmAQIAAwMAAAAAAAAAAAAAAAB/AAAAAAAAAAAA/////x8AAABLVFh3cml0ZXIAQmFzaXMgVW5pdmVyc2FsIDEuMTYAACi1L/0gQM0AAHj3HwDgH3oAFwDg/x8C4AEDAADkmSgUwAg=",
];

test("imports local Basis KTX2 textures with the correct row orientation", async ({
  page,
}) => {
  test.setTimeout(120000);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto("http://localhost:4211/");
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true", {
    timeout: 30000,
  });
  expect(requests.some((url) => url.includes("basis_capi_transcoder"))).toBe(
    false,
  );
  const raw = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1]);
  const gltf = {
    asset: { version: "2.0" },
    extensionsUsed: ["KHR_texture_basisu"],
    extensionsRequired: ["KHR_texture_basisu"],
    buffers: [{ uri: "data.bin", byteLength: raw.byteLength }],
    bufferViews: [
      { buffer: 0, byteLength: 36 },
      { buffer: 0, byteLength: 24, byteOffset: 36 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5126, count: 3, type: "VEC2" },
    ],
    images: samples.map((_, i) => ({
      uri: i + ".ktx2",
      mimeType: "image/ktx2",
    })),
    textures: samples.map((_, source) => ({
      extensions: { KHR_texture_basisu: { source } },
    })),
    materials: samples.map((_, index) => ({
      pbrMetallicRoughness: { baseColorTexture: { index } },
    })),
    meshes: samples.map((_, material) => ({
      primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material }],
    })),
    nodes: samples.map((_, mesh) => ({ mesh, name: "Stripe " + mesh })),
    scenes: [{ nodes: [0, 1] }],
    scene: 0,
  };
  await page.locator("#models").setInputFiles([
    {
      name: "stripes.gltf",
      mimeType: "model/gltf+json",
      buffer: Buffer.from(JSON.stringify(gltf)),
    },
    {
      name: "data.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(raw.buffer),
    },
    ...samples.map((sample, i) => ({
      name: i + ".ktx2",
      mimeType: "image/ktx2",
      buffer: Buffer.from(sample, "base64"),
    })),
  ]);
  await expect(page.locator("#items")).toContainText("Stripe 1", {
    timeout: 30000,
  });
  expect(
    requests.filter(
      (url) => url.includes("basis_capi_transcoder") && url.endsWith(".wasm"),
    ),
  ).toHaveLength(1);
  const downloaded = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  const data = await readFile(await (await downloaded).path(), "utf8");
  const { items } = JSON.parse(data) as {
    items: { name: string; texture?: string }[];
  };
  const surfaces = items.filter((item) => item.name.startsWith("Stripe "));
  expect(surfaces).toHaveLength(2);
  for (const surface of surfaces) {
    expect(surface.texture).toMatch(/^data:image\/png;base64,/);
    const rows = await page.evaluate(async (uri) => {
      const image = new Image();
      image.src = uri;
      await image.decode();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(image, 0, 0);
      return [
        ctx.getImageData(0, 0, 1, 1).data[0],
        ctx.getImageData(0, 7, 1, 1).data[2],
      ];
    }, surface.texture!);
    expect(Math.min(...rows)).toBeGreaterThan(240);
  }
});
