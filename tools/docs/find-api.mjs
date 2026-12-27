// Follow the source tree, including uncommitted changes. Never import a package
// at runtime to answer a documentation query (some adapters start workers).
import { relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { publishName } from "../apply-publish-names.mjs";
import { workspacePackages } from "../workspace-packages.mjs";

const repository = fileURLToPath(new URL("../../", import.meta.url));

/** Look up an exact exported name across every library entry point. */
export function findApi(name, root = repository) {
  const packages = workspacePackages(root);
  const entries = [];
  for (const { dir, manifest } of packages) {
    for (const [key, target] of Object.entries(manifest.exports)) {
      const suffix = key.slice(1);
      const source = target.import
        .replace(/^\.\/dist\//, "src/")
        .replace(/\.js$/, ".ts");
      entries.push({
        route: manifest.name + suffix,
        published: publishName(manifest.name) + suffix,
        file: resolve(dir, source),
      });
    }
  }
  // Remap each real package specifier directly to source. No dist files or
  // checked-in dependency reports are needed, even for cross-package barrels.
  const program = ts.createProgram(
    entries.map((entry) => entry.file),
    {
      paths: Object.fromEntries(
        entries.map(({ route, file }) => [route, [file]]),
      ),
      module: ts.ModuleKind.NodeNext,
      noLib: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  const matches = [];
  for (const { route, published, file } of entries) {
    const source = program.getSourceFile(file);
    const module = source && checker.getSymbolAtLocation(source);
    if (!module)
      throw new Error("Missing source module for " + route + " at " + file);
    const symbol = checker
      .getExportsOfModule(module)
      .find((s) => s.name === name);
    if (!symbol) continue;
    const alias = symbol.flags & ts.SymbolFlags.Alias;
    const resolved = alias ? checker.getAliasedSymbol(symbol) : symbol;
    const declaration = resolved.valueDeclaration ?? resolved.declarations?.[0];
    if (!declaration)
      throw new Error("Unresolved export " + name + " in " + route);
    const declaredIn = declaration.getSourceFile();
    const path = relative(root, declaredIn.fileName).split(sep).join("/");
    // A barrel can forward public types from a shipped declaration file.
    const owner = packages.find(
      (pkg) =>
        path.startsWith(pkg.relDir + "/src/") ||
        (path.endsWith(".d.ts") &&
          pkg.manifest.files?.some((dir) =>
            path.startsWith(pkg.relDir + "/" + dir + "/"),
          )),
    );
    if (!owner)
      throw new Error(
        "Unrecognized source for " + name + " in " + route + ": " + path,
      );
    const line =
      declaredIn.getLineAndCharacterOfPosition(declaration.getStart()).line + 1;
    // A class has a value at its definition but may reach this module
    // through an "export type *" chain. Ask for the module's value side.
    const typeOnly = !checker
      .getTypeOfSymbolAtLocation(module, source)
      .getProperty(name);
    matches.push({ route, published, typeOnly, path, line, owner: owner.name });
  }
  return matches;
}

/** Show route alternatives together when they refer to one definition. */
export function formatMatches(name, matches) {
  const groups = new Map();
  for (const { route, published, typeOnly, path, line, owner } of matches) {
    const location = path + ":" + line;
    if (!groups.has(location))
      groups.set(location, [
        location,
        "  packages/" + owner + "/README.md   packages/" + owner + "/tests/",
        "  bun run test --package=" + owner,
      ]);
    groups
      .get(location)
      .push(
        `  import ${typeOnly ? "type " : ""}{ ${name} } from "${route}";`,
        `    Release import  ${published}`,
      );
  }
  return [...groups.values()].map((lines) => lines.join("\n")).join("\n\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || rest.length || name.startsWith("-")) {
    console.error(
      "Usage: bun run find-api <exported-name>\nExample: bun run find-api Application",
    );
    if (name !== "--help" || rest.length) process.exitCode = 2;
  } else {
    const matches = findApi(name);
    if (!matches.length) {
      console.error(
        "No public export named " +
          JSON.stringify(name) +
          ". Check spelling and capitalization.",
      );
      process.exitCode = 1;
    } else console.log(formatMatches(name, matches));
  }
}
