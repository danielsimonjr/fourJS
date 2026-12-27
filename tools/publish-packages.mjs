/** Stage the verified workspace and publish each package after its dependencies. */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  applyPublishNames,
  PUBLISH_UMBRELLA,
  stagedDirectory,
} from "./apply-publish-names.mjs";

/** Build the full order first so a cycle fails before any registry writes. */
export function publishInOrder(manifests, publish) {
  const packages = new Map(manifests.map((m) => [m.name, m]));
  const visiting = new Set();
  const ordered = new Set();
  function visit(name) {
    if (ordered.has(name) || !packages.has(name)) return;
    if (visiting.has(name))
      throw new Error("Release dependency cycle at " + name);
    visiting.add(name);
    const pkg = packages.get(name);
    // Dev dependencies can form cycles and are not installed by consumers.
    for (const dep of Object.keys({
      ...pkg.dependencies,
      ...pkg.optionalDependencies,
      ...pkg.peerDependencies,
    })) {
      visit(dep);
    }
    visiting.delete(name);
    ordered.add(name);
  }
  for (const name of packages.keys()) {
    if (name !== PUBLISH_UMBRELLA) visit(name);
  }
  visit(PUBLISH_UMBRELLA);
  for (const name of ordered) publish(name);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outDir = process.env.FOUR_PUBLISH_STAGING;
  if (!outDir) throw new Error("Set FOUR_PUBLISH_STAGING outside the checkout");
  const { problems, staged } = applyPublishNames({ outDir });
  if (problems.length) throw new Error(problems.join("\n"));
  publishInOrder(
    staged.map(({ rewritten }) => rewritten),
    (name) => {
      execFileSync(
        "npm",
        ["publish", stagedDirectory(outDir, name), "--access", "public"],
        { stdio: "inherit" },
      );
    },
  );
}
