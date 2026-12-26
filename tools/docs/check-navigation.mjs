import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { headingId } from "../markdown-headings.mjs";

const catalog = "docs/guides/README.md";
const overview = "docs/Architecture/OVERVIEW.md";
const pages = [
  "README.md",
  "CONTRIBUTING.md",
  "docs/README.md",
  catalog,
  overview,
  "packages/fourjs/README.md",
  "tools/README.md",
];

// Navigation pages use inline Markdown links and ATX headings. Code examples
// must neither satisfy a catalog requirement nor introduce broken links.
function prose(path) {
  let fence;
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter((line) => {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (!fence) {
        if (!marker || (marker[1][0] === "`" && marker[2].includes("`")))
          return true;
        fence = marker[1];
      } else if (marker?.[1].startsWith(fence) && !marker[2].trim()) {
        // A closer may be longer than its opener, never shorter.
        fence = undefined;
      }
      return false;
    })
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "");
}

function headings(path) {
  const ids = new Set();
  for (const [, title] of prose(path).matchAll(/^(?:> *)*#{1,6}[ \t]+(.+)$/gm))
    headingId(title, ids);
  return ids;
}

function outside(root, path) {
  const rel = relative(root, path);
  return rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel);
}

/** Check local navigation targets and the two catalogs against this checkout. */
export function navigationErrors(root, packages) {
  const errors = [];
  const realRoot = realpathSync(root);
  const anchors = new Map();
  const expected = new Map([
    [
      catalog,
      readdirSync(resolve(root, "docs/guides"))
        .filter((file) => file.endsWith(".md") && file !== "README.md")
        .map((file) => "docs/guides/" + file),
    ],
    [
      overview,
      packages.flatMap(({ relDir }) =>
        ["README.md", "src/index.ts", "tests"].map(
          (part) => relDir + "/" + part,
        ),
      ),
    ],
  ]);

  for (const page of pages) {
    const file = resolve(root, page);
    if (
      !statSync(file, { throwIfNoEntry: false })?.isFile() ||
      outside(realRoot, realpathSync(file))
    ) {
      errors.push(page + ": missing or outside repository");
      continue;
    }
    const targets = new Set();
    const content = prose(file).replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, "");
    for (const [, href] of content.matchAll(/\]\(([^)\n]+)\)/g)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
      try {
        const [path, fragment] = href.split("#").map(decodeURIComponent);
        const target = path ? resolve(dirname(file), path) : file;
        if (outside(root, target)) throw Error("outside repository");
        const stats = statSync(target, { throwIfNoEntry: false });
        if (!stats) throw Error("missing target");
        if (outside(realRoot, realpathSync(target)))
          throw Error("outside repository");
        if (fragment && target.endsWith(".md")) {
          if (!anchors.has(target)) anchors.set(target, headings(target));
          if (!anchors.get(target).has(fragment))
            throw Error("missing heading");
        }
        targets.add(target);
      } catch (error) {
        errors.push(page + ": " + error.message + " " + href);
      }
    }
    for (const required of expected.get(page) ?? []) {
      if (!targets.has(resolve(root, required)))
        errors.push(page + ": missing link to " + required);
    }
  }
  return errors;
}
