import { FourError } from "@fourjs/core";
import { resolveAssetUri } from "@fourjs/assets";

/**
 * Resolves a resource a model file names against the model's own URL (§96).
 *
 * A file is untrusted data, so by default only references relative to the
 * document are resolved: a scheme, a `//host` authority, a root-relative path
 * or a drive letter is refused, as the glTF loader refuses them. The check
 * reads the reference the way a URL parser does (leading control characters
 * and spaces dropped, tabs and line breaks removed, `\` as `/`), so a
 * reference cannot pass here and still leave the document's origin when
 * fetched.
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
  if (!allowAbsoluteUris) {
    const parsed = uri
      // eslint-disable-next-line no-control-regex
      .replace(/^[\u0000-\u0020]+/, "")
      .replace(/[\t\n\r]/g, "")
      .replaceAll("\\", "/");
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(parsed) || parsed.startsWith("/")) {
      throw new FourError(
        "ASSET_LOAD_FAILED",
        `Cannot load "${documentUrl}": the file names ${kind} ${JSON.stringify(uri)} by an absolute or root-relative URI; only URIs relative to the file are resolved unless the loader was built with { allowAbsoluteUris: true } (§96).`,
        { context: { url: documentUrl, uri, limitName: "allowAbsoluteUris" } },
      );
    }
  }
  return resolveAssetUri(documentUrl, uri);
}
