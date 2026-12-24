import { FourError } from "@fourjs/core";
import { resolveAssetUri } from "@fourjs/assets";

/**
 * True when a reference written in a file leaves the file's own directory
 * tree by naming a scheme, a `//host` authority, a root-relative path or a
 * Windows drive path.
 *
 * The reference is read the way a URL parser reads it: tabs and line breaks
 * are deleted, leading control characters and spaces are dropped, and `\` is
 * a path separator. A reference therefore cannot pass here and still reach
 * another origin when a transport resolves it.
 */
export function leavesDocument(reference: string): boolean {
  const parsed = reference
    .replace(/[\t\n\r]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/^[\u0000-\u0020]+/, "")
    .replaceAll("\\", "/");
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(parsed) || parsed.startsWith("/");
}

/**
 * Refuses a resource reference from a model file unless it is relative to
 * the file (§96).
 *
 * A file is untrusted data, so a reference it writes is handed to a transport
 * only when it stays relative to the document, as the glTF loader requires.
 *
 * @param documentUrl - URL or name of the document that wrote the reference.
 * @param reference - The reference as the file wrote it.
 * @param allowAbsoluteUris - The loader's explicit opt-in to follow any reference.
 * @param kind - What the reference names, for the refusal message.
 * @throws FourError `ASSET_LOAD_FAILED` for a refused reference.
 */
export function requireRelativeReference(
  documentUrl: string,
  reference: string,
  allowAbsoluteUris: boolean | undefined,
  kind: string,
): void {
  if (allowAbsoluteUris || !leavesDocument(reference)) return;
  throw new FourError(
    "ASSET_LOAD_FAILED",
    `Cannot load "${documentUrl}": the file names ${kind} ${JSON.stringify(reference)} by an absolute or root-relative URI; only URIs relative to the file are resolved unless the loader was built with { allowAbsoluteUris: true } (§96).`,
    {
      context: {
        url: documentUrl,
        uri: reference,
        limitName: "allowAbsoluteUris",
      },
    },
  );
}

/**
 * Resolves a resource a model file names against the model's own URL, after
 * {@link requireRelativeReference} has accepted it.
 *
 * @param documentUrl - URL or directory the reference is relative to.
 * @param uri - The reference as the file wrote it.
 * @param allowAbsoluteUris - The loader's explicit opt-in to follow any reference.
 * @param kind - What the reference names, for the refusal message.
 * @throws FourError `ASSET_LOAD_FAILED` for a refused reference.
 */
export function resolveModelResource(
  documentUrl: string,
  uri: string,
  allowAbsoluteUris: boolean | undefined,
  kind: string,
): string {
  requireRelativeReference(documentUrl, uri, allowAbsoluteUris, kind);
  return resolveAssetUri(documentUrl, uri);
}
