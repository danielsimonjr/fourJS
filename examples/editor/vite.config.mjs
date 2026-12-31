import { build } from "vite";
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

// A blob worker in the opaque playback frame cannot import runtime modules.
// Bundle the fixed allowlist as classic script text. User code never runs here.
function playbackApi() {
  const entry = fileURLToPath(new URL("./playback-api.js", import.meta.url));
  return {
    name: "isolated-playback-api",
    enforce: "pre",
    async load(id) {
      if (id.replaceAll("\\", "/") !== entry.replaceAll("\\", "/") + "?raw")
        return;
      const result = await build({
        configFile: false,
        publicDir: false,
        envFile: false,
        logLevel: "error",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: {
          write: false,
          target: "es2022",
          lib: { entry, name: "FOUR", formats: ["iife"] },
        },
      });
      const output = (Array.isArray(result) ? result[0] : result).output;
      if (
        output.length !== 1 ||
        output[0].type !== "chunk" ||
        output[0].imports.length ||
        output[0].dynamicImports.length
      )
        throw new Error("Playback API must be a self-contained script.");
      for (const file of output[0].moduleIds)
        if (!file.startsWith("\0")) this.addWatchFile(file);
      return "export default " + JSON.stringify(output[0].code);
    },
  };
}

// The host and downloadable player share the same versioned rendering modules.
export default {
  // Keep every chunk and preload relocatable when exporting a standalone website.
  base: "./",
  plugins: [
    playbackApi(),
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
