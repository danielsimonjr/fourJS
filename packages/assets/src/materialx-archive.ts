import { isAbsoluteUri } from "./asset-uri.js";
import {
  ModelBudget,
  modelError,
  packageReader,
  partPath,
} from "./model-package.js";

/** Reads the unique MaterialX document and resolves packed image bytes lazily. */
export async function readMaterialXArchive(
  bytes: Uint8Array<ArrayBuffer>,
  decode: (data: ArrayBuffer) => string,
  budget: ModelBudget,
) {
  const fail = (message: string): never => modelError("materialx", message);
  const archive = packageReader(bytes, decode, budget),
    names = new Set(archive.names);
  const documents = archive.names.filter((path) =>
    path.toLowerCase().endsWith(".mtlx"),
  );
  if (documents.length !== 1)
    fail("A MaterialX ZIP must contain exactly one .mtlx document.");
  const documentPath = documents[0],
    document = await archive.read(documentPath);
  budget.take(document.byteLength * 2);
  const cached = new Map<string, Promise<Uint8Array>>();
  return {
    documentPath,
    text: decode(document.slice().buffer),
    image(uri: string) {
      if (isAbsoluteUri(uri) && (!uri.startsWith("/") || uri.startsWith("//")))
        return undefined;
      let decoded: string;
      try {
        decoded = decodeURIComponent(uri).replaceAll("\\", "/");
      } catch {
        return fail("Invalid encoded MaterialX resource path.");
      }
      const local = partPath(decoded, documentPath, fail);
      let name = local;
      if (!names.has(name)) {
        const suffix = decoded.replace(/^\.?\/+/, "");
        if (names.has(suffix)) name = suffix;
        else {
          const matches = archive.names.filter((path) =>
            path.endsWith("/" + suffix),
          );
          if (matches.length > 1)
            fail("Ambiguous MaterialX image path: " + uri);
          if (!matches.length) return undefined;
          name = matches[0];
        }
      }
      return {
        url: name,
        readBytes(): Promise<Uint8Array> {
          let reading = cached.get(name);
          if (!reading) {
            reading = archive.read(name);
            cached.set(name, reading);
          }
          return reading;
        },
      };
    },
  };
}
