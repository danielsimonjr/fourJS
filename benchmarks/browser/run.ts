import { chromium } from "@playwright/test";
import { build, preview } from "vite";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { targets, type Options, type Scenario } from "./cases.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const smoke = process.argv.includes("--smoke");
const targetSize = !smoke || process.argv.includes("--target-size");
const filter = process.argv
  .slice(2)
  .filter((arg) => arg !== "--smoke" && arg !== "--target-size");
const scenarios = Object.keys(targets) as Scenario[];
if (filter.some((name) => !Object.hasOwn(targets, name)))
  throw new Error(
    "Expected --smoke or scenario names: " + scenarios.join(", "),
  );
const args = smoke
  ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-webgpu"]
  : [];
const outDir = mkdtempSync(join(tmpdir(), "fourjs-frames-"));
const results = [];
const output = process.env.BENCH_BROWSER_OUTPUT ?? "browser-results.json";
const config = { root, configFile: false as const, build: { outDir } };
await build(config);
const server = await preview({
  ...config,
  preview: { host: "127.0.0.1", port: 4291 },
});
try {
  const browser = await chromium.launch({ args, headless: smoke });
  try {
    const meta = {
      commit: execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: root,
        encoding: "utf8",
      }).trim(),
      targetSize,
      recordedAt: new Date().toISOString(),
      smoke,
      args,
      chromium: browser.version(),
      platform: process.platform,
    };
    for (const backend of ["webgl2", "webgpu"] as const) {
      for (const scenario of scenarios) {
        if (filter.length && !filter.includes(scenario)) continue;
        const options: Options = {
          backend,
          scenario,
          smoke,
          count:
            !targetSize && scenario !== "texture"
              ? Math.min(targets[scenario], 200)
              : targets[scenario],
          warmup: smoke ? 2 : 30,
          frames: smoke ? 4 : 120,
        };
        const page = await browser.newPage({
          viewport: { width: 1000, height: 600 },
        });
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => {
          if (message.type() === "error") errors.push(message.text());
        });
        let timer: NodeJS.Timeout | undefined;
        try {
          await page.goto(server.resolvedUrls!.local[0]);
          const result = await Promise.race([
            page.evaluate((o) => window.runBench(o), options),
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error("Scenario timeout")),
                smoke ? 90000 : 600000,
              );
            }),
          ]);
          if (errors.length) throw new Error(errors.join("\n"));
          console.log(
            backend,
            scenario,
            result.status,
            "medianMs" in result ? result.medianMs : result.reason,
          );
          results.push({ ...options, ...result });
        } catch (error) {
          console.error(backend, scenario, String(error), errors.slice(0, 2));
          results.push({
            ...options,
            status: "failed",
            error: String(error),
            errors,
          });
          process.exitCode = 1;
        } finally {
          clearTimeout(timer);
          writeFileSync(
            output,
            JSON.stringify({ ...meta, results }, null, 2) + "\n",
          );
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
  rmSync(outDir, { recursive: true, force: true });
}
