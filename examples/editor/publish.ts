import { writeModelArchive, type ModelArchiveEntry } from "fourJS/assets";
import { save } from "./project.ts";
import type { Session } from "./types.ts";
import { fontLicenseUrl } from "./primitives.ts";

interface Chunk {
  file: string;
  css?: string[];
  assets?: string[];
  imports?: string[];
  dynamicImports?: string[];
}
/** Package a local static site. Only same-directory production build files are included. */
export async function publish(session: Session): Promise<Blob> {
  const project = save(session);
  const editable = session.settings?.editable;
  const embedded = location.pathname.endsWith("/edit.html");
  const root = new URL(".", document.baseURI);
  const manifestResponse = await fetch(new URL("editor-manifest.json", root));
  if (
    !manifestResponse.ok ||
    !manifestResponse.headers.get("content-type")?.includes("json")
  )
    throw Error("Publish requires a production build of the editor.");
  const manifest = (await manifestResponse.json()) as Record<string, Chunk>;
  const files = new Set<string>();
  files.add("fourJS-LICENSE.txt");
  const seen = new Set<string>();
  function include(key: string) {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) throw Error("Missing build entry " + key);
    for (const path of [
      chunk.file,
      ...(chunk.css ?? []),
      ...(chunk.assets ?? []),
    ])
      files.add(path);
    for (const dep of [
      ...(chunk.imports ?? []),
      ...(chunk.dynamicImports ?? []),
    ])
      include(dep);
  }
  include("player.html");
  if (editable) {
    include("index.html");
    files.add("draco-LICENSE.txt");
  }
  const license = new URL(fontLicenseUrl, root);
  if (license.pathname.startsWith(root.pathname))
    files.add(license.pathname.slice(root.pathname.length));
  const encoder = new TextEncoder();
  const entries: ModelArchiveEntry[] = [
    { name: "scene.json", data: encoder.encode(project) },
  ];
  if (editable)
    entries.push({
      name: "editor-manifest.json",
      data: encoder.encode(JSON.stringify(manifest)),
    });
  const chunks = await Promise.all(
    ["player.html", ...(editable ? ["index.html"] : []), ...files].map(
      async (file) => {
        if (
          !/^(?:assets\/[\w.-]+|player\.html|index\.html|(?:draco|fourJS)-LICENSE\.txt)$/.test(
            file,
          )
        )
          throw Error("Invalid build asset path.");
        const name =
          file === "player.html"
            ? "index.html"
            : file === "index.html"
              ? "edit.html"
              : file;
        const response = await fetch(new URL(embedded ? name : file, root));
        if (!response.ok)
          throw Error("Build unavailable. Reload the editor and try again.");
        if (name === "edit.html") {
          // An exported project belongs to its host. Omit the editor's app
          // identity and registration while keeping Vite's republish manifest.
          const html = (await response.text()).replace(
            /<!-- editor-app -->[\s\S]*?<!-- \/editor-app -->/,
            "",
          );
          return { name, data: encoder.encode(html) };
        }
        return { name, data: new Uint8Array(await response.arrayBuffer()) };
      },
    ),
  );
  entries.push(...chunks);
  return new Blob([writeModelArchive(entries)], { type: "application/zip" });
}
