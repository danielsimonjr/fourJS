// Record the public surface of Three.js r187 as data. The repository does not
// install three. This is the only tool that reads the package. Run it after a
// one-off `bun add --no-save three@0.187.0` to audit or regenerate the record.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";

const VERSION = "0.187.0";
const output = fileURLToPath(new URL("./r187-surface.json", import.meta.url));

const { values: options } = parseArgs({
  options: { write: { type: "boolean", default: false } },
});

function locateThree() {
  const require = createRequire(new URL("../../package.json", import.meta.url));
  let entry;
  try {
    entry = require.resolve("three");
  } catch {
    console.error(
      `three is not installed. To read the original package, run:\n  bun add --no-save three@${VERSION}\nThe recorded surface in tools/docs/r187-surface.json needs no installation.`,
    );
    process.exit(1);
  }
  const directory = dirname(dirname(entry));
  const { version } = JSON.parse(
    readFileSync(join(directory, "package.json"), "utf8"),
  );
  assert.equal(version, VERSION, "Review the entry points of this release");
  return directory;
}

const root = locateThree();
const src = join(root, "src");
const slashes = (path) => path.split(sep).join("/");
const compareNames = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const joined = (names) => [...names].sort(compareNames).join(" ");

const entries = [
  ["three", "Three.js", "three.module.js"],
  ["three/webgpu", "Three.WebGPU.js", "three.webgpu.js"],
  ["three/tsl", "Three.TSL.js", "three.tsl.js"],
].map(([route, source, bundle]) => ({ route, source, bundle }));
for (const entry of entries) {
  entry.api = await import(pathToFileURL(join(root, "build", entry.bundle)));
  entry.barrel = await import(pathToFileURL(join(src, entry.source)));
}
const tsl = entries[2].api;

function addonFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((item) => {
    const path = join(directory, item.name);
    if (item.isDirectory()) return item.name === "libs" ? [] : addonFiles(path);
    return item.name.endsWith(".js") ? [path] : [];
  });
}
const addonRoot = join(root, "examples/jsm");
const addonPaths = addonFiles(addonRoot).sort(compareNames);

const program = ts.createProgram(
  [...entries.map(({ source }) => join(src, source)), ...addonPaths],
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

/** Each exported name with the declaration behind any re-exports. */
function declarationsOf(path) {
  const module = checker.getSymbolAtLocation(program.getSourceFile(path));
  return new Map(
    (module ? checker.getExportsOfModule(module) : []).map((symbol) => {
      const target =
        symbol.flags & ts.SymbolFlags.Alias
          ? checker.getAliasedSymbol(symbol)
          : symbol;
      return [
        symbol.name,
        {
          isValue: Boolean(target.flags & ts.SymbolFlags.Value),
          node: target.valueDeclaration ?? target.declarations?.[0],
        },
      ];
    }),
  );
}
for (const entry of entries)
  entry.declarations = declarationsOf(join(src, entry.source));

const exports = {};
for (const { route, api } of entries) {
  const byType = {};
  for (const [name, value] of Object.entries(api))
    (byType[typeof value] ??= []).push(name);
  exports[route] = Object.fromEntries(
    Object.entries(byType)
      .sort(([a], [b]) => compareNames(a, b))
      .map(([type, names]) => [type, joined(names)]),
  );
}

// Names that denote different values on different routes, as groups of routes.
const differentBindings = {};
for (const name of new Set(entries.flatMap(({ api }) => Object.keys(api)))) {
  const present = entries.filter(({ api }) => Object.hasOwn(api, name));
  const distinct = [...new Set(present.map(({ api }) => api[name]))];
  if (distinct.length > 1)
    differentBindings[name] = Object.fromEntries(
      present.map(({ route, api }) => [route, distinct.indexOf(api[name])]),
    );
}

const addons = {};
for (const path of addonPaths) {
  const names = {};
  for (const [name, { isValue, node }] of declarationsOf(path)) {
    if (!isValue) continue;
    const members = new Set();
    if (node && ts.isClassDeclaration(node))
      for (const member of node.members) {
        if (
          !member.name ||
          ts.isPrivateIdentifier(member.name) ||
          member.name.getText().startsWith("_") ||
          !(
            ts.isMethodDeclaration(member) ||
            ts.isGetAccessor(member) ||
            ts.isSetAccessor(member)
          )
        )
          continue;
        const isStatic = member.modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword,
        );
        members.add((isStatic ? "." : "") + member.name.getText());
      }
    names[name] = joined(members);
  }
  addons[slashes(relative(addonRoot, path))] = Object.fromEntries(
    Object.entries(names).sort(([a], [b]) => compareNames(a, b)),
  );
}

/** Function-valued instance fields assigned unconditionally by a class. */
function instanceFields(declaration) {
  const names = new Set();
  const nameOf = (node) =>
    node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node))
      ? node.text
      : undefined;
  const add = (name, initializer) => {
    if (
      name &&
      !name.startsWith("_") &&
      initializer &&
      (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
    )
      names.add(name);
  };
  for (const member of declaration.members) {
    if (
      ts.isPropertyDeclaration(member) &&
      !member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
    )
      add(nameOf(member.name), member.initializer);
    if (!ts.isConstructorDeclaration(member)) continue;
    for (const statement of member.body?.statements ?? []) {
      if (!ts.isExpressionStatement(statement)) continue;
      const { expression } = statement;
      if (
        !ts.isBinaryExpression(expression) ||
        expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken
      )
        continue;
      const { left, right } = expression;
      if (left.expression?.kind !== ts.SyntaxKind.ThisKeyword) continue;
      if (ts.isPropertyAccessExpression(left)) add(left.name.text, right);
      else if (ts.isElementAccessExpression(left))
        add(nameOf(left.argumentExpression), right);
    }
  }
  return names;
}

function publicFunctions(target) {
  return Object.entries(Object.getOwnPropertyDescriptors(target))
    .filter(
      ([name, { value }]) =>
        name !== "constructor" &&
        !name.startsWith("_") &&
        typeof value === "function",
    )
    .map(([name]) => name);
}

// Catalog each class once, on the first route that publishes it.
const classes = new Map();
for (const { route, api, declarations } of entries.slice(0, 2))
  for (const [name, value] of Object.entries(api)) {
    if (
      typeof value !== "function" ||
      !/^class(?:\s|\{)/.test(Function.prototype.toString.call(value))
    )
      continue;
    const id = `${route}:${name}`;
    if (classes.has(value)) {
      classes.get(value).routes.push(id);
      continue;
    }
    const record = { id, routes: [id], source: null, fields: new Set() };
    classes.set(value, record);
    let declaration = declarations.get(name)?.node;
    if (declaration && ts.isExportSpecifier(declaration))
      declaration =
        checker.getExportSpecifierLocalTargetSymbol(declaration)
          ?.valueDeclaration ?? declaration;
    if (!declaration) continue;
    record.source = slashes(
      relative(src, declaration.getSourceFile().fileName),
    );
    if (ts.isClassLike(declaration))
      record.fields = instanceFields(declaration);
  }

// Unexported base classes also declare methods that a call can reach.
const bases = {};
function parentOf(value) {
  const parent = Object.getPrototypeOf(value);
  assert.equal(
    Object.getPrototypeOf(value.prototype),
    parent === Function.prototype ? Object.prototype : parent.prototype,
  );
  // Language built-ins such as Error vary with the host and are not part of r187.
  if (parent === Function.prototype || globalThis[parent.name] === parent)
    return undefined;
  if (classes.has(parent)) return classes.get(parent).id;
  const id = "base:" + parent.name;
  assert.ok(!bases[id] || bases[id].value === parent, "Ambiguous base " + id);
  if (!bases[id]) {
    bases[id] = { value: parent };
    Object.assign(bases[id], describe(parent));
  }
  return id;
}
/** Inherited methods that a class replaces with a value that is not callable. */
function hiddenMethods(value) {
  const inherited = new Set();
  let target = value.prototype;
  while (
    (target = Object.getPrototypeOf(target)) &&
    target !== Object.prototype
  )
    for (const name of publicFunctions(target)) inherited.add(name);
  return Object.entries(Object.getOwnPropertyDescriptors(value.prototype))
    .filter(
      ([name, descriptor]) =>
        inherited.has(name) && typeof descriptor.value !== "function",
    )
    .map(([name]) => name);
}
function describe(value) {
  const parent = parentOf(value);
  const hidden = hiddenMethods(value);
  const statics = publicFunctions(value);
  return {
    ...(parent ? { extends: parent } : {}),
    methods: joined(publicFunctions(value.prototype)),
    ...(statics.length ? { statics: joined(statics) } : {}),
    ...(hidden.length ? { hides: joined(hidden) } : {}),
  };
}
const classRecords = {};
for (const [value, record] of classes)
  classRecords[record.id] = {
    source: record.source,
    ...(record.routes.length > 1
      ? { alsoExportedAs: record.routes.slice(1).join(" ") }
      : {}),
    ...describe(value),
    ...(record.fields.size ? { fields: joined(record.fields) } : {}),
  };
for (const base of Object.values(bases)) delete base.value;

// Published TSL names that the source barrel does not export by the same name.
const sourceExceptions = {};
for (const name of [
  "getTextureType",
  "getTypeFromLength",
  "hashArray",
  "hashString",
  "isArrayAsParameter",
  "mergeContext",
]) {
  assert.equal(tsl[name], tsl.NodeUtils[name]);
  sourceExceptions[name] = "nodes/core/NodeUtils.js";
}
assert.equal(
  tsl.reference$1("x", "float").constructor.name,
  "ReferenceBaseNode",
);
assert.equal(tsl.reference("x", "float").constructor, tsl.ReferenceNode);
sourceExceptions.reference$1 = "nodes/accessors/ReferenceBaseNode.js";
for (const name of ["ChainMap", "Color4"]) {
  const file = "renderers/common/" + name + ".js";
  assert.equal(tsl[name].name, name);
  assert.ok(readFileSync(join(src, file), "utf8").includes("class " + name));
  sourceExceptions[name] = file;
}
assert.equal(tsl.Three_TSL, entries[1].api.TSL);
assert.deepEqual(
  Object.keys(tsl.Three_TSL).sort(),
  Object.keys(entries[2].barrel).sort(),
);
sourceExceptions.Three_TSL = "Three.TSL.js";

// The ledgers count core and accessors by binding identity, math and utility
// functions by exported name, and compute modules without their default class.
async function sourceModules(directory) {
  const path = join(src, "nodes", directory);
  return Promise.all(
    readdirSync(path)
      .filter((file) => file.endsWith(".js"))
      .sort()
      .map((file) => import(pathToFileURL(join(path, file)))),
  );
}
const inventories = {
  core: new Set(),
  accessors: new Set(),
  mathUtils: new Set(),
  compute: new Set(),
};
for (const directory of ["core", "accessors"]) {
  const declared = new Set(
    (await sourceModules(directory)).flatMap((module) => [
      module,
      ...Object.values(module),
    ]),
  );
  const published = new Set();
  for (const { barrel, api } of entries)
    for (const [name, value] of Object.entries(barrel))
      if (declared.has(value) && Object.hasOwn(api, name))
        published.add(api[name]);
  for (const [name, value] of Object.entries(tsl))
    if (published.has(value)) inventories[directory].add(name);
}
for (const directory of ["math", "utils"])
  for (const module of await sourceModules(directory))
    for (const [name, value] of Object.entries(module))
      if (
        name !== "default" &&
        typeof value === "function" &&
        typeof tsl[name] === "function"
      )
        inventories.mathUtils.add(name);
for (const module of await sourceModules("gpgpu"))
  for (const name of Object.keys(module)) {
    if (name === "default") continue;
    assert.ok(Object.hasOwn(tsl, name), name);
    inventories.compute.add(name);
  }

const sourceFiles = {};
const aliases = {};
const firstName = new Map();
for (const name of Object.keys(tsl).sort()) {
  const owner = [entries[2], entries[1], entries[0]].find(
    ({ api, barrel, declarations }) =>
      Object.hasOwn(barrel, name) &&
      Object.hasOwn(api, name) &&
      tsl[name] === api[name] &&
      declarations.get(name)?.node,
  );
  const file = owner
    ? slashes(
        relative(
          src,
          owner.declarations.get(name).node.getSourceFile().fileName,
        ),
      )
    : sourceExceptions[name];
  assert.ok(file, "Missing source declaration: " + name);
  (sourceFiles[file] ??= []).push(name);
  if (firstName.has(tsl[name])) aliases[name] = firstName.get(tsl[name]);
  else firstName.set(tsl[name], name);
}

const surface = {
  package: "three",
  version: VERSION,
  exports,
  differentBindings,
  tsl: {
    barrelExports: Object.keys(entries[2].barrel).length,
    sourceExceptions: Object.keys(sourceExceptions).join(" "),
    inventories: Object.fromEntries(
      Object.entries(inventories).map(([key, names]) => [key, joined(names)]),
    ),
    aliases,
    sourceFiles: Object.fromEntries(
      Object.entries(sourceFiles)
        .sort(([a], [b]) => compareNames(a, b))
        .map(([file, names]) => [file, joined(names)]),
    ),
  },
  classes: classRecords,
  bases,
  addons,
};
if (options.write) {
  writeFileSync(output, JSON.stringify(surface, null, 2) + "\n");
  console.log("Wrote tools/docs/r187-surface.json");
  console.log(
    "RECORDED_SHA256 for tools/docs/r187-surface.mjs:",
    createHash("sha256").update(JSON.stringify(surface)).digest("hex"),
  );
} else {
  assert.deepEqual(surface, JSON.parse(readFileSync(output, "utf8")));
  console.log("The recorded surface matches the installed three", VERSION);
}
