// Inventory the four documented r187 scopes and locate named TSL imports in a Git revision.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";

const { values } = parseArgs({
  options: {
    ref: { type: "string", default: "HEAD" },
    json: { type: "boolean", default: false },
  },
});
const repo = fileURLToPath(new URL("../..", import.meta.url));
function git(...args) {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}
const revision = git(
  "rev-parse",
  "--verify",
  "--end-of-options",
  values.ref + "^{commit}",
).trim();
const resolveThree = createRequire(join(repo, "packages/math/package.json"));
const root = dirname(dirname(resolveThree.resolve("three"))),
  src = join(root, "src");
const { version } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
assert.equal(
  version,
  "0.187.0",
  "Review the source mapping for this Three revision.",
);
const routes = ["three/tsl", "three/webgpu", "three"],
  barrels = ["Three.TSL.js", "Three.WebGPU.js", "Three.js"];
const bundles = await Promise.all(
  ["three.tsl.js", "three.webgpu.js", "three.module.js"].map(
    (n) => import(pathToFileURL(join(root, "build", n))),
  ),
);
const sources = await Promise.all(
  barrels.map((n) => import(pathToFileURL(join(src, n)))),
);
const [tsl, webgpu, three] = bundles;

// Resolve aliases to the declaring source file instead of counting each re-exporting barrel.
const program = ts.createProgram(
  barrels.map((f) => join(src, f)),
  {
    allowJs: true,
    maxNodeModuleJsDepth: 100,
    noLib: true,
    types: [],
    skipLibCheck: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  },
);
const checker = program.getTypeChecker();
const declarations = barrels.map((file) => {
  const sourceFile = program.getSourceFile(join(src, file));
  const seen = new Map();
  for (const symbol of checker.getExportsOfModule(
    checker.getSymbolAtLocation(sourceFile),
  )) {
    const target =
      symbol.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(symbol)
        : symbol;
    const declaration = target.valueDeclaration ?? target.declarations?.[0];
    if (declaration)
      seen.set(
        symbol.name,
        relative(src, declaration.getSourceFile().fileName)
          .split(sep)
          .join("/"),
      );
  }
  return seen;
});
// The runtime publishes these ten bindings without a same-name source-barrel export.
const extra = {};
for (const name of [
  "getTextureType",
  "getTypeFromLength",
  "hashArray",
  "hashString",
  "isArrayAsParameter",
  "mergeContext",
]) {
  assert.equal(tsl[name], tsl.NodeUtils[name]);
  extra[name] = "nodes/core/NodeUtils.js";
}
assert.equal(
  tsl.reference$1("x", "float").constructor.name,
  "ReferenceBaseNode",
);
assert.equal(tsl.reference("x", "float").constructor, tsl.ReferenceNode);
extra.reference$1 = "nodes/accessors/ReferenceBaseNode.js";
for (const name of ["ChainMap", "Color4"]) {
  assert.equal(tsl[name].name, name);
  assert.ok(
    readFileSync(join(src, "renderers/common", name + ".js"), "utf8").includes(
      "class " + name,
    ),
  );
  extra[name] = "renderers/common/" + name + ".js";
}
assert.equal(tsl.Three_TSL, webgpu.TSL);
assert.deepEqual(
  Object.keys(tsl.Three_TSL).sort(),
  Object.keys(sources[0]).sort(),
);
extra.Three_TSL = "Three.TSL.js";
// Reproduce the ledger definitions. Core and accessors use binding identity, math and
// utility functions use exported names, and compute omits each module’s default class.
const groups = Object.fromEntries(
  ["core", "accessors", "mathUtils", "compute"].map((k) => [k, new Set()]),
);
async function sourceModules(directory) {
  const directoryPath = join(src, "nodes", directory);
  return Promise.all(
    readdirSync(directoryPath)
      .filter((file) => file.endsWith(".js"))
      .sort()
      .map((file) => import(pathToFileURL(join(directoryPath, file)))),
  );
}
for (const directory of ["core", "accessors"]) {
  const moduleValues = new Set(
    (await sourceModules(directory)).flatMap((module) => [
      module,
      ...Object.values(module),
    ]),
  );
  const publishedValues = new Set();
  for (const [index, sourceBarrel] of sources.entries()) {
    for (const [name, value] of Object.entries(sourceBarrel)) {
      if (moduleValues.has(value) && Object.hasOwn(bundles[index], name))
        publishedValues.add(bundles[index][name]);
    }
  }
  for (const [name, value] of Object.entries(tsl)) {
    if (publishedValues.has(value)) groups[directory].add(name);
  }
}
for (const directory of ["math", "utils"]) {
  for (const module of await sourceModules(directory)) {
    for (const [name, value] of Object.entries(module)) {
      if (
        name !== "default" &&
        typeof value === "function" &&
        typeof tsl[name] === "function"
      )
        groups.mathUtils.add(name);
    }
  }
}
for (const module of await sourceModules("gpgpu")) {
  for (const name of Object.keys(module)) {
    if (name === "default") continue;
    assert.ok(Object.hasOwn(tsl, name), name);
    groups.compute.add(name);
  }
}
const names = Object.keys(tsl).sort(),
  inventoryCounts = Object.fromEntries(
    Object.entries(groups).map(([k, v]) => [k, v.size]),
  );
assert.deepEqual(inventoryCounts, {
  core: 109,
  accessors: 193,
  mathUtils: 178,
  compute: 46,
});
const aliases = [];
const identities = new Map();
const byName = {};
for (const name of names) {
  let file;
  for (let i = 0; i < routes.length; i++)
    if (
      Object.hasOwn(sources[i], name) &&
      Object.hasOwn(bundles[i], name) &&
      tsl[name] === bundles[i][name] &&
      declarations[i].has(name)
    ) {
      file = declarations[i].get(name);
      break;
    }
  file ??= extra[name];
  assert.ok(file, "Missing source declaration: " + name);
  const family = file.startsWith("nodes/")
    ? file.split("/").slice(0, 2).join("/")
    : file.startsWith("materials/")
      ? "materials/nodes"
      : file.startsWith("renderers/")
        ? "renderers/common"
        : "entry namespace";
  const memberships = Object.keys(groups).filter((k) => groups[k].has(name));
  assert.ok(memberships.length <= 1, name);
  const sameNameRoutes = routes.filter((_, i) =>
    Object.hasOwn(bundles[i], name),
  );
  byName[name] = {
    family,
    file,
    inventory: memberships[0] ?? null,
    sameNameRoutes,
    sameBindingRoutes: sameNameRoutes.filter(
      (route) => bundles[routes.indexOf(route)][name] === tsl[name],
    ),
    testFiles: [],
  };
  if (identities.has(tsl[name]))
    aliases.push([identities.get(tsl[name]), name]);
  else identities.set(tsl[name], name);
}
assert.equal(names.length, 819);
const outside = names.filter((name) => !byName[name].inventory);
assert.equal(outside.length, 293);
const sourceExceptions = Object.keys(extra);
const output = {
  three: version,
  fourJS: revision,
  route: "three/tsl",
  entryNames: names.length,
  inventoryNames: inventoryCounts,
  outside: outside.length,
  aliases,
  identicalSameNameAcrossBundles: {
    webgpu: names.filter(
      (name) => Object.hasOwn(webgpu, name) && webgpu[name] === tsl[name],
    ).length,
    three: names.filter(
      (name) => Object.hasOwn(three, name) && three[name] === tsl[name],
    ).length,
  },
  sameNameAcrossBundles: {
    webgpu: names.filter((name) => Object.hasOwn(webgpu, name)).length,
    three: names.filter((name) => Object.hasOwn(three, name)).length,
  },
  sourceExceptions,
  sourceBarrelExports: Object.keys(sources[0]).length,
  families: {},
  bindings: byName,
};
// Read committed blobs so an untracked fixture or local edit cannot change a revision’s result.
let matchingPaths;
try {
  matchingPaths = git(
    "grep",
    "--name-only",
    "-z",
    "-F",
    "-e",
    "three/tsl",
    revision,
    "--",
    ":(glob)tests/**",
    ":(glob)packages/*/tests/**",
  );
} catch (error) {
  if (error.status !== 1) throw error;
  matchingPaths = "";
}
const candidates = matchingPaths
  .split("\0")
  .filter(Boolean)
  .map((entry) => entry.slice(revision.length + 1))
  .filter((path) => /\.[cm]?[jt]sx?$/.test(path) && !path.endsWith(".d.ts"));
const texts = new Map(
  candidates.map((path) => [path, git("show", revision + ":" + path)]),
);
const compilerOptions = {
  allowJs: true,
  noResolve: true,
  noLib: true,
  types: [],
};
const host = ts.createCompilerHost(compilerOptions);
host.getSourceFile = (path, version) =>
  texts.has(path)
    ? ts.createSourceFile(path, texts.get(path), version, true)
    : undefined;
const tests = ts.createProgram(candidates, compilerOptions, host);
const check = tests.getTypeChecker();
const boundName = new Map(),
  namespace = new Set();
function importNamespace(id) {
  const sym = check.getSymbolAtLocation(id);
  if (sym) namespace.add(sym);
}
function bind(id, n) {
  if (!Object.hasOwn(byName, n)) return;
  const sym = check.getSymbolAtLocation(id);
  if (sym) boundName.set(sym, n);
}
function callImport(expression) {
  return (
    ts.isCallExpression(expression) &&
    expression.expression.kind === ts.SyntaxKind.ImportKeyword &&
    ts.isStringLiteral(expression.arguments[0]) &&
    expression.arguments[0].text === "three/tsl"
  );
}
for (const file of candidates) {
  const sourceFile = tests.getSourceFile(file),
    used = new Set();
  const visit = (node, fn) => {
    fn(node);
    ts.forEachChild(node, (c) => visit(c, fn));
  };
  visit(sourceFile, (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "three/tsl"
    ) {
      const binding = node.importClause?.namedBindings;
      if (!binding || node.importClause.isTypeOnly) return;
      if (ts.isNamespaceImport(binding)) importNamespace(binding.name);
      else
        for (const entry of binding.elements) {
          if (!entry.isTypeOnly)
            bind(entry.name, (entry.propertyName ?? entry.name).text);
        }
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (
        !ts.isAwaitExpression(node.initializer) ||
        !callImport(node.initializer.expression)
      )
        return;
      if (ts.isIdentifier(node.name)) importNamespace(node.name);
      if (ts.isObjectBindingPattern(node.name))
        for (const entry of node.name.elements)
          if (ts.isIdentifier(entry.name))
            bind(entry.name, (entry.propertyName ?? entry.name).text);
    }
  });
  const scan = (node) => {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    if (
      ts.isIdentifier(node) &&
      !(ts.isBindingElement(node.parent) && node === node.parent.name)
    ) {
      const local = ts.isShorthandPropertyAssignment(node.parent)
        ? check.getShorthandAssignmentValueSymbol(node.parent)
        : check.getSymbolAtLocation(node);
      const name = boundName.get(local);
      if (name) used.add(name);
      if (namespace.has(local)) {
        const parent = node.parent;
        if (ts.isPropertyAccessExpression(parent) && parent.expression === node)
          used.add(parent.name.text);
        if (
          ts.isElementAccessExpression(parent) &&
          parent.expression === node &&
          ts.isStringLiteral(parent.argumentExpression)
        )
          used.add(parent.argumentExpression.text);
        if (
          ts.isVariableDeclaration(parent) &&
          parent.initializer === node &&
          ts.isObjectBindingPattern(parent.name)
        )
          for (const binding of parent.name.elements)
            if (ts.isIdentifier(binding.name))
              used.add((binding.propertyName ?? binding.name).text);
      }
    }
    ts.forEachChild(node, scan);
  };
  scan(sourceFile);
  for (const name of used)
    if (Object.hasOwn(byName, name)) byName[name].testFiles.push(file);
}
for (const record of Object.values(byName)) {
  record.testFiles.sort();
  const row = (output.families[record.family] ??= {
    total: 0,
    inInventories: 0,
    outside: 0,
    outsideWithStaticTestReference: 0,
  });
  row.total++;
  if (record.inventory) row.inInventories++;
  else {
    row.outside++;
    if (record.testFiles.length) row.outsideWithStaticTestReference++;
  }
}
output.staticTestReferences = {
  description:
    "Bound uses of explicit named or namespace imports and literal dynamic imports from three/tsl in tests/ and packages/*/tests/. Includes reference setup; excludes fluent methods and computed lookups. A reference is not a passed comparison.",
  filesScanned: candidates.length,
  outsideWithReference: outside.filter((n) => byName[n].testFiles.length)
    .length,
};
if (values.json) console.log(JSON.stringify(output, null, 2));
else {
  console.log("three/tsl r187, fourJS", revision);
  console.log(
    "source family\tpublic names\tin inventories\toutside\toutside with static test references",
  );
  for (const [family, counts] of Object.entries(output.families).sort(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
  )) {
    console.log(
      [
        family,
        counts.total,
        counts.inInventories,
        counts.outside,
        counts.outsideWithStaticTestReference,
      ].join("\t"),
    );
  }
  console.log(
    [
      "Total",
      names.length,
      names.length - outside.length,
      outside.length,
      output.staticTestReferences.outsideWithReference,
    ].join("\t"),
  );
}
