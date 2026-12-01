/** Scheme-carrying, protocol-relative, or root-relative — anything not relative to the asset. */
export function isAbsoluteUri(uri: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri) || uri.startsWith("/");
}

/** Resolves a resource reference against its containing document URL. */
export function resolveAssetUri(baseUrl: string, uri: string): string {
  if (!uri) return "";
  const documentPath = baseUrl.split(/[?#]/, 1)[0];
  // Keep the document's authority for both root-relative and path-relative resources.
  const authority =
    /^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/]*/i.exec(documentPath)?.[0] ?? "";
  if (isAbsoluteUri(uri)) {
    return uri.startsWith("/") && !uri.startsWith("//") ? authority + uri : uri;
  }
  if (uri.startsWith("#")) return baseUrl.split("#", 1)[0] + uri;
  if (uri.startsWith("?")) return documentPath + uri;
  const path = documentPath.slice(authority.length);
  const directory = path.slice(0, path.lastIndexOf("/") + 1);
  const suffixStart = uri.search(/[?#]/);
  const suffix = suffixStart < 0 ? "" : uri.slice(suffixStart);
  const relative = suffixStart < 0 ? uri : uri.slice(0, suffixStart);
  const rooted = !!authority || path.startsWith("/");
  const segments: string[] = [];
  for (const segment of (directory + relative).split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (segments.length && segments[segments.length - 1] !== "..")
        segments.pop();
      else if (!rooted) segments.push("..");
    } else segments.push(segment);
  }
  const resolved = segments.join("/");
  const trailing =
    resolved && /(?:\/|(?:^|\/)\.\.?)$/.test(relative) ? "/" : "";
  return authority + (rooted ? "/" : "") + resolved + trailing + suffix;
}

/** Returns the containing directory for a hierarchical asset URL or a relative asset path. */
export function assetDirectory(baseUrl: string): string {
  return resolveAssetUri(baseUrl, "./") || "./";
}
