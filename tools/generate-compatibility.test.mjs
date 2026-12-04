// Regression tests for the §90 format-version block of docs/COMPATIBILITY.md
// (§34, §79, §80). Run with `node --test tools/generate-compatibility.test.mjs`
// (CI does, after the package build, because the block is rendered from the
// built declarations).
//
// The block exists because the `.four` binary package had a hand-written row
// saying "not implemented". A hand-written row is only true until someone edits
// it, so the row is generated from `FOUR_BINARY_STATUS` — and these tests are
// what make "generated" a property rather than an intention:
//
//   - the committed block equals what the generator renders from the shipped
//     exports, so a version or a supported-range change cannot land without the
//     document following;
//   - an edit to any cell of the committed block is *detected* by the same
//     comparison, which is the challenger target "check-compat fails if the
//     version row is hand-edited out of sync with the generator";
//   - a build that writes the container renders `1` in Writes while the same
//     build that only reads it renders `1` in Reads — the two cells answer
//     different questions, so they are not one column copied twice.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  committedFormatVersionsBlock,
  renderFormatVersionsBlock,
} from "./docs/compatibility-formats.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const doc = readFileSync(
  join(root, "docs", "COMPATIBILITY.md"),
  "utf8",
).replace(/\r\n/g, "\n");

const serialization = await import(
  new URL("../packages/serialization/dist/index.js", import.meta.url).href
);
const diagnostics = await import(
  new URL("../packages/diagnostics/dist/index.js", import.meta.url).href
);

/** The declarations the generator reads, taken from the built barrels. */
const live = {
  sceneVersion: serialization.SCENE_FORMAT_VERSION,
  replayLatest: diagnostics.LATEST_REPLAY_FORMAT_VERSION,
  replaySupported: diagnostics.SUPPORTED_REPLAY_FORMAT_VERSIONS,
  binary: serialization.FOUR_BINARY_STATUS,
};

test("the committed block matches the live declarations", () => {
  const committed = committedFormatVersionsBlock(doc);
  assert.notEqual(committed, null, "the format-versions markers are present");
  assert.equal(committed, renderFormatVersionsBlock(live));
});

test("a hand-edited Writes cell on the .four row is detected", () => {
  const committed = committedFormatVersionsBlock(doc);
  assert.notEqual(committed, null);
  // The edit a well-meaning contributor makes: claim a version this build does
  // not write. Writes is `1` because #1407b's writer emits it, so `2` is forged.
  const row = committed
    .split("\n")
    .find((line) => line.includes("`.four` binary package (§79)"));
  assert.ok(row, "the .four row exists");
  const forged = committed.replace(row, row.replace("| `1`", "| `2`"));
  assert.notEqual(forged, committed, "the forged row parsed");
  assert.notEqual(forged, renderFormatVersionsBlock(live));
});

test("a hand-edited Reads cell on the .four row is detected", () => {
  // Challenger (#1492): claiming a version no reader accepts must be detected.
  // #1407c's reader makes the Reads cell `1`, so `2` is the unbacked claim.
  const committed = committedFormatVersionsBlock(doc);
  assert.notEqual(committed, null);
  const row = committed
    .split("\n")
    .find((line) => line.includes("`.four` binary package (§79)"));
  assert.ok(row, "the .four row exists");
  const cells = row.split("|").map((cellText) => cellText.trim());
  // ["", Format, Constant, Writes, Reads, Where, ""]
  assert.equal(cells[3], "`1`", "Writes is implemented by #1407b");
  assert.equal(cells[4], "`1`", "Reads is implemented by #1407c");
  const forgedCells = [...cells];
  forgedCells[4] = "`2`";
  const forgedRow = forgedCells
    .map((cellText, index) =>
      index === 0 || index === forgedCells.length - 1
        ? cellText
        : ` ${cellText} `,
    )
    .join("|");
  const forged = committed.replace(row, forgedRow);
  assert.notEqual(forged, committed, "the forged Reads cell parsed");
  assert.notEqual(forged, renderFormatVersionsBlock(live));
});

test("every row of the committed block is regenerated, not appended", () => {
  const committed = committedFormatVersionsBlock(doc);
  assert.notEqual(committed, null);
  for (const label of [
    "Scene document (§79)",
    "Replay recording (§34)",
    "`.four` binary package (§79)",
  ]) {
    assert.equal(
      committed.split(label).length - 1,
      1,
      `${label} appears once in the block`,
    );
  }
});

test("the .four row states the read and written version", () => {
  assert.equal(
    live.binary.formatVersion,
    serialization.FOUR_BINARY_FORMAT_VERSION,
  );
  assert.deepEqual([...live.binary.writes], [1]);
  assert.deepEqual([...live.binary.reads], [1]);
  const committed = committedFormatVersionsBlock(doc);
  assert.notEqual(committed, null);
  const row = committed
    .split("\n")
    .find((line) => line.includes("`.four` binary package (§79)"));
  assert.ok(row, "the .four row exists");
  const cells = row.split("|").map((cell) => cell.trim());
  // `["", Format, Constant, Writes, Reads, Where, ""]`
  assert.equal(cells[2], "`FOUR_BINARY_FORMAT_VERSION`");
  assert.equal(cells[3], "`1`");
  assert.equal(cells[4], "`1`");
  assert.equal(cells[5], "`@fourjs/serialization`");
});

test("writes and reads are separate columns", () => {
  // The live declaration writes and reads version 1; a writer-only or
  // reader-only build renders an em dash in exactly one cell, so neither
  // column can be a copy of the other.
  const liveRow = renderFormatVersionsBlock(live)
    .split("\n")
    .find((line) => line.includes("`.four` binary package (§79)"));
  assert.ok(liveRow);
  assert.match(liveRow, /\| `1`\s*\| `1`\s*\|/);
  const writerOnly = renderFormatVersionsBlock({
    ...live,
    binary: { formatVersion: 1, writes: [1], reads: [] },
  });
  assert.match(writerOnly, /\| `1`\s*\| —\s*\|/);
  const readerOnly = renderFormatVersionsBlock({
    ...live,
    binary: { formatVersion: 1, writes: [], reads: [1] },
  });
  assert.match(readerOnly, /\| —\s*\| `1`\s*\|/);
  assert.notEqual(writerOnly, renderFormatVersionsBlock(live));
  assert.notEqual(readerOnly, renderFormatVersionsBlock(live));
});

test("the replay row reads its whole range and writes the newest", () => {
  const rendered = renderFormatVersionsBlock(live);
  const row = rendered
    .split("\n")
    .find((line) => line.includes("Replay recording (§34)"));
  assert.ok(row);
  const cells = row.split("|").map((cell) => cell.trim());
  assert.equal(cells[3], `\`${String(live.replayLatest)}\``);
  assert.equal(
    cells[4],
    live.replaySupported.map((n) => `\`${String(n)}\``).join(", "),
  );
});

test("an empty list renders as an em dash, not as zero", () => {
  const rendered = renderFormatVersionsBlock({
    ...live,
    binary: { formatVersion: 1, writes: [], reads: [] },
  });
  const row = rendered
    .split("\n")
    .find((line) => line.includes("`.four` binary package (§79)"));
  assert.ok(row);
  assert.ok(!row.includes("`0`"));
});
