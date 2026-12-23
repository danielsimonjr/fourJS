import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

function compile(files, options = {}) {
  const temp = mkdtempSync(join(tmpdir(), "fourjs-browser-types-"));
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
        ...options,
      },
      files,
    };
    writeFileSync(project, JSON.stringify(config));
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
      .filter((line) => line.includes("error TS"));
    return {
      status: result.status,
      files: result.stdout.replaceAll("\\", "/"),
      message: diagnostics.join("\n") + result.stderr,
    };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function compileCleanly(files, options) {
  const { status, message, files: listed } = compile(files, options);
  expect(status, message).toBe(0);
  return listed;
}

/**
 * SHA-256 of the client that compiled without errors against @types/three
 * 0.187.0. After an edit, install that package with `bun add --no-save`,
 * compile the client without `paths`, and update the hash.
 */
const CHECKED_CLIENT =
  "f4a967b71aed93ee4e4794ea513416daed34f2b80bd814a29305c6f7e05fbf0c";

it("type-checks a strict browser client against the built exact alias declarations", () => {
  const paths = {};
  for (const [specifier, target] of Object.entries(
    threeAliases(manifest.name),
  )) {
    const entry = manifest.exports["." + target.slice(manifest.name.length)];
    expect(entry.types).toMatch(/^\.\/dist\/compat\/.+\.d\.ts$/);
    paths[specifier] = [resolve(root, entry.types)];
  }
  const client = resolve(root, "../../tests/fixtures/compat-client.mts");
  const source = readFileSync(client, "utf8").replaceAll("\r\n", "\n");
  expect(createHash("sha256").update(source).digest("hex")).toBe(
    CHECKED_CLIENT,
  );
  // Nothing but the aliases can resolve the client's imports.
  const unmapped = compile([client]);
  for (const specifier of Object.keys(paths))
    expect(unmapped.message).toContain(`Cannot find module '${specifier}'`);
  // Every alias resolves to its advertised declaration file.
  const selected = compileCleanly([client], { paths });
  for (const [declaration] of Object.values(paths))
    expect(selected).toContain(declaration.replaceAll("\\", "/"));
  expect(selected).not.toContain("@types/three/");
}, 30000);

it("checks every public declaration in an ES2022 browser without ambient Node types", () => {
  // Loading all entry points includes both Rapier adapters. Node's ambient
  // types otherwise mask a missing Symbol.dispose declaration in a browser.
  const declarations = Object.values(manifest.exports).map(({ types }) =>
    resolve(root, types),
  );
  const selected = compileCleanly(declarations);
  expect(selected).not.toContain("@types/node/");
}, 30000);
