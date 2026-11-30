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
  await native.locator("summary").click();
  await expect(native.getByRole("spinbutton", { name: "Zoom" })).toBeHidden();
  await page.evaluate(() =>
    (window as unknown as { removeInspector: () => void }).removeInspector(),
  );
  await expect(native.locator("details")).toHaveCount(0);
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
  await page.route("http://localhost/editor/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<section id="native"></section><section id="reference"></section>',
    }),
  );
  const open = async (path: string) => {
    await page.goto("http://localhost/editor/" + path);
    for (const chunk of result.output)
      if (chunk.type === "chunk")
        await page.addScriptTag({ content: chunk.code });
  };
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
});
