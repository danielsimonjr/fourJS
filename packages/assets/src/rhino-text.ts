function isSpace(c: number): boolean {
  return (
    c === 0x20 || c === 0xa0 || c === 0x202f || (c >= 0x2000 && c <= 0x200b)
  );
}
/** ON_IsUnicodeSpaceOrControlCodePoint() */
function isSpaceOrControl(c: number): boolean {
  return (
    isSpace(c) ||
    (c > 0 && c < 0x20) ||
    (c >= 0x7f && c <= 0x9f) ||
    c === 0x200e ||
    c === 0x200f ||
    (c >= 0x2028 && c <= 0x202e) ||
    (c >= 0x2066 && c <= 0x2069)
  );
}

/** ON_wString::TrimLeftAndRight() on text that ends at its first NUL. */
export function trimRhinoText(text: string): string {
  const nul = text.indexOf("\0");
  let start = 0,
    end = nul < 0 ? text.length : nul;
  while (end > 0 && isSpaceOrControl(text.charCodeAt(end - 1))) end--;
  while (start < end && isSpaceOrControl(text.charCodeAt(start))) start++;
  return text.slice(start, end);
}

/**
 * ON_ModelComponent::IsValidComponentName() applied to trimmed text. Object
 * attributes `repair` an unacceptable first character with a caret, and other
 * components drop the name.
 */
export function rhinoComponentName(text: string, repair: boolean): string {
  const name = trimRhinoText(text);
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c < 0x20 || (c >= 0x80 && c <= 0x9f)) return "";
  }
  if (/^[()[\]{}]/.test(name)) return repair ? `^${name}` : "";
  return name;
}
