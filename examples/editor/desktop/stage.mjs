import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/**
 * Verify each file against the Vite build inventory before replacing the
 * desktop assets. Read the data on the first line of sw.js without running it.
 */
export async function stageEditor(
  dest,
  source = resolve(import.meta.dirname, "../dist"),
) {
  const worker = await readFile(join(source, "sw.js"), "utf8");
  const header = /^self\.editorBuild = (.*);\n/.exec(worker);
  if (!header) throw Error("Rebuild the editor before packaging.");
  const { files } = JSON.parse(header[1]);
  const ready = new Map();
  for (const [file, integrity] of files) {
    if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(file) || file.split("/").includes(".."))
      throw Error("Invalid editor build path.");
    const bytes = await readFile(join(source, file));
    if (
      "sha256-" + createHash("sha256").update(bytes).digest("base64") !==
      integrity
    )
      throw Error(
        "Editor build changed during packaging. Finish building and retry.",
      );
    ready.set(file, bytes);
  }
  for (const file of [
    "index.html",
    "editor-manifest.json",
    "player.html",
    "icon-512.png",
  ])
    if (!ready.has(file))
      throw Error("Incomplete editor build. Missing " + file);

  await rm(dest, { recursive: true, force: true });
  for (const [file, bytes] of ready) {
    const target = join(dest, file);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
}

if (process.argv[1] === import.meta.filename)
  await stageEditor(join(import.meta.dirname, "dist"));
