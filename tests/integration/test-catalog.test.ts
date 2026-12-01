import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const script = fileURLToPath(
  new URL("../../tools/test-catalog.mjs", import.meta.url),
);

it("counts tracked entries from either side of a merge and checks their runner and snapshot ownership", () => {
  const repo = mkdtempSync(join(tmpdir(), "fourjs-test-catalog-"));
  const write = (path: string) => {
    const absolute = join(repo, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, "");
  };
  const catalog = () =>
    spawnSync(process.execPath, [script, "--list"], {
      cwd: repo,
      encoding: "utf8",
    });
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
    const initial = [
      "tests/determinism/play.test.ts",
      "tests/determinism/golden/play.json",
      "tests/integration/scene.test.ts",
      "tests/browser/pick.spec.ts",
      "tests/browser/webgpu/gpu.spec.ts",
      "tests/visual/frame.spec.ts",
      "tests/visual/frame.spec.ts-snapshots/frame-linux.png",
    ];
    initial.forEach(write);
    execFileSync("git", ["add", "tests"], { cwd: repo });
    write("tests/visual/frame.spec.ts-snapshots/frame-local.png");
    const entries = catalog();
    expect(entries.stderr).toBe("");
    expect(entries.status).toBe(0);
    expect(
      entries.stdout
        .split("\n")
        .filter((line) => line.startsWith("  "))
        .map((line) => line.trim())
        .sort(),
    ).toEqual(initial.sort());
    for (const file of [
      "tests/browser/nested/left.spec.ts",
      "tests/browser/right.spec.ts",
    ]) {
      write(file);
      execFileSync("git", ["add", file], { cwd: repo });
    }
    expect(catalog().stdout).toContain("chromium: 3\n");
    const orphan = "tests/visual/missing.spec.ts-snapshots/frame.png";
    write(orphan);
    execFileSync("git", ["add", orphan], { cwd: repo });
    expect(catalog().stderr).toContain(
      "Visual golden has no tracked spec: " + orphan,
    );
    execFileSync("git", ["rm", "-q", "--cached", orphan], { cwd: repo });
    const unknown = "tests/elsewhere/scene.test.ts";
    write(unknown);
    execFileSync("git", ["add", unknown], { cwd: repo });
    expect(catalog().stderr).toContain(
      "Cross-package test has no catalogued runner: " + unknown,
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
