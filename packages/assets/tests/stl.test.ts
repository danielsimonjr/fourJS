import { describe, expect, it } from "vitest";
import { createStlLoader } from "../src/index.js";

const solid = `solid a face
facet normal 0 0 1
outer loop
vertex .0 +0e+1 0
vertex 1. 0 0
vertex 0 1 0
endloop
endfacet
endsolid a face`;

/** Builds a two-facet Magics STL whose first facet inherits the header's color. */
function coloredFile(): ArrayBuffer {
  const data = new ArrayBuffer(184);
  const bytes = new Uint8Array(data);
  bytes.set(new TextEncoder().encode("solid a binary header"));
  bytes.set(new TextEncoder().encode("COLOR="), 70);
  bytes.set([128, 64, 32, 128], 76);
  const view = new DataView(data);
  view.setUint32(80, 2, true);
  for (let face = 0; face < 2; face++) {
    const at = 84 + 50 * face;
    const values = [0, 0, 1, 0, 0, face, 1, 0, face, 0, 1, face];
    values.forEach((v, i) => view.setFloat32(at + 4 * i, v, true));
  }
  view.setUint16(132, 0x8000, true);
  view.setUint16(182, 31 << 5, true);
  return data;
}

describe("createStlLoader", () => {
  it("loads multi-solid ASCII with scientific notation and CRLF line endings", async () => {
    const loader = createStlLoader();
    const mesh = await loader.load(
      new Response(
        "\uFEFF" +
          solid.replaceAll("\n", "\r\n") +
          "\n" +
          solid.replaceAll("a face", "part two"),
      ),
      "mesh.stl",
    );
    expect([...mesh.positions]).toEqual([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
    expect([...mesh.normals]).toEqual([
      0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    ]);
    expect(mesh.colors).toBeUndefined();
    expect(mesh.solids).toEqual([
      { name: "a face", firstVertex: 0, vertexCount: 3 },
      { name: "part two", firstVertex: 3, vertexCount: 3 },
    ]);
  });

  it("reads binary STL even with a solid prefix, and decodes both Magics color paths", async () => {
    const mesh = await createStlLoader().load(
      new Response(coloredFile()),
      "model.stl",
    );
    expect([...mesh.positions.slice(-9)]).toEqual([0, 0, 1, 1, 0, 1, 0, 1, 1]);
    expect([...mesh.normals.slice(-9)]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(mesh.solids).toEqual([]);
    expect(mesh.colors).toHaveLength(24);
    expect(mesh.colors![0]).toBeCloseTo(0.2158605, 6);
    expect(mesh.colors![1]).toBeCloseTo(0.05126946, 6);
    expect(mesh.colors![2]).toBeCloseTo(0.01444384, 6);
    expect(mesh.colors![3]).toBeCloseTo(128 / 255, 6);
    expect([...mesh.colors!.slice(20, 23)]).toEqual([0, 1, 0]);
    const plain = coloredFile();
    new Uint8Array(plain).fill(0, 0, 80);
    expect(
      (await createStlLoader().load(new Response(plain), "plain.stl")).colors,
    ).toBeUndefined();
  });

  it("refuses malformed records and non-finite positions and normals", async () => {
    const loader = createStlLoader();
    for (const text of [
      "",
      "not STL",
      solid.replace("endfacet", ""),
      solid.replace("endsolid", "solid"),
      solid.replace(".0", "1e100"),
      solid.replace("endloop", "vertex 0 0 0 endloop"),
    ]) {
      await expect(
        loader.load(new Response(text), "bad.stl"),
      ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
    }
    for (const offset of [84, 96]) {
      const invalid = coloredFile();
      new DataView(invalid).setFloat32(offset, NaN, true);
      await expect(
        loader.load(new Response(invalid), "bad.stl"),
      ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
    }
    await expect(
      loader.load(new Response(coloredFile().slice(0, -1)), "bad.stl"),
    ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
  });

  it("enforces input and output budgets and captures limits at construction", async () => {
    expect(() => createStlLoader({ maximumBytes: Infinity })).toThrow(
      RangeError,
    );
    expect(() => createStlLoader({ maximumDecodedBytes: 0 })).toThrow(
      RangeError,
    );
    const config = { maximumDecodedBytes: 71 };
    const loader = createStlLoader(config);
    config.maximumDecodedBytes = 1024;
    await expect(loader.load(new Response(solid), "big.stl")).rejects.toThrow(
      "maximumDecodedBytes",
    );
    await expect(
      createStlLoader({ maximumDecodedBytes: 239 }).load(
        new Response(coloredFile()),
        "big.stl",
      ),
    ).rejects.toThrow("maximumDecodedBytes");
    await expect(
      createStlLoader({ maximumBytes: 1 }).load(new Response(solid), "big.stl"),
    ).rejects.toThrow("maximumBytes");
    const empty = await createStlLoader().load(
      new Response("solid\nendsolid"),
      "empty.stl",
    );
    expect(empty.positions).toHaveLength(0);
  });
});

it("parses caller-owned binary and ASCII STL with configured byte limits", async () => {
  expect(createStlLoader().parse(solid)).toEqual(
    await createStlLoader().load(new Response(solid), "ascii.stl"),
  );
  for (const data of [coloredFile(), new TextEncoder().encode(solid).buffer]) {
    const loader = createStlLoader({ maximumBytes: data.byteLength });
    expect(loader.parse(data)).toEqual(
      await loader.load(new Response(data), "mesh.stl"),
    );
    expect(() =>
      createStlLoader({ maximumBytes: data.byteLength - 1 }).parse(data),
    ).toThrow(/maximumBytes/);
  }
});

it("decodes paired raw facets plus a final unpaired facet and locates non-finite data", () => {
  const data = new ArrayBuffer(84 + 3 * 50);
  const view = new DataView(data);
  view.setUint32(80, 3, true);
  const positions: number[] = [];
  const normals: number[] = [];
  for (let face = 0; face < 3; face++) {
    const normal = [face, 0, 1];
    const points = Array.from({ length: 9 }, (_, i) => face * 10 + i);
    [...normal, ...points].forEach((n, i) =>
      view.setFloat32(84 + 50 * face + i * 4, n, true),
    );
    positions.push(...points);
    normals.push(...normal, ...normal, ...normal);
  }
  const loader = createStlLoader();
  const mesh = loader.parse(data);
  expect([...mesh.positions]).toEqual(positions);
  expect([...mesh.normals]).toEqual(normals);
  view.setFloat32(84 + 100 + 44, Infinity, true);
  expect(() => loader.parse(data)).toThrow(/Non-finite STL vertex/);
  view.setFloat32(84 + 50, NaN, true);
  expect(() => loader.parse(data)).toThrow(/Non-finite STL facet normal/);
});
