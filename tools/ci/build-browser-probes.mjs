import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { build } from "vite";

/** Compile independent GPU test pages together so their shared renderer is transformed once. */
export async function buildBrowserProbes() {
  const directory = "tests/browser/fixtures";
  const outDir = "examples/first-2d-scene/dist/__probes";
  const pages = (await readdir(directory)).filter((name) =>
    /-page\.(ts|mjs)$/.test(name),
  );
  await build({
    base: "./",
    logLevel: "error",
    build: {
      target: "es2022",
      outDir,
      lib: {
        entry: Object.fromEntries(
          pages.map((name) => [name, join(directory, name)]),
        ),
        formats: ["es"],
        fileName: (_, name) => name + ".js",
      },
    },
  });
  await Promise.all(
    pages.map((name) =>
      writeFile(
        join(outDir, name + ".html"),
        '<!doctype html><body><script type="module" src="./' +
          name +
          '.js"></script></body>',
      ),
    ),
  );
}
