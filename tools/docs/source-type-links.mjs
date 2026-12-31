import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { JSX } from "typedoc";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const wasmLinks = {
  BufferSource: "https://webidl.spec.whatwg.org/#BufferSource",
  "WebAssembly.Module":
    "https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Module",
};

function declarations(fileName) {
  const source = ts.createSourceFile(
    fileName,
    readFileSync(fileName, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const symbols = new Map();
  function record(name, node, scope) {
    if (!name || !ts.isIdentifier(name)) return;
    const key = scope + name.text,
      at = node.getStart(source),
      line =
        source.getLineAndCharacterOfPosition(name.getStart(source)).line + 1;
    const entries = symbols.get(key) ?? [];
    entries.push({ at, line });
    symbols.set(key, entries);
  }
  function collect(statements, scope) {
    for (const node of statements) {
      if (ts.isVariableStatement(node)) {
        for (const d of node.declarationList.declarations)
          record(d.name, d, scope);
      } else if (ts.isModuleDeclaration(node)) {
        if (node.body && ts.isModuleBlock(node.body))
          // TypeScript qualifies members of ambient string modules with the
          // quoted module specifier. Ordinary namespaces stay unquoted.
          collect(
            node.body.statements,
            scope +
              (ts.isStringLiteral(node.name)
                ? JSON.stringify(node.name.text)
                : node.name.text) +
              ".",
          );
      } else if (
        ts.isTypeAliasDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isEnumDeclaration(node) ||
        ts.isFunctionDeclaration(node)
      )
        record(node.name, node, scope);
    }
  }
  collect(source.statements, "");
  return symbols;
}

/** Resolve signature references to tracked local declarations without making internal types public exports. */
export function sourceTypeResolver(root, sourceURL) {
  const cache = new Map();
  // Packages mode revives a merged project from JSON. ReflectionSymbolId then
  // retains its package/path/name but loses its checkout filename and position.
  const resolved = new Map();
  const link = typeof sourceURL === "function" ? sourceURL : undefined;
  return (_reference, owner, commentPart, id) => {
    if (commentPart || !id?.qualifiedName) return;
    if (
      id.packageName === "fourjs-monorepo" &&
      id.packagePath === "types/wasm/index.d.ts" &&
      Object.hasOwn(wasmLinks, id.qualifiedName)
    )
      return wasmLinks[id.qualifiedName];
    const key = JSON.stringify([
      id.packageName,
      id.packagePath,
      id.qualifiedName,
    ]);
    if (!id.fileName) return resolved.get(key);
    if (id.packageName !== owner.project.packageName) return;
    const local = relative(root, id.fileName).split(sep).join("/");
    if (!/^packages\/[^/]+\/src\/.+\.ts$/.test(local)) return;
    const absolute = resolve(root, local);
    let symbols = cache.get(absolute);
    if (!symbols) {
      if (!existsSync(absolute)) return;
      symbols = declarations(absolute);
      cache.set(absolute, symbols);
    }
    const matches = symbols.get(id.qualifiedName);
    if (!matches) return;
    const match =
      matches.length === 1 ? matches[0] : matches.find((m) => m.at === id.pos);
    if (!match) return;
    const url = link?.(absolute, match.line);
    if (url) resolved.set(key, url);
    return url;
  };
}

/** Map a Git remote URL to `owner/name`, accepting credential-bearing HTTPS remotes. */
export function githubRepository(remote) {
  const url = remote.trim();
  const direct = url.match(
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/,
  )?.[1];
  if (direct) return direct;
  const authed = url.match(
    /^https:\/\/[^/]+@github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/,
  )?.[1];
  return authed;
}

/** Build immutable GitHub links for files that match this checkout's commit, including linked worktrees. */
export function committedSourceLinks(root) {
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  try {
    const repository = githubRepository(git("remote", "get-url", "origin"));
    if (!repository) return;
    const rev = git("rev-parse", "HEAD").trim();
    const files = new Set(
      git("ls-tree", "-r", "--name-only", "-z", rev, "--", "packages").split(
        "\0",
      ),
    );
    for (const path of git(
      "diff",
      "--name-only",
      "-z",
      rev,
      "--",
      "packages",
    ).split("\0"))
      files.delete(path);
    return (absolute, line) => {
      const path = relative(root, absolute).split(sep).join("/");
      if (files.has(path))
        return `https://github.com/${repository}/blob/${rev}/${path.split("/").map(encodeURIComponent).join("/")}#L${line}`;
    };
  } catch {
    // Archives without Git metadata have no verifiable source revision.
    return;
  }
}

/** Resolve local signature types using their declarations in this revision. */
export function load(app) {
  const sourceURL = committedSourceLinks(repoRoot);
  app.converter.addUnknownSymbolResolver(
    sourceTypeResolver(repoRoot, (file, line) => sourceURL?.(file, line)),
  );
  app.renderer.hooks.on("content.begin", (ctx) => {
    const depth = Math.max(
      0,
      String(ctx.page?.url ?? "").split("/").length - 1,
    );
    const refHref = "../".repeat(depth + 1) + "reference/";
    return JSX.createElement(
      "p",
      { class: "fourjs-reference-link" },
      "Browse the Mathematica-style ",
      JSX.createElement("a", { href: refHref }, "API reference (/reference/)"),
      ".",
    );
  });
}
