import { defineConfig } from "vitest/config";

// Cross-package suites (integration, visual, determinism) live in tests/;
// per-package unit tests are run by each package's own `vitest run`.
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Parallel Actions runners share a physical CPU. Avoid a worker per
    // visible core for each job, keeping the existing per-test deadline.
    ...(process.env["RUNNER_ENVIRONMENT"] === "self-hosted"
      ? { maxWorkers: 2 }
      : {}),
  },
});
