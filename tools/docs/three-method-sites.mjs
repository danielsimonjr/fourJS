// Locate original class method calls for the published Three.js and WebGPU entry points.
// The classes come from the recorded r187 surface. The calls come from the last fourJS
// revision whose tests ran three, either from Git or from the committed record.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { routes, surface, words } from "./r187-surface.mjs";
import { methodReasonErrors, reviewMethods } from "./three-method-review.mjs";
import {
  comparisonRevision,
  methodFixturesAt,
  revisionTestProgram,
  testRevision,
} from "./three-test-sources.mjs";

const scannedRoutes = ["three", "three/webgpu"];
const callsFile = new URL("./r187-method-calls.json", import.meta.url);

/** The recorded classes and their own methods, with no calls attached. */
export function methodInventory() {
  const classes = {};
  const ownMethods = {};
  for (const [id, record] of Object.entries(surface.classes)) {
    const keys = [];
    for (const [kind, separator, names] of [
      ["instance", "#", record.methods],
      ["static", ".", record.statics],
      ["instance-field", "@", record.fields],
    ])
      for (const name of words(names)) {
        const key = id + separator + name;
        ownMethods[key] = { kind, name, sites: [] };
        keys.push(key);
      }
    classes[id] = {
      id,
      sourceFile: record.source,
      exposures: [id, ...words(record.alsoExportedAs)],
      constructions: [],
      ownMethods: keys,
    };
  }
  return { classes, ownMethods };
}

/** Count classes and called methods for each upstream source family. */
export function methodFamilies({ classes, ownMethods }) {
  const families = {};
  for (const record of Object.values(classes)) {
    const row = (families[record.sourceFile.split("/")[0]] ??= {
      classes: 0,
      constructed: 0,
      ownMethods: 0,
      methodsWithSite: 0,
      methodsWithoutSite: 0,
    });
    row.classes++;
    if (record.constructions.length) row.constructed++;
    row.ownMethods += record.ownMethods.length;
    for (const key of record.ownMethods) {
      if (ownMethods[key].sites.length) row.methodsWithSite++;
      else row.methodsWithoutSite++;
    }
  }
  return families;
}

/** Read the committed calls. They need no Git history and no three package. */
export function recordedCalls() {
  return JSON.parse(readFileSync(callsFile, "utf8"));
}

/** Attach recorded calls to the class inventory. */
export function recordedInventory(record = recordedCalls()) {
  const inventory = methodInventory();
  for (const [file, keys] of Object.entries(record.calls ?? {}))
    for (const key of words(keys)) {
      const method = inventory.ownMethods[key];
      if (!method) throw new Error(`Unknown r187 method in ${file}: ${key}`);
      method.sites.push({ file });
    }
  return {
    three: surface.version,
    fourJS: record.revision,
    filesScanned: record.filesScanned,
    families: methodFamilies(inventory),
    ...inventory,
  };
}

/** Find the declaring class of a method, following r187 inheritance. */
function resolveMethod(id, kind, name) {
  const chain = [];
  for (let next = id; next;) {
    const record = surface.classes[next] ?? surface.bases[next];
    chain.push({ id: next, record });
    next = record.extends;
  }
  const separator = kind === "class" ? "." : "#";
  if (kind === "instance")
    for (const { id: owner, record } of chain)
      if (words(record.fields).includes(name))
        return { method: owner + "@" + name };
  for (const { id: owner, record } of chain) {
    if (kind === "instance" && words(record.hides).includes(name)) return;
    const names = kind === "class" ? record.statics : record.methods;
    if (!words(names).includes(name)) continue;
    return surface.bases[owner]
      ? { base: owner.replace("base:", "") }
      : { method: owner + separator + name };
  }
}

/** Scan the committed tests of one revision for direct r187 calls. */
function scanMethodSites(revision) {
  const { classes, ownMethods } = methodInventory();
  const externalBaseSites = [];
  const owners = new Map(
    Object.values(classes).flatMap((record) =>
      record.exposures.map((exposure) => {
        const [route, name] = exposure.split(":");
        return [exposure, { record, route, name }];
      }),
    ),
  );
  const publicClass = (route, name) => owners.get(route + ":" + name);
  const { candidates, tests } = revisionTestProgram(
    revision,
    `['"\`]three(/webgpu)?['"\`]`,
  );
  const bindings = tests.getTypeChecker();
  function symbol(id) {
    return bindings.getSymbolAtLocation(id);
  }
  function walk(node, visit) {
    visit(node);
    ts.forEachChild(node, (c) => walk(c, visit));
  }
  function unwrapped(node) {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isTypeAssertionExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      node = node.expression;
    return node;
  }
  function property(node) {
    if (ts.isPropertyAccessExpression(node)) return node.name.text;
    if (
      ts.isElementAccessExpression(node) &&
      node.argumentExpression &&
      ts.isStringLiteralLike(node.argumentExpression)
    )
      return node.argumentExpression.text;
  }
  function staticName(node) {
    return node && (ts.isIdentifier(node) || ts.isStringLiteralLike(node))
      ? node.text
      : undefined;
  }
  for (const file of candidates) {
    const source = tests.getSourceFile(file),
      imports = new Map(),
      initializers = new Map();
    function bindName(id, route, name) {
      const owner = publicClass(route, name);
      if (owner && ts.isIdentifier(id))
        imports.set(symbol(id), { kind: "class", owner });
    }
    function bindNamespace(id, route) {
      imports.set(symbol(id), { kind: "namespace", route });
    }
    walk(source, (node) => {
      if (
        ts.isImportDeclaration(node) &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const route = node.moduleSpecifier.text,
          imported = node.importClause?.namedBindings;
        if (
          !scannedRoutes.includes(route) ||
          !imported ||
          node.importClause.isTypeOnly
        )
          return;
        if (ts.isNamespaceImport(imported)) bindNamespace(imported.name, route);
        else
          for (const element of imported.elements)
            if (!element.isTypeOnly)
              bindName(
                element.name,
                route,
                (element.propertyName ?? element.name).text,
              );
      }
      if (
        !ts.isVariableDeclaration(node) ||
        !node.initializer ||
        !(node.parent.flags & ts.NodeFlags.Const)
      )
        return;
      const init = unwrapped(node.initializer);
      if (ts.isIdentifier(node.name)) initializers.set(symbol(node.name), init);
      if (!ts.isAwaitExpression(init)) return;
      const call = init.expression;
      if (
        !ts.isCallExpression(call) ||
        call.expression.kind !== ts.SyntaxKind.ImportKeyword ||
        !call.arguments.length ||
        !ts.isStringLiteralLike(call.arguments[0])
      )
        return;
      const route = call.arguments[0].text;
      if (!scannedRoutes.includes(route)) return;
      if (ts.isIdentifier(node.name)) bindNamespace(node.name, route);
      else if (ts.isObjectBindingPattern(node.name))
        for (const element of node.name.elements)
          if (!element.dotDotDotToken)
            bindName(
              element.name,
              route,
              staticName(element.propertyName ?? element.name),
            );
    });
    const receivers = new Map();
    function receiver(raw) {
      const expr = unwrapped(raw);
      if (receivers.has(expr)) return receivers.get(expr);
      receivers.set(expr, undefined); // Cyclic or unsupported initializers never establish ownership.
      let found;
      if (ts.isIdentifier(expr)) {
        const local = symbol(expr);
        found = imports.get(local);
        if (!found && initializers.has(local))
          found = receiver(initializers.get(local));
      } else if (ts.isNewExpression(expr)) {
        const ctor = receiver(expr.expression);
        if (ctor?.kind === "class")
          found = { kind: "instance", owner: ctor.owner };
      } else {
        const key = property(expr);
        if (key !== undefined) {
          const base = receiver(expr.expression);
          const owner =
            base?.kind === "namespace" && publicClass(base.route, key);
          if (owner) found = { kind: "class", owner };
        }
      }
      receivers.set(expr, found);
      return found;
    }
    function location(node, owner) {
      const { line, character } = source.getLineAndCharacterOfPosition(
        node.getStart(source),
      );
      return {
        file,
        line: line + 1,
        column: character + 1,
        receiver: owner.route + ":" + owner.name,
      };
    }
    walk(source, (node) => {
      if (ts.isNewExpression(node)) {
        const ctor = receiver(node.expression);
        if (ctor?.kind === "class") {
          ctor.owner.record.constructions.push(location(node, ctor.owner));
          return;
        }
        // Several function-valued members are constructors. In particular
        // KeyframeTrack.TimeBufferType cannot be called without new.
      } else if (!ts.isCallExpression(node)) return;
      const callee = unwrapped(node.expression),
        name = property(callee);
      if (name === undefined || name.startsWith("_")) return;
      const subject = receiver(callee.expression);
      if (!subject || subject.kind === "namespace") return;
      const site = location(callee, subject.owner);
      const found = resolveMethod(subject.owner.record.id, subject.kind, name);
      if (found?.method) ownMethods[found.method].sites.push(site);
      else if (found)
        externalBaseSites.push({
          ...site,
          member: name,
          declaredBy: found.base,
        });
    });
  }
  return {
    three: surface.version,
    fourJS: revision,
    filesScanned: candidates.length,
    candidates,
    families: methodFamilies({ classes, ownMethods }),
    classes,
    ownMethods,
    externalBaseSites,
  };
}

/** Store which files called which methods, one line per file. */
function writeCalls({ fourJS, filesScanned, ownMethods }) {
  const byFile = new Map();
  for (const [key, { sites }] of Object.entries(ownMethods))
    for (const file of new Set(sites.map((site) => site.file)))
      byFile.set(file, [...(byFile.get(file) ?? []), key]);
  const calls = Object.fromEntries(
    [...byFile]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([file, keys]) => [file, keys.sort().join(" ")]),
  );
  writeFileSync(
    callsFile,
    JSON.stringify({ revision: fourJS, filesScanned, calls }, null, 2) + "\n",
  );
}

function main() {
  const { values } = parseArgs({
    options: {
      ref: { type: "string", default: comparisonRevision },
      record: { type: "boolean", default: false },
      "verify-review": { type: "boolean", default: false },
      review: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const revision = testRevision(values.ref);
  const { candidates, ...inventory } = scanMethodSites(revision);
  if (values.record) {
    writeCalls(inventory);
    console.log("Recorded the r187 method calls at", revision);
    return;
  }
  const { families } = inventory;
  const evidence =
    values.review || values["verify-review"]
      ? methodFixturesAt(revision)
      : null;
  const review = evidence && reviewMethods(inventory, candidates, evidence);
  if (values["verify-review"]) {
    const errors = methodReasonErrors(review, evidence.remaining);
    assert.ok(!errors.length, errors.join("\n"));
  }
  if (values.review) {
    if (values.json) console.log(JSON.stringify(review, null, 2));
    else {
      console.log("r187 method call changes since", review.baseline);
      console.table(review.families);
    }
  } else if (values.json) console.log(JSON.stringify(inventory, null, 2));
  else {
    console.log("r187 class method call sites at", revision);
    console.log(
      "source family\tclasses\tconstructed\tdeclared methods\twith a recognized call\twithout a recognized call",
    );
    const totals = [0, 0, 0, 0, 0];
    for (const family of Object.keys(families).sort()) {
      const counts = Object.values(families[family]);
      counts.forEach((n, i) => (totals[i] += n));
      console.log([family, ...counts].join("\t"));
    }
    console.log(["Total", ...totals].join("\t"));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
