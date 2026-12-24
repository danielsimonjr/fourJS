const presentation = new Set([
  "fill",
  "stroke",
  "stop-color",
  "stop-opacity",
  "fill-rule",
  "fill-opacity",
  "stroke-opacity",
  "opacity",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "display",
]);

/** Applies inline presentation declarations to an element's attributes before group inheritance. */
export function applySvgInlineStyle(
  attributes: Map<string, string>,
  css = attributes.get("style"),
): void {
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

type Sheet = Map<string, Map<string, string>>;

/** Removes every closed comment in one pass. An opener with no closer stays. */
function withoutComments(text: string): string {
  let result = "";
  let at = 0;
  for (;;) {
    const open = text.indexOf("/*", at);
    const close = open < 0 ? -1 : text.indexOf("*/", open + 2);
    if (close < 0) return result + text.slice(at);
    result += text.slice(at, open);
    at = close + 2;
  }
}

/** Records top-level class and ID rules as SVGLoader encounters their style element. */
export function readSvgStylesheet(css: string, sheet: Sheet): void {
  let start = 0,
    depth = 0,
    quote = "",
    selector = "";
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "\\") i++;
    else if (quote) {
      if (quote === c) quote = "";
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 1;
    } else if (c === "{") {
      if (!depth) {
        selector = withoutComments(css.slice(start, i));
        start = i + 1;
      }
      depth++;
    } else if (c === "}" && depth && --depth === 0) {
      const declarations = new Map<string, string>();
      applySvgInlineStyle(declarations, css.slice(start, i));
      for (const item of selector.split(",")) {
        const key = item.trim();
        if (!/^[.#][\w-]+$/u.test(key)) continue;
        const values = sheet.get(key) ?? new Map<string, string>();
        for (const [name, value] of declarations) values.set(name, value);
        sheet.set(key, values);
      }
      start = i + 1;
    } else if (!depth && c === ";") start = i + 1;
  }
}

/** Applies class rules in authored class order, then ID rules, then inline declarations. */
export function applySvgStylesheet(
  attributes: Map<string, string>,
  sheet: Sheet,
): void {
  function apply(key: string) {
    const values = sheet.get(key);
    if (values) for (const [name, value] of values) attributes.set(name, value);
  }
  const classes = attributes.get("class");
  if (classes) for (const name of classes.split(/\s+/u)) apply("." + name);
  const id = attributes.get("id");
  if (id) apply("#" + id);
  applySvgInlineStyle(attributes);
}
