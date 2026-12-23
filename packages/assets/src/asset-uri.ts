const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/** Tab, line feed and carriage return, which a URL parser deletes wherever they stand. */
const DELETED_BY_PARSER = /[\t\n\r]/g;

/** C0 controls and spaces, which a URL parser drops from the front of a reference. */
// oxlint-disable-next-line no-control-regex -- the control range is the point.
const LEADING_BY_PARSER = /^[\u0000-\u0020]+/;

/**
 * A reference as a browser's URL parser reads it: tab and line breaks deleted,
 * leading controls and spaces dropped, and `\` taken as `/`. Classifying the
 * raw text instead lets `\\host/x` or `" https://host/x"` pass as relative.
 */
function asParsed(uri: string): string {
  return uri
    .replace(DELETED_BY_PARSER, "")
    .replace(LEADING_BY_PARSER, "")
    .replaceAll("\\", "/");
}

/** Scheme-carrying, protocol-relative, or root-relative — anything not relative to the asset. */
export function isAbsoluteUri(uri: string): boolean {
  if (SCHEME.test(uri) || uri.startsWith("/")) return true;
  const parsed = asParsed(uri);
  return SCHEME.test(parsed) || parsed.startsWith("/");
}

/** Scheme-carrying or protocol-relative — a reference that names its own origin. */
export function namesOrigin(uri: string): boolean {
  if (SCHEME.test(uri)) return true;
  const parsed = asParsed(uri);
  return SCHEME.test(parsed) || parsed.startsWith("//");
}

/** Resolves a resource reference against its containing document URL. */
export function resolveAssetUri(baseUrl: string, uri: string): string {
  if (!uri) return "";
  const documentPath = baseUrl.split(/[?#]/, 1)[0];
  // Keep the document's authority for both root-relative and path-relative resources.
  const authority =
    /^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/]*/i.exec(documentPath)?.[0] ?? "";
  if (SCHEME.test(uri)) return uri;
  if (isAbsoluteUri(uri)) {
    const parsed = asParsed(uri);
    return parsed.startsWith("/") && !parsed.startsWith("//")
      ? authority + parsed
      : uri;
  }
  uri = uri.replace(DELETED_BY_PARSER, "");
  if (uri.startsWith("#")) return baseUrl.split("#", 1)[0] + uri;
  if (uri.startsWith("?")) return documentPath + uri;
  const path = documentPath.slice(authority.length);
  const directory = path.slice(0, path.lastIndexOf("/") + 1);
  const suffixStart = uri.search(/[?#]/);
  const suffix = suffixStart < 0 ? "" : uri.slice(suffixStart);
  // A URL parser splits an http(s) path on "\\" as well as "/", so "..\\x" and
  // "/\\host" must go through the same dot removal and separator collapsing.
  const relative = (
    suffixStart < 0 ? uri : uri.slice(0, suffixStart)
  ).replaceAll("\\", "/");
  const rooted = !!authority || path.startsWith("/");
  const segments: string[] = [];
  const parts = (directory + relative).split("/");
  for (const [i, segment] of parts.entries()) {
    // Hosted URLs can distinguish /a//b from /a/b. Without a fixed authority,
    // keep collapsing separators so dot removal cannot introduce a //host.
    if (!segment && (!authority || i === 0 || i === parts.length - 1)) continue;
    if (segment === ".") continue;
    if (segment === "..") {
      if (segments.length && segments[segments.length - 1] !== "..")
        segments.pop();
      else if (!rooted) segments.push("..");
    } else segments.push(segment);
  }
  // With nothing in front of it, a first segment such as "https:" would be
  // read as a scheme and a leading space would be dropped; "./" keeps it a path.
  if (
    !rooted &&
    segments.length &&
    (segments[0].includes(":") || LEADING_BY_PARSER.test(segments[0]))
  )
    segments.unshift(".");
  const resolved = segments.join("/");
  const trailing =
    segments.length > 0 && /(?:\/|(?:^|\/)\.\.?)$/.test(relative) ? "/" : "";
  return authority + (rooted ? "/" : "") + resolved + trailing + suffix;
}

/** Returns the containing directory for a hierarchical asset URL or a relative asset path. */
export function assetDirectory(baseUrl: string): string {
  return resolveAssetUri(baseUrl, "./") || "./";
}
