import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig } from "vite";

// The PhysJS matrix backend resolves its binary relative to import.meta.url.
// Keep the binary adjacent to the bundled importer, including under a Pages prefix.
export const physicsSite = defineConfig({
  // Keep the optional worker and matrix imports next to their local dependencies.
  optimizeDeps: {
    include: [
      "fourJS > @fourjs/physics-physjs > @danielsimonjr/physjs > @danielsimonjr/mathts-functions > @danielsimonjr/mathts-parallel > @danielsimonjr/mathts-workerpool > workerpool",
    ],
    exclude: [
      "@danielsimonjr/mathts-matrix",
      "@danielsimonjr/mathts-workerpool",
    ],
  },
  plugins: [
    {
      name: "fourjs-physics-assets",
      apply: "build",
      /** Place the matrix binary and integrity manifest beside the chunk that resolves its URL. */
      generateBundle(_options, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== "chunk") continue;
          const importer = chunk.moduleIds.find((id) =>
            id.replaceAll("\\", "/").endsWith("/mathts-matrix/dist/index.js"),
          );
          if (!importer) continue;
          for (const path of [
            "wasm/mathts-as.wasm",
            "wasm/wasm-manifest.json",
          ]) {
            this.emitFile({
              type: "asset",
              fileName: dirname(chunk.fileName) + "/" + path,
              source: readFileSync(join(dirname(importer), path)),
            });
          }
        }
      },
    },
  ],
});
