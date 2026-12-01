// Classify the checked-out PR merge, never the mutable PR files API or a truncated path list.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { pathToFileURL } from "node:url";

const ledgers = new Set(
  [
    "EXPORTERS",
    "PARITY-STATUS",
    "POSTPROCESSING",
    "SHADER-ADDONS",
    "TEXTURES",
    "TSL-COMPUTE",
  ].map((name) => `docs/R187-${name}.md`),
);
/** Returns all modified prose ledgers, or an empty list for full verification. */
export function proseLedgerPaths(raw, read) {
  const records = raw.split("\0");
  if (records.pop() !== "" || !records.length || records.length % 2 !== 0)
    return [];
  const paths = [];
  for (let i = 0; i < records.length; i += 2) {
    const path = records[i + 1];
    if (
      !/^:100644 100644 [0-9a-f]+ [0-9a-f]+ M$/.test(records[i]) ||
      !ledgers.has(path)
    )
      return [];
    // Restrict both revisions to prose. Guide examples, fenced/indented code,
    // raw HTML, and unfamiliar markup stay on the full suite.
    if (
      [read(path, "HEAD^1"), read(path, "HEAD")].some((s) =>
        /`{3}|~{3}|^ {4}|\t|<\/?[a-z!]|^---$|^\s*\[[^\]]+\]:/im.test(s),
      )
    )
      return [];
    paths.push(path);
  }
  return paths;
}

/** Verifies repository-relative file and heading links in a parity ledger. */
export function checkLedgerLinks(file, text, root = process.cwd()) {
  for (const [, href] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:\/\//.test(href)) continue;
    const [path, fragment] = decodeURIComponent(href).split("#");
    const target = path ? resolve(dirname(file), path) : resolve(file);
    if (relative(root, target).startsWith(".."))
      throw Error(`Outside repository: ${href}`);
    // Check every local file, including referenced fixtures, and Markdown heading IDs.
    const body = readFileSync(target, "utf8");
    if (fragment && target.endsWith(".md")) {
      const headings = [...body.matchAll(/^#{1,6}\s+(.+)$/gm)].map(
        ([, heading]) =>
          heading
            .trim()
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .replace(/\s/g, "-"),
      );
      if (!headings.includes(fragment))
        throw Error(`${file}: missing heading ${href}`);
    }
  }
}

/** Checks local references in every ledger covered by the CI prose route. */
export function checkAllLedgerLinks(root) {
  for (const path of ledgers) {
    const file = resolve(root, path);
    checkLedgerLinks(file, readFileSync(file, "utf8"), root);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  let paths = [];
  try {
    const base = process.env.BASE_SHA;
    const [merge, first, second, ...extra] = git(
      "rev-list",
      "--parents",
      "-n",
      "1",
      "HEAD",
    )
      .trim()
      .split(" ");
    if (
      /^[0-9a-f]{40}$/.test(base ?? "") &&
      merge === process.env.GITHUB_SHA &&
      second === process.env.HEAD_SHA &&
      !extra.length
    ) {
      const candidates = proseLedgerPaths(
        git("diff", "--no-renames", "--raw", "-z", "HEAD^1", "HEAD"),
        (file, rev) => git("show", rev + ":" + file),
      );
      if (candidates.length && first !== base) {
        // GitHub can prepare the immutable PR merge on newer main than the event base.
        // Deepen only that pinned parent and only after identifying a prose-only diff.
        git("fetch", "--no-tags", "--depth=64", "origin", first);
        git("merge-base", "--is-ancestor", base, first);
      }
      paths = candidates;
    }
  } catch {
    // Unproven ancestry, missing parents or incomplete diffs use full verification.
  }
  for (const file of paths) checkLedgerLinks(file, readFileSync(file, "utf8"));
  process.stdout.write(paths.join(" "));
}
