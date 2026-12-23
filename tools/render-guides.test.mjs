/** Regression checks for the GitHub Pages guide renderer. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { headingId } from "./markdown-headings.mjs";
import { parseYaml } from "./yaml.mjs";

test("the landing page links to exactly the demos built for Pages", () => {
  const workflow = parseYaml(
    readFileSync(
      new URL("../.github/workflows/docs.yml", import.meta.url),
      "utf8",
    ),
  );
  const deployed = workflow.jobs.build.env.EXAMPLES.trim().split(/\s+/);
  const landing = readFileSync(
    new URL("../website/index.html", import.meta.url),
    "utf8",
  );
  const linked = Array.from(
    landing.matchAll(/href="\.\/examples\/([^"]+)\/"/g),
    (match) => match[1],
  );
  assert.deepEqual(new Set(linked), new Set(deployed));
});

test("heading IDs preserve existing links and disambiguate repeated titles", () => {
  const ids = new Set();
  assert.equal(headingId("Quick start (§93)", ids), "quick-start-93");
  assert.equal(
    headingId("Package map (25 packages)", ids),
    "package-map-25-packages",
  );
  assert.equal(headingId("[Run](run.md) `step()`", ids), "run-step");
  assert.equal(headingId("Run step", ids), "run-step-1");
  assert.equal(headingId("Run step", ids), "run-step-2");
  assert.equal(headingId("Run step"), "run-step");
});

test("Pages guide links resolve to the generated filenames and heading IDs", (t) => {
  const out = mkdtempSync(join(tmpdir(), "fourjs-guides-"));
  t.after(() => rmSync(out, { force: true, recursive: true }));
  const renderer = fileURLToPath(
    new URL("./render-guides.mjs", import.meta.url),
  );
  execFileSync(process.execPath, [renderer, `--out=${out}`]);

  const pages = new Map(
    readdirSync(out).map((name) => [
      name,
      readFileSync(join(out, name), "utf8"),
    ]),
  );
  const blob = "https://github.com/danielsimonjr/fourJS/blob/main/";
  const index = pages.get("index.html");
  assert.ok(index);
  assert.ok(index.includes(`href="${blob}docs/guides/README.md"`));
  assert.ok(index.includes(`href="${blob}examples/first-2d-scene/main.ts"`));
  assert.ok(index.includes(`href="${blob}README.md#quick-start-93"`));
  assert.match(index, /<a href="four-binary.html">[^<]*<code>\.four<\/code>/);
  assert.ok(
    pages
      .get("performance-optimization.html")
      .includes('href="index.html#polling-input-and-advancing-motion"'),
  );

  const landing = readFileSync(
    new URL("../website/index.html", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(landing, /danielsimonjr\/four\.js/i);
  for (const [, file] of landing.matchAll(/href="\.\/guides\/([^"#]*)"/g)) {
    assert.ok(pages.has(file || "index.html"), file);
  }

  for (const [name, html] of pages) {
    assert.ok(
      !html.includes("\0"),
      `${name} contains a leaked inline placeholder`,
    );
    assert.doesNotMatch(html, /danielsimonjr\/four\.js|\/docs\/\.\.\//i, name);
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      if (/^(?:https?:|mailto:|\/|\.\.?\/$)/i.test(href)) continue;
      const [file, id] = href.split("#");
      const target = pages.get(file || name);
      assert.ok(target, `${name} links to missing page ${href}`);
      if (id) {
        assert.ok(
          target.includes(` id="${id}"`),
          `${name} links to missing heading ${href}`,
        );
      }
    }
  }
});
