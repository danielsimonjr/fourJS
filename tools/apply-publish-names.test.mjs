// Unit tests for tools/apply-publish-names.mjs.
// Usage: node --test tools/apply-publish-names.test.mjs   (bun run publish-names:test)
//
// Half of these run against fixtures and half against the real workspace. The
// real-workspace half is the point: the §98 mapping has exactly one chance to be
// right — the first publish — and the failure it would produce (a package whose
// subpath exports or workspace deps changed shape during the rename) is not
// visible in a diff of the checkout, because the tool never writes to it.

import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { publishInOrder, publishMissing } from "./publish-packages.mjs";
import { compareVersions } from "./check-release-versions.mjs";
import {
  PUBLISH_PREFIX,
  PUBLISH_UMBRELLA,
  applyPublishNames,
  checkRewrite,
  publishName,
  readWorkspacePackages,
  resolveWorkspaceRange,
  rewriteCode,
  rewriteManifest,
  strippedOfComments,
  BARE_SPECIFIER_RESIDUE,
  residueProblems,
} from "./apply-publish-names.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// --- name mapping ----------------------------------------------------------

test("publishName maps the umbrella and the scoped packages, and only those", () => {
  assert.equal(publishName("fourJS"), "@danielsimonjr/fourjs");
  assert.equal(publishName("@fourjs/core"), "@danielsimonjr/fourjs-core");
  assert.equal(
    publishName("@fourjs/physics-rapier"),
    "@danielsimonjr/fourjs-physics-rapier",
  );
  assert.equal(
    publishName("@fourjs/physics-physjs"),
    "@danielsimonjr/fourjs-physics-physjs",
  );
  assert.equal(publishName("@dimforge/rapier2d-compat"), null);
  assert.equal(publishName("vite"), null);
  assert.equal(publishName("fourjs"), null); // lowercase is NOT the umbrella name
  assert.equal(publishName("fourier"), null); // a prefix is not the name
});

test("resolveWorkspaceRange reproduces workspace publish-time substitution", () => {
  assert.equal(resolveWorkspaceRange("workspace:*", "0.1.0"), "0.1.0");
  assert.equal(resolveWorkspaceRange("workspace:^", "0.1.0"), "^0.1.0");
  assert.equal(resolveWorkspaceRange("workspace:~", "0.1.0"), "~0.1.0");
  assert.equal(resolveWorkspaceRange("workspace:^1.2.3", "0.1.0"), "^1.2.3");
  assert.equal(resolveWorkspaceRange("^0.19.3", "0.1.0"), "^0.19.3"); // registry dep
});

// --- manifest rewrite ------------------------------------------------------

const FIXTURE = {
  name: "@fourjs/render-webgl",
  version: "0.1.0",
  exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.js" } },
  files: ["dist"],
  dependencies: { "@fourjs/core": "workspace:*", "gl-matrix": "^3.4.3" },
  devDependencies: { fourJS: "workspace:^", vitest: "3.2.7" },
};

test("rewriteManifest renames keys, resolves workspace ranges, and leaves the rest alone", () => {
  const versions = new Map([
    ["@fourjs/core", "0.1.0"],
    ["fourJS", "0.1.0"],
  ]);
  const out = rewriteManifest(FIXTURE, versions);
  assert.equal(out.name, "@danielsimonjr/fourjs-render-webgl");
  assert.deepEqual(out.dependencies, {
    "@danielsimonjr/fourjs-core": "0.1.0",
    "gl-matrix": "^3.4.3",
  });
  assert.deepEqual(out.devDependencies, {
    "@danielsimonjr/fourjs": "^0.1.0",
    vitest: "3.2.7",
  });
  assert.deepEqual(out.exports, FIXTURE.exports);
  assert.deepEqual(out.files, FIXTURE.files);
  assert.equal(out.version, "0.1.0");
  assert.deepEqual(Object.keys(out), Object.keys(FIXTURE)); // key order preserved
  assert.equal(FIXTURE.name, "@fourjs/render-webgl"); // source untouched
});

test("checkRewrite rejects a lost export, a missed rename, and an unresolved range", () => {
  const versions = new Map([["@fourjs/core", "0.1.0"]]);
  const good = rewriteManifest(FIXTURE, versions);
  assert.deepEqual(checkRewrite(FIXTURE, good), []);

  const droppedExport = { ...good, exports: {} };
  assert.match(checkRewrite(FIXTURE, droppedExport)[0], /`exports` changed/);

  const missedRename = {
    ...good,
    dependencies: { "@fourjs/core": "workspace:*" },
  };
  const problems = checkRewrite(FIXTURE, missedRename);
  assert.ok(
    problems.some((p) => /still carries a workspace-only name/.test(p)),
  );
  assert.ok(
    problems.some((p) => /still carries the unresolvable range/.test(p)),
  );

  const noFiles = { ...good, files: [] };
  assert.ok(
    checkRewrite(FIXTURE, noFiles).some((p) => /no `files` array/.test(p)),
  );
});

// --- code rewrite ----------------------------------------------------------

test("rewriteCode renames quoted workspace names in emitted code", () => {
  const source = [
    'import { Node } from "@fourjs/scene";',
    'export * from "@fourjs/math";',
    'const mod = await import("fourJS");',
    'export const PACKAGE_NAME = "@fourjs/core";',
    ' * import { Application } from "fourJS";',
  ].join("\n");
  const { text, count } = rewriteCode(source);
  assert.equal(count, 5);
  // `@fourjs/` — not `@four/`, which is the scope this assertion used to name
  // and which no source in this repository contains, so the check passed for
  // every possible input including a completely un-rewritten file. Measured
  // 2026-09-19: `/["']@four\//.test('import x from "@fourjs/scene";')` is
  // `false`. Backticks are included because a template literal is how every
  // runtime message is written, and a workspace name in one shipped to a
  // consumer twice (2026-09-13, 2026-09-19) past a quote-only check.
  assert.ok(!/["'`]@fourjs\//.test(text));
  assert.ok(text.includes(`from "${PUBLISH_PREFIX}scene"`));
  assert.ok(text.includes(`import("${PUBLISH_UMBRELLA}")`));
  assert.ok(text.includes(`PACKAGE_NAME = "${PUBLISH_PREFIX}core"`));
});

test("rewriteCode leaves the English word `four` and unquoted prose alone", () => {
  const source = [
    'const label = "four";',
    'assert.equal(count, "four");',
    " * `@fourjs/animation` — the public surface of the animation pillar.",
  ].join("\n");
  const { text, count } = rewriteCode(source);
  assert.equal(count, 0);
  assert.equal(text, source);
});

// --- the real workspace ----------------------------------------------------

const workspace = readWorkspacePackages(root);
const packages = workspace.filter((p) => p.manifest.private !== true);
const versions = new Map(
  packages.map((p) => [p.manifest.name, p.manifest.version]),
);

test("every publishable workspace package maps to a published name and checks clean", () => {
  assert.ok(
    packages.length >= 25,
    `found only ${packages.length} workspace packages`,
  );
  for (const pkg of packages) {
    const expected = publishName(pkg.manifest.name);
    assert.notEqual(
      expected,
      null,
      `${pkg.relDir}: name "${pkg.manifest.name}" is unmapped`,
    );
    const rewritten = rewriteManifest(pkg.manifest, versions);
    assert.equal(rewritten.name, expected);
    assert.deepEqual(
      checkRewrite(pkg.manifest, rewritten),
      [],
      `${pkg.relDir} rewrites cleanly`,
    );
  }
});

test("no @fourjs/ string survives in any rewritten package.json", () => {
  for (const pkg of packages) {
    const json = JSON.stringify(rewriteManifest(pkg.manifest, versions));
    assert.ok(
      !json.includes("@fourjs/"),
      `${pkg.relDir} still carries an @fourjs/ name`,
    );
    assert.ok(
      !json.includes('"fourJS"'),
      `${pkg.relDir} still carries the bare name "fourJS"`,
    );
  }
});

test("the umbrella's subpath exports survive the rewrite intact (§91 tree-shaking)", () => {
  const umbrella = packages.find((p) => p.manifest.name === "fourJS");
  assert.ok(umbrella, "workspace package `fourJS` not found");
  const rewritten = rewriteManifest(umbrella.manifest, versions);

  // Byte for byte: same keys, same order, same condition objects.
  assert.equal(
    JSON.stringify(rewritten.exports),
    JSON.stringify(umbrella.manifest.exports),
  );
  const keys = Object.keys(rewritten.exports);
  assert.ok(
    keys.length >= 25,
    `umbrella has ${keys.length} exports, expected at least 25`,
  );
  for (const subpath of [
    ".",
    "./scene",
    "./physics-rapier",
    "./physics-physjs",
    "./render-webgl",
    "./application",
    "./text/native",
    "./compat/three",
    "./compat/webgpu",
    "./compat/tsl",
    "./compat/aliases",
    "./text/node",
  ]) {
    assert.ok(keys.includes(subpath), `umbrella export "${subpath}" was lost`);
    assert.equal(
      rewritten.exports[subpath].import,
      umbrella.manifest.exports[subpath].import,
    );
    assert.equal(
      rewritten.exports[subpath].types,
      umbrella.manifest.exports[subpath].types,
    );
  }

  // Outside the umbrella entry points, every subpath names a package the
  // umbrella depends on, so a renamed dependency map and an unrenamed export
  // map cannot drift apart unnoticed.
  const deps = new Set(Object.keys(rewritten.dependencies));
  for (const subpath of keys) {
    if (subpath === "." || subpath === "./application") continue;
    if (subpath.startsWith("./compat/")) {
      const name = subpath.slice(2).replace(/\.js$/, "");
      assert.deepEqual(rewritten.exports[subpath], {
        types: "./dist/" + name + ".d.ts",
        import: "./dist/" + name + ".js",
      });
      assert.ok(existsSync(join(root, "packages/fourjs/src", name + ".ts")));
      continue;
    }
    assert.ok(
      deps.has(PUBLISH_PREFIX + subpath.slice(2).split("/")[0]),
      `umbrella subpath "${subpath}" has no matching published dependency`,
    );
  }
});

test("a check-only run of the whole workspace reports no problems and writes nothing", () => {
  const { problems, staged } = applyPublishNames({ root });
  assert.deepEqual(problems, []);
  assert.equal(staged.length, packages.length);
  for (const pkg of packages) {
    const onDisk = JSON.parse(
      readFileSync(join(pkg.dir, "package.json"), "utf8"),
    );
    assert.equal(
      onDisk.name,
      pkg.manifest.name,
      "the checkout must not be rewritten in place",
    );
  }
});

test("private documentation workspace is discovered but never staged for publication", () => {
  const docs = workspace.find((p) => p.relDir === "tools/docs");
  assert.ok(docs);
  assert.equal(docs.manifest.private, true);
  const { problems, staged, notes } = applyPublishNames({ root });
  assert.deepEqual(problems, []);
  assert.ok(staged.every((p) => p.manifest.private !== true));
  assert.ok(!staged.some((p) => p.manifest.name === docs.manifest.name));
  assert.ok(!notes.some((note) => note.includes("@fourjs-tools/docs")));
});

test("code rewrite preserves nested shaping entry-point specifiers", () => {
  const { text, count } = rewriteCode('export * from "@fourjs/text/native";');
  assert.equal(count, 1);
  assert.equal(text, 'export * from "@danielsimonjr/fourjs-text/native";');
});

test("code rewrite preserves nested umbrella imports without matching other package names", () => {
  const source = [
    'import { NativeShapingEngine } from "fourJS/text/native";',
    'const mod = await import("fourJS/text/native");',
    'import { value } from "fourJS-extra";',
  ].join("\n");
  const { text, count } = rewriteCode(source);
  assert.equal(count, 2);
  assert.ok(text.includes('from "@danielsimonjr/fourjs/text/native"'));
  assert.ok(text.includes('import("@danielsimonjr/fourjs/text/native")'));
  assert.ok(text.includes('from "fourJS-extra"'));
});

test("a staged package that carries CHANGELOG.md lists it in `files`, so npm packs it", () => {
  // npm always packs package.json, README and LICENSE, but NOT CHANGELOG.md: modern npm dropped it
  // from the always-included set. `npm pack --dry-run` on the staged 0.1.0 tree showed CHANGELOG.md
  // present on disk and absent from the tarball (TODO 972).
  const out = mkdtempSync(join(tmpdir(), "fourjs-stage-"));
  try {
    const { problems, staged } = applyPublishNames({ root, outDir: out });
    assert.deepEqual(problems, []);
    let withChangelog = 0;
    for (const dir of readdirSync(out)) {
      const manifest = JSON.parse(
        readFileSync(join(out, dir, "package.json"), "utf8"),
      );
      if (!existsSync(join(out, dir, "CHANGELOG.md"))) continue;
      withChangelog++;
      assert.ok(
        manifest.files.includes("CHANGELOG.md"),
        `${dir}: CHANGELOG.md staged but not in files`,
      );
    }
    assert.ok(
      withChangelog > 0,
      "control: at least one staged package carries a CHANGELOG",
    );
    assert.equal(staged.length, readdirSync(out).length);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("strict TypeScript consumers can use staged stroke and editor exports", () => {
  const dir = mkdtempSync(join(tmpdir(), "fourjs-consumer-"));
  try {
    const outDir = join(dir, "stage");
    const { problems } = applyPublishNames({ root, outDir });
    assert.deepEqual(problems, []);
    // Use the staged package bytes outside the checkout so imports cannot
    // silently resolve to workspace aliases or a source-only export.
    const scope = join(dir, "node_modules", "@danielsimonjr");
    mkdirSync(scope, { recursive: true });
    for (const name of readdirSync(outDir)) {
      assert.match(name, /^danielsimonjr__fourjs(?:-[\w-]+)?$/);
      renameSync(join(outDir, name), join(scope, name.split("__")[1]));
    }
    const readme = readFileSync(
      join(scope, "fourjs-geometry", "README.md"),
      "utf8",
    );
    const snippet =
      /^## Editing a stroke in place\n[^#]*?^```ts\n([\s\S]*?)^```$/m.exec(
        readme,
      );
    assert.ok(
      snippet,
      "staged geometry README lost its editable stroke example",
    );
    writeFileSync(
      join(dir, "stroke.mts"),
      snippet[1] +
        `
      if (JSON.stringify(changed) !== "[false,true,true]") throw Error("wrong sections invalidated");
      const end = path.commands[2];
      if (end.kind !== "line" || end.x !== 2 || end.y !== 1) throw Error("source path changed");
      if (meshes.some((mesh) => !mesh.geometry.disposed)) throw Error("leaked geometry");
    `,
    );
    writeFileSync(
      join(dir, "editor.mts"),
      `
      import * as ui from "@danielsimonjr/fourjs-ui";
      import { CodeEditor, createEditor } from "@danielsimonjr/fourjs-ui/editor";
      import { createDiffEditor, createEditor as fromUmbrella } from "@danielsimonjr/fourjs/ui/editor";

      if ("CodeEditor" in ui) throw Error("editor leaked into the default UI exports");
      if (createEditor !== fromUmbrella) throw Error("editor factory identity changed");
      const host = typeof document === "undefined" ? null : document.createElement("div");
      const editor = fromUmbrella(host, { value: "hello" });
      if (!(editor instanceof CodeEditor) || editor.getValue() !== "hello") throw Error("broken editor");
      const diff = createDiffEditor(host);
      diff.dispose();
      editor.dispose();
    `,
    );
    execFileSync(
      process.execPath,
      [
        join(root, "node_modules/typescript/bin/tsc"),
        "--strict",
        "--skipLibCheck",
        "false",
        "--module",
        "nodenext",
        "--target",
        "esnext",
        "stroke.mts",
        "editor.mts",
      ],
      { cwd: dir, stdio: "inherit" },
    );
    execFileSync(process.execPath, ["editor.mjs"], {
      cwd: dir,
      stdio: "inherit",
    });
    execFileSync(process.execPath, ["stroke.mjs"], {
      cwd: dir,
      stdio: "inherit",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The 2026-09-19 dogfood finding: a workspace name inside a TEMPLATE LITERAL is
// invisible to `rewriteCode` (which matches `"` and `'` only, on purpose) and
// was invisible to the staging residue check too. `strippedOfComments` is what
// lets that check tell a runtime message from JSDoc prose.
test("strippedOfComments keeps runtime strings and drops prose", () => {
  const source = [
    "/** A doc comment naming `@fourjs/math` in prose. */",
    "const message = `§83: ${n} @fourjs/math object(s) were constructed`;",
    "// a line comment about @fourjs/render",
    "const ok = `§83: ${n} math object(s) were constructed`;",
  ].join("\n");
  const offenders = strippedOfComments(source)
    .split("\n")
    .filter((line) => /@fourjs\//.test(line));
  assert.equal(
    offenders.length,
    1,
    "only the template-literal message remains",
  );
  assert.match(offenders[0], /object\(s\)/);
  // Control: without the strip, the same scan blames all three lines, which is
  // why the check could not simply widen its quote class.
  assert.equal(
    source.split("\n").filter((line) => /@fourjs\//.test(line)).length,
    3,
  );
  // Control: a file naming only PUBLISHED packages yields nothing.
  assert.equal(
    strippedOfComments('const x = "@danielsimonjr/fourjs-math";')
      .split("\n")
      .filter((line) => /@fourjs\//.test(line)).length,
    0,
  );
});

// --- the quote-only assumption class, swept across tools/ (cycle 9 residue) --
//
// `apply-publish-names.mjs` shipped a workspace name twice because a template
// literal is a string its `["']` class could not see. These tests pin the two
// remaining holes of that same class found by the tools/ sweep.

test("a bare `fourJS` specifier in a template literal is rewritten", () => {
  const source = [
    'import { a } from "fourJS";',
    "const m = await import(`fourJS/render`);",
    "const r = require(`fourJS`);",
  ].join("\n");
  const { text, count } = rewriteCode(source);
  assert.equal(count, 3, "all three specifier positions rewrite");
  assert.ok(
    !/["'`]fourJS(?:\/|["'`])/.test(text),
    `a bare workspace specifier survived: ${text}`,
  );
  assert.match(text, /import\(`@danielsimonjr\/fourjs\/render`\)/);
});

test("an interpolating specifier is left alone — it names no one module", () => {
  const source = "const m = await import(`fourJS/${name}`);";
  const { text, count } = rewriteCode(source);
  assert.equal(count, 0);
  assert.equal(text, source);
});

test("the residue guard sees a bare `fourJS` specifier outside a comment", () => {
  const offending = [
    "// a line comment about importing from `fourJS/render`",
    "/** JSDoc prose naming fourJS, which is not a specifier. */",
    "const m = await import(`fourJS/render`);",
  ].join("\n");
  const hits = strippedOfComments(offending)
    .split("\n")
    .filter((line) => BARE_SPECIFIER_RESIDUE.test(line));
  assert.equal(hits.length, 1, "only the real specifier is flagged");
  assert.match(hits[0], /import\(`fourJS\/render`\)/);
  // Control: the published name is never flagged.
  assert.equal(
    strippedOfComments('import x from "@danielsimonjr/fourjs/render";')
      .split("\n")
      .filter((line) => BARE_SPECIFIER_RESIDUE.test(line)).length,
    0,
  );
});

// The second hole the tools/ sweep found, in `check-docs.mjs`: its §45
// lifecycle guard read a doc fence with bare regexes, so a commented-out
// `// app.start()` satisfied its skip and the guard reported nothing on a
// snippet that cannot run. Both tools now ask the question against
// comment-stripped code, from one shared stripper — this asserts the behaviour
// that guard depends on.
test("a commented-out lifecycle call cannot satisfy a code check", () => {
  const fence = [
    "const app = new Application({ renderer, canvas });",
    "await app.initialize();",
    "// app.start();   <- forgotten",
    "app.step(1 / 60);",
  ].join("\n");
  const code = strippedOfComments(fence);
  assert.ok(/\bapp\.step\(/.test(code), "the real call is still seen");
  assert.ok(
    !/\bapp\.start\(/.test(code),
    "the commented call must not read as present",
  );
  // Control: the same snippet, uncommented, is not flagged.
  assert.ok(
    /\bapp\.start\(/.test(
      strippedOfComments(fence.replace("// app.start();", "app.start();")),
    ),
  );
  // Control: the mirror false positive — a commented binding must not arm the
  // check at all.
  assert.ok(
    !/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new Application\(/.test(
      strippedOfComments("// const app = new Application({});\napp.step(0);"),
    ),
  );
});

test("residueProblems is not blinded by a comment opener inside a string", () => {
  // A regex stripper would treat `/*` in the glob as a comment opener and
  // delete everything up to the doc comment's `*\/`, hiding the real residue.
  const code =
    'const g = "dist/*";\nconst p = "@fourjs/math";\n/** doc */\nexport {};';
  assert.equal(residueProblems(code).length, 2);
  // And `//` inside a string is not a line comment either.
  assert.equal(
    residueProblems('const u = "a//b"; const q = "@fourjs/core";').length,
    2,
  );
});

test("residueProblems ignores a quoted name in a comment but flags one in code", () => {
  // A comment that quotes a name with a glob: the rewriter's closed-quote
  // pattern skips it, and the old raw-text check failed a clean release on it.
  assert.deepEqual(
    residueProblems('/** see "@fourjs/render/*" for the layout */\nexport {};'),
    [],
  );
  assert.deepEqual(
    residueProblems('// "@fourjs/math" is prose\nexport {};'),
    [],
  );
  // Control: the same quoted text in real code, and a template-literal message.
  assert.equal(residueProblems('const a = "@fourjs/render/*";').length, 2);
  assert.equal(
    residueProblems("throw new Error(`install @fourjs/math`);").length,
    1,
  );
});

test("public npm preflight finds every collision, including versions behind latest", async () => {
  const candidates = ["assets", "math", "text"].map((pkg) => ({
    name: "@danielsimonjr/fourjs-" + pkg,
    version: "0.2.0",
  }));
  const checked = [];
  const result = await compareVersions(candidates, async (url, options) => {
    const { name } = candidates[checked.length];
    checked.push(url);
    assert.equal(options.redirect, "error");
    if (name.endsWith("-math")) return new Response(null, { status: 404 });
    return Response.json({
      name,
      "dist-tags": { latest: "0.3.0" },
      versions: name.endsWith("-assets")
        ? { "0.2.0": {}, "0.3.0": {} }
        : { "0.3.0": {} },
    });
  });
  assert.deepEqual(
    checked,
    candidates.map(
      ({ name }) => "https://registry.npmjs.org/" + name.replace("/", "%2f"),
    ),
  );
  assert.deepEqual(
    result.rows.map((r) => r.status),
    ["already published", "no public listing", "version absent"],
  );
  assert.equal(result.clear, false);
});

test("only a complete negative comparison clears the version check", async () => {
  const name = "@danielsimonjr/fourjs";
  const check = async (request) =>
    (await compareVersions([{ name, version: "1.0.0" }], request)).clear;
  assert.equal(
    await check(() => Response.json({ name, versions: { "0.1.0": {} } })),
    true,
  );
  assert.equal((await compareVersions([])).clear, false);
  for (const request of [
    () => new Response(null, { status: 404 }),
    () => new Response(null, { status: 429 }),
    () => new Response("invalid json"),
    () => Response.json({ name: "other", versions: { "0.1.0": {} } }),
    () => Response.json({ name, versions: [] }),
    () => Response.json({ name, versions: {} }),
    () => {
      throw new Error("network unavailable");
    },
  ])
    assert.equal(await check(request), false);
});

test("release publishes each runtime dependency before its consumers", () => {
  const { problems, staged } = applyPublishNames();
  assert.deepEqual(problems, []);
  const packages = staged.map(({ rewritten }) => rewritten);
  const order = [];
  publishInOrder(packages, (name) => order.push(name));
  assert.equal(order.length, packages.length);
  assert.equal(new Set(order).size, packages.length);
  assert.equal(order.at(-1), PUBLISH_UMBRELLA);
  for (const pkg of packages) {
    assert.ok(order.includes(pkg.name));
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      if (!order.includes(dep)) continue;
      assert.ok(
        order.indexOf(dep) < order.indexOf(pkg.name),
        dep + " must precede " + pkg.name,
      );
    }
  }
});

test("release rejects cycles up front and stops on the first publish failure", () => {
  const sent = [];
  const app = { name: "app", dependencies: { lib: "1" } };
  const lib = { name: "lib", dependencies: { app: "1" } };
  assert.throws(
    () =>
      publishInOrder([{ name: "independent" }, app, lib], (name) =>
        sent.push(name),
      ),
    /cycle/,
  );
  assert.deepEqual(sent, []);
  assert.throws(
    () =>
      publishInOrder(
        [app, { name: "lib", devDependencies: { app: "1" } }],
        (name) => {
          sent.push(name);
          throw new Error("publish failed");
        },
      ),
    /publish failed/,
  );
  assert.deepEqual(sent, ["lib"]);
});

test("release skips exact versions while preserving the full dependency order", async () => {
  const app = {
    name: "app",
    version: "1.1.1",
    dependencies: { shared: "1.0.0" },
  };
  const shared = {
    name: "shared",
    version: "1.0.0",
    dependencies: { lib: "1.0.1" },
  };
  const lib = { name: "lib", version: "1.0.1" };
  const sent = [];
  const versions = new Map([
    [app.name, "1.1.0"],
    [shared.name, "1.0.0"],
    [lib.name, "1.0.0"],
  ]);
  const registry = async (url) => {
    const name = decodeURIComponent(new URL(url).pathname.slice(1));
    return Response.json({ name, versions: { [versions.get(name)]: {} } });
  };
  const run = () =>
    publishMissing([app, shared, lib], (name) => sent.push(name), registry);
  await run();
  assert.deepEqual(sent, ["lib", app.name]);
  sent.length = 0;
  versions.set(lib.name, lib.version);
  await run();
  assert.deepEqual(sent, [app.name]);
  sent.length = 0;
  versions.set(app.name, app.version);
  await run();
  assert.deepEqual(sent, []);
});

test("release checks every package before writing and preserves first publication", async () => {
  const manifests = [
    { name: "first", version: "1.0.0" },
    { name: "second", version: "1.0.1" },
  ];
  const sent = [];
  const run = (request) =>
    publishMissing(
      manifests,
      (name) => sent.push(name),
      async (url) => {
        if (url.endsWith("/first")) return new Response(null, { status: 404 });
        return request();
      },
    );
  for (const request of [
    () => new Response(null, { status: 503 }),
    () => Response.json({ name: "wrong", versions: { "1.0.0": {} } }),
    () => {
      throw new Error("offline");
    },
  ]) {
    await assert.rejects(run(request), /second@1.0.1/);
    assert.deepEqual(sent, []);
  }
  await run(() => Response.json({ name: "second", versions: { "1.0.1": {} } }));
  assert.deepEqual(sent, ["first"]);
});
