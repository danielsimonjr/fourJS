import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/** Direct child folders with a package manifest, in stable CI shard order. */
export function packageDirectories(parent) {
  return readdirSync(parent)
    .filter((name) => {
      const dir = join(parent, name);
      // Check the directory first. Bun raises ENOTDIR even with throwIfNoEntry
      // disabled when a regular file sits alongside the package directories.
      return (
        statSync(dir, { throwIfNoEntry: false })?.isDirectory() &&
        statSync(join(dir, "package.json"), { throwIfNoEntry: false })?.isFile()
      );
    })
    .sort();
}

/**
 * Library packages under packages/*. The folder name (e.g. fourjs) and the
 * exact import name (manifest.name, e.g. fourJS) can differ. Release tooling
 * also expands explicit workspace entries outside this tree.
 */
export function workspacePackages(root) {
  const parent = resolve(root, "packages");
  return packageDirectories(parent).map((name) => {
    const dir = join(parent, name);
    return {
      name,
      dir,
      relDir: "packages/" + name,
      manifest: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
    };
  });
}
