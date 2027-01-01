import { existsSync, readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

const sourceRoot = new URL("../../src/", import.meta.url).href;

/** Import a source barrel through Node with the package's TypeScript paths. */
export async function importSourceBarrel(url) {
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.startsWith(sourceRoot) &&
        specifier.startsWith(".") &&
        specifier.endsWith(".js")
      ) {
        const source = new URL(
          specifier.replace(/\.js$/, ".ts"),
          context.parentURL,
        );
        if (source.href.startsWith(sourceRoot) && existsSync(source)) {
          return nextResolve(source.href, context);
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (!url.startsWith(sourceRoot) || !url.endsWith(".ts")) {
        return nextLoad(url, context);
      }
      return {
        format: "module",
        source: stripTypeScriptTypes(readFileSync(new URL(url), "utf8"), {
          mode: "transform",
          sourceMap: true,
          sourceUrl: url,
        }),
        shortCircuit: true,
      };
    },
  });

  try {
    return await import(url.href);
  } finally {
    hooks.deregister();
  }
}

/** Import a built barrel through the Node package exports. */
export function importBuiltBarrel(specifier) {
  return import(specifier);
}
