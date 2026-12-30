import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Collect only this build and its public assets, never arbitrary files left
// in an output directory. Avoid timestamps so identical builds share a cache.
function writeOfflineWorker(directory, bundle) {
  const assets = new Set(Object.keys(bundle));
  const root = fileURLToPath(new URL("./public/", import.meta.url));
  for (const name of readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (name.isFile()) {
      assets.add(
        relative(root, join(name.parentPath, name.name)).replaceAll("\\", "/"),
      );
    }
  }
  const files = [...assets].sort().map((path) => {
    if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(path) || path.split("/").includes(".."))
      throw new Error("Invalid editor asset path: " + path);
    const bytes = readFileSync(join(directory, path));
    return [
      path,
      "sha256-" + createHash("sha256").update(bytes).digest("base64"),
    ];
  });
  const script = readFileSync(
    new URL("./offline-worker.js", import.meta.url),
    "utf8",
  );
  const version = createHash("sha256")
    .update(JSON.stringify(files))
    .update(script)
    .digest("hex");
  writeFileSync(
    join(directory, "sw.js"),
    "self.editorBuild = " + JSON.stringify({ files, version }) + ";\n" + script,
  );
}

// The host and downloadable player share the same versioned rendering modules.
export default {
  // Keep every chunk and preload relocatable when exporting a standalone website.
  base: "./",
  plugins: [
    {
      name: "portable-editor",
      /** Keep builds served under the Pages prefix movable as downloaded websites. */
      config() {
        return { base: "./" };
      },
    },
    {
      name: "offline-editor",
      apply: "build",
      /** Generate the worker once the production assets have been written. */
      writeBundle(options, bundle) {
        writeOfflineWorker(options.dir, bundle);
      },
    },
  ],
  experimental: { renderBuiltUrl: () => ({ relative: true }) },
  build: {
    manifest: "editor-manifest.json",
    rollupOptions: {
      input: {
        editor: fileURLToPath(new URL("index.html", import.meta.url)),
        player: fileURLToPath(new URL("player.html", import.meta.url)),
      },
    },
  },
};
