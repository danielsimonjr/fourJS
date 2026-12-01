// Enumerate the pinned upstream API without executing add-ons that require a browser.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { dirname, join, relative } from "node:path";
import ts from "typescript";

const resolveThree = createRequire(
  new URL("../../packages/math/package.json", import.meta.url),
);
const root = dirname(dirname(resolveThree.resolve("three")));
const { version } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
);
if (version !== "0.187.0")
  throw new Error("Review inventory entry points for Three.js " + version);

const entries = new Map([
  ["three", "src/Three.js"],
  ["three/webgpu", "src/Three.WebGPU.js"],
  ["three/tsl", "src/Three.TSL.js"],
]);
function collect(directory) {
  for (const item of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    if (item.isDirectory()) {
      if (item.name !== "libs") collect(path);
    } else if (item.name.endsWith(".js")) {
      const name = relative(join(root, "examples/jsm"), path).replaceAll(
        "\\",
        "/",
      );
      entries.set("three/addons/" + name, "examples/jsm/" + name);
    }
  }
}
collect(join(root, "examples/jsm"));
const program = ts.createProgram(
  [...entries.values()].map((file) => join(root, file)),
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
const modules = {};
function compareNames(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function collectDescriptors(value, members, prefix = "") {
  for (const [name, descriptor] of Object.entries(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (
      name !== "constructor" &&
      !name.startsWith("_") &&
      (typeof descriptor.value === "function" ||
        descriptor.get ||
        descriptor.set)
    )
      members.add(prefix + name);
  }
}
for (const [name, file] of [...entries].sort(([a], [b]) =>
  compareNames(a, b),
)) {
  const source = program.getSourceFile(join(root, file));
  const symbol = checker.getSymbolAtLocation(source);
  const exports = {};
  for (const entry of symbol ? checker.getExportsOfModule(symbol) : []) {
    const target =
      entry.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(entry)
        : entry;
    if (!(target.flags & ts.SymbolFlags.Value)) continue;
    const declaration = target.valueDeclaration ?? target.declarations?.[0];
    const members = [];
    if (declaration && ts.isClassDeclaration(declaration)) {
      for (const member of declaration.members) {
        if (
          !member.name ||
          ts.isPrivateIdentifier(member.name) ||
          member.name.getText().startsWith("_")
        )
          continue;
        if (!(
          ts.isMethodDeclaration(member) ||
          ts.isGetAccessor(member) ||
          ts.isSetAccessor(member)
        ))
          continue;
        const prefix = member.modifiers?.some(
          (m) => m.kind === ts.SyntaxKind.StaticKeyword,
        )
          ? "static "
          : "";
        members.push(prefix + member.name.getText());
      }
    }
    exports[entry.name] = [...new Set(members)].sort(compareNames);
  }
  modules[name] = Object.fromEntries(
    Object.entries(exports).sort(([a], [b]) => compareNames(a, b)),
  );
}
// The distribution bundles can re-export additional TSL nodes. Their runtime
// descriptors also omit type-only names discovered in upstream JSDoc.
const routesByExport = new Map();
for (const [name, bundle] of Object.entries({
  three: "three.module.js",
  "three/webgpu": "three.webgpu.js",
  "three/tsl": "three.tsl.js",
})) {
  const api = await import(pathToFileURL(join(root, "build", bundle)).href);
  modules[name] = Object.fromEntries(
    Object.entries(api).map(([key, value]) => {
      const routes = routesByExport.get(key) ?? new Map();
      routes.set(name, value);
      routesByExport.set(key, routes);
      const members = new Set(modules[name][key] ?? []);
      if (typeof value === "function") {
        collectDescriptors(value, members, "static ");
        if (value.prototype) collectDescriptors(value.prototype, members);
      } else if (value !== null && typeof value === "object") {
        collectDescriptors(value, members);
      }
      return [key, [...members].sort(compareNames)];
    }),
  );
}
const publicEntryPoints = {
  routeEntries: [...routesByExport.values()].reduce(
    (sum, routes) => sum + routes.size,
    0,
  ),
  distinctNames: routesByExport.size,
  differentBindings: Object.fromEntries(
    [...routesByExport]
      .filter(([, routes]) => new Set(routes.values()).size > 1)
      .map(([name, routes]) => [name, [...routes.keys()]]),
  ),
};
if (process.argv.includes("--json"))
  console.log(JSON.stringify({ version, publicEntryPoints, modules }, null, 2));
else {
  for (const name of ["three", "three/webgpu", "three/tsl"])
    console.log(name, Object.keys(modules[name]).length, "named exports");
  console.log(
    publicEntryPoints.distinctNames,
    "distinct names across the three package entry points",
  );
  console.log(
    Object.keys(modules).length - 3,
    "authored add-on JavaScript modules (including the barrel)",
  );
}
