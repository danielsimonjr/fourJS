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
export function checkLedgerLinks(file, text) {
  for (const [, href] of text.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^https?:\/\//.test(href)) continue;
    const [path, fragment] = decodeURIComponent(href).split("#");
    const target = path ? resolve(dirname(file), path) : resolve(file);
    if (relative(process.cwd(), target).startsWith(".."))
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

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  let paths = [];
  try {
    if (
      git("rev-parse", "HEAD^1").trim() === process.env.BASE_SHA &&
      git("rev-parse", "HEAD^2").trim() === process.env.HEAD_SHA
    )
      paths = proseLedgerPaths(
        git("diff", "--no-renames", "--raw", "-z", "HEAD^1", "HEAD"),
        (file, rev) => git("show", rev + ":" + file),
      );
  } catch {
    // Missing parents or incomplete diffs fall back to full verification.
  }
  for (const file of paths) checkLedgerLinks(file, readFileSync(file, "utf8"));
  process.stdout.write(paths.join(" "));
}
