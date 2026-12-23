import { expect, it } from "vitest";
import { onBothBackends, recordedRows } from "./recorded-rows.mjs";
import {
  rows,
  expected,
} from "../../../tests/browser/fixtures/addon-scene-volume-expected.mjs";

it.each([
  ["VolumeShader", ["matrix", "mip", "isosurface"]],
  ["WaterRefractionShader", ["position", "water"]],
])("replays the r187 %s values", (name, labels) => {
  recordedRows(
    "addon-scene-volume-page",
    onBothBackends(labels.map((label) => `${name} ${label}`)),
  );
});
it("moves the distorted sphere tap, volume maximum, limits and threshold independently", () => {
  const colors = rows.map((row) => expected(row, 0, 0));
  expect(expected(rows[0], 23, 14)).toEqual([7, 16, 82, 255]);
  expect(expected(rows[1], 23, 14)).toEqual([0, 255, 0, 255]);
  expect(colors.slice(3)).toEqual([
    [171, 114, 57, 255],
    [240, 160, 80, 255],
    [187, 124, 62, 255],
    [190, 127, 63, 255],
    [235, 156, 78, 255],
  ]);
  for (const row of rows.slice(3))
    expect(expected(row, 16, 12)).toEqual([255, 0, 0, 255]);
});
