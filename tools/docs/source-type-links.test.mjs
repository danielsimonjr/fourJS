import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  committedSourceLinks,
  githubRepository,
  sourceTypeResolver,
} from "./source-type-links.mjs";

test("githubRepository keeps only owner/name from credential-bearing remotes", () => {
  const token = "ghs_THIS_IS_A_FAKE_TOKEN";
  const authed = `https://x-access-token:${token}@github.com/danielsimonjr/fourJS.git`;
  assert.equal(githubRepository(authed), "danielsimonjr/fourJS");
  assert.equal(
    githubRepository("https://github.com/danielsimonjr/fourJS.git"),
    "danielsimonjr/fourJS",
  );
  assert.equal(
    githubRepository("git@github.com:danielsimonjr/fourJS.git"),
    "danielsimonjr/fourJS",
  );
  assert.equal(
    githubRepository("ssh://git@github.com/danielsimonjr/fourJS.git"),
    "danielsimonjr/fourJS",
  );
  const parsed = githubRepository(authed);
  assert.ok(parsed);
  assert.equal(parsed.includes(token), false);
  assert.equal(parsed.includes("x-access-token"), false);
  assert.equal(parsed.includes("@"), false);
});

test("committed source links never embed remote credentials", (t) => {
  const root = mkdtempSync(join(tmpdir(), "fourjs-source-links-auth-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init", "--quiet");
  const token = "ghs_THIS_IS_A_FAKE_TOKEN";
  git(
    "remote",
    "add",
    "origin",
    `https://x-access-token:${token}@github.com/example/fixture.git`,
  );
  const dir = join(root, "packages", "sample", "src"),
    file = join(dir, "api.ts");
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, "export const n = 1;\n");
  git("add", "packages");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "fixture",
  );
  const source = committedSourceLinks(root);
  const url = source(file, 1);
  assert.match(
    url,
    new RegExp(
      `^https://github.com/example/fixture/blob/${git("rev-parse", "HEAD")}/packages/sample/src/api.ts#L1$`,
    ),
  );
  assert.equal(url.includes(token), false);
  assert.equal(url.includes("x-access-token"), false);
  assert.equal(url.includes("@github.com"), false);
});

test("local private signature types link to their declaration in the committed source", (t) => {
  const root = mkdtempSync(join(tmpdir(), "fourjs-source-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init", "--quiet");
  git("remote", "add", "origin", "git@github.com:example/fixture.git");
  const dir = join(root, "packages", "sample", "src"),
    file = join(dir, "api.ts");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    file,
    "// The public function consumes a private structural type.\ninterface Point { x: number }\nexport function x(p: Point) { return p.x; }\n",
  );
  git("add", "packages");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "fixture",
  );
  const source = committedSourceLinks(root);
  const resolve = sourceTypeResolver(root, source);
  const project = { project: { packageName: "sample" } },
    id = {
      packageName: "sample",
      fileName: file,
      packagePath: "src/api.ts",
      qualifiedName: "Point",
    };
  assert.equal(
    resolve({}, project, undefined, id),
    `https://github.com/example/fixture/blob/${git("rev-parse", "HEAD")}/packages/sample/src/api.ts#L2`,
  );
  assert.equal(
    resolve({}, { project: { packageName: "umbrella" } }, undefined, {
      ...id,
      fileName: undefined,
    }),
    resolve({}, project, undefined, id),
  );
  assert.equal(
    resolve({}, project, undefined, { ...id, qualifiedName: "Missing" }),
    undefined,
  );
  assert.equal(resolve({}, project, {}, id), undefined);
  assert.equal(
    resolve({}, project, undefined, { ...id, packageName: "another" }),
    undefined,
  );
  assert.equal(
    resolve({}, project, undefined, {
      ...id,
      fileName: join(root, "node_modules", "vendor", "src", "api.ts"),
    }),
    undefined,
  );
  writeFileSync(file, "interface Point { y: number }\n");
  assert.equal(committedSourceLinks(root)(file, 1), undefined);
});

test("ambient WebAssembly types point to their standard definitions", () => {
  const root = tmpdir(),
    app = { project: { packageName: "fourjs-monorepo" } };
  const resolve = sourceTypeResolver(root, () => undefined);
  const id = {
    packageName: "fourjs-monorepo",
    packagePath: "types/wasm/index.d.ts",
  };
  assert.match(
    resolve({}, app, undefined, { ...id, qualifiedName: "WebAssembly.Module" }),
    /\/WebAssembly\/.*Module$/,
  );
  assert.equal(
    resolve({}, app, undefined, { ...id, qualifiedName: "BufferSource" }),
    "https://webidl.spec.whatwg.org/#BufferSource",
  );
  assert.equal(
    resolve({}, app, undefined, { ...id, qualifiedName: "Unrelated" }),
    undefined,
  );
});

test("ambient module specifiers stay quoted when linking private signature types", (t) => {
  const root = mkdtempSync(join(tmpdir(), "fourjs-module-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "packages", "sample", "src");
  mkdirSync(dir, { recursive: true });
  const fileName = join(dir, "vendor.d.ts");
  writeFileSync(
    fileName,
    `declare module 'vendor/dist/font.mjs' {
  export type Command = { type: "Z" };
}
declare namespace Font {
  type Command = number;
}`,
  );
  const resolve = sourceTypeResolver(root, (file, line) => file + "#L" + line);
  const owner = { project: { packageName: "sample" } };
  const lookup = (qualifiedName) =>
    resolve({}, owner, undefined, {
      fileName,
      packageName: "sample",
      packagePath: "src/vendor.d.ts",
      qualifiedName,
    });
  assert.equal(lookup('"vendor/dist/font.mjs".Command'), fileName + "#L2");
  assert.equal(lookup("Font.Command"), fileName + "#L5");
  assert.equal(lookup("Command"), undefined);
});
