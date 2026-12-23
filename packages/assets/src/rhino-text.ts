/**
 * Names of 3DM components.
 *
 * Follows openNURBS `ON_wString`, `ON_ModelComponent` and
 * `ON_ComponentManifest`. See rhino-archive.ts for its notice.
 */
import { NIL_UUID } from "./rhino-archive.js";

/** ON_IsUnicodeSpaceOrControlCodePoint() for one UTF-16 code unit. */
const SPACE_OR_CONTROL =
  // oxlint-disable-next-line no-control-regex
  /[\u0001-\u0020\u007f-\u00a0\u2000-\u200b\u200e\u200f\u2028-\u202f\u2066-\u2069]/;

/** ON_wString::TrimLeftAndRight() on text that ends at its first NUL. */
export function trimRhinoText(text: string): string {
  const nul = text.indexOf("\0");
  let start = 0,
    end = nul < 0 ? text.length : nul;
  while (end > 0 && SPACE_OR_CONTROL.test(text[end - 1])) end--;
  while (start < end && SPACE_OR_CONTROL.test(text[start])) start++;
  return text.slice(start, end);
}

/**
 * ON_ModelComponent::IsValidComponentName() applied to trimmed text. Object
 * attributes `repair` an unacceptable first character with a caret, and other
 * components drop the name.
 */
export function rhinoComponentName(text: string, repair: boolean): string {
  const name = trimRhinoText(text);
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u0080-\u009f]/.test(name)) return "";
  if (/^[()[\]{}]/.test(name)) return repair ? `^${name}` : "";
  return name;
}

/**
 * Returns a function that makes sibling names unique, ignoring their case, like
 * ON_ComponentManifest::UnusedName(). Components without a name are called after
 * `kind`.
 */
export function rhinoUniqueNames(
  kind: string,
): (name: string, parentId: string) => string {
  const used = new Set<string>(),
    // Suffixes known to be taken for a base name, so that many equal names do
    // not repeat the whole search.
    taken = new Map<string, readonly [from: number, to: number]>();
  let count = 0;
  const key = (name: string, parentId: string) =>
    `${parentId}/${name.toLowerCase()}`;
  // openNURBS only looks for a free name among components without a parent.
  const unused = (base: string, from: number) => {
    const cached = taken.get(base);
    const known = cached && from >= cached[0] && from <= cached[1];
    let suffix = known ? cached[1] : from,
      name: string;
    do name = `${base} ${String(++suffix).padStart(2, "0")}`;
    while (used.has(key(name, NIL_UUID)));
    taken.set(base, [known ? cached[0] : from, suffix - 1]);
    return name;
  };
  return (name, parentId) => {
    if (!name) name = unused(kind, count);
    else if (used.has(key(name, parentId)))
      name = unused(
        parentId === NIL_UUID ? name.replace(/[0-9 _-]+$/, "") || kind : name,
        0,
      );
    // The free name can still belong to a sibling below the same parent.
    if (used.has(key(name, parentId))) name = unused(name, count);
    used.add(key(name, parentId));
    count++;
    return name;
  };
}
