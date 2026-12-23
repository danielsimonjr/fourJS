/**
 * Finds the end of a double-quoted string that starts at `start`: the index
 * after its closing quote, or -1 when it has none. A backslash takes the next
 * character with it, which may not be a line terminator.
 *
 * A regular expression for the same text keeps one backtracking record per
 * character, and so overflows the stack on a string of a few megabytes.
 */
export function quotedTextEnd(text: string, start: number): number {
  for (let at = start + 1; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code === 34) return at + 1;
    if (code !== 92) continue;
    const escaped = text.charCodeAt(++at);
    if (
      Number.isNaN(escaped) ||
      escaped === 10 ||
      escaped === 13 ||
      escaped === 0x2028 ||
      escaped === 0x2029
    )
      return -1;
  }
  return -1;
}
