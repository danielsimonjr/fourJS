import { expect, test } from "@playwright/test";
import { loadProbe } from "./fixtures/cube-background-check.js";

interface EditorProbeApi {
  getValue(): string;
  getCursorLine(): number;
  setCursor(line: number, col: number): void;
  getCustomActionRuns(): number;
  triggerHoverAt(line: number, col: number): Promise<void>;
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

test("mounts CodeEditor and DiffEditor in Chromium with interactive suggest, hover, signature help, find/replace, command palette, peek, context menu, and live diff", async ({
  page,
}) => {
  await loadProbe(page, "ui-editor-page.ts", '[data-four-editor="root"]');

  const editorRoot = page.locator(
    '#code-editor-host [data-four-editor="root"]',
  );
  const diffRoot = page.locator(
    '#diff-editor-host [data-four-diff-editor="root"]',
  );
  await expect(editorRoot).toBeVisible();
  await expect(diffRoot).toBeVisible();

  const stats = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getSnapshotStats(),
  );
  expect(stats.lines).toBe(4);
  expect(stats.pooled).toBeGreaterThanOrEqual(4);
  expect(stats.ariaLabel).toBe("fourJS Code Editor");

  // 1. Suggest list: open via Ctrl+Space, verify listbox + docs, click option to insert
  await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.setCursor(4, 27),
  );
  await page.keyboard.press("Control+Space");
  const suggestWidget = editorRoot.locator(
    '[data-four-editor-widget="suggest"]',
  );
  await expect(suggestWidget).toBeVisible();
  await expect(suggestWidget.locator('[role="option"]')).toHaveCount(2);
  await expect(suggestWidget).toContainText("Computes the sum of two values.");
  await suggestWidget.locator('[role="option"]').first().click();
  await expect(suggestWidget).toBeHidden();
  const afterSuggest = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getValue(),
  );
  expect(afterSuggest).toContain("computeSum");

  // 2. Hover card: trigger hover, verify diagnostic + safe escaped HTML (no injected <img>), Escape dismisses
  await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.triggerHoverAt(4, 9),
  );
  const hoverWidget = editorRoot.locator('[data-four-editor-widget="hover"]');
  await expect(hoverWidget).toBeVisible();
  await expect(hoverWidget).toHaveAttribute("role", "tooltip");
  await expect(hoverWidget).toContainText("Demo warning diagnostic");
  await expect(hoverWidget).toContainText("Adds two operands.");
  await expect(hoverWidget.locator("img")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(hoverWidget).toBeHidden();

  // 3. Signature help: open via Ctrl+Shift+Space, verify active parameter highlight & overload switching
  await page.keyboard.press("Control+Shift+Space");
  const sigWidget = editorRoot.locator(
    '[data-four-editor-widget="signature-help"]',
  );
  await expect(sigWidget).toBeVisible();
  await expect(sigWidget.locator('[data-active-param="true"]')).toHaveText(
    "b: number",
  );
  await expect(sigWidget.locator('[data-sig-role="counter"]')).toHaveText(
    "1/2",
  );
  await sigWidget.locator('[data-sig-action="next"]').click();
  await expect(sigWidget.locator('[data-sig-role="counter"]')).toHaveText(
    "2/2",
  );
  await page.keyboard.press("Escape");
  await expect(sigWidget).toBeHidden();

  // 4. Find & Replace bar: open via Ctrl+H, search, verify count, replace all, close
  await page.keyboard.press("Control+h");
  const findWidget = editorRoot.locator('[data-four-editor-widget="find"]');
  await expect(findWidget).toBeVisible();
  const findInput = findWidget.locator('[data-four-editor-find="input"]');
  await findInput.fill("add");
  await expect(
    findWidget.locator('[data-four-editor-find="count"]'),
  ).toHaveText(/^[12] of 2$/);
  const initialCount = await findWidget
    .locator('[data-four-editor-find="count"]')
    .textContent();
  await findWidget.locator('[data-four-editor-find="next"]').click();
  await expect(
    findWidget.locator('[data-four-editor-find="count"]'),
  ).not.toHaveText(initialCount ?? "");
  await findWidget.locator('[data-four-editor-find="prev"]').click();
  await expect(
    findWidget.locator('[data-four-editor-find="count"]'),
  ).toHaveText(initialCount ?? "");
  await findWidget
    .locator('[data-four-editor-find="replace-input"]')
    .fill("sum");
  await findWidget.locator('[data-four-editor-find="replace-all"]').click();
  const afterReplace = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getValue(),
  );
  expect(afterReplace).toContain("function sum(");
  await findWidget.locator('[data-four-editor-find="close"]').click();
  await expect(findWidget).toBeHidden();

  // 5. Command Palette: open via F1, filter, run custom command
  await page.keyboard.press("F1");
  const paletteWidget = editorRoot.locator(
    '[data-four-editor-widget="command-palette"]',
  );
  await expect(paletteWidget).toBeVisible();
  const paletteInput = paletteWidget.locator(
    '[data-four-editor-palette="input"]',
  );
  await paletteInput.fill("Probe Custom");
  await expect(paletteWidget.locator('[role="option"]').first()).toContainText(
    "Probe Custom Command",
  );
  await paletteInput.press("Enter");
  await expect(paletteWidget).toBeHidden();
  const runs = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getCustomActionRuns(),
  );
  expect(runs).toBe(1);

  // 6. Peek panel: open via Alt+F12, verify preview & results listbox, navigate via Open button
  await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.setCursor(4, 15),
  );
  await page.keyboard.press("Alt+F12");
  const peekWidget = editorRoot.locator('[data-four-editor-widget="peek"]');
  await expect(peekWidget).toBeVisible();
  await expect(peekWidget.locator('[role="option"]')).toHaveCount(2);
  await peekWidget.locator('[data-four-editor-peek="open"]').click();
  await expect(peekWidget).toBeHidden();
  const jumpedLine = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getCursorLine(),
  );
  expect(jumpedLine).toBe(1);

  // 7. Context Menu: right-click editor content, verify menu items & click Find
  await editorRoot.click({ button: "right", position: { x: 140, y: 60 } });
  const contextMenu = editorRoot.locator(
    '[data-four-editor-widget="context-menu"]',
  );
  await expect(contextMenu).toBeVisible();
  await expect(contextMenu).toHaveAttribute("role", "menu");
  await contextMenu.locator('[data-action-id="actions.find"]').click();
  await expect(contextMenu).toBeHidden();
  await expect(findWidget).toBeVisible();
  await expect(findInput).toBeFocused();
  await findWidget.locator('[data-four-editor-find="close"]').click();

  // 8. Theme switching & DiffEditor side-by-side / inline view zones
  const themeName = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.setTheme("hc-black"),
  );
  expect(themeName).toBe("hc-black");

  await expect(
    diffRoot.locator('[data-four-diff-editor="sash"]'),
  ).toBeVisible();
  const inlineState = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.toggleInlineDiff(true),
  );
  expect(inlineState.sideBySide).toBe(false);
  expect(inlineState.changes).toBeGreaterThanOrEqual(2);
  expect(inlineState.originalVisible).toBe(false);
  await expect(
    diffRoot.locator('[data-four-diff-zone="inline-deleted"]'),
  ).toContainText("beta");

  // 9. Clean disposal
  await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.disposeAll(),
  );
  await expect(editorRoot).toHaveCount(0);
  await expect(diffRoot).toHaveCount(0);
});

test("keeps editor selection after an outside mouse release and routes browser input to the caret", async ({
  page,
}) => {
  await loadProbe(page, "ui-editor-page.ts", '[data-four-editor="root"]');
  const root = page.locator('#code-editor-host [data-four-editor="root"]');
  const input = root.locator('[data-four-editor="input"]');
  const getLine = () =>
    page.evaluate(() =>
      (
        window as unknown as { __fourEditorProbe: EditorProbeApi }
      ).__fourEditorProbe.getCursorLine(),
    );
  const box = (await root.boundingBox())!;
  await page.mouse.move(box.x + 140, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 10, box.y + 8);
  await page.mouse.up();
  const released = await getLine();
  await page.mouse.move(box.x + 140, box.y + 70);
  expect(await getLine()).toBe(released);
  await expect(input).toBeFocused();

  await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.setCursor(2, 3),
  );
  await page.keyboard.press("Shift+ArrowRight");
  const result = await input.evaluate((el) => {
    // Dispatch through the browser's clipboard event API without changing
    // the machine's clipboard or requesting permission to read it.
    const nativeCopy = el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "c",
        code: "KeyC",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    const clipboardData = new DataTransfer();
    el.dispatchEvent(
      new ClipboardEvent("copy", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
    el.dispatchEvent(new CompositionEvent("compositionstart"));
    el.dispatchEvent(new CompositionEvent("compositionupdate", { data: "ri" }));
    el.dispatchEvent(new CompositionEvent("compositionend", { data: "日" }));
    return { nativeCopy, copied: clipboardData.getData("text/plain") };
  });
  expect(result).toEqual({ nativeCopy: true, copied: "r" });
  await page.keyboard.type("x");
  const value = await page.evaluate(() =>
    (
      window as unknown as { __fourEditorProbe: EditorProbeApi }
    ).__fourEditorProbe.getValue(),
  );
  expect(value.split("\n")[1]).toBe("  日xeturn a + b;");
});
