// Locate original class method calls for the published Three.js and WebGPU entry points.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { methodReasonErrors, reviewMethods } from "./three-method-review.mjs";
import {
  methodFixturesAt,
  revisionTestProgram,
  testRevision,
} from "./three-test-sources.mjs";

const { values } = parseArgs({
  options: {
    ref: { type: "string", default: "HEAD" },
    "verify-review": { type: "boolean", default: false },
    review: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  },
});
const revision = testRevision(values.ref);
const requireThree = createRequire(
  new URL("../../packages/math/package.json", import.meta.url),
);
const root = dirname(dirname(requireThree.resolve("three"))),
  src = join(root, "src");
const { version } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
assert.equal(version, "0.187.0");
const entries = [
  { route: "three", source: "Three.js", bundle: "three.module.js" },
  {
    route: "three/webgpu",
    source: "Three.WebGPU.js",
    bundle: "three.webgpu.js",
  },
];
const upstream = ts.createProgram(
  entries.map((e) => join(src, e.source)),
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
const sourceTypes = upstream.getTypeChecker();
const classes = new Map(),
  exportsByRoute = new Map(),
  methodTables = new Map();
const ownMethods = {};
const instanceFields = new Map();
const declarationsByClass = new Map();
for (const { route, source, bundle } of entries) {
  const api = await import(pathToFileURL(join(root, "build", bundle)));
  const barrel = sourceTypes.getSymbolAtLocation(
    upstream.getSourceFile(join(src, source)),
  );
  const declarations = new Map(
    sourceTypes.getExportsOfModule(barrel).map((symbol) => {
      const original =
        symbol.flags & ts.SymbolFlags.Alias
          ? sourceTypes.getAliasedSymbol(symbol)
          : symbol;
      const exported = original.valueDeclaration ?? original.declarations?.[0];
      const local =
        exported && ts.isExportSpecifier(exported)
          ? sourceTypes.getExportSpecifierLocalTargetSymbol(exported)
          : undefined;
      return [symbol.name, local?.valueDeclaration ?? exported];
    }),
  );
  const exported = new Map();
  exportsByRoute.set(route, exported);
  for (const [name, value] of Object.entries(api)) {
    if (
      typeof value !== "function" ||
      !/^class(?:\s|\{)/.test(Function.prototype.toString.call(value))
    )
      continue;
    const id = route + ":" + name;
    const declaration = declarations.get(name);
    const record = classes.get(value) ?? {
      id,
      sourceFile: null,
      exposures: [],
      constructions: [],
      ownMethods: [],
    };
    if (declaration) {
      record.sourceFile ??= relative(src, declaration.getSourceFile().fileName)
        .split(sep)
        .join("/");
      if (
        ts.isClassDeclaration(declaration) ||
        ts.isClassExpression(declaration)
      )
        declarationsByClass.set(value, declaration);
    }
    record.exposures.push(id);
    classes.set(value, record);
    exported.set(name, { value, record, route, name });
  }
}
// Catalog a property once on the class that declares it, even when tests use a subclass.
for (const [value, record] of classes) {
  for (const [kind, target] of [
    ["instance", value.prototype],
    ["static", value],
  ]) {
    const table = new Map();
    methodTables.set(target, table);
    for (const [name, desc] of Object.entries(
      Object.getOwnPropertyDescriptors(target),
    )) {
      if (
        name === "constructor" ||
        name.startsWith("_") ||
        typeof desc.value !== "function"
      )
        continue;
      const id = record.id + (kind === "static" ? "." : "#") + name;
      const method = { kind, name, sites: [] };
      table.set(name, method);
      ownMethods[id] = method;
      record.ownMethods.push(id);
    }
  }
}
// Some published classes, including WebGLRenderer, define callable instance fields
// in the constructor. Recognize unconditional literal function assignments without
// instantiating a renderer, running user code, or executing a getter.
for (const [value, declaration] of declarationsByClass) {
  const table = new Map();
  instanceFields.set(value.prototype, table);
  function add(name, initializer) {
    if (
      !name ||
      name.startsWith("_") ||
      !initializer ||
      !(ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
    )
      return;
    const record = classes.get(value);
    const id = record.id + "@" + name;
    if (table.has(name)) return;
    const method = { kind: "instance-field", name, sites: [] };
    table.set(name, method);
    ownMethods[id] = method;
    record.ownMethods.push(id);
  }
  for (const member of declaration.members) {
    if (
      ts.isPropertyDeclaration(member) &&
      !member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)
    )
      add(staticName(member.name), member.initializer);
    if (!ts.isConstructorDeclaration(member)) continue;
    for (const statement of member.body?.statements ?? []) {
      if (!ts.isExpressionStatement(statement)) continue;
      const assignment = statement.expression;
      if (
        !ts.isBinaryExpression(assignment) ||
        assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken
      )
        continue;
      const name = property(assignment.left);
      if (name && assignment.left.expression.kind === ts.SyntaxKind.ThisKeyword)
        add(name, assignment.right);
    }
  }
}
const { candidates, tests } = revisionTestProgram(
  revision,
  `['"\`]three(/webgpu)?['"\`]`,
);
const bindings = tests.getTypeChecker();
const externalBaseSites = [];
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
    const owner = exportsByRoute.get(route)?.get(name);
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
        !exportsByRoute.has(route) ||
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
    if (!exportsByRoute.has(route)) return;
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
          base?.kind === "namespace" && exportsByRoute.get(base.route).get(key);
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
    let target =
      subject.kind === "class"
        ? subject.owner.value
        : subject.owner.value.prototype;
    if (subject.kind === "instance") {
      for (
        let prototype = target;
        prototype;
        prototype = Object.getPrototypeOf(prototype)
      ) {
        const field = instanceFields.get(prototype)?.get(name);
        if (field) {
          field.sites.push(location(callee, subject.owner));
          return;
        }
      }
    }
    while (
      target &&
      target !== Object.prototype &&
      target !== Function.prototype
    ) {
      const desc = Object.getOwnPropertyDescriptor(target, name);
      if (desc) {
        if (typeof desc.value === "function") {
          const method = methodTables.get(target)?.get(name);
          const site = location(callee, subject.owner);
          if (method) method.sites.push(site);
          else if (!methodTables.has(target))
            externalBaseSites.push({
              ...site,
              member: name,
              declaredBy:
                subject.kind === "class"
                  ? target.name
                  : target.constructor.name,
            });
        }
        break;
      }
      target = Object.getPrototypeOf(target);
    }
  });
}
const families = {};
for (const record of classes.values()) {
  const family = record.sourceFile?.split("/")[0] ?? "unknown";
  const row = (families[family] ??= {
    classes: 0,
    constructed: 0,
    ownMethods: 0,
    methodsWithSite: 0,
    methodsWithoutSite: 0,
  });
  row.classes++;
  if (record.constructions.length) row.constructed++;
  row.ownMethods += record.ownMethods.length;
  for (const id of record.ownMethods) {
    if (ownMethods[id].sites.length) row.methodsWithSite++;
    else row.methodsWithoutSite++;
  }
}
const inventory = {
  three: version,
  fourJS: revision,
  filesScanned: candidates.length,
  families,
  classes: Object.fromEntries([...classes.values()].map((r) => [r.id, r])),
  ownMethods,
  externalBaseSites,
};
const evidence =
  values.review || values["verify-review"] ? methodFixturesAt(revision) : null;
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
