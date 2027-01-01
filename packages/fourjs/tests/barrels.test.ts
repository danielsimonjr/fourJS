import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";

// Use Node to load both sides of the export comparison in the same module graph.
const { importBuiltBarrel, importSourceBarrel } = createRequire(
  import.meta.url,
)("./fixtures/import-source-barrel.mjs") as {
  importBuiltBarrel: (specifier: string) => Promise<object>;
  importSourceBarrel: (url: URL) => Promise<object>;
};

const manifest = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as {
  name: string;
  exports: Record<string, { types: string; import: string }>;
  dependencies: Record<string, string>;
};

describe("umbrella entry points", { timeout: 30_000 }, () => {
  it("keeps every package, integration and compatibility alias addressable", () => {
    const packages = Object.keys(manifest.dependencies)
      .filter((name) => name.startsWith("@fourjs/"))
      .map((name) => name.replace("@fourjs/", "./"));
    expect(Object.keys(manifest.exports)).toEqual(
      expect.arrayContaining([
        ".",
        ...packages,
        "./application",
        "./scene/audio",
        "./text/node",
        "./text/sdf",
        "./text/native",
        "./text/opentype",
        "./ui/editor",
        "./compat/aliases",
        ...Object.values(threeAliases(".")),
      ]),
    );
  });

  // Resolve the actual targets. Several paths (e.g. text/sdf) differ from
  // their filenames. Load lazily, with the broad root import last.
  for (const [path, entry] of Object.entries(manifest.exports).reverse()) {
    it(`maps ${path} to matching source, declarations and runtime exports`, async () => {
      expect(entry.import).toMatch(/^\.\/dist\/.+\.js$/);
      expect(entry.types).toBe(entry.import.replace(/\.js$/, ".d.ts"));
      const types = new URL("../" + entry.types, import.meta.url);
      expect(readFileSync(types, "utf8")).toMatch(/\bexport\b/);
      const map = JSON.parse(
        readFileSync(new URL(types.href + ".map"), "utf8"),
      ) as { sources: [string] };
      const source = entry.import
        .replace("./dist/", "../src/")
        .replace(/\.js$/, ".ts");
      expect(new URL(map.sources[0], types).href).toBe(
        new URL(source, import.meta.url).href,
      );
      const original = await importSourceBarrel(
        new URL(source, import.meta.url),
      );
      const compiled = await importBuiltBarrel(manifest.name + path.slice(1));
      const names = Object.keys(original).sort();
      expect(names.length).toBeGreaterThan(0);
      expect(Object.keys(compiled).sort()).toEqual(names);
    });
  }
});
