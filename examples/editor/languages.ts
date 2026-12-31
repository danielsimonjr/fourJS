import { row, ui } from "./controls.js";
import { preference, remember } from "./preferences.js";
import { messages } from "./messages.js";

const languages = [
  ["en", "English"],
  ["fr", "Français"],
  ["fa", "فارسی"],
  ["zh", "中文"],
  ["ja", "日本語"],
  ["ko", "한국어"],
] as const;

const attributes = ["title", "aria-label", "placeholder"];
const skip =
  '[translate="no"], #items, #toast, .revisions, .script-line, .script-code, [contenteditable], pre, code, svg, script, style';
const labels =
  'button, h2, h3, summary, .layer-notice, .row > span:first-child, .shortcut, #hints > span, #stats > span, #status, #properties .empty, #tracks span, [role="tab"]';
// Only options with a fixed list of labels. Parent, resource and camera lists contain user names.
const fixedOptions = new Set([
  "Clip",
  "Layer target",
  "Layer mode",
  "Space",
  "Environment",
  "Background type",
  "Color space",
  "Fog",
  "Tone mapping",
  "Shading",
  "Type",
  "Side",
  "Modifier",
  "Mapped texture",
  "Wrap U",
  "Wrap V",
  "Magnification",
  "Minification",
  "Blending",
  "Position interpolation",
  "Scale interpolation",
]);

/** Localize editor controls as panels are rebuilt. The returned factory creates the Settings field. */
export function installLanguage(): () => HTMLElement {
  const stored = preference("language");
  let column = Math.max(
    0,
    languages.findIndex(([id]) => id === stored),
  );
  const dictionary = new Map(messages.map((entry) => [entry[0], entry]));
  // Retain sources independently of the displayed text. Several labels translate to the same word.
  const original = new WeakMap<
    Node,
    Map<string, { source: string; rendered: string }>
  >();

  function translate(source: string): string {
    const direct = dictionary.get(source);
    if (direct) return direct[column];
    // Transform tools, axes and menu ellipses keep their keyboard shortcuts and punctuation.
    const parts = /^(.+?)( \([QWERGF]\)| [XYZ]|…| \(%\)| \(fps\))$/.exec(
      source,
    );
    const prefix = parts && dictionary.get(parts[1]);
    return prefix ? prefix[column] + parts[2] : source;
  }

  function update(
    node: Node,
    name: string,
    value: string,
    write: (value: string) => void,
  ) {
    let entries = original.get(node);
    const previous = entries?.get(name);
    const source = previous?.rendered === value ? previous.source : value;
    const rendered = source.replace(/\S(?:.*\S)?/u, translate);
    if (rendered === value) return;
    if (!entries) {
      entries = new Map();
      original.set(node, entries);
    }
    entries.set(name, { source, rendered });
    write(rendered);
  }

  function localize(el: Element) {
    if (!(el instanceof HTMLElement) || el.closest(skip)) return;
    for (const attr of attributes) {
      const value = el.getAttribute(attr);
      if (value) update(el, attr, value, (text) => el.setAttribute(attr, text));
    }
    if (el instanceof HTMLOptionElement) {
      const select = el.closest("select");
      const role =
        select &&
        (original.get(select)?.get("aria-label")?.source ?? select.ariaLabel);
      if (!role || !fixedOptions.has(role) || !el.hasAttribute("value")) return;
    } else if (!el.matches(labels)) return;
    // Updating the Text node leaves the icon, shortcut, focus and event bindings intact.
    for (const text of el.childNodes) {
      if (text instanceof Text)
        update(text, "", text.data, (value) => {
          text.data = value;
        });
    }
  }
  function subtree(root: Element) {
    if (root.closest(skip)) return;
    localize(root);
    for (const el of root.querySelectorAll(
      labels + ", option, [title], [aria-label], [placeholder]",
    ))
      localize(el);
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (!record.target.isConnected) continue;
      if (record.type === "childList") {
        for (const node of record.addedNodes) {
          if (node instanceof Element) subtree(node);
          else if (node instanceof Text && node.parentElement)
            localize(node.parentElement);
        }
      } else if (record.target instanceof Element) localize(record.target);
      else if (record.target.parentElement)
        localize(record.target.parentElement);
    }
  });
  function apply() {
    observer.disconnect();
    document.documentElement.lang = languages[column][0];
    subtree(document.body);
    if (column !== 0)
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributeFilter: attributes,
      });
  }
  if (column !== 0) apply();
  return () => {
    const field = ui("select");
    field.ariaLabel = "Language";
    for (const [id, name] of languages) {
      const option = new Option(name, id);
      option.lang = id;
      option.translate = false;
      field.append(option);
    }
    field.selectedIndex = column;
    field.onchange = () => {
      if (field.selectedIndex < 0) return;
      column = field.selectedIndex;
      remember("language", languages[column][0]);
      apply();
    };
    return row("Language", field);
  };
}
