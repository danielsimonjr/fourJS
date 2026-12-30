import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { _electron, expect } from "@playwright/test";
import electron from "electron";

test("the desktop editor saves locally and restores its scene on relaunch", async (t) => {
  const profile = await mkdtemp(join(tmpdir(), "fourjs-profile-"));
  const file = join(profile, "project.json");
  const errors = [];
  let running;
  t.after(async () => {
    await running?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  });
  const launch = async () => {
    const app = await _electron.launch({
      executablePath: electron,
      chromiumSandbox: true,
      // Exercise real WebGL 2 even on a test host without hardware acceleration.
      args: [
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        `--user-data-dir=${profile}`,
        import.meta.dirname,
      ],
    });
    running = app;
    const page = await app.firstWindow();
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text().slice(0, 260));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.waitForSelector("body[data-ready=true]");
    expect(page.url()).toBe("fourjs://editor/");
    expect(
      await app.evaluate(({ app }) => app.commandLine.hasSwitch("no-sandbox")),
    ).toBe(false);
    expect(
      await page.evaluate(() => [
        window.isSecureContext,
        typeof window.require,
        typeof window.process,
      ]),
    ).toEqual([true, "undefined", "undefined"]);
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences(),
      ),
    ).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    });
    return { app, page };
  };
  const { app, page } = await launch();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sphere", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sphere", exact: true }),
  ).toBeVisible();
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialogSync = () => path;
  }, file);
  await page.keyboard.press("ControlOrMeta+s");
  await expect
    .poll(
      async () => {
        try {
          return JSON.parse(await readFile(file, "utf8"));
        } catch {
          return null;
        }
      },
      { timeout: 10000 },
    )
    .toMatchObject({
      format: "fourJS.scene-editor",
      items: expect.arrayContaining([
        expect.objectContaining({ name: "Sphere" }),
      ]),
    });
  await app.close();
  running = undefined;
  const reopened = await launch();
  await expect(
    reopened.page.getByRole("button", { name: "Sphere", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
