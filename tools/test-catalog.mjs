// List the committed cross-package test entry points and their reference data.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Groups tracked cross-package test entries and goldens by runner and checks snapshot ownership. */
export function testCatalog(root) {
  const paths = execFileSync(
    "git",
    ["ls-files", "--full-name", "-z", "--", ":(top)tests"],
    {
      cwd: root,
      encoding: "utf8",
    },
  )
    .split("\0")
    .filter(Boolean);
  const groups = {
    determinism: [],
    integration: [],
    chromium: [],
    webgpu: [],
    visual: [],
    "determinism goldens": [],
    "visual goldens": [],
  };
  for (const path of paths) {
    if (/^tests\/determinism\/golden\/.+\.json$/.test(path))
      groups["determinism goldens"].push(path);
    else if (/^tests\/visual\/.+\.png$/.test(path))
      groups["visual goldens"].push(path);
    else if (/\.(?:spec|test)\.[cm]?[jt]sx?$/.test(path)) {
      const [, dir, subdir] = path.split("/");
      if (
        (dir === "determinism" || dir === "integration") &&
        path.endsWith(".test.ts")
      )
        groups[dir].push(path);
      else if (dir === "browser" && path.endsWith(".spec.ts"))
        groups[subdir === "webgpu" ? "webgpu" : "chromium"].push(path);
      else if (dir === "visual" && path.endsWith(".spec.ts"))
        groups.visual.push(path);
      else throw Error("Cross-package test has no catalogued runner: " + path);
    }
  }
  for (const [name, entries] of Object.entries(groups)) {
    if (!entries.length)
      throw Error("No tracked files in test catalog group: " + name);
  }
  for (const png of groups["visual goldens"]) {
    const owner = png.split(".spec.ts-snapshots/")[0] + ".spec.ts";
    if (!groups.visual.includes(owner))
      throw Error("Visual golden has no tracked spec: " + png);
  }
  return groups;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const [name, entries] of Object.entries(testCatalog(process.cwd()))) {
    console.log(name + ": " + entries.length);
    if (process.argv.includes("--list"))
      for (const entry of entries) console.log("  " + entry);
  }
}
