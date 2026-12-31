#!/usr/bin/env node
// Fail when tracked code, a manifest or bun.lock uses Three.js, Babylon.js,
// rhino3dm, meshoptimizer, hdrify, hdrify-icc, harfbuzzjs or opentype.js. The repository keeps their recorded
// results, not the packages.
//
//   node tools/check-removed-packages.mjs             list every use and fail
//   node tools/check-removed-packages.mjs --summary   count the uses by folder
//
// Source files are parsed, so only module specifiers and node_modules paths count.
// Alias names, `fourJS/compat/three`, comments and quoted code are ignored.
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("..", import.meta.url));
// TypeScript 7 at the workspace root has no JavaScript parser API.
const ts = createRequire(new URL("./docs/package.json", import.meta.url))(
  "typescript",
);

/**
 * Uses that must remain. An entry covers the named module, its subpaths and its
 * installed files in one source file. It needs a reason and at least one match, so the list cannot outlive the
 * code it describes.
 * @type {{ file: string, specifier: string, reason: string }[]}
 */
export const allowlist = [
  {
    file: "tools/docs/record-three-surface.mjs",
    specifier: "three",
    reason:
      "Regenerates the recorded r187 surface after a one-off local install.",
  },
  {
    file: "tests/fixtures/compat-client.mts",
    specifier: "three",
    reason: "Typechecks a client whose compiler paths map three to fourJS.",
  },
  {
    file: "tests/fixtures/compat-addons.mts",
    specifier: "three",
    reason:
      "Checks controls and model exchange declarations through exact fourJS aliases.",
  },
  {
    file: "packages/fourjs/tests/fixtures/migrating-scene.mjs",
    specifier: "three",
    reason: "Runs an unchanged client whose aliases map three to fourJS.",
  },
  {
    file: "packages/fourjs/tests/fixtures/use-compat.mjs",
    specifier: "three",
    reason: "Rejects any resolution into an installed copy of three.",
  },
  {
    file: "packages/materials/tests/glsl-tsl-module.test.mjs",
    specifier: "three",
    reason: "Writes a stand-in three/tsl module to run generated TSL.",
  },
  {
    file: "tools/reference/record-meshoptimizer.mjs",
    specifier: "meshoptimizer",
    reason:
      "Regenerates the recorded meshoptimizer results after a one-off local install.",
  },
];

const packages = [
  "three",
  "@types/three",
  "@babylonjs/[^/]+",
  "babylonjs(?:-[^/]+)?",
  "rhino3dm(?:-[^/]+)?",
  "meshoptimizer",
  "hdrify(?:-icc)?",
  "harfbuzzjs",
  "opentype\\.js",
].join("|");
const bare = new RegExp(`^(?:npm:)?(?:${packages})(?:@[^/]*)?(?:/|$)`);
const nested = new RegExp(
  `(?:^|/)(?:node_modules/(?:${packages})|(?:${packages})@[^/]+)(?:/|$)`,
);
const mention =
  /three|babylonjs|rhino3dm|meshoptimizer|hdrify|harfbuzzjs|opentype\.js/;

/** Whether a module specifier, dependency name or installed path is a removed package. */
export function isRemovedPackage(specifier) {
  return bare.test(specifier) || nested.test(specifier);
}

const mockMethods = new Set([
  "mock",
  "doMock",
  "unmock",
  "doUnmock",
  "importActual",
  "importMock",
  "requireActual",
]);

/** The static text of a string, or the part of a template before its first value. */
function literalText(node) {
  if (!node) return undefined;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text;
}

/**
 * Module specifiers and node_modules paths in one JavaScript or TypeScript file.
 * @param {string} text
 * @param {string} [name]
 * @returns {{ specifier: string, line: number }[]}
 */
export function moduleReferences(text, name = "module.ts") {
  const kind = /\.[jt]sx$/.test(name)
    ? ts.ScriptKind.TSX
    : /\.[cm]?js$/.test(name)
      ? ts.ScriptKind.JSX
      : ts.ScriptKind.TS;
  const source = ts.createSourceFile(
    name,
    text,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const found = [];
  const add = (node, specifier = literalText(node)) => {
    if (specifier === undefined) return;
    const { line } = source.getLineAndCharacterOfPosition(
      node.getStart(source),
    );
    found.push({ specifier, line: line + 1 });
  };
  for (const reference of source.typeReferenceDirectives) {
    const { line } = source.getLineAndCharacterOfPosition(reference.pos);
    found.push({ specifier: reference.fileName, line: line + 1 });
  }

  const requires = new Set(["require"]);
  const isCreateRequire = (node) =>
    node &&
    ts.isCallExpression(node) &&
    (ts.isIdentifier(node.expression)
      ? node.expression.text === "createRequire"
      : ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "createRequire");
  const isRequire = (node) =>
    isCreateRequire(node) || (ts.isIdentifier(node) && requires.has(node.text));
  const isImportMeta = (node) =>
    ts.isMetaProperty(node) &&
    node.keywordToken === ts.SyntaxKind.ImportKeyword;
  /** Whether the first argument of a call names a module. */
  function loadsModule({ expression }) {
    if (expression.kind === ts.SyntaxKind.ImportKeyword) return true;
    if (isRequire(expression)) return true;
    if (!ts.isPropertyAccessExpression(expression)) return false;
    const { expression: owner, name: method } = expression;
    if (method.text === "resolve")
      return isRequire(owner) || isImportMeta(owner);
    return (
      ts.isIdentifier(owner) &&
      /^(?:vi|vitest|jest)$/.test(owner.text) &&
      mockMethods.has(method.text)
    );
  }
  const visit = (node, action) => {
    action(node);
    ts.forEachChild(node, (child) => visit(child, action));
  };
  visit(source, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      isCreateRequire(node.initializer)
    )
      requires.add(node.name.text);
  });
  visit(source, (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      add(node.moduleSpecifier);
    else if (ts.isExternalModuleReference(node)) add(node.expression);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      add(node.argument.literal);
    else if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name))
      add(node.name);
    else if (ts.isCallExpression(node)) {
      if (loadsModule(node)) add(node.arguments[0]);
      // join(root, "node_modules", "three", ...)
      const at = node.arguments.findIndex(
        (argument) => literalText(argument) === "node_modules",
      );
      const next = at < 0 ? undefined : literalText(node.arguments[at + 1]);
      if (next !== undefined)
        add(node.arguments[at + 1], "node_modules/" + next);
    } else if (
      (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
      literalText(node).trim().split(/\s/).length === 1
    ) {
      // A path into an installed copy is a dependency, however it is read.
      const path = literalText(node).match(
        /(?:^|(?<=\/))node_modules\/.+/,
      )?.[0];
      if (path) add(node, path);
    }
  });
  return found.filter(({ specifier }) => isRemovedPackage(specifier));
}

/** References in every inline script and import map of an HTML page. */
function htmlReferences(text) {
  const found = [];
  for (const match of text.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
  )) {
    const [, attributes, body] = match;
    const before = text.slice(0, match.index).split("\n").length;
    const start =
      before + match[0].slice(0, match[0].indexOf(">")).split("\n").length - 1;
    const src = attributes.match(/\bsrc\s*=\s*["']([^"']+)["']/)?.[1];
    if (src && isRemovedPackage(src))
      found.push({ specifier: src, line: before });
    if (/type\s*=\s*["']importmap["']/.test(attributes)) {
      for (const [, target] of body.matchAll(/:\s*"([^"]+)"/g))
        if (isRemovedPackage(target))
          found.push({ specifier: target, line: before });
    } else if (!/type\s*=\s*["'](?!module|text\/javascript)/.test(attributes))
      for (const { specifier, line } of moduleReferences(body, "inline.js"))
        found.push({ specifier, line: start + line - 1 });
  }
  return found;
}

/** Removed packages among the dependencies and overrides of a package.json. */
function manifestReferences(text) {
  const manifest = JSON.parse(text);
  const sections = [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "peerDependenciesMeta",
    "optionalDependencies",
    "overrides",
    "resolutions",
    "patchedDependencies",
  ];
  const lines = text.split("\n");
  return sections.flatMap((section) =>
    Object.entries(manifest[section] ?? {})
      .filter(
        ([name, value]) =>
          isRemovedPackage(name) ||
          (typeof value === "string" && isRemovedPackage(value)),
      )
      .map(([name]) => ({
        specifier: `${section}.${name}`,
        line: lines.findIndex((line) => line.includes(`"${name}"`)) + 1,
      })),
  );
}

/** Removed packages named anywhere in a Bun lockfile, one per line. */
function lockReferences(text) {
  return text.split("\n").flatMap((content, index) => {
    const name = [...content.matchAll(/"([^"\s]+)"/g)]
      .map((match) => match[1])
      .find((value) => isRemovedPackage(value) || nestedLockKey.test(value));
    return name ? [{ specifier: name, line: index + 1 }] : [];
  });
}
// Bun keys a nested copy by its dependent, for example "example/three".
const nestedLockKey = new RegExp(`/(?:${packages})$`);

/** Packages named by the `types` option of a tsconfig file. */
function tsconfigReferences(text, file) {
  const { config } = ts.parseConfigFileTextToJson(file, text);
  const types = config?.compilerOptions?.types ?? [];
  return types.filter(isRemovedPackage).map((specifier) => ({
    specifier,
    line:
      text.split("\n").findIndex((line) => line.includes(`"${specifier}"`)) + 1,
  }));
}

/**
 * Uses of a removed package in one tracked file.
 * @param {string} file repository-relative path
 * @param {string} text
 * @returns {{ file: string, specifier: string, line: number }[]}
 */
export function removedPackageReferences(file, text) {
  if (!mention.test(text)) return [];
  const base = file.slice(file.lastIndexOf("/") + 1);
  let found = [];
  if (base === "package.json") found = manifestReferences(text);
  else if (base === "bun.lock") found = lockReferences(text);
  else if (/^tsconfig.*\.json$/.test(base))
    found = tsconfigReferences(text, file);
  else if (/\.[cm]?[jt]sx?$/.test(base)) found = moduleReferences(text, base);
  else if (/\.html?$/.test(base)) found = htmlReferences(text);
  return found.map((reference) => ({ file, ...reference }));
}

/** Split uses into violations and allowed ones, and report unused allowances. */
export function applyAllowlist(references, allowed = allowlist) {
  const used = new Set();
  const violations = references.filter(({ file, specifier }) => {
    const name = specifier.replace(/^.*node_modules\//, "");
    const entry = allowed.find(
      (item) =>
        item.file === file &&
        (name === item.specifier || name.startsWith(item.specifier + "/")),
    );
    if (entry) used.add(entry);
    return !entry;
  });
  return { violations, unused: allowed.filter((entry) => !used.has(entry)) };
}

/** Scan every tracked file in the working tree. */
export function scanRepository(directory = root) {
  const files = execFileSync("git", ["ls-files", "-z"], {
    cwd: directory,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
  const references = [];
  let scanned = 0;
  for (const file of files) {
    const path = join(directory, file);
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) continue;
    if (!/\.(?:[cm]?[jt]sx?|html?|json|lock)$/.test(file)) continue;
    scanned++;
    references.push(
      ...removedPackageReferences(file, readFileSync(path, "utf8")),
    );
  }
  return { references, scanned };
}

/** Folder that owns a file, such as packages/math/tests or tools/docs. */
function folderOf(file) {
  const parts = file.split("/").slice(0, -1);
  return parts.slice(0, 3).join("/") || ".";
}

function main() {
  const { values } = parseArgs({
    options: { summary: { type: "boolean", default: false } },
  });
  const { references, scanned } = scanRepository();
  if (!scanned) throw new Error("No tracked source files found");
  const { violations, unused } = applyAllowlist(references);
  if (values.summary) {
    const folders = new Map();
    for (const { file } of violations) {
      const row = folders.get(folderOf(file)) ?? { files: new Set(), uses: 0 };
      row.files.add(file);
      row.uses++;
      folders.set(folderOf(file), row);
    }
    console.log("files\tuses\tfolder");
    for (const [folder, { files, uses }] of [...folders].sort(([a], [b]) =>
      a < b ? -1 : 1,
    ))
      console.log([files.size, uses, folder].join("\t"));
  } else
    for (const { file, line, specifier } of violations)
      console.error(`${file}:${line}: ${specifier}`);
  for (const { file, specifier } of unused)
    console.error(`Unused allowlist entry: ${file} (${specifier})`);
  const offending = new Set(violations.map(({ file }) => file)).size;
  console.log(
    `check-removed-packages: ${violations.length} uses in ${offending} of ${scanned} files`,
  );
  if (violations.length || unused.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
