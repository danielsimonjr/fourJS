import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { Font } from "three/addons/loaders/FontLoader.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { parseOpenTypeTypeface } from "../src/opentype/index.js";
import { TypefaceFont, textGeometry } from "../src/index.js";

const require = createRequire(import.meta.url);
const local = (name) => pathToFileURL(require.resolve(name)).href;
// The pinned loader imports its parser from a CDN. Run its actual source against the identical local version.
const loaderSource = readFileSync(
  require.resolve("three/addons/loaders/TTFLoader.js"),
  "utf8",
)
  .replace(
    "'three'",
    JSON.stringify(new URL("three.module.js", local("three")).href),
  )
  .replace(
    "'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/+esm'",
    JSON.stringify(local("opentype.js")),
  );
const { TTFLoader } = await import(
  "data:text/javascript;base64," + Buffer.from(loaderSource).toString("base64")
);
const fontBytes = (name) =>
  readFileSync(
    new URL("../../../tests/fixtures/fonts/" + name, import.meta.url),
  );

it.each([
  ["NotoSans-Regular.ttf", "B O\n?é", false],
  ["NotoSans-Regular.ttf", "B O", true],
  ["cubic-test.otf", "C", false],
  ["cubic-test.otf", "C", true],
])(
  "converts %s for %s with r187 reversed winding %s",
  (file, text, reversed) => {
    const bytes = fontBytes(file),
      loader = new TTFLoader();
    loader.reversed = reversed;
    const reference = loader.parse(new Uint8Array(bytes).buffer);
    const native = parseOpenTypeTypeface(bytes, { reversed });
    const paths = native.paths(text, { size: 8 });
    expect(paths.length).toBeGreaterThan(0);
    const oracle = new TypefaceFont(reference).paths(text, { size: 8 });
    expect(paths.map((p) => p.commands)).toEqual(oracle.map((p) => p.commands));
    const options = { size: 8, depth: 2, curveSegments: 4 };
    const a = textGeometry(text, { ...options, font: native }),
      b = new TextGeometry(text, { ...options, font: new Font(reference) });
    try {
      const points = (positions) => {
        const result = new Set();
        for (let i = 0; i < positions.length; i += 3)
          result.add(
            [positions[i], positions[i + 1], positions[i + 2]]
              .map((v) => Math.round(v * 1000))
              .join(","),
          );
        return result;
      };
      expect(points(a.positions)).toEqual(points(b.attributes.position.array));
    } finally {
      a.dispose();
      b.dispose();
    }
  },
);

it("respects byte views, the configured byte limit and invalid font data", () => {
  const bytes = fontBytes("cubic-test.otf"),
    padded = Buffer.concat([Buffer.alloc(9), bytes, Buffer.alloc(7)]);
  expect(
    parseOpenTypeTypeface(padded.subarray(9, 9 + bytes.length)),
  ).toBeInstanceOf(TypefaceFont);
  expect(() =>
    parseOpenTypeTypeface(new Uint8Array(bytes).buffer, {
      maximumFontBytes: 1,
    }),
  ).toThrow(/limit/);
  expect(() => parseOpenTypeTypeface(new Uint8Array([0, 1, 2]))).toThrow();
});
