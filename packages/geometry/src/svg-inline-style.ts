const presentation = new Set([
  "fill",
  "stroke",
  "fill-rule",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "display",
]);

/** Applies inline presentation declarations to an element's attributes before group inheritance. */
export function applySvgInlineStyle(attributes: Map<string, string>): void {
  const css = attributes.get("style");
  if (!css) return;
  const important = new Set<string>();
  function apply(declaration: string) {
    const colon = declaration.indexOf(":");
    if (colon < 0) return;
    const name = declaration.slice(0, colon).trim().toLowerCase();
    if (!presentation.has(name)) return;
    let value = declaration.slice(colon + 1).trim();
    const priority = /!\s*important\s*$/i.exec(value);
    if (priority) value = value.slice(0, priority.index).trimEnd();
    if (!value || (!priority && important.has(name))) return;
    if (priority) important.add(name);
    attributes.set(name, value);
  }
  let start = 0,
    depth = 0,
    quote = "",
    prefix = "";
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === "/" && css[i + 1] === "*") {
      prefix += css.slice(start, i) + " ";
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 1;
      start = i + 1;
    } else if (c === "(") depth++;
    else if (c === ")" && depth > 0) depth--;
    else if (c === ";" && depth === 0) {
      apply(prefix + css.slice(start, i));
      prefix = "";
      start = i + 1;
    }
  }
  if (!quote && !depth) apply(prefix + css.slice(start));
}
