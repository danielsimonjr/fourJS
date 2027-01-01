/** Check changeset release entries against the exact workspace package names. */
import { readdirSync, readFileSync } from "node:fs";
import { readWorkspacePackages } from "./apply-publish-names.mjs";
import { parseYaml } from "./yaml.mjs";

const names = new Set(
  readWorkspacePackages(process.cwd()).map(({ manifest }) => manifest.name),
);
const changesets = readdirSync(".changeset", { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
  .map((entry) => entry.name)
  .sort();

for (const name of changesets) {
  if (name === "README.md") continue;
  const path = `.changeset/${name}`;
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const end = lines.findIndex((line, index) => index > 0 && line === "---");
  if (lines[0] !== "---" || end < 1) {
    console.error(`${path}: expected a YAML front matter block`);
    process.exitCode = 1;
    continue;
  }

  const header = lines.slice(1, end).join("\n");
  try {
    const releases = parseYaml(header);
    if (releases == null) continue;
    if (typeof releases !== "object" || Array.isArray(releases)) {
      throw new TypeError("expected a mapping from package names to bumps");
    }
    for (const pkg of Object.keys(releases)) {
      if (names.has(pkg)) continue;
      console.error(
        `${path}: ${JSON.stringify(pkg)} is not a workspace package`,
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(`${path}: ${String(error)}`);
    process.exitCode = 1;
  }
}
