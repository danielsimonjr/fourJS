import { fileURLToPath } from "node:url";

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
