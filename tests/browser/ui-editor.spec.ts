import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

interface EditorProbeApi {
  typeText(text: string): string;
  setTheme(name: string): string;
  toggleInlineDiff(inline: boolean): {
    sideBySide: boolean;
    changes: number;
    originalVisible: boolean;
  };
  getSnapshotStats(): {
    lines: number;
    pooled: number;
    themeBg: string | null;
    ariaLabel: string | null;
  };
  replaceLine1(): string;
  disposeAll(): void;
}

test("mounts CodeEditor and DiffEditor in Chromium with DOM pooling, theming, and live diff", async ({
  page,
}) => {
  await loadProbe(page, "ui-editor-page.ts", '[data-four-editor="root"]');

  await expect(
    page.locator('#code-editor-host [data-four-editor="root"]'),
  ).toBeVisible();
  await expect(
    page.locator('#diff-editor-host [data-four-diff-editor="root"]'),
  ).toBeVisible();

  const stats = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getSnapshotStats(),
  );
  expect(stats.lines).toBe(4);
  expect(stats.pooled).toBeGreaterThanOrEqual(4);
  expect(stats.ariaLabel).toBe("fourJS Code Editor");

  const updatedLine1 = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.replaceLine1(),
  );
  expect(updatedLine1).toContain("export function");

  const themeName = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.setTheme("hc-black"),
  );
  expect(themeName).toBe("hc-black");

  const inlineState = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.toggleInlineDiff(true),
  );
  expect(inlineState.sideBySide).toBe(false);
  expect(inlineState.changes).toBeGreaterThanOrEqual(2);
  expect(inlineState.originalVisible).toBe(false);

  await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.disposeAll(),
  );
  await expect(
    page.locator('#code-editor-host [data-four-editor="root"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('#diff-editor-host [data-four-diff-editor="root"]'),
  ).toHaveCount(0);
});
