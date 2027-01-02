"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const {
  home,
  editorProtocol,
  documentation,
  isLicense,
  exportName,
} = require("./policy.cjs");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "fourjs-desktop-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "assets"));
  mkdirSync(join(root, "assets", "directory.js"));
  for (const file of [
    "index.html",
    "player.html",
    "install.js",
    "manifest.webmanifest",
    "editor-manifest.json",
    "main.cjs",
    "private.json",
    "assets/module-a0_2.js",
    "assets/decoder-a0_2.wasm",
    "assets/editor.css",
    "assets/source.js.map",
  ]) {
    writeFileSync(join(root, file), file);
  }
  const handle = editorProtocol(root);
  return (url, method = "GET") => handle({ url, method });
}

test("serves bundled editor, publish artifacts and wasm with their MIME types", async (t) => {
  const get = fixture(t);
  assert.equal(await (await get(home)).text(), "index.html");
  for (const [file, type] of [
    ["player.html", "text/html"],
    ["install.js", "text/javascript"],
    ["manifest.webmanifest", "application/manifest+json"],
    ["editor-manifest.json", "application/json"],
    ["assets/module-a0_2.js", "text/javascript"],
    ["assets/decoder-a0_2.wasm", "application/wasm"],
    ["assets/editor.css", "text/css"],
  ]) {
    const response = await get(home + file);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type").split(";")[0], type);
    assert.equal(await response.text(), file);
  }
  const head = await get(home, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
});

test("rejects unlisted files, malformed paths, other origins and writes", async (t) => {
  const get = fixture(t);
  for (const url of [
    "file:///etc/passwd",
    "https://editor/index.html",
    "fourjs://other/index.html",
    "fourjs://editor@other/index.html",
    "fourjs://editor:80/index.html",
    ...[
      "main.cjs",
      "private.json",
      "../index.html",
      "assets/../../index.html",
      "assets/%2e%2e%2findex.html",
      "assets/..\\index.html",
      "assets/directory.js",
      "assets/source.js.map",
      "assets/module-a0_2.js?url",
      "assets/extra.js",
    ].map((name) => home + name),
  ])
    assert.equal((await get(url)).status, 404, url);
  assert.equal((await get(home, "PUT")).status, 405);
});

test("permits the exact playback bootstrap alongside wasm and workers", async (t) => {
  const response = await fixture(t)(home);
  const policy = response.headers.get("content-security-policy");
  const frame = readFileSync(join(__dirname, "..", "script-host.html"), "utf8");
  const script = frame
    .replaceAll("\r\n", "\n")
    .match(/<script>([^]*?)<\/script>/)[1];
  const hash = createHash("sha256").update(script).digest("base64");
  assert.ok(frame.includes("'sha256-" + hash + "'"));
  assert.ok(policy.includes("'sha256-" + hash + "'"));
  assert.ok(policy.includes("worker-src 'self' blob:"));
  assert.ok(policy.includes("connect-src 'self'"));
  const scripts = policy
    .split("; ")
    .find((rule) => rule.startsWith("script-src"));
  assert.ok(scripts.includes("'wasm-unsafe-eval'"));
  assert.doesNotMatch(scripts, /'unsafe-(inline|eval)'|blob:|https?:/);
});

test("only recognizes the fixed documentation and packaged license URLs", () => {
  const guide =
    "https://github.com/danielsimonjr/fourJS/tree/main/examples/editor";
  assert.equal(
    documentation(home + "api/"),
    "https://danielsimonjr.com/fourJS/api/",
  );
  assert.equal(documentation(guide), guide);
  assert.equal(documentation(guide + "?redirect=other"), undefined);
  assert.equal(documentation("https://github.com/"), undefined);
  assert.ok(isLicense(home + "assets/OFL-sample_1.txt"));
  assert.ok(isLicense(home + "draco-LICENSE.txt"));
  assert.equal(isLicense(home + "assets/editor.js"), false);
  assert.equal(isLicense("file:///tmp/draco-LICENSE.txt"), false);
});

test("only accepts supported editor blob exports and suggests a plain filename", () => {
  const blob = "blob:" + home + "b25048ab-b82a-41e1-92bd-5ff37e113ace";
  for (const name of [
    "scene.object.json",
    "Rover.glb",
    "look.material.json",
    "site.zip",
    "clip.webm",
    "image.jpg",
    "模型.gltf",
  ])
    assert.equal(exportName(blob, name), name);
  assert.equal(exportName(blob, "con.json"), "scene.json");
  assert.doesNotMatch(
    exportName(blob, "../../demo\\unsafe:name.material.json"),
    /[\\/:]|^\./,
  );
  assert.equal(exportName(blob, "photo.jpg.exe"), undefined);
  assert.equal(exportName("blob:null/id", "scene.json"), undefined);
  assert.equal(
    exportName(blob.replace("editor", "other"), "scene.json"),
    undefined,
  );
  assert.equal(exportName(home + "assets/app.js", "scene.json"), undefined);
});
