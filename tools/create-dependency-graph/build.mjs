// Keep the original program as the entry so its CommonJS main guard also works in pkg.
import { chmod, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const source = new URL("create-dependency-graph.ts", import.meta.url);
const output = fileURLToPath(
  new URL("dist/create-dependency-graph.js", import.meta.url),
);
await build({
  stdin: {
    contents: (await readFile(source, "utf8")).replace(/^#![^\n]*\n/, ""),
    resolveDir: fileURLToPath(new URL(".", source)),
    sourcefile: "create-dependency-graph.ts",
    loader: "ts",
  },
  banner: { js: "#!/usr/bin/env node" },
  bundle: true,
  platform: "node",
  target: "node18",
  format: "cjs",
  outfile: output,
});
// A previous tsc build may have left a non-executable file at the same path.
await chmod(output, 0o755);
