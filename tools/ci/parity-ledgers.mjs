// Classify the checked-out PR merge, never the mutable PR files API or a truncated path list.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { resolve, dirname, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

// Protect the complete reproduction section in each inventory, including its counting rules.
const publicTslInventory = "docs/R187-TSL-ENTRYPOINT.md";
const methodInventory = "docs/R187-METHOD-EVIDENCE.md";
const reproductions = new Map([
  [
    methodInventory,
    /^## Reproduce the index\n\n[^\n]+\n\n```sh\n[\s\S]*?^```\n\n[^\n]+$/m,
  ],
  [
    publicTslInventory,
    /^## Reproduce\n\n[^\n]+\n\n```sh\n[\s\S]*?^```\n\n[^\n]+$/m,
  ],
  [
    "docs/R187-TSL-MATH-UTILITIES.md",
    /^## Reproduce the denominator\n\n[^\n]+\n\n```js\n[\s\S]*?^```$/m,
  ],
  [
    "docs/R187-TSL-CORE.md",
    /^## Reproduce the inventory\n\n[^\n]+\n\n```js\n[\s\S]*?^```$/m,
  ],
  [
    "docs/R187-TSL-ACCESSORS.md",
    /^## Counting and verification\n(?:\n[^\n]+\n){3}\n```js\n[\s\S]*?^```$/m,
  ],
]);
const referenceDefinition =
  /^\[([A-Za-z][\w-]*)\]: ([A-Za-z0-9_./-]+(?:#[A-Za-z0-9_.-]+)?|#[A-Za-z0-9_.-]+)$/gm;
const unfamiliarMarkdown =
  /`{3}|~{3}|^ {4}|\t|<\/?[a-z!]|^---$|^\s*\[[^\]]+\]:/im;
const ledgers = new Set(
  [
    "EXPORTERS",
    "METHOD-EVIDENCE",
    "PARITY-STATUS",
    "POSTPROCESSING",
    "SHADER-ADDONS",
    "TEXTURES",
    "TSL-COMPUTE",
    "TSL-CORE",
    "TSL-ENTRYPOINT",
    "TSL-ACCESSORS",
    "TSL-MATH-UTILITIES",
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
    const revisions = [read(path, "HEAD^1"), read(path, "HEAD")];
    const reproduction = reproductions.get(path);
    if (reproduction) {
      const [before, after] = revisions.map((text) =>
        inventoryMarkdown(text, reproduction),
      );
      if (
        !before.eligible ||
        !after.eligible ||
        before.program !== after.program ||
        ((path === publicTslInventory || path === methodInventory) &&
          !revisions.every((text) =>
            plainInventoryEvidence(text.replace(reproduction, ""), path),
          ))
      )
        return [];
    } else if (revisions.some((text) => unfamiliarMarkdown.test(text)))
      return [];
    paths.push(path);
  }
  return paths;
}

/** Outside the pinned shell instructions, this inventory uses inline names and paths only. */
function plainInventoryEvidence(prose, path) {
  return (
    !/^\s*>/m.test(prose) &&
    [...prose.matchAll(/`([^`\n]*)`/g)].every(
      ([, span]) =>
        /^[a-zA-Z0-9_$./-]+$/.test(span) ||
        (path === publicTslInventory && span === "entry namespace") ||
        (path === methodInventory && span === "new CircleGeometry(…)"),
    )
  );
}

/** Recognizes the inventory's prose, immutable program and simple local reference syntax. */
function inventoryMarkdown(text, reproduction) {
  const program = text.match(reproduction)?.[0];
  const definitions = [];
  const prose = text
    .replace(reproduction, "")
    .replace(referenceDefinition, (_match, label, href) => {
      definitions.push([label.toLowerCase(), href]);
      return "";
    });
  const labels = [];
  const plain = prose
    .replace(/`[^`\n]*`/g, " ")
    .replace(
      /\[([^[\]\n]+)\](?:\(([^()\n]+)\)|\[([a-zA-Z][\w-]*|)\])?/g,
      (match, label, inline, reference) => {
        if (inline) return "";
        const name = reference || label;
        if (!/^[a-z][\w-]*$/i.test(name)) return match;
        labels.push(name.toLowerCase());
        return "";
      },
    );
  // Partial, escaped or nested tokens, and unsupported Markdown, retain full CI.
  const eligible =
    Boolean(program) &&
    !unfamiliarMarkdown.test(prose) &&
    !prose.includes("``") &&
    !plain.includes("`") &&
    !plain.includes("[") &&
    !plain.includes("]") &&
    !prose.includes("\\[") &&
    !prose.includes("\\]");
  return { eligible, program, definitions, labels };
}

/** Resolves fixture uses and checks every declared local destination, including unused evidence. */
function inventoryDestinations(text, reproduction) {
  const { eligible, definitions, labels } = inventoryMarkdown(
    text,
    reproduction,
  );
  if (eligible) {
    const lookup = new Map(definitions);
    if (lookup.size !== definitions.length)
      throw Error("Duplicate ledger reference definition");
    for (const label of labels)
      if (!lookup.has(label)) throw Error(`Missing ledger reference: ${label}`);
  }
  return definitions.map(([, href]) => href);
}

/** Verifies repository-relative file and heading links in a parity ledger. */
export function checkLedgerLinks(file, text, root = process.cwd()) {
  const inline = Array.from(
    text.matchAll(/\]\(([^)]+)\)/g),
    (match) => match[1],
  );
  const ledgerPath = relative(resolve(root), resolve(file))
    .split(sep)
    .join("/");
  const reproduction = reproductions.get(ledgerPath);
  const references = reproduction
    ? inventoryDestinations(text, reproduction)
    : [];
  for (const href of [...inline, ...references]) {
    if (/^https?:\/\//.test(href)) continue;
    const [path, fragment] = decodeURIComponent(href).split("#");
    const target = path ? resolve(dirname(file), path) : resolve(file);
    if (
      relative(root, target).startsWith("..") ||
      relative(realpathSync(root), realpathSync(target)).startsWith("..")
    )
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
