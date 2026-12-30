import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageEditor } from "./stage.mjs";

test("only staged web build assets ship and partial builds cannot replace a working app", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "editor-build-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const source = join(dir, "source");
  const output = join(dir, "output");
  await cp(new URL("../dist/", import.meta.url), source, { recursive: true });
  await writeFile(join(source, "draft.json"), "private scene");
  await stageEditor(output, source);
  const index = join(output, "index.html");
  const html = await readFile(index, "utf8");
  assert.match(html, /fourJS Editor/);
  await assert.rejects(readFile(join(output, "draft.json")), {
    code: "ENOENT",
  });
  await writeFile(join(source, "index.html"), "partial");
  await assert.rejects(stageEditor(output, source), /changed during packaging/);
  await rm(join(source, "index.html"));
  await assert.rejects(stageEditor(output, source), { code: "ENOENT" });
  assert.equal(await readFile(index, "utf8"), html);
});
