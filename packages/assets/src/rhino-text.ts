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
 * Returns a search for the first number from `start` on that is not taken. It
 * remembers taken numbers, which must stay taken, so that a file full of equal
 * names or identifiers does not repeat long searches.
 */
export function rhinoFreeNumbers(): (
  start: number,
  isTaken: (n: number) => boolean,
) => number {
  /** For each taken number, a later number where the search can continue. */
  const next = new Map<number, number>();
  return (start, isTaken) => {
    const visited: number[] = [];
    let n = start;
    for (;;) {
      const later = next.get(n);
      if (later === undefined && !isTaken(n)) break;
      visited.push(n);
      n = later ?? n + 1;
    }
    for (const taken of visited) next.set(taken, n);
    return n;
  };
}

/** Removes the number at the end of a name together with its separators. */
function withoutNumber(name: string): string {
  let end = name.length;
  while (end > 0 && "0123456789 _-".includes(name[end - 1])) end--;
  return name.slice(0, end);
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
    searches = new Map<string, ReturnType<typeof rhinoFreeNumbers>>();
  let count = 0;
  const key = (name: string, parentId: string) =>
    `${parentId}/${name.toLowerCase()}`;
  // openNURBS only looks for a free name among components without a parent.
  const unused = (base: string, from: number) => {
    const numbered = (n: number) => `${base} ${String(n).padStart(2, "0")}`;
    // Names that differ in case share their numbers.
    const id = base.toLowerCase();
    let search = searches.get(id);
    if (!search) searches.set(id, (search = rhinoFreeNumbers()));
    return numbered(
      search(from + 1, (n) => used.has(key(numbered(n), NIL_UUID))),
    );
  };
  return (name, parentId) => {
    if (!name) name = unused(kind, count);
    else if (used.has(key(name, parentId)))
      name = unused(
        parentId === NIL_UUID ? withoutNumber(name) || kind : name,
        0,
      );
    // The free name can still belong to a sibling below the same parent.
    if (used.has(key(name, parentId))) name = unused(name, count);
    used.add(key(name, parentId));
    count++;
    return name;
  };
}
