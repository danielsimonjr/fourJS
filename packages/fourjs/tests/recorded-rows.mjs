import { readFileSync } from "node:fs";
import { expect } from "vitest";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";

const fixtures = new URL("../../../tests/browser/fixtures/", import.meta.url);

/**
 * Check that a browser page replays r187 values, and that its recording has
 * one for every label in every group. Returns the values by group and label.
 * `extension` is the extension of the page source.
 */
export function recordedRows(stem, groups, extension = ".mjs") {
  const page = readFileSync(new URL(stem + extension, fixtures), "utf8");
  expect(page, "the page reads its recording").toContain(
    `from "./recorded/${stem}.json"`,
  );
  const recording = JSON.parse(
    readFileSync(new URL(`recorded/${stem}.json`, fixtures), "utf8"),
  );
  expect(recording.source).toBe("three 0.187.0");
  const read = recordedPage(recording);
  return Object.fromEntries(
    Object.entries(groups).map(([group, labels]) => {
      const value = read.inOrder(group);
      return [
        group,
        Object.fromEntries(labels.map((label) => [label, value(label)])),
      ];
    }),
  );
}

/** The same labels under both backends. */
export function onBothBackends(labels, suffix = "") {
  return { ["webgl" + suffix]: labels, ["webgpu" + suffix]: labels };
}
