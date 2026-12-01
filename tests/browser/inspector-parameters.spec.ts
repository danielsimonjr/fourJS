import { registerTextureInspectorTest } from "./fixtures/inspector-texture-check.js";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { build } from "vite";

test("parameter controls change live camera projection and scene properties like the r187 inspector", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/inspector-parameters.mjs", import.meta.url),
        ),
        formats: ["iife"],
        name: "inspectorFixture",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw Error("Missing inspector fixture");
  await page.setContent(
    '<section id="native"></section><section id="reference"></section>',
  );
  for (const chunk of result.output)
    if (chunk.type === "chunk")
      await page.addScriptTag({ content: chunk.code });
  const [captured, referenceFrames] = await page.evaluate(() =>
    (
      window as unknown as { compareFrameTimelines(): unknown[][] }
    ).compareFrameTimelines(),
  );
  expect(captured).toEqual(referenceFrames);
  const groups = await page.evaluate(() =>
    (
      window as unknown as {
        compareTimelineGroups(): {
          actual: unknown[][];
          expected: unknown[][];
        }[];
      }
    ).compareTimelineGroups(),
  );
  for (const { actual, expected } of groups) expect(actual).toEqual(expected);
  expect(groups[1].actual).toEqual([
    ["upload", 3, 0],
    ["beginScope", 2, 0],
    ["dispatch", 1, 0],
  ]);
  expect(groups[0].actual).toContainEqual(["dispatch", 1, 2]);
  expect(captured).toEqual([
    [1, 48, [2]],
    [2, 48, [2, 4]],
    [3, 48, [2, 4, 6]],
  ]);
  const native = page.locator("#native"),
    reference = page.locator("#reference");
  for (const scope of [native, reference]) {
    await scope.locator('input[type="range"]').fill("3.25");
    await scope.locator('input[type="checkbox"]').uncheck();
    await scope.locator("select").selectOption({ label: "Overlay" });
  }
  const state = () =>
    page.evaluate(() =>
      (
        window as unknown as { inspectorState: () => unknown[][] }
      ).inspectorState(),
    );
  let [a, b] = await state();
  expect(a).toEqual(b);
  expect(a).toEqual([3.25, 1.625, false, 8]);
  for (const scope of [native, reference]) {
    const number = scope.locator('input[type="number"]');
    await number.fill("3.17");
    await number.press("Tab");
  }
  [a, b] = await state();
  expect(a).toEqual(b);
  expect(a[0]).toBe(3.25);
  for (const scope of [native, reference])
    await scope.getByRole("button", { name: "Reset" }).click();
  [a, b] = await state();
  expect(a).toEqual(b);
  expect(a).toEqual([1, 0.5, true, 1]);
  await page.evaluate(() =>
    (window as unknown as { refreshInspector: () => void }).refreshInspector(),
  );
  await expect(native.getByRole("spinbutton", { name: "Zoom" })).toHaveValue(
    "4",
  );
  for (const scope of [native, reference]) {
    await scope.locator('input[type="text"]').fill("Rim light");
    await scope.locator('input[type="color"]').evaluate((el) => {
      (el as HTMLInputElement).value = "#6b28de";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  const settings = await page.evaluate(() =>
    (
      window as unknown as { compareEditableSettings(): string[][] }
    ).compareEditableSettings(),
  );
  expect(settings).toEqual([
    ["Rim light", "#6b28de"],
    ["Rim light", "#6b28de"],
  ]);
  for (const visible of [false, true]) {
    await page.evaluate(
      (show) =>
        (
          window as unknown as { presentInspectorText(show: boolean): void }
        ).presentInspectorText(show),
      visible,
    );
    for (const scope of [native, reference]) {
      const control = scope.locator('input[type="text"]');
      if (visible) {
        await expect(control).toBeVisible();
        await expect(
          scope.getByText("Display name", { exact: true }),
        ).toBeVisible();
      } else await expect(control).toBeHidden();
    }
  }
  for (const scope of [native, reference]) {
    const number = scope.locator('input[type="number"]');
    await number.fill("2");
    await number.press("Tab");
    await number.scrollIntoViewIfNeeded();
    const box = await number.boundingBox();
    if (!box) throw Error("Missing visible numeric field");
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 4);
    await page.mouse.move(x, y - 29);
    await page.mouse.up();
  }
  [a, b] = await state();
  expect(a).toEqual(b);
  expect(a[0]).toBe(3);
  await native.locator("summary").click();
  await expect(native.getByRole("spinbutton", { name: "Zoom" })).toBeHidden();
  await page.evaluate(() =>
    (window as unknown as { removeInspector: () => void }).removeInspector(),
  );
  await expect(native.locator("details")).toHaveCount(0);
  const logs = await page.evaluate(() =>
    (
      window as unknown as {
        compareInspectorConsole(): Promise<{
          states: { actual: unknown[]; expected: unknown[] }[];
          nativeCopies: string[];
          refCopies: string[];
        }>;
      }
    ).compareInspectorConsole(),
  );
  for (const s of logs.states) expect(s.actual).toEqual(s.expected);
  expect(logs.states[0].actual.slice(1, 4)).toEqual([1, 2, 4]);
  expect(logs.states.at(-1)!.actual[3]).toBe(200);
  expect(logs.nativeCopies).toEqual(logs.refCopies);
  expect(logs.nativeCopies).toEqual([
    "Frame budget\nframe lost",
    "frame lost",
    "frame",
  ]);
});

registerTextureInspectorTest();

test("settings restore editor registration and URL or origin scope like r187", async ({
  page,
}) => {
  const bundle = await build({
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(
          new URL("./fixtures/inspector-settings.mjs", import.meta.url),
        ),
        formats: ["iife"],
        name: "inspectorSettingsFixture",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!("output" in result)) throw Error("Missing settings fixture");
  const script = result.output
    .filter((chunk) => chunk.type === "chunk")
    .map((chunk) => chunk.code)
    .join("\n");
  await page.route("http://localhost/editor/**", (route) => {
    if (new URL(route.request().url()).pathname === "/editor/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: script });
    return route.fulfill({
      contentType: "text/html",
      body: '<section id="native"></section><section id="reference"></section><script src="/editor/fixture.js"></script>',
    });
  });
  const open = (path: string) => page.goto("http://localhost/editor/" + path);
  await open("first");
  const native = page.locator("#native"),
    reference = page.locator("#reference");
  const toggle = (root: typeof native) =>
    root
      .locator("label")
      .filter({ hasText: /^Exposure$/ })
      .locator("input");
  const referenceToggle = reference.locator('input[type="checkbox"]').last();
  await toggle(native).check();
  await referenceToggle.check();
  for (const root of [native, reference]) {
    const value = root.getByRole("spinbutton", { name: "Exposure value" });
    await value.fill("2.5");
    await value.press("Tab");
  }
  expect(
    await page.evaluate(() =>
      (window as unknown as { settingsState(): unknown }).settingsState(),
    ),
  ).toEqual([2.5, 2.5, ["Exposure"]]);
  await open("first");
  for (const root of [native, reference])
    await expect(
      root.getByRole("spinbutton", { name: "Exposure value" }),
    ).toBeVisible();
  await open("second");
  for (const root of [native, reference])
    await expect(
      root.getByRole("spinbutton", { name: "Exposure value" }),
    ).toHaveCount(0);
  await native.locator("select").selectOption({ label: "Keep across origin" });
  await reference
    .locator("select")
    .selectOption({ label: "Keep across Origin" });
  await toggle(native).check();
  await referenceToggle.check();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { savedEditor(): unknown }).savedEditor(),
      ),
    )
    .toEqual(["origin", ["Exposure"]]);
  await open("third");
  for (const root of [native, reference])
    await expect(
      root.getByRole("spinbutton", { name: "Exposure value" }),
    ).toBeVisible();
  await toggle(native).uncheck();
  await referenceToggle.uncheck();
  for (const root of [native, reference])
    await expect(
      root.getByRole("spinbutton", { name: "Exposure value" }),
    ).toHaveCount(0);
  // The upstream control reloads the page after persisting the backend selection.
  const captureBackend = () =>
    page.evaluate(() =>
      (
        window as unknown as {
          inspectBackendPreference(): Promise<string[]>;
        }
      ).inspectBackendPreference(),
    );
  const first = await captureBackend();
  expect(first[0]).toBe("auto");
  expect(first[1]).toBe(first[2]);
  for (const force of [true, false]) {
    await native.getByLabel("Force WebGL", { exact: true }).setChecked(force);
    await Promise.all([
      page.waitForEvent(
        "framenavigated",
        (frame) => frame === page.mainFrame(),
      ),
      reference.locator('input[type="checkbox"]').first().click(),
    ]);
    await expect(native.getByLabel("Force WebGL", { exact: true })).toBeChecked(
      { checked: force },
    );
    const actual = await captureBackend();
    expect(actual).toEqual(force ? ["webgl2", "webgl2", "webgl2"] : first);
  }
});
