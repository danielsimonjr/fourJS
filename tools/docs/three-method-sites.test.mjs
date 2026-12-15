import {
  methodIdentityErrors,
  methodReasonErrors,
  reviewMethods,
} from "./three-method-review.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("attributes direct r187 calls to the public declaring class and ignores uncertain receivers", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "four-method-sites-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" });
  git("init", "--quiet");
  mkdirSync(join(directory, "tests"));
  const fixture = join(directory, "tests/calls.mjs");
  writeFileSync(
    fixture,
    [
      'import * as T from "three";',
      'import { Vector3 as V, PMREMGenerator as GL } from "three";',
      'import * as G from "three/webgpu";',
      'const v = new V(); const alias = v; alias["addScalar"](3); new T.Vector3().normalize();',
      "const camera = new T.PerspectiveCamera(); camera.lookAt(1, 2, 3);",
      "new G.WebGPURenderer().render(scene, camera); T.SphericalHarmonics3.getBasisAt(v, result);",
      "function unrelated(V) { new V().lerp(other, .5); } const native = { negate() {} }; native.negate();",
      "let mutable = new V(); mutable.distanceTo(v);",
      "v[method](); v.clone().negate();",
      'const { Box3: B } = await import("three"); new B().expandByScalar(1);',
      "new GL(renderer).dispose(); new G.PMREMGenerator(renderer).dispose();",
      "const legacy = new T.WebGLRenderer(); legacy.setSize(32, 64); legacy.render(scene, camera); if (false) v.constructor();",
      "const track = new T.KeyframeTrack(); new track.TimeBufferType(values); new T.PropertyBinding.Composite();",
    ].join("\n"),
  );
  git("add", "tests/calls.mjs");
  git(
    "-c",
    "user.name=inventory",
    "-c",
    "user.email=inventory@example.invalid",
    "-c",
    "commit.gpgSign=false",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  );
  const revision = git("rev-parse", "HEAD").trim();
  writeFileSync(
    fixture,
    'import { Vector3 } from "three"; new Vector3().negate();',
  );
  const result = JSON.parse(
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL("./three-method-sites.mjs", import.meta.url)),
        "--ref",
        revision,
        "--json",
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          GIT_DIR: join(directory, ".git"),
          GIT_WORK_TREE: directory,
        },
        maxBuffer: 8 * 1024 * 1024,
      },
    ),
  );
  assert.equal(result.fourJS, revision);
  assert.equal(result.filesScanned, 1);
  assert.deepEqual(result.externalBaseSites, []);
  const rows = Object.fromEntries(
    Object.entries(result.ownMethods)
      .filter(([, method]) => method.sites.length)
      .map(([key, method]) => [key, method.sites.map((site) => site.line)]),
  );
  assert.deepEqual(rows, {
    "three:Vector3#addScalar": [4],
    "three:Vector3#normalize": [4],
    "three:Object3D#lookAt": [5],
    "three/webgpu:Renderer#render": [6],
    "three:SphericalHarmonics3.getBasisAt": [6],
    "three:Vector3#clone": [9],
    "three:Box3#expandByScalar": [10],
    "three:PMREMGenerator#dispose": [11],
    "three/webgpu:PMREMGenerator#dispose": [11],
    "three:WebGLRenderer@setSize": [12],
    "three:WebGLRenderer@render": [12],
    "three:KeyframeTrack#TimeBufferType": [13],
    "three:PropertyBinding.Composite": [13],
  });
  assert.equal(
    result.ownMethods["three:Object3D#lookAt"].sites[0].receiver,
    "three:PerspectiveCamera",
  );
  assert.equal(
    result.ownMethods["three/webgpu:Renderer#render"].sites[0].receiver,
    "three/webgpu:WebGPURenderer",
  );
  assert.equal(result.classes["three:Vector3"].constructions.length, 3);
});

test("a newly recognized call cannot replace one of the original 501", () => {
  const oldKey = "three:Vector3#normalize";
  const newKey = "three:Vector3#setScalar";
  const site = { file: "fixture.mjs", line: 7 };
  const ownMethods = {
    [oldKey]: { sites: [] },
    [newKey]: { sites: [site] },
  };
  const errors = methodIdentityErrors(ownMethods);
  assert.ok(errors.includes("The set of r187 method identities changed"));
  assert.ok(errors.includes("Missing original method call: " + oldKey));
  const blankKey = "three:Vector3#getComponent";
  ownMethods[blankKey] = { sites: [] };
  const result = reviewMethods({
    classes: {
      vector: {
        sourceFile: "math/Vector3.js",
        ownMethods: [oldKey, newKey, blankKey],
      },
    },
    ownMethods,
  });
  assert.deepEqual(
    result.rows.map(({ key, state }) => [key, state]),
    [
      [newKey, "direct"],
      [blankKey, "remaining"],
    ],
  );
  assert.deepEqual(result.rows[0].sites, [site]);
});

test("only count enumerated swizzles on revisions containing the fixture", () => {
  const keys = ["setXY", "flipQ", "flipR", "setXG", "setName"].map(
    (name) => "three/webgpu:Node#" + name,
  );
  const inventory = {
    classes: { node: { sourceFile: "nodes/core/Node.js", ownMethods: keys } },
    ownMethods: Object.fromEntries(
      keys.map((key, i) => [
        key,
        { sites: i === 1 ? [{ file: "other.mjs" }] : [] },
      ]),
    ),
  };
  assert.equal(reviewMethods(inventory).families.nodes.dynamic, 0);
  const result = reviewMethods(inventory, [
    "packages/materials/tests/r187-swizzle-methods.test.mjs",
  ]);
  assert.deepEqual(result.families.nodes, {
    initial: 5,
    direct: 1,
    dynamic: 2,
    indirect: 0,
    remaining: 2,
  });
});

test("indirect calls require the named r187 fixture and never replace a direct site", () => {
  const key = "three/webgpu:Node#build";
  const inventory = {
    classes: { node: { sourceFile: "nodes/core/Node.js", ownMethods: [key] } },
    ownMethods: { [key]: { sites: [] } },
  };
  const file = "pipeline.test.mjs";
  const indirect = { [file]: { "three/webgpu:Node#": "build" } };
  const review = () => reviewMethods(inventory, [file], { indirect }).rows[0];
  assert.equal(review().state, "indirect");
  assert.equal(review().fixture, file);
  assert.throws(
    () => reviewMethods(inventory, [], { indirect }),
    /Missing r187/,
  );
  assert.throws(
    () => reviewMethods(inventory, [file], { dynamic: indirect, indirect }),
    /Repeated/,
  );
  assert.throws(
    () =>
      reviewMethods(inventory, [file], {
        dynamic: { [file]: { "three/webgpu:Node#": "typo" } },
      }),
    /Unknown/,
  );
  inventory.ownMethods[key].sites.push({ file, line: 2 });
  assert.equal(review().state, "direct");
});

test("require reasons for all remaining methods and retire reasons when calls appear", () => {
  const key = "three/webgpu:Node#build";
  const inventory = {
    classes: { node: { sourceFile: "nodes/core/Node.js", ownMethods: [key] } },
    ownMethods: { [key]: { sites: [] } },
  };
  const remaining = { [key]: "Compiler stage unavailable." };
  const first = reviewMethods(inventory, [], { remaining });
  assert.equal(first.rows[0].reason, remaining[key]);
  assert.deepEqual(methodReasonErrors(first, remaining), []);
  for (const reasons of [undefined, { [key]: "  " }, { [key]: true }]) {
    assert.deepEqual(methodReasonErrors(first, reasons), [
      "Missing r187 method disposition: " + key,
    ]);
  }
  const file = "probe.mjs";
  const second = reviewMethods(inventory, [file], {
    remaining,
    indirect: { [file]: { "three/webgpu:Node#": "build" } },
  });
  assert.equal(second.rows[0].reason, undefined);
  assert.deepEqual(methodReasonErrors(second, remaining), [
    "Obsolete r187 method disposition: " + key,
  ]);
  assert.deepEqual(methodReasonErrors(second), []);
});
