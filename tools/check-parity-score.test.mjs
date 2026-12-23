// Regression tests for the three/tsl parity score guard.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { methodCoverageErrors } from "./docs/public-surface.mjs";
import {
  checkMethodEvidence,
  loadBaselineCommit,
} from "./check-parity-score.mjs";
import {
  readSurface,
  routes,
  sameBinding,
  surface as recordedSurface,
} from "./docs/r187-surface.mjs";
import { methodEvidenceErrors } from "./docs/three-method-review.mjs";
import { recordedCalls } from "./docs/three-method-sites.mjs";
import {
  buildParityScoreDocument,
  checkCurrentProseBound,
  compareParityScoreBaseline,
  validateParityScoreDocument,
} from "./docs/parity-score-ledger.mjs";

const root = join(import.meta.dirname, "..");

test("the committed parity score matches ledger regeneration", () => {
  const result = spawnSync(
    "node",
    ["tools/check-parity-score.mjs", "--verify"],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("validate rejects a missing evidence file", () => {
  const doc = buildParityScoreDocument();
  const [first] = Object.keys(doc.credited);
  doc.credited[first] = {
    ...doc.credited[first],
    evidence: "missing/fixture.ts",
  };
  const { errors } = validateParityScoreDocument(doc);
  assert.ok(errors.some((e) => e.includes("Missing evidence file")));
});

test("baseline comparison rejects credit removal", () => {
  const doc = buildParityScoreDocument();
  const baseline = structuredClone(doc);
  const [victim] = Object.keys(doc.credited);
  const source = baseline.credited[victim].source;
  delete doc.credited[victim];
  doc.creditedLowerBound -= 1;
  if (source === "outside") doc.outsideBehavioralCredit -= 1;
  else doc.inventoryCredit -= 1;
  const errors = compareParityScoreBaseline(doc, baseline);
  assert.ok(errors.some((e) => e.includes("Removed credited name")));
  assert.ok(errors.some((e) => e.includes("regressed")));
});

test("baseline comparison allows strictly increased credit", () => {
  const doc = buildParityScoreDocument();
  const baseline = structuredClone(doc);
  doc.credited["__synthetic_future__"] = {
    evidence: "docs/R187-TSL-ENTRYPOINT.md",
    source: "outside",
  };
  doc.creditedLowerBound += 1;
  doc.outsideBehavioralCredit += 1;
  const errors = compareParityScoreBaseline(doc, baseline);
  assert.deepEqual(errors, []);
});

test("committed ledger matches the merged #1374/#1375/#1376/#1377/#1378/#1381/#1390/#1396/#1394a/#1397b/#1398b figure", () => {
  const doc = JSON.parse(
    readFileSync(join(root, "docs/parity-score.json"), "utf8"),
  );
  assert.equal(doc.totalPublicBindings, 819);
  assert.equal(doc.inventoryCredit, 526);
  assert.equal(
    doc.outsideBehavioralCredit,
    Object.values(doc.credited).filter((row) => row.source === "outside")
      .length,
  );
  assert.equal(
    doc.creditedLowerBound,
    doc.inventoryCredit + doc.outsideBehavioralCredit,
  );
  assert.equal(doc.outsideBehavioralCredit, 289);
  assert.equal(doc.creditedLowerBound, 815);
  assert.equal(Object.keys(doc.credited).length, doc.creditedLowerBound);
  for (const [name, row] of Object.entries(doc.credited)) {
    assert.equal(typeof row.evidence, "string", name);
    assert.ok(
      existsSync(join(root, row.evidence)),
      `${name} evidence missing: ${row.evidence}`,
    );
  }
});

test("prose accepts a raised lower bound and rejects a lowered one", () => {
  const dir = mkdtempSync(join(tmpdir(), "parity-score-"));
  try {
    const docs = join(dir, "docs");
    mkdirSync(docs, { recursive: true });
    writeFileSync(join(docs, "evidence.md"), "evidence\n", "utf8");
    const writeProse = (bound) => {
      writeFileSync(
        join(docs, "R187-PARITY-STATUS.md"),
        `**${bound} of 819 public TSL bindings**\n`,
        "utf8",
      );
      writeFileSync(
        join(docs, "R187-TSL-ENTRYPOINT.md"),
        `documented lower bound is **${bound} of 819**\n`,
        "utf8",
      );
    };
    writeProse(610);
    assert.deepEqual(checkCurrentProseBound(610, dir), []);
    writeProse(608);
    const lowered = checkCurrentProseBound(610, dir);
    assert.equal(lowered.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a later correct sentence does not hide a stale opening bound", () => {
  const dir = mkdtempSync(join(tmpdir(), "parity-score-stale-"));
  try {
    const docs = join(dir, "docs");
    mkdirSync(docs, { recursive: true });
    writeFileSync(
      join(docs, "R187-PARITY-STATUS.md"),
      "**687 of 819 public TSL bindings**\n",
      "utf8",
    );
    writeFileSync(
      join(docs, "R187-TSL-ENTRYPOINT.md"),
      [
        "The documented lower bound is **679 of 819** public bindings.",
        "Later, the documented lower bound is **687 of 819**.",
      ].join("\n"),
      "utf8",
    );
    const errors = checkCurrentProseBound(687, dir);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /679 != 687/);
    assert.match(errors[0], /R187-TSL-ENTRYPOINT.md/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI exits non-zero when a baseline name is missing and zero when credit rises", () => {
  const committed = JSON.parse(
    readFileSync(join(root, "docs/parity-score.json"), "utf8"),
  );
  const higher = structuredClone(committed);
  higher.credited.__synthetic_future__ = {
    evidence: "docs/R187-TSL-ENTRYPOINT.md",
    source: "outside",
  };
  higher.creditedLowerBound += 1;
  higher.outsideBehavioralCredit += 1;
  const dir = mkdtempSync(join(tmpdir(), "parity-score-cli-"));
  const dropped = join(dir, "dropped.json");
  const subset = join(dir, "subset.json");
  writeFileSync(dropped, JSON.stringify(higher));
  const reduced = structuredClone(committed);
  const [victim] = Object.keys(reduced.credited);
  const source = reduced.credited[victim].source;
  delete reduced.credited[victim];
  reduced.creditedLowerBound -= 1;
  if (source === "outside") reduced.outsideBehavioralCredit -= 1;
  else reduced.inventoryCredit -= 1;
  writeFileSync(subset, JSON.stringify(reduced));
  try {
    const removed = spawnSync(
      "node",
      ["tools/check-parity-score.mjs", "--baseline-file", dropped],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(removed.status, 1, removed.stderr || removed.stdout);
    assert.match(removed.stderr, /Removed credited name: __synthetic_future__/);
    assert.match(removed.stderr, /regressed/);

    const raised = spawnSync(
      "node",
      ["tools/check-parity-score.mjs", "--baseline-file", subset],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(raised.status, 0, raised.stderr || raised.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a baseline SHA that is not a commit fails closed", () => {
  const missing = "0123456789abcdef0123456789abcdef01234567";
  const loaded = loadBaselineCommit(missing);
  assert.equal(loaded.doc, null);
  assert.ok(loaded.errors.some((e) => e.includes("not available")));
});

test("CI workflows invoke the parity score check", () => {
  const work = readFileSync(
    join(root, ".github/workflows/ci-work.yml"),
    "utf8",
  );
  assert.match(work, /node tools\/check-parity-score\.mjs/);
  const proseBlock = work.slice(
    work.indexOf("Verify ledger formatting"),
    work.indexOf("checks:"),
  );
  assert.match(proseBlock, /check-parity-score/);
  const fullBlock = work.slice(
    work.indexOf("Check documentation truth"),
    work.indexOf("Check compatibility tables"),
  );
  assert.match(fullBlock, /check-parity-score/);
});

test("the union deduplicates routes and comparison credit excludes TSL", () => {
  const doc = JSON.parse(
    readFileSync(join(root, "docs/parity-score.json"), "utf8"),
  );
  const surface = doc.publicSurface;
  assert.deepEqual(
    Object.values(surface.bundles).map((row) => row.names),
    [443, 637, 819],
  );
  assert.equal(surface.distinctNames, 1332);
  assert.equal(surface.outsideTsl, 513);
  assert.deepEqual(validateParityScoreDocument(doc).errors, []);
  const baseline = structuredClone(doc);
  const evidence = surface.comparedOutsideTsl.Vector3;
  delete surface.comparedOutsideTsl.Vector3;
  surface.comparedOutsideTsl.log = evidence;
  surface.comparedOutsideTsl.unknown = evidence;
  surface.comparedOutsideTsl.CircleGeometry = evidence;
  surface.bundles.three.sha256 = "changed";
  doc.credited.Vector2 = doc.credited.abs;
  const errors = validateParityScoreDocument(doc).errors;
  assert.ok(errors.includes("Public bundle inventory disagrees with r187"));
  assert.ok(errors.includes("Invalid non-TSL credit: log"));
  assert.ok(errors.includes("Invalid non-TSL credit: unknown"));
  assert.ok(errors.includes("Missing comparison evidence for CircleGeometry"));
  assert.ok(errors.includes("Unknown three/tsl credit: Vector2"));
  assert.deepEqual(compareParityScoreBaseline(doc, baseline), [
    "Removed non-TSL comparison: Vector3",
  ]);
});

test("new method sites may raise coverage but cannot mask a lost family", () => {
  const floors = {
    math: { ownMethods: 3, methodsWithSite: 1 },
    nodes: { ownMethods: 4, methodsWithSite: 1 },
  };
  const live = structuredClone(floors);
  live.math.methodsWithSite++;
  assert.deepEqual(methodCoverageErrors(live, floors), []);
  live.nodes.methodsWithSite--;
  assert.equal(methodCoverageErrors(live, floors).length, 1);
  delete live.nodes;
  assert.equal(methodCoverageErrors(live, floors).length, 1);
  live.math.ownMethods++;
  assert.equal(methodCoverageErrors(live, floors).length, 2);
  assert.equal(methodCoverageErrors(floors, {}).length, 2);
});

test("empty or shortened evidence cannot pass", () => {
  const doc = buildParityScoreDocument();
  const shorter = structuredClone(doc);
  const [dropped] = Object.keys(shorter.credited);
  delete shorter.credited[dropped];
  delete shorter.publicSurface.comparedOutsideTsl.Vector3;
  const { errors } = validateParityScoreDocument(shorter);
  assert.ok(errors.includes("The ledger lists 814 of 815 recorded credits"));
  assert.ok(
    errors.includes("The ledger lists 481 of 482 recorded non-TSL comparisons"),
  );
  assert.ok(validateParityScoreDocument({}).errors.length > 5);
  const comparisonRevision = "0".repeat(40);
  assert.ok(
    validateParityScoreDocument({ ...doc, comparisonRevision }).errors.some(
      (e) => e.startsWith("comparisonRevision must be"),
    ),
  );

  assert.deepEqual(checkMethodEvidence().errors, []);
  assert.deepEqual(methodEvidenceErrors({}, {}, existsSync), [
    "No recorded r187 method calls",
    "No recorded r187 method fixtures",
  ]);
  const record = recordedCalls();
  const none = checkMethodEvidence({ ...record, calls: {} });
  assert.equal(none.called, 0);
  assert.ok(none.errors.includes("No recorded r187 method calls"));
  assert.ok(none.errors.some((e) => e.startsWith("Missing original method")));

  // Losing the only call to one method lowers its family below the record.
  const calls = Object.values(record.calls).flatMap((keys) => keys.split(" "));
  const rare = calls.find(
    (key, i) => calls.indexOf(key) === calls.lastIndexOf(key),
  );
  const file = Object.keys(record.calls).find((path) =>
    record.calls[path].split(" ").includes(rare),
  );
  const reduced = structuredClone(record);
  reduced.calls[file] = reduced.calls[file]
    .split(" ")
    .filter((key) => key !== rare)
    .join(" ");
  assert.ok(
    checkMethodEvidence(reduced).errors.some((e) =>
      e.includes("call coverage regressed"),
    ),
  );
  reduced.calls["missing/fixture.test.mjs"] = rare;
  assert.deepEqual(checkMethodEvidence(reduced).errors, [
    "Missing r187 comparison fixture: missing/fixture.test.mjs",
  ]);
  const evidence = { indirect: { "old.mjs": {} } };
  const single = { calls: { "test.mjs": "" } };
  const move = (moved, present) =>
    methodEvidenceErrors(single, { ...evidence, moved }, (path) =>
      ["test.mjs", ...present].includes(path),
    );
  assert.deepEqual(move({ "old.mjs": "test.mjs" }, []), []);
  assert.deepEqual(move({ "old.mjs": "gone.mjs" }, []), [
    "Missing r187 comparison fixture: gone.mjs",
  ]);
  assert.deepEqual(move({ "old.mjs": "test.mjs" }, ["old.mjs"]), [
    "Obsolete r187 fixture move: old.mjs",
  ]);
});

test("the recorded r187 surface cannot change unnoticed", () => {
  const text = readFileSync(join(root, "tools/docs/r187-surface.json"), "utf8");
  assert.deepEqual(readSurface(text), recordedSurface);
  const edited = JSON.parse(text);
  edited.exports.three.function += " Vector5";
  assert.throws(() => readSurface(JSON.stringify(edited)), /differs/);
  assert.throws(() => readSurface("{}"), /differs/);
  assert.ok(sameBinding("Vector3", "three", "three/webgpu"));
  assert.ok(!sameBinding("PMREMGenerator", "three", "three/webgpu"));
  assert.ok(!sameBinding("log", "three/webgpu", "three/tsl"));
  assert.ok(!sameBinding("abs", "three/tsl", "three"));
});

test("a recorded evidence path stands while its ledger row links to it", () => {
  const doc = buildParityScoreDocument();
  const recorded = structuredClone(doc);
  const linked = "packages/materials/tests/shader-shadow-pcf.test.ts";
  assert.notEqual(doc.credited.PCFShadowFilter.evidence, linked);
  recorded.credited.PCFShadowFilter.evidence = linked;
  assert.equal(
    buildParityScoreDocument(recorded).credited.PCFShadowFilter.evidence,
    linked,
  );
  recorded.credited.PCFShadowFilter.evidence = "docs/R187-TSL-ENTRYPOINT.md";
  assert.deepEqual(buildParityScoreDocument(recorded), doc);
});

test("outside-TSL inventory lists each public binding once under its routes", () => {
  const { three: core, "three/webgpu": gpu, "three/tsl": tsl } = routes;
  const doc = readFileSync(join(root, "docs/R187-PUBLIC-EXPORTS.md"), "utf8");
  const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const expected = [...new Set([...core.keys(), ...gpu.keys()])]
    .filter((name) => !tsl.has(name))
    .sort(byName);
  const names = [];
  for (const [, route, count, list] of doc.matchAll(
    /^\*\*(both|three|three\/webgpu) \((\d+)\)\*\* — (.+)\.$/gm,
  )) {
    const entries = [...list.matchAll(/`(\w+)`/g)].map((match) => match[1]);
    assert.equal(entries.length, Number(count));
    for (const name of entries) {
      assert.equal(core.has(name), route !== "three/webgpu", name);
      assert.equal(gpu.has(name), route !== "three", name);
      if (route === "both")
        assert.ok(sameBinding(name, "three", "three/webgpu"), name);
    }
    names.push(...entries);
  }
  assert.deepEqual(names.sort(byName), expected);
  const score = JSON.parse(
    readFileSync(join(root, "docs/parity-score.json"), "utf8"),
  );
  const rows = [
    ...doc.matchAll(/^\|\s*`(\w+)`\s*\|\s*\[.+?\]\(\.\.\/(.+?)\)/gm),
  ];
  assert.deepEqual(
    Object.fromEntries(rows.map(([, name, path]) => [name, path])),
    score.publicSurface.comparedOutsideTsl,
  );
  // Object.fromEntries hides duplicates, so compare the full multiset too.
  const other = [
    ...doc.matchAll(
      /^\|\s*(Browser|Excluded|Divergence)\s*\|\s*`(\w+)`\s*\|\s*\[.+?\]\(\.\.\/(.+?)\)/gm,
    ),
  ];
  const reviewed = rows.map(([, name]) => name);
  const counts = {
    Package: rows.length,
    Browser: 0,
    Excluded: 0,
    Divergence: 0,
  };
  for (const [, category, name, path] of other) {
    reviewed.push(name);
    counts[category]++;
    assert.match(path, /^(docs|packages|tests)\/[\w./-]+$/, name);
    assert.ok(!path.split("/").includes(".."), name);
    assert.ok(existsSync(join(root, path)), `${name}: missing ${path}`);
    if (category === "Browser") assert.match(path, /^tests\/browser\//, name);
    if (category === "Divergence")
      assert.match(
        path,
        /^packages\/[\w-]+\/tests\/.+\.test\.[cm]?[jt]s$/,
        name,
      );
  }
  assert.deepEqual(reviewed.sort(byName), expected);
  const totals = [...doc.matchAll(/^\|\s*(\w+)\s*\|\s*(\d+)\s*\|$/gm)];
  assert.equal(totals.length, Object.keys(counts).length);
  assert.deepEqual(
    Object.fromEntries(
      totals.map(([, label, value]) => [label, Number(value)]),
    ),
    counts,
  );
});
