import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";

it("type-checks a strict browser client against the built exact alias declarations", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const paths = {};
  for (const [specifier, target] of Object.entries(
    threeAliases(manifest.name),
  )) {
    const entry = manifest.exports["." + target.slice(manifest.name.length)];
    expect(entry.types).toMatch(/^\.\/dist\/compat\/.+\.d\.ts$/);
    paths[specifier] = [resolve(root, entry.types)];
  }
  const temp = mkdtempSync(join(tmpdir(), "fourjs-compat-types-"));
  try {
    const project = join(temp, "tsconfig.json");
    const config = {
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        target: "ES2022",
        module: "NodeNext",
      },
      files: [resolve(root, "../../tests/fixtures/compat-client.mts")],
    };
    // Compile the identical source first with the pinned @types/three, then
    // ensure every alias resolves to its advertised declaration file.
    function compile(options) {
      writeFileSync(
        project,
        JSON.stringify({
          ...config,
          compilerOptions: { ...config.compilerOptions, ...options },
        }),
      );
      const result = spawnSync(
        process.execPath,
        [
          resolve(root, "../../node_modules/typescript/bin/tsc"),
          "--project",
          project,
          "--listFiles",
          "--pretty",
          "false",
        ],
        { encoding: "utf8" },
      );
      if (result.error) throw result.error;
      const diagnostics = result.stdout
        .split("\n")
        .filter((line) => line.includes("error TS"))
        .join("\n");
      expect(result.status, diagnostics + result.stderr).toBe(0);
      return result.stdout.replaceAll("\\", "/");
    }
    expect(compile({})).toContain("@types/three/");
    const selected = compile({ paths });
    for (const [declaration] of Object.values(paths))
      expect(selected).toContain(declaration.replaceAll("\\", "/"));
    expect(selected).not.toContain("@types/three/");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}, 30000);
