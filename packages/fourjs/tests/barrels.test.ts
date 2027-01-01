import { existsSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { constants, Script } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";

// Vitest's V8 coverage needs its own transform for every source import.
// Fall back to that transform if the worker does not expose coverage state.
const worker = globalThis as typeof globalThis & {
  __vitest_worker__?: { config?: { coverage?: { enabled?: boolean } } };
};
const nodeMajor = Number(process.versions.node.split(".")[0]);
const useNativeImports =
  nodeMajor >= 22 &&
  nodeMajor < 26 &&
  worker.__vitest_worker__?.config?.coverage?.enabled === false;

// Node 26 removed transform mode from the API and its types. The native
// path only calls this overload on versions that still support it.
const transformTypeScript =
  stripTypeScriptTypes as typeof stripTypeScriptTypes &
    ((
      source: string,
      options: { mode: "transform"; sourceMap: boolean; sourceUrl: string },
    ) => string);

// Keep both plain imports in Node so they share the same dependency cache.
const importBarrel = useNativeImports
  ? (new Script("(specifier) => import(specifier)", {
      filename: fileURLToPath(import.meta.url),
      importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
    }).runInThisContext() as (specifier: string) => Promise<object>)
  : (specifier: string) => import(/* @vite-ignore */ specifier);
const sourceRoot = new URL("../src/", import.meta.url).href;

/** Import a source barrel through Node with the package's TypeScript paths. */
async function importSourceBarrel(url: URL) {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.startsWith(sourceRoot) &&
        specifier.startsWith(".") &&
        specifier.endsWith(".js")
      ) {
        const source = new URL(
          specifier.replace(/\.js$/, ".ts"),
          context.parentURL,
        );
        if (source.href.startsWith(sourceRoot) && existsSync(source)) {
          return nextResolve(source.href, context);
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (!url.startsWith(sourceRoot) || !url.endsWith(".ts")) {
        return nextLoad(url, context);
      }
      return {
        format: "module",
        source: transformTypeScript(readFileSync(new URL(url), "utf8"), {
          mode: "transform",
          sourceMap: true,
          sourceUrl: url,
        }),
        shortCircuit: true,
      };
    },
  });

  try {
    return await importBarrel(url.href);
  } finally {
    hooks.deregister();
  }
}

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
      if (useNativeImports) {
        // No earlier test imports this module, so Node runs it here. A module
        // reset would load the whole graph again through Vitest's transform.
        const entry =
          manifest.exports["./compat/addons/offscreen/offscreen.js"];
        await importBarrel(new URL("../" + entry.import, import.meta.url).href);
      } else {
        vi.resetModules();
        await import(
          /* @vite-ignore */ manifest.name +
            "/compat/addons/offscreen/offscreen.js"
        );
      }
      expect(typeof scope.onmessage).toBe("function");
    } finally {
      if (had) scope.onmessage = previous;
      else delete scope.onmessage;
    }
  });

  // Load individual packages before the add-ons that depend on them. A
  // cold add-on import otherwise pays for the entire shared graph at once.
  // Keep the broad compatibility and root barrels last.
  const entries = Object.entries(manifest.exports);
  const packages = entries.filter(
    ([path]) => path !== "." && !path.startsWith("./compat/"),
  );
  const compat = entries.filter(
    ([path]) => path === "." || path.startsWith("./compat/"),
  );
  for (const [path, entry] of [...packages, ...compat.reverse()]) {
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
      const original = useNativeImports
        ? await importSourceBarrel(new URL(source, import.meta.url))
        : await importBarrel(source);
      const compiled = await importBarrel(manifest.name + path.slice(1));
      const names = Object.keys(original).sort();
      if (sideEffectOnly.has(path)) expect(names).toEqual([]);
      else expect(names.length).toBeGreaterThan(0);
      expect(Object.keys(compiled).sort()).toEqual(names);
    });
  }
});
