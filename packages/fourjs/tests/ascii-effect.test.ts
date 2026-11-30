import { RenderTarget } from "@fourjs/render";
import { expect, it } from "vitest";
import { renderTargetToAscii } from "../src/ascii-effect.js";

it("prints top-down code points and area-averages each character", async () => {
  const target = new RenderTarget({ width: 2, height: 4, colorSpace: "srgb" });
  const rgba = [255, 0, 255, 255, 0, 255, 0, 255].flatMap((v) => [
    v,
    v,
    v,
    255,
  ]);
  const renderer = {
    readPixels: () => Promise.resolve(Uint8Array.from(rgba).buffer),
  };
  const options = { resolution: 1, characters: " 🟧#" };
  expect(await renderTargetToAscii(renderer, target, options)).toBe("# \n 🟧");
  expect(
    await renderTargetToAscii(renderer, target, { ...options, invert: true }),
  ).toBe(" #\n#🟧");
  expect(await renderTargetToAscii(renderer, target)).toHaveLength(1);
});

it("escapes colored glyphs, converts linear HDR values and preserves fractional coverage", async () => {
  const target = new RenderTarget({
    width: 1,
    height: 2,
    format: "rgba16float",
  });
  const renderer = {
    readPixels: () =>
      Promise.resolve(
        Float32Array.of(0.5, 2, -1, 0.5, NaN, Infinity, 0, 0).buffer,
      ),
  };
  expect(
    await renderTargetToAscii(renderer, target, {
      characters: "<",
      color: true,
      block: true,
      alpha: true,
      resolution: 1,
      scale: 2,
    }),
  ).toBe(
    '<pre style="margin:0;font:4px/1 monospace"><span style="color:rgb(188,255,0);background-color:rgb(188,255,0);opacity:0.25;">&lt;</span></pre>',
  );
  const blank = {
    readPixels: () => Promise.resolve(new Float32Array(8).buffer),
  };
  expect(
    await renderTargetToAscii(blank, target, { color: true, characters: "&>" }),
  ).toContain('color:rgb(0,0,0);">&amp;</span>');
  expect(
    await renderTargetToAscii(blank, target, {
      color: true,
      invert: true,
      characters: "&>",
    }),
  ).toContain("&gt;");
});

it("rejects invalid options before readback and requires a readable target", async () => {
  const target = new RenderTarget({ width: 1, height: 1 });
  for (const options of [
    { characters: "" },
    { resolution: 0 },
    { resolution: 2 },
    { scale: Infinity },
  ])
    await expect(renderTargetToAscii({}, target, options)).rejects.toThrow(
      RangeError,
    );
  await expect(renderTargetToAscii({}, target)).rejects.toThrow("readback");
});
