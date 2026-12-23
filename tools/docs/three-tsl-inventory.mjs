// Inventory the recorded three/tsl r187 bindings and locate their named imports in a Git
// revision. Importing this module reads the record only. The scan runs from the command line.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { routes, sameBinding, surface, words } from "./r187-surface.mjs";
import {
  comparisonRevision,
  revisionTestProgram,
  testRevision,
} from "./three-test-sources.mjs";

// A binding published by several entry points is attributed in this order.
const routeNames = ["three/tsl", "three/webgpu", "three"];

function sourceFamily(file) {
  if (file.startsWith("nodes/")) return file.split("/").slice(0, 2).join("/");
  if (file.startsWith("materials/")) return "materials/nodes";
  if (file.startsWith("renderers/")) return "renderers/common";
  return "entry namespace";
}

/** Describe every public TSL binding without test references. */
export function tslInventory() {
  const names = [...routes["three/tsl"].keys()];
  const files = new Map(
    Object.entries(surface.tsl.sourceFiles).flatMap(([file, list]) =>
      words(list).map((name) => [name, file]),
    ),
  );
  const groups = Object.entries(surface.tsl.inventories).map(([key, list]) => [
    key,
    new Set(words(list)),
  ]);
  const inventoryNames = Object.fromEntries(
    groups.map(([key, members]) => [key, members.size]),
  );
  assert.deepEqual(inventoryNames, {
    core: 109,
    accessors: 193,
    mathUtils: 178,
    compute: 46,
  });
  const bindings = {};
  for (const name of names) {
    const file = files.get(name);
    assert.ok(file, "Missing source declaration: " + name);
    const memberships = groups.filter(([, members]) => members.has(name));
    assert.ok(memberships.length <= 1, name);
    bindings[name] = {
      family: sourceFamily(file),
      file,
      inventory: memberships[0]?.[0] ?? null,
      sameNameRoutes: routeNames.filter((route) => routes[route].has(name)),
      sameBindingRoutes: routeNames.filter((route) =>
        sameBinding(name, "three/tsl", route),
      ),
    };
  }
  const outside = names.filter((name) => !bindings[name].inventory);
  assert.equal(names.length, 819);
  assert.equal(outside.length, 293);
  const count = (key, route) =>
    names.filter((name) => bindings[name][key].includes(route)).length;
  return {
    three: surface.version,
    route: "three/tsl",
    entryNames: names.length,
    inventoryNames,
    outside: outside.length,
    aliases: Object.entries(surface.tsl.aliases).map(([alias, name]) => [
      name,
      alias,
    ]),
    identicalSameNameAcrossBundles: {
      webgpu: count("sameBindingRoutes", "three/webgpu"),
      three: count("sameBindingRoutes", "three"),
    },
    sameNameAcrossBundles: {
      webgpu: count("sameNameRoutes", "three/webgpu"),
      three: count("sameNameRoutes", "three"),
    },
    sourceExceptions: words(surface.tsl.sourceExceptions),
    sourceBarrelExports: surface.tsl.barrelExports,
    bindings,
  };
}

/** Add the test files that import each binding at a committed revision. */
function scanTests(revision) {
  const inventory = tslInventory();
  const byName = inventory.bindings;
  const names = Object.keys(byName);
  const outside = names.filter((name) => !byName[name].inventory);
  for (const record of Object.values(byName)) record.testFiles = [];
  const output = {
    three: inventory.three,
    fourJS: revision,
    ...inventory,
    families: {},
  };
  const { candidates, tests } = revisionTestProgram(revision, "three/tsl");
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
          if (
            ts.isPropertyAccessExpression(parent) &&
            parent.expression === node
          )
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
  return output;
}

function main() {
  const { values } = parseArgs({
    options: {
      ref: { type: "string", default: comparisonRevision },
      json: { type: "boolean", default: false },
    },
  });
  const revision = testRevision(values.ref);
  const output = scanTests(revision);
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
        output.entryNames,
        output.entryNames - output.outside,
        output.outside,
        output.staticTestReferences.outsideWithReference,
      ].join("\t"),
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
