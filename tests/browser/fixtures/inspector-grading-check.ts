import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
declare global {
  interface Window {
    mountGradeWheels(): void;
    readGradeWheel(index: number): {
      channels: Record<string, number>[];
      centers: number[][];
    };
  }
}
async function compareWheelInput(page: Page) {
  await page.evaluate(() => window.mountGradeWheels());
  for (const [index, name] of ["Lift", "Gamma", "Gain", "Offset"].entries()) {
    const native = page.getByRole("group", {
      name: name + " color wheel",
      exact: true,
    });
    const upstream = page.locator(
      '[data-reference-wheel="' + name.toLowerCase() + '"]',
    );
    const verify = async () => {
      const {
        channels: [actual, expected],
        centers: [marker, reference],
      } = await page.evaluate((i) => window.readGradeWheel(i), index);
      for (const key of ["red", "green", "blue", "master"])
        expect(actual[key]).toBeCloseTo(expected[key], 6);
      for (const [i, coordinate] of marker.entries())
        expect(Math.abs(coordinate - reference[i])).toBeLessThan(0.8);
      return actual;
    };
    for (const target of [native, upstream.locator("canvas")]) {
      await target.scrollIntoViewIfNeeded();
      const bounds = (await target.boundingBox())!;
      const center = {
        x: bounds.x + bounds.width / 2,
        y: bounds.y + bounds.height / 2,
      };
      await page.mouse.move(center.x, center.y);
      await page.mouse.down();
      // Capture holds the drag when it leaves the disc.
      await page.mouse.move(
        center.x + (index % 2 ? -75 : 75),
        center.y + (index < 2 ? 45 : -45),
        { steps: 3 },
      );
      await page.mouse.up();
    }
    expect((await verify()).master).toBe(0.14);
    if (index === 0) {
      const card = native.locator("xpath=ancestor::details[1]");
      await card.getByLabel("Green", { exact: true }).fill("0.31");
      await card.getByLabel("Green", { exact: true }).press("Tab");
      await upstream.locator(".lut-rgb-input-g").fill("0.31");
      await upstream.locator(".lut-rgb-input-g").press("Tab");
      expect((await verify()).green).toBe(0.31);
      await card
        .getByRole("button", { name: "Reset color balance", exact: true })
        .click();
      await upstream.getByTitle("Reset Wheel").click();
      expect(await verify()).toEqual({
        red: 0,
        green: 0,
        blue: 0,
        master: 0.14,
      });
    }
  }
}
export function registerGradingInspectorTest() {
  test("ordered color grading stages and live LUT updates match the r187 inspector", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-grading-page.mjs",
      "[data-grade-inspector='ready']",
    );
    await compareWheelInput(page);
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            inspectGradeProbe(gpu: boolean): Promise<
              {
                max: number;
                pixel: number[];
                oracle: number[];
                stable: boolean;
              }[]
            >;
          }
        ).inspectGradeProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(26);
    for (const r of rows) {
      expect(r.max, JSON.stringify(rows)).toBeLessThan(0.000001);
      expect(r.stable).toBe(true);
      expect(
        Math.max(...r.pixel.map((v, i) => Math.abs(v - r.oracle[i]))),
        JSON.stringify(r),
      ).toBeLessThanOrEqual(1);
    }
    const looks = rows.slice(6, 18);
    const presets = looks.filter((_, i) => i % 2 === 0);
    const flatFiles = looks.filter((_, i) => i % 2 === 1);
    expect(flatFiles).toEqual(presets);
    for (const group of [rows.slice(0, 6), presets])
      expect(new Set(group.map((r) => r.pixel.join(","))).size).toBe(6);
  });
  test("attaches live grading to a running composer and restores it on disable or disposal", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "inspector-grade-connection-page.mjs",
      "[data-grade-connection='ready']",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            gradeConnectionProbe(gpu: boolean): Promise<
              {
                output: boolean;
                state: string;
                actual: number[];
                expected: number[];
              }[]
            >;
          }
        ).gradeConnectionProbe(gpu),
      info.project.name === "webgpu",
    );
    expect(rows).toHaveLength(12);
    for (const row of rows) {
      const difference = Math.max(
        ...row.actual.map((v, i) => Math.abs(v - row.expected[i])),
      );
      expect(difference, JSON.stringify(row)).toBeLessThanOrEqual(1);
    }
    for (const output of [false, true]) {
      const [before, on, edited, off, again, disposed] = rows.filter(
        (r) => r.output === output,
      );
      expect(on.actual).not.toEqual(before.actual);
      expect(edited.actual).not.toEqual(on.actual);
      expect(off.actual).toEqual(before.actual);
      expect(again.actual).toEqual(edited.actual);
      expect(disposed.actual).toEqual(before.actual);
    }
  });
}
