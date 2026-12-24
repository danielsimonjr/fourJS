import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { HarfBuzzShapingEngine } from "../src/harfbuzz/index.js";
const wasm = readFileSync(
  new URL("../node_modules/harfbuzzjs/hb.wasm", import.meta.url),
);
it("pins wasm and wraps content/lifecycle errors", async () => {
  expect(createHash("sha256").update(wasm).digest("hex")).toBe(
    "508aa149f78663744e6ad3e513aaac1728688f77b53dad3c46160b150d2af102",
  );
  await expect(
    HarfBuzzShapingEngine.create({ wasm: new Uint8Array(1) }),
  ).rejects.toMatchObject({ code: "UNTRUSTED_INPUT_REJECTED" });
  const e = await HarfBuzzShapingEngine.create({ wasm });
  expect(() => e.addFont(new Uint8Array(2), { maximumFontBytes: 1 })).toThrow(
    expect.objectContaining({ code: "UNTRUSTED_INPUT_REJECTED" }),
  );
  expect(() => e.addFont(new Uint8Array(16))).toThrow(
    expect.objectContaining({ code: "UNTRUSTED_INPUT_REJECTED" }),
  );
  const fontId = e.addFont(
    readFileSync(
      new URL(
        "../../../tests/fixtures/fonts/NotoSans-Regular.ttf",
        import.meta.url,
      ),
    ),
  );
  expect(
    e.shape({ text: "fi", fontId, features: { liga: 1 } })[0].glyphs,
  ).toHaveLength(1);
  expect(
    e.shape({ text: "fi", fontId, features: { liga: 0 } })[0].glyphs,
  ).toHaveLength(2);
  expect(() => e.shape({ text: "fi", fontId, direction: "ttb" })).toThrow(
    expect.objectContaining({ code: "NOT_IMPLEMENTED" }),
  );
  e.dispose();
  e.dispose();
  expect(() => e.shape({ text: "fi", fontId })).toThrow(
    expect.objectContaining({ code: "INVALID_APPLICATION_STATE" }),
  );
});
it("draws real TrueType contours with holes, ligatures and whitespace advances", async () => {
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  try {
    const fontId = engine.addFont(
      readFileSync(
        new URL(
          "../../../tests/fixtures/fonts/NotoSans-Regular.ttf",
          import.meta.url,
        ),
      ),
    );
    const query = { fontId, text: "O" };
    const [outline] = engine.paths(query);
    expect(outline.fillRings(0.005)[0].holes.length).toBe(1);
    expect(
      engine.paths({ ...query, text: "ffi", features: { liga: 1 } }),
    ).toHaveLength(1);
    const flat = engine.geometry(query),
      solid = engine.geometry(
        { ...query, text: " O" },
        { size: 2, depth: 0.4 },
      );
    const pos = solid.positions;
    const xs = [],
      zs = [];
    for (let i = 0; i < pos.length; i += 3) {
      xs.push(pos[i]);
      zs.push(pos[i + 2]);
    }
    expect(Math.min(...xs)).toBeGreaterThan(0.4);
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(0.4);
    expect(flat.positions.length).toBeGreaterThan(12);
    expect(engine.paths({ ...query, text: " " })).toEqual([]);
    expect(() => engine.paths(query, 0)).toThrow();
    flat.dispose();
    solid.dispose();
  } finally {
    engine.dispose();
  }
});
it("draws cubic OpenType outlines and places Arabic glyphs in visual order", async () => {
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  try {
    const add = (name: string) =>
      engine.addFont(
        readFileSync(
          new URL("../../../tests/fixtures/fonts/" + name, import.meta.url),
        ),
      );
    const cubic = engine
      .paths({ fontId: add("cubic-test.otf"), text: "C" })[0]
      .flatten(0.001)[0];
    expect(Math.max(...cubic.map((p) => p.y))).toBeCloseTo(0.525, 3);
    const paths = engine.paths({
      fontId: add("NotoSansArabic-Regular.ttf"),
      text: "با",
      direction: "rtl",
    });
    const left = paths.map((p) =>
      Math.min(
        ...p
          .flatten(0.01)
          .flat()
          .map((v) => v.x),
      ),
    );
    expect(left).toHaveLength(2);
    expect(left[0]).toBeGreaterThan(left[1]);
  } finally {
    engine.dispose();
  }
});
it("refuses script and language tags that are not ASCII before HarfBuzz copies them", async () => {
  const engine = await HarfBuzzShapingEngine.create({ wasm });
  try {
    const fontId = engine.addFont(
      readFileSync(
        new URL(
          "../../../tests/fixtures/fonts/NotoSans-Regular.ttf",
          import.meta.url,
        ),
      ),
    );
    for (const tags of [{ language: "en\u00e9" }, { script: "Lat\u00f1" }]) {
      expect(() => engine.shape({ text: "a", fontId, ...tags })).toThrow(
        expect.objectContaining({
          code: "INVALID_APPLICATION_STATE",
          cause: expect.objectContaining({
            message: "Script and language tags must be ASCII",
          }),
        }),
      );
    }
    expect(
      engine.shape({ text: "a", fontId, script: "Latn", language: "en" })[0]
        .glyphs,
    ).toHaveLength(1);
  } finally {
    engine.dispose();
  }
});
