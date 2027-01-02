"use strict";

const { readdirSync } = require("node:fs");
const { readFile } = require("node:fs/promises");
const { extname, join } = require("node:path");

const home = "fourjs://editor/";
const guide =
  "https://github.com/danielsimonjr/fourJS/tree/main/examples/editor";

// A sandboxed srcdoc inherits its parent's policy as well as its own. Only
// the fixed bootstrap in script-host.html needs permission for inline code.
const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval' 'sha256-3Ca7r7gIWugXqzCIDDG8UwO+X2xVVaImeGxUnOmNDh0='",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".json", "application/json"],
  [".webmanifest", "application/manifest+json"],
  [".wasm", "application/wasm"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".woff2", "font/woff2"],
]);

const publicFiles = new Set([
  "index.html",
  "player.html",
  "editor-manifest.json",
  "manifest.webmanifest",
  "install.js",
  "fourJS-LICENSE.txt",
  "draco-LICENSE.txt",
  "apple-touch-icon.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable.png",
]);

/** Map exact editor URLs to packaged regular files before accepting requests.
 * A renderer-supplied string is never resolved as a filesystem path. */
function editorProtocol(root) {
  const files = new Map();
  for (const file of readdirSync(root, { withFileTypes: true })) {
    if (file.isFile() && publicFiles.has(file.name)) {
      files.set(home + file.name, join(root, file.name));
      if (file.name === "index.html") files.set(home, join(root, file.name));
    }
    if (file.isDirectory() && file.name === "assets") {
      const folder = join(root, file.name);
      for (const asset of readdirSync(folder, { withFileTypes: true })) {
        if (
          asset.isFile() &&
          /^[\w-]+\.[\w.-]+$/.test(asset.name) &&
          types.has(extname(asset.name))
        )
          files.set(home + "assets/" + asset.name, join(folder, asset.name));
      }
    }
  }
  if (!files.has(home)) throw Error("The fourJS editor build is missing.");

  return async ({ method, url }) => {
    if (method !== "GET" && method !== "HEAD")
      return new Response(null, { status: 405 });
    const path = files.get(url);
    if (!path) return new Response(null, { status: 404 });
    try {
      return new Response(method === "HEAD" ? null : await readFile(path), {
        headers: {
          "Content-Type": types.get(extname(path)),
          "Content-Security-Policy": policy,
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}

/** Translate the editor's two documentation links into fixed HTTPS destinations. */
function documentation(url) {
  if (url === home + "api/") return "https://danielsimonjr.com/fourJS/api/";
  if (url === guide) return guide;
}

/** Permit the local license documents as read-only help windows. */
function isLicense(url) {
  return (
    url === home + "draco-LICENSE.txt" ||
    /^fourjs:\/\/editor\/assets\/OFL-[\w-]+\.txt$/.test(url)
  );
}

/** Suggest a plain filename for a supported export from the editor origin. */
function exportName(url, filename) {
  if (!/^blob:fourjs:\/\/editor\/[a-f0-9-]{36}$/i.test(url)) return;
  const suffix = extname(filename).toLowerCase();
  if (!/^\.(json|png|jpg|webm|zip|glb|gltf|drc|obj|ply|stl|usdz)$/.test(suffix))
    return;
  let stem = filename
    .slice(0, -suffix.length)
    .replace(/[^\p{L}\p{N} ._-]+/gu, "-")
    .slice(0, 128)
    .replace(/^[. ]+|[. ]+$/g, "");
  if (!stem || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem))
    stem = "scene";
  return stem + suffix;
}

module.exports = { home, editorProtocol, documentation, isLicense, exportName };
