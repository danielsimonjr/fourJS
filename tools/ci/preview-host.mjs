import { createHash } from "node:crypto";

/** Keep the fixed example ports independent across concurrent runners on one Linux host. */
export function previewHost(env, platform) {
  if (platform !== "linux" || env.RUNNER_ENVIRONMENT !== "self-hosted")
    return "localhost";
  if (!env.RUNNER_NAME) throw new Error("Missing self-hosted runner name.");
  // Linux routes all of 127/8 to loopback. Derive the same address in the
  // Playwright controller, its worker processes, and Vite without binding to
  // an external interface. Strict ports still reject stale or colliding hosts.
  const key = JSON.stringify([
    env.RUNNER_NAME,
    env.GITHUB_RUN_ID,
    env.GITHUB_RUN_ATTEMPT,
  ]);
  const [x, y, z] = createHash("sha256").update(key).digest();
  return `127.${1 + (x % 254)}.${y}.${z}`;
}
