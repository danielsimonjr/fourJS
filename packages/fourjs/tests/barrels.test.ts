import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";

const manifest = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as {
  name: string;
  exports: Record<string, { types: string; import: string }>;
  dependencies: Record<string, string>;
  sideEffects: readonly string[];
};

// Entries imported only for their effect. r187 gives them no export.
const sideEffectOnly = new Set(["./compat/addons/offscreen/offscreen.js"]);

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

  it("lists each side-effect-only entry in exports and sideEffects", () => {
    for (const path of sideEffectOnly) {
      const entry = manifest.exports[path];
      expect(entry).toBeDefined();
      expect(manifest.sideEffects).toContain(entry?.import);
    }
  });

  it("installs the worker message listener when offscreen is imported", async () => {
    const scope = globalThis as unknown as { onmessage?: unknown };
    const had = "onmessage" in scope;
    const previous = scope.onmessage;
    try {
      scope.onmessage = null;
      vi.resetModules();
      await import(
        /* @vite-ignore */ manifest.name +
          "/compat/addons/offscreen/offscreen.js"
      );
      expect(typeof scope.onmessage).toBe("function");
    } finally {
      if (had) scope.onmessage = previous;
      else delete scope.onmessage;
    }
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
      const original = (await import(/* @vite-ignore */ source)) as object;
      const compiled = (await import(
        /* @vite-ignore */ manifest.name + path.slice(1)
      )) as object;
      const names = Object.keys(original).sort();
      if (sideEffectOnly.has(path)) expect(names).toEqual([]);
      else expect(names.length).toBeGreaterThan(0);
      expect(Object.keys(compiled).sort()).toEqual(names);
    });
  }
});
