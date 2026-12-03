/**
 * Type-aware lint entry point (issue #1457).
 *
 * `bunx oxlint --type-aware` resolves every workspace import through the
 * package `exports` map, which points at the built declaration files. That is
 * the right resolution for linting — it lints a package the way a consumer
 * imports it — but it means type-aware lint cannot run on a checkout that has
 * never been built: each workspace import types as `error`, and the
 * `no-unsafe-*` and `no-redundant-type-constituents` rules fire thousands of
 * times on code that is fine. CI never saw this because it builds first.
 *
 * The alternative — pointing `tsconfig.base.json` at each package's source
 * tree with `paths` — was measured and rejected: TypeDoc walks each package's
 * `tsconfig.json` (which includes `tests/`), so source resolution makes the
 * Documentation check type-check test files against package sources and fail
 * on source-vs-test mismatches that built-declaration resolution never
 * surfaces (OpenType's `@types` DOM reference and fourjs tests that collide
 * with `HTMLElement` once DOM is in the program). Those files were fixed in
 * #1457's closer; lint still must not dictate how the docs build resolves
 * types.
 *
 * So lint depends on the declarations existing, and says so. The build is the
 * ordinary root `build` script (the same declaration build CI runs), so a
 * successful lint here verifies the program CI lints. Nothing is suppressed:
 * a failed build fails the lint, and `--` arguments still reach oxlint.
 */

import { existsSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Bun executable used to run `run build` and `x oxlint`.
 *
 * When the entry point is `bun tools/lint.mjs`, `process.execPath` is Bun
 * (including `bun.exe` on Windows). Fall back to `bun` on `PATH` only when the
 * script is executed some other way (for example `node --run` in a future
 * harness).
 */
export function resolveRunner(execPath = process.execPath) {
  const name = basename(execPath.replace(/\\/g, "/"))
    .replace(/\.exe$/i, "")
    .toLowerCase();
  if (name === "bun") return execPath;
  return "bun";
}

/**
 * `spawnSync` options for the Bun child. `windowsHide` keeps a console window
 * from flashing when `node` (not Bun) launches the wrapper on Windows.
 */
export function bunSpawnOptions(cwd = root) {
  return { cwd, stdio: "inherit", windowsHide: true };
}

/**
 * Whether this process is the lint entry point. Compare file URLs so Windows
 * drive-letter case and separators still match `import.meta.url`.
 */
export function isLintEntry(argv1, metaUrl = import.meta.url) {
  return Boolean(argv1) && metaUrl === pathToFileURL(argv1).href;
}

/**
 * Package directories under `packagesRoot` that carry a declaration build.
 *
 * A package is buildable when it has a `tsconfig.build.json`; that is also the
 * glob the root `build` script filters on.
 */
export function buildablePackages(packagesRoot) {
  return readdirSync(packagesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) =>
      existsSync(join(packagesRoot, name, "tsconfig.build.json")),
    );
}

/**
 * Whether a package has emitted the declaration entry point its `exports` map
 * names. Every workspace package publishes `./dist/index.d.ts`.
 */
export function declarationsBuilt(packagesRoot, name) {
  return existsSync(join(packagesRoot, name, "dist", "index.d.ts"));
}

/**
 * The packages whose declarations are missing.
 *
 * `tsc -b` trusts a `.tsbuildinfo` even after `dist/` is deleted, so a checkout
 * that only lost build output would report a successful build and emit
 * nothing. Dropping the stamp for exactly these packages forces the emit
 * without rebuilding the rest.
 */
export function unbuiltPackages(packagesRoot) {
  return buildablePackages(packagesRoot).filter(
    (name) => !declarationsBuilt(packagesRoot, name),
  );
}

/** Removes the stale incremental-build stamp for each named package. */
export function dropBuildStamps(packagesRoot, names) {
  for (const name of names) {
    rmSync(join(packagesRoot, name, "tsconfig.build.tsbuildinfo"), {
      force: true,
    });
  }
}

/**
 * Runs the declaration build and then type-aware oxlint.
 *
 * `runBun` is injected so the sequence can be tested without building or
 * linting; it receives the argument list and returns a `spawnSync`-shaped
 * result. Returns the exit status the caller should use.
 */
export function lint({
  repositoryRoot = root,
  runBun,
  log = console.log,
  logError = console.error,
  extraArgs = [],
} = {}) {
  const packagesRoot = join(repositoryRoot, "packages");
  const unbuilt = unbuiltPackages(packagesRoot);

  if (unbuilt.length > 0) {
    log(
      `lint: ${unbuilt.length} package declaration set(s) are missing ` +
        `(${unbuilt.join(", ")}), so type-aware oxlint would type every ` +
        `import of them as an error.\nlint: building the declarations first ` +
        `— type-aware oxlint resolves workspace imports through each ` +
        `package's published declaration files (issue #1457).`,
    );
    dropBuildStamps(packagesRoot, unbuilt);
    const build = runBun(["run", "build"]);
    if (build.error) throw build.error;
    if (build.status !== 0) return build.status ?? 1;
    const stillMissing = unbuilt.filter(
      (name) => !declarationsBuilt(packagesRoot, name),
    );
    if (stillMissing.length > 0) {
      logError(
        `lint: the build finished but ${stillMissing.join(", ")} still have ` +
          `no declaration entry point.`,
      );
      return 1;
    }
  }

  const result = runBun(["x", "oxlint", "--type-aware", ...extraArgs]);
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (isLintEntry(process.argv[1])) {
  const runner = resolveRunner();
  const status = lint({
    runBun: (args) => spawnSync(runner, args, bunSpawnOptions(root)),
    extraArgs: process.argv.slice(2),
  });
  process.exit(status);
}
