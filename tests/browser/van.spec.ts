import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

// Run the pinned upstream tests in separate documents. The local routes load
// built UI and umbrella modules without a dev server or external requests.
const files = new Map([
  ["/suite.js", "tests/fixtures/vanjs/van.test.js"],
  ["/van.js", "packages/fourjs/dist/ui-van.js"],
  ["/van.debug.js", "packages/fourjs/dist/ui-van-debug.js"],
  ["/ui/dist/van.js", "packages/ui/dist/van.js"],
  ["/ui/dist/van-debug.js", "packages/ui/dist/van-debug.js"],
  ["/ui/van/upstream/van.js", "packages/ui/van/upstream/van.js"],
  ["/ui/van/upstream/van.debug.js", "packages/ui/van/upstream/van.debug.js"],
]);

for (const [entry, count] of [
  ["van.js", 92],
  ["van.debug.js", 113],
] as const) {
  test(`VanJS 1.6.2 compatibility with ${entry}`, async ({ page }) => {
    await page.route("https://van.test/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") {
        await route.fulfill({
          contentType: "text/html",
          body: `<!doctype html>
            <script type="importmap">
              {"imports": {
                "@fourjs/ui/van": "/ui/dist/van.js",
                "@fourjs/ui/van/debug": "/ui/dist/van-debug.js"
              }}
            </script>
            <div id="msgPanel"></div>`,
        });
        return;
      }
      const file = files.get(pathname);
      if (!file) throw new Error("Unexpected VanJS fixture URL " + pathname);
      await route.fulfill({
        contentType: "text/javascript",
        path: fileURLToPath(new URL("../../" + file, import.meta.url)),
      });
    });
    await page.goto("https://van.test/");
    const completed = await page.evaluate(async (name) => {
      const suite = "/suite.js";
      const { testVanFile } = await import(suite);
      await testVanFile("/" + name, "es6");
      return (window as Window & { numTests: number }).numTests;
    }, entry);
    expect(completed).toBe(count);
  });
}
